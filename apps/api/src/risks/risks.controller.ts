// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import {
  RiskCreateRequestSchema,
  RiskIdParamSchema,
  RiskListQuerySchema,
  RiskRevisionCreateRequestSchema,
  type AuthenticatedPrincipal,
  type Risk,
  type RiskDetail,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { RisksService } from './risks.service';

@Controller('risks')
export class RisksController {
  constructor(@Inject(RisksService) private readonly service: RisksService) {}

  @Post()
  @RequireAction('risk.create')
  async create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<RiskDetail> {
    const req = parseRequest(RiskCreateRequestSchema, body);
    return this.service.create(principal, req);
  }

  @Post(':riskId/revisions')
  @RequireAction('risk.revise')
  async createRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('riskId') riskId: string,
    @Body() body: unknown,
  ): Promise<RiskDetail> {
    const parsedRiskId = parseRequest(RiskIdParamSchema, riskId);
    const req = parseRequest(RiskRevisionCreateRequestSchema, body);
    return this.service.createRevision(principal, parsedRiskId, req);
  }

  @Get()
  @RequireAction('risk.read')
  async listByProject(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<Risk[]> {
    const parsed = parseRequest(RiskListQuerySchema, query);
    return this.service.listByProject(principal, parsed.projectId, parsed.state);
  }

  @Get(':riskId')
  @RequireAction('risk.read')
  async get(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('riskId') riskId: string,
  ): Promise<RiskDetail> {
    return this.service.getDetail(principal, parseRequest(RiskIdParamSchema, riskId));
  }
}
