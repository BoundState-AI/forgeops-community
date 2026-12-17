// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import {
  BaselineCaptureRequestSchema,
  BaselineImpactEvaluationRequestSchema,
  BaselineListQuerySchema,
  type AuthenticatedPrincipal,
  type BaselineImpactBatch,
  type BaselineImpactItem,
  type BaselineReproduceResult,
  type ConfigurationBaseline,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { BaselinesService } from './baselines.service';

@Controller('baselines')
export class BaselinesController {
  constructor(@Inject(BaselinesService) private readonly service: BaselinesService) {}

  @Get()
  @RequireAction('baseline.read')
  async listOwned(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query() query: unknown,
  ): Promise<ConfigurationBaseline[]> {
    return this.service.listOwned(principal, parseRequest(BaselineListQuerySchema, query));
  }

  @Post()
  @RequireAction('baseline.capture')
  async capture(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<ConfigurationBaseline> {
    return this.service.capture(principal, parseRequest(BaselineCaptureRequestSchema, body));
  }

  @Get(':id')
  @RequireAction('baseline.read')
  async get(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
  ): Promise<ConfigurationBaseline> {
    return this.service.get(principal, id);
  }

  @Get(':id/reproduce')
  @RequireAction('baseline.reproduce')
  async reproduce(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
  ): Promise<BaselineReproduceResult> {
    return this.service.reproduce(principal, id);
  }

  @Get(':id/impact')
  @RequireAction('baseline.impact.read')
  async impact(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
  ): Promise<BaselineImpactBatch[]> {
    return this.service.listImpact(principal, id);
  }

  @Post(':id/impact/evaluate')
  @RequireAction('baseline.impact.read')
  async evaluateImpact(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<{ batch: BaselineImpactBatch; items: BaselineImpactItem[] }> {
    const request = parseRequest(BaselineImpactEvaluationRequestSchema, body);
    return this.service.evaluateImpact(principal, id, request.maxDepth);
  }
}
