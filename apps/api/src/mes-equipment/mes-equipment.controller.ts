// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Headers, Inject, Param, Post, Query } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { MesEquipmentService } from './mes-equipment.service';

@Controller('mes/equipment')
export class MesEquipmentController {
  constructor(@Inject(MesEquipmentService) private readonly service: MesEquipmentService) {}

  @Get('assets')
  @RequireAction('mes.equipment.read')
  listAssets(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId?: string,
  ) {
    return this.service.listAssets(principal, projectId);
  }

  @Get('assets/:assetId')
  @RequireAction('mes.equipment.read')
  getAsset(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('assetId') assetId: string,
  ) {
    return this.service.getAsset(principal, assetId);
  }

  @Post('assets')
  @RequireAction('mes.equipment.manage')
  createAsset(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createEquipmentAsset(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('assets/:assetId/lifecycle')
  @RequireAction('mes.equipment.manage')
  transitionLifecycle(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('assetId') assetId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.transitionLifecycle(principal, assetId, body, idempotencyKey ?? '');
  }

  @Post('calibrations')
  @RequireAction('mes.equipment.calibrate')
  recordCalibration(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordCalibration(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('maintenance')
  @RequireAction('mes.equipment.maintain')
  recordMaintenance(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordMaintenance(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('qualifications')
  @RequireAction('mes.equipment.qualify')
  recordQualification(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordQualification(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('holds')
  @RequireAction('mes.equipment.hold')
  openHold(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.openHold(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('holds/:holdId/release')
  @RequireAction('mes.equipment.hold')
  releaseHold(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('holdId') holdId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.releaseHold(principal, holdId, body, idempotencyKey ?? '');
  }

  @Post('methods')
  @RequireAction('mes.equipment.manage')
  createMethod(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createMethodRevision(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('setup-verifications')
  @RequireAction('mes.equipment.readiness')
  recordSetupVerification(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordSetupVerification(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('substitutions')
  @RequireAction('mes.equipment.substitute')
  recordSubstitution(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordSubstitution(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('adapters/observe')
  @RequireAction('mes.equipment.observe_adapter')
  observeAdapter(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.observeAdapter(principal, projectId, body, idempotencyKey ?? '');
  }

  @Get('adapters/observations/:id')
  @RequireAction('mes.equipment.read')
  getAdapterObservation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') observationId: string,
  ) {
    return this.service.getAdapterObservation(principal, observationId);
  }

  @Post('readiness/evaluate')
  @RequireAction('mes.equipment.readiness')
  evaluateReadiness(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.evaluateReadiness(principal, projectId, body, idempotencyKey ?? '');
  }

  @Get('readiness/:id')
  @RequireAction('mes.equipment.read')
  getReadiness(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') readinessId: string,
  ) {
    return this.service.getReadiness(principal, readinessId);
  }
}
