// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Inject, Post } from '@nestjs/common';
import {
  RelationshipSuggestionAcceptanceRequestSchema,
  RelationshipSuggestionRejectionRequestSchema,
  RelationshipSuggestionRequestSchema,
  type AuthenticatedPrincipal,
  type RelationshipSuggestionAcceptanceResult,
  type RelationshipSuggestionGenerateResult,
  type RelationshipSuggestionRejectionResult,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { SUGGESTIONS_AI_SERVICE, type SuggestionsAiService } from './suggestions-ai.service';

type SuggestionsOperations = Pick<SuggestionsAiService, 'accept' | 'generate' | 'reject'>;

@Controller('ai')
export class SuggestionsAiController {
  constructor(
    @Inject(SUGGESTIONS_AI_SERVICE)
    private readonly service: SuggestionsOperations,
  ) {}

  @Post('suggestions/relationships')
  @RequireAction('relationship.suggestion.generate')
  generate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<RelationshipSuggestionGenerateResult> {
    return this.service.generate(
      principal,
      parseRequest(RelationshipSuggestionRequestSchema, body),
    );
  }

  @Post('suggestions/relationships/accept')
  @RequireAction('relationship.create')
  accept(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<RelationshipSuggestionAcceptanceResult> {
    return this.service.accept(
      principal,
      parseRequest(RelationshipSuggestionAcceptanceRequestSchema, body),
    );
  }

  @Post('suggestions/relationships/reject')
  @RequireAction('relationship.suggestion.reject')
  reject(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<RelationshipSuggestionRejectionResult> {
    return this.service.reject(
      principal,
      parseRequest(RelationshipSuggestionRejectionRequestSchema, body),
    );
  }
}
