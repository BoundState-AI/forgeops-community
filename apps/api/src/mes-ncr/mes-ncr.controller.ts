// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4B NCR controller
 * Purpose: Exposes the authenticated, idempotent NCR disposition commands.
 */

import { Body, Controller, Get, Headers, Inject, Param, Post, Query } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { MesNcrService } from './mes-ncr.service';

@Controller('mes')
export class MesNcrController {
  constructor(@Inject(MesNcrService) private readonly service: MesNcrService) {}

  @Get('ncrs')
  @RequireAction('mes.ncr.read')
  list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId?: string,
  ) {
    return this.service.list(principal, projectId);
  }

  @Get('ncrs/:ncrId')
  @RequireAction('mes.ncr.read')
  get(@CurrentPrincipal() principal: AuthenticatedPrincipal, @Param('ncrId') ncrId: string) {
    return this.service.get(principal, ncrId);
  }

  @Post('operations/:operationInstanceId/ncrs')
  @RequireAction('mes.ncr.raise')
  raise(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('operationInstanceId') operationInstanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.raise(principal, operationInstanceId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/containment')
  @RequireAction('mes.ncr.containment')
  containment(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.containment(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/scope')
  @RequireAction('mes.ncr.scope')
  scope(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.scope(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/decision')
  @RequireAction('mes.ncr.decision')
  decision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.decision(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/board-proposals/:proposalId/votes')
  @RequireAction('mes.ncr.decision')
  vote(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Param('proposalId') proposalId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.vote(principal, ncrId, proposalId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/disposition-operations')
  @RequireAction('mes.ncr.disposition_operation')
  dispositionOperation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.appendDispositionOperation(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/transitions')
  @RequireAction('mes.ncr.transition')
  transition(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.transition(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/close')
  @RequireAction('mes.ncr.closure')
  close(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.close(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/reopen')
  @RequireAction('mes.ncr.reopen')
  reopen(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.reopen(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/void')
  @RequireAction('mes.ncr.void')
  void(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.void(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/escape')
  @RequireAction('mes.ncr.escape')
  escape(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.escape(principal, ncrId, body, idempotencyKey ?? '');
  }

  @Post('ncrs/:ncrId/disposition-package')
  @RequireAction('mes.ncr.package.export')
  issuePackage(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('ncrId') ncrId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.service.issuePackage(principal, ncrId, idempotencyKey ?? '');
  }

  @Get('ncrs/:ncrId/disposition-package')
  @RequireAction('mes.ncr.package.export')
  getPackage(@CurrentPrincipal() principal: AuthenticatedPrincipal, @Param('ncrId') ncrId: string) {
    return this.service.getPackage(principal, ncrId);
  }

  @Get('instances/:instanceId/acceptance')
  @RequireAction('mes.ncr.read')
  acceptance(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
  ) {
    return this.service.acceptance(principal, instanceId);
  }
}
