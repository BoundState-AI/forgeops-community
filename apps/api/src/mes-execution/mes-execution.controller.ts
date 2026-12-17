// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4A Execution Controller
 * Purpose: Exposes the bounded synthetic MEX-06..11 execution routes.
 */

import { Body, Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { MesExecutionService } from './mes-execution.service';

@Controller('mes')
export class MesExecutionController {
  constructor(@Inject(MesExecutionService) private readonly service: MesExecutionService) {}

  @Get('instances/:instanceId/execution')
  @RequireAction('mes.execution.read')
  getInstanceExecution(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
  ) {
    return this.service.getInstanceExecution(principal, instanceId);
  }

  @Post('instances/:instanceId/operations/:sequence/start')
  @RequireAction('mes.execution.start')
  startOperation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
    @Param('sequence') sequence: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.startOperation(principal, instanceId, sequence, body, idempotencyKey ?? '');
  }

  @Post('operations/:operationInstanceId/transitions')
  @RequireAction('mes.execution.transition')
  transitionOperation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('operationInstanceId') operationInstanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.transitionOperation(
      principal,
      operationInstanceId,
      body,
      idempotencyKey ?? '',
    );
  }

  @Post('operations/:operationInstanceId/actuals')
  @RequireAction('mes.execution.actual')
  captureActual(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('operationInstanceId') operationInstanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.captureActual(principal, operationInstanceId, body, idempotencyKey ?? '');
  }

  @Post('operations/:operationInstanceId/buyoffs')
  @RequireAction('mes.execution.buyoff')
  recordBuyoff(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('operationInstanceId') operationInstanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordBuyoff(principal, operationInstanceId, body, idempotencyKey ?? '');
  }

  @Get('operations/:operationInstanceId/execution')
  @RequireAction('mes.execution.read')
  getOperation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('operationInstanceId') operationInstanceId: string,
  ) {
    return this.service.getOperation(principal, operationInstanceId);
  }
}
