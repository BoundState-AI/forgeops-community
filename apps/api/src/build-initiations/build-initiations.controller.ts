// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import type {
  AuthenticatedPrincipal,
  BuildCompletenessReport,
  BuildInitiationDraft,
  BuildInitiationList,
  BuildInitiationReleaseReceipt,
} from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { BuildInitiationsService } from './build-initiations.service';

type BuildInitiationOperations = Pick<
  BuildInitiationsService,
  'list' | 'get' | 'getReleaseReceipt' | 'create' | 'updateStep' | 'validate' | 'release'
>;

const READ_ACTION = 'build.initiation.read' as PolicyAction;
const CREATE_ACTION = 'build.initiation.create' as PolicyAction;
const UPDATE_ACTION = 'build.initiation.update' as PolicyAction;
const VALIDATE_ACTION = 'build.initiation.validate' as PolicyAction;
const RELEASE_ACTION = 'build.initiation.release' as PolicyAction;

@Controller('build-initiations')
export class BuildInitiationsController {
  constructor(
    @Inject(BuildInitiationsService)
    private readonly buildInitiations: BuildInitiationOperations,
  ) {}

  @Get()
  @RequireAction(READ_ACTION)
  list(@CurrentPrincipal() principal: AuthenticatedPrincipal): Promise<BuildInitiationList> {
    return this.buildInitiations.list(principal);
  }

  @Get(':buildInitiationId')
  @RequireAction(READ_ACTION)
  get(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('buildInitiationId') buildInitiationId: string,
  ): Promise<BuildInitiationDraft> {
    return this.buildInitiations.get(principal, buildInitiationId);
  }

  @Get(':buildInitiationId/release-receipt')
  @RequireAction(READ_ACTION)
  getReleaseReceipt(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('buildInitiationId') buildInitiationId: string,
  ): Promise<BuildInitiationReleaseReceipt> {
    return this.buildInitiations.getReleaseReceipt(principal, buildInitiationId);
  }

  @Post()
  @RequireAction(CREATE_ACTION)
  create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<BuildInitiationDraft> {
    return this.buildInitiations.create(principal, body, idempotencyKey ?? '');
  }

  @Put(':buildInitiationId/steps/:step')
  @RequireAction(UPDATE_ACTION)
  updateStep(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('buildInitiationId') buildInitiationId: string,
    @Param('step') step: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<BuildInitiationDraft> {
    return this.buildInitiations.updateStep(
      principal,
      buildInitiationId,
      step,
      body,
      idempotencyKey ?? '',
    );
  }

  @Post(':buildInitiationId/validate')
  @HttpCode(HttpStatus.OK)
  @RequireAction(VALIDATE_ACTION)
  validate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('buildInitiationId') buildInitiationId: string,
    @Body() body: unknown,
  ): Promise<BuildCompletenessReport> {
    return this.buildInitiations.validate(principal, buildInitiationId, body);
  }

  @Post(':buildInitiationId/release')
  @HttpCode(HttpStatus.OK)
  @RequireAction(RELEASE_ACTION)
  release(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('buildInitiationId') buildInitiationId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<BuildInitiationReleaseReceipt> {
    return this.buildInitiations.release(principal, buildInitiationId, body, idempotencyKey ?? '');
  }
}
