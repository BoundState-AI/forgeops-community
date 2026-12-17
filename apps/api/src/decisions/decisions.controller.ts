// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import {
  DecisionCreateRequestSchema,
  DecisionDraftAcceptanceRequestSchema,
  DecisionIdParamSchema,
  DecisionListQuerySchema,
  DecisionRevisionCreateRequestSchema,
  type AuthenticatedPrincipal,
  type Decision,
  type DecisionDetail,
  type DecisionDraftAcceptanceResult,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { DecisionsService } from './decisions.service';

@Controller('decisions')
export class DecisionsController {
  constructor(@Inject(DecisionsService) private readonly service: DecisionsService) {}

  @Post()
  @RequireAction('decision.create')
  async create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<DecisionDetail> {
    const req = parseRequest(DecisionCreateRequestSchema, body);
    return this.service.create(principal, req);
  }

  @Post('ai-draft-proposals/accept')
  @RequireAction('decision.create')
  async acceptAiDraftProposal(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<DecisionDraftAcceptanceResult> {
    return this.service.acceptAiDraftProposal(
      principal,
      parseRequest(DecisionDraftAcceptanceRequestSchema, body),
    );
  }

  @Post(':decisionId/revisions')
  @RequireAction('decision.revise')
  async createRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('decisionId') decisionId: string,
    @Body() body: unknown,
  ): Promise<DecisionDetail> {
    const parsedDecisionId = parseRequest(DecisionIdParamSchema, decisionId);
    const req = parseRequest(DecisionRevisionCreateRequestSchema, body);
    return this.service.createRevision(principal, parsedDecisionId, req);
  }

  @Get()
  @RequireAction('decision.read')
  async listByProject(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<Decision[]> {
    const parsed = parseRequest(DecisionListQuerySchema, query);
    return this.service.listByProject(principal, parsed.projectId);
  }

  @Get(':decisionId')
  @RequireAction('decision.read')
  async get(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('decisionId') decisionId: string,
  ): Promise<DecisionDetail> {
    return this.service.getDetail(principal, parseRequest(DecisionIdParamSchema, decisionId));
  }
}
