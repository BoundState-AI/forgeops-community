// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Headers, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { MesTravelerService } from './mes-traveler.service';

@Controller('mes')
export class MesTravelerController {
  constructor(@Inject(MesTravelerService) private readonly service: MesTravelerService) {}

  @Get('instances')
  @RequireAction('mes.traveler.read')
  listInstances(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId?: string,
  ) {
    return this.service.listInstances(principal, projectId);
  }

  @Post('travelers')
  @RequireAction('mes.traveler.draft')
  createDraft(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createDraft(principal, body, idempotencyKey ?? '');
  }

  @Get('travelers/revisions/:revisionId')
  @RequireAction('mes.traveler.read')
  getRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('revisionId') revisionId: string,
  ) {
    return this.service.getRevision(principal, revisionId);
  }

  @Patch('travelers/revisions/:revisionId')
  @RequireAction('mes.traveler.draft')
  updateDraftRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('revisionId') revisionId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.updateDraftRevision(principal, revisionId, body, idempotencyKey ?? '');
  }

  @Post('travelers/revisions/:revisionId/release')
  @RequireAction('mes.traveler.release')
  releaseRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('revisionId') revisionId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.releaseRevision(principal, revisionId, body, idempotencyKey ?? '');
  }

  @Post('travelers/revisions/:revisionId/supersede')
  @RequireAction('mes.traveler.supersede')
  supersedeRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('revisionId') revisionId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.supersedeRevision(principal, revisionId, body, idempotencyKey ?? '');
  }

  @Post('travelers/revisions/:revisionId/instances')
  @RequireAction('mes.traveler.instantiate')
  instantiate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('revisionId') revisionId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.instantiate(principal, revisionId, body, idempotencyKey ?? '');
  }

  @Get('travelers/:definitionId')
  @RequireAction('mes.traveler.read')
  getDefinition(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('definitionId') definitionId: string,
  ) {
    return this.service.getDefinition(principal, definitionId);
  }

  @Post('instances/:instanceId/erp-observations')
  @RequireAction('mes.traveler.observe_erp')
  observeErp(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.observeErp(principal, instanceId, body, idempotencyKey ?? '');
  }

  @Post('instances/:instanceId/erp-associations')
  @RequireAction('mes.traveler.observe_erp')
  associateErpObservation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.associateErpObservation(principal, instanceId, body, idempotencyKey ?? '');
  }

  @Post('instances/:instanceId/supersession-dispositions')
  @RequireAction('mes.traveler.disposition')
  recordDisposition(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordDisposition(principal, instanceId, body, idempotencyKey ?? '');
  }

  @Get('instances/:instanceId')
  @RequireAction('mes.traveler.read')
  getInstance(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
  ) {
    return this.service.getInstance(principal, instanceId);
  }
}
