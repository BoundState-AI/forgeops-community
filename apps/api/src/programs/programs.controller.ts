// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';
import type {
  AuthenticatedPrincipal,
  Program,
  ProgramPortfolio,
  ProgramSetupPortfolio,
  ProjectMembership,
  ProjectSetup,
} from '@forgeops/shared';
import type { PolicyAction } from '@forgeops/policy';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { ProgramsService } from './programs.service';

type ProgramsOperations = Pick<
  ProgramsService,
  'createProgram' | 'createProject' | 'createProjectMembership' | 'portfolio' | 'setupPortfolio'
>;

const PROGRAM_CREATE_ACTION: PolicyAction = 'programs.program.create';
const PROJECT_CREATE_ACTION: PolicyAction = 'programs.project.create';
const PROJECT_MEMBERSHIP_ASSIGN_ACTION: PolicyAction = 'programs.project_membership.assign';

@Controller('programs')
export class ProgramsController {
  constructor(
    @Inject(ProgramsService)
    private readonly programs: ProgramsOperations,
  ) {}

  @Get()
  @RequireAction('programs.portfolio.read')
  portfolio(@CurrentPrincipal() principal: AuthenticatedPrincipal): Promise<ProgramPortfolio> {
    return this.programs.portfolio(principal);
  }

  @Get('setup')
  @RequireAction('programs.portfolio.read')
  setupPortfolio(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
  ): Promise<ProgramSetupPortfolio> {
    return this.programs.setupPortfolio(principal);
  }

  @Post()
  @RequireAction(PROGRAM_CREATE_ACTION)
  createProgram(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<Program> {
    return this.programs.createProgram(principal, body, idempotencyKey ?? '');
  }

  @Post(':programId/projects')
  @RequireAction(PROJECT_CREATE_ACTION)
  createProject(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('programId') programId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<ProjectSetup> {
    return this.programs.createProject(principal, programId, body, idempotencyKey ?? '');
  }

  @Post('projects/:projectId/memberships')
  @RequireAction(PROJECT_MEMBERSHIP_ASSIGN_ACTION)
  createProjectMembership(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<ProjectMembership> {
    return this.programs.createProjectMembership(principal, projectId, body, idempotencyKey ?? '');
  }
}
