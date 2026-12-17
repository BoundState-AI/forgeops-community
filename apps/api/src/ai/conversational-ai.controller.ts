// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Inject, Post } from '@nestjs/common';
import {
  ConversationalQueryRequestSchema,
  DecisionDraftRequestSchema,
  DecisionDraftRejectionRequestSchema,
  type AuthenticatedPrincipal,
  type ConversationalAnswer,
  type DecisionDraftProposal,
  type DecisionDraftRejectionResult,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import {
  CONVERSATIONAL_AI_SERVICE,
  type ConversationalAiService,
} from './conversational-ai.service';

type ConversationalOperations = Pick<
  ConversationalAiService,
  'answer' | 'draftDecision' | 'rejectDecisionProposal'
>;

@Controller('ai')
export class ConversationalAiController {
  constructor(
    @Inject(CONVERSATIONAL_AI_SERVICE)
    private readonly service: ConversationalOperations,
  ) {}

  @Post('conversation')
  @RequireAction('tailoring.assistant.request')
  answer(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<ConversationalAnswer> {
    return this.service.answer(principal, parseRequest(ConversationalQueryRequestSchema, body));
  }

  @Post('drafts/decision')
  @RequireAction('decision.create')
  draftDecision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<DecisionDraftProposal> {
    return this.service.draftDecision(principal, parseRequest(DecisionDraftRequestSchema, body));
  }

  @Post('drafts/decision/reject')
  @RequireAction('decision.create')
  rejectDecisionProposal(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<DecisionDraftRejectionResult> {
    return this.service.rejectDecisionProposal(
      principal,
      parseRequest(DecisionDraftRejectionRequestSchema, body),
    );
  }
}
