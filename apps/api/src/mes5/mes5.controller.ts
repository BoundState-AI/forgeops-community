// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES5 controller
 * Purpose: Exposes the authenticated, tenant-scoped genealogy, acceptance,
 * and issued as-built routes.
 */

import { Body, Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { Mes5Service } from './mes5.service';

@Controller('mes')
export class Mes5Controller {
  constructor(@Inject(Mes5Service) private readonly service: Mes5Service) {}

  @Get('instances/:instanceId/genealogy')
  @RequireAction('mes.genealogy.read')
  listGenealogy(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
  ) {
    return this.service.listGenealogy(principal, instanceId);
  }

  @Post('projects/:projectId/genealogy/identities')
  @RequireAction('mes.genealogy.write')
  registerIdentity(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.registerIdentity(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('projects/:projectId/genealogy/edges')
  @RequireAction('mes.genealogy.write')
  appendGenealogy(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.appendGenealogy(principal, projectId, body, idempotencyKey ?? '');
  }

  @Post('instances/:instanceId/acceptance/evaluate')
  @RequireAction('mes.acceptance.evaluate')
  evaluateAcceptance(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.evaluateAcceptance(principal, instanceId, body, idempotencyKey ?? '');
  }

  @Post('instances/:instanceId/as-built/export')
  @RequireAction('mes.as-built.export')
  exportAsBuilt(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.service.exportAsBuilt(principal, instanceId, body, idempotencyKey ?? '');
  }

  @Get('instances/:instanceId/as-built')
  @RequireAction('mes.as-built.read')
  getLatestAsBuilt(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('instanceId') instanceId: string,
  ) {
    return this.service.getLatestAsBuilt(principal, instanceId);
  }

  @Get('as-built/artifacts/:artifactId')
  @RequireAction('mes.as-built.read')
  getAsBuilt(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('artifactId') artifactId: string,
  ) {
    return this.service.getAsBuilt(principal, artifactId);
  }
}
