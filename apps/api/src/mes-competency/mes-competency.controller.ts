// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Headers, Inject, Param, Post, Query } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { MesCompetencyService } from './mes-competency.service';

@Controller('mes')
export class MesCompetencyController {
  constructor(@Inject(MesCompetencyService) private readonly service: MesCompetencyService) {}

  @Get('competency/skills')
  @RequireAction('mes.competency.read')
  listSkills(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return this.service.listSkills(principal);
  }

  @Post('competency/skills')
  @RequireAction('mes.competency.manage')
  createSkill(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createSkill(principal, body, idempotencyKey ?? '');
  }

  @Get('competency/certifications')
  @RequireAction('mes.competency.read')
  listCertifications(@CurrentPrincipal() principal: AuthenticatedPrincipal) {
    return this.service.listCertifications(principal);
  }

  @Post('competency/certifications')
  @RequireAction('mes.competency.manage')
  createCertification(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createCertification(principal, body, idempotencyKey ?? '');
  }

  @Post('competency/scopes')
  @RequireAction('mes.competency.manage')
  createScope(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createScope(principal, body, idempotencyKey ?? '');
  }

  @Post('competency/scopes/:scopeId/revisions')
  @RequireAction('mes.competency.manage')
  createScopeRevision(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('scopeId') scopeId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createScopeRevision(principal, scopeId, body, idempotencyKey ?? '');
  }

  @Post('competency/qualifications')
  @RequireAction('mes.competency.attain')
  attainQualification(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.attainQualification(principal, body, idempotencyKey ?? '');
  }

  @Post('competency/qualifications/:id/lifecycle')
  @RequireAction('mes.competency.lifecycle')
  applyLifecycle(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') qualificationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.applyLifecycle(principal, qualificationId, body, idempotencyKey ?? '');
  }

  @Post('competency/qualifications/:id/evidence')
  @RequireAction('mes.competency.attain')
  bindEvidence(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') qualificationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.bindEvidence(principal, qualificationId, body, idempotencyKey ?? '');
  }

  @Post('competency/delegations')
  @RequireAction('mes.competency.delegate')
  createDelegation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.createDelegation(principal, body, idempotencyKey ?? '');
  }

  @Post('competency/delegations/:id/revoke')
  @RequireAction('mes.competency.delegate')
  revokeDelegation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') delegationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.revokeDelegation(principal, delegationId, body, idempotencyKey ?? '');
  }

  @Post('competency/operations/:revisionOperationId/requirements')
  @RequireAction('mes.competency.assign')
  pinOperationRequirement(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('revisionOperationId') revisionOperationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.pinOperationRequirement(
      principal,
      revisionOperationId,
      body,
      idempotencyKey ?? '',
    );
  }

  @Post('competency/assignments/eligibility')
  @RequireAction('mes.competency.assign')
  recordEligibility(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.recordEligibility(principal, body, idempotencyKey ?? '');
  }

  @Post('competency/authorize')
  @RequireAction('mes.competency.authorize')
  authorize(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.authorize(principal, body, idempotencyKey ?? '');
  }

  @Get('competency/matrix')
  @RequireAction('mes.competency.read')
  getMatrix(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Query('projectId') projectId: string,
    @Query('asOf') asOf?: string,
  ) {
    return this.service.getMatrix(principal, projectId, asOf);
  }

  @Get('competency/people/:personId')
  @RequireAction('mes.competency.read')
  getPerson(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('personId') personId: string,
  ) {
    return this.service.getPerson(principal, personId);
  }
}
