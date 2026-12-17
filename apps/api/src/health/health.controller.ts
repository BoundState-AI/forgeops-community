// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Controller, Get, HttpStatus, Inject, Res } from '@nestjs/common';
import type { DeploymentRevisionResponse, HealthResponse } from '@forgeops/shared';
import type { Response } from 'express';

import { PublicRoute } from '../common/http/public-route.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(HealthService)
    private readonly healthService: HealthService,
  ) {}

  @PublicRoute()
  @Get('live')
  liveness(): HealthResponse {
    return this.healthService.liveness();
  }

  @PublicRoute()
  @Get('ready')
  async readiness(@Res({ passthrough: true }) response: Response): Promise<HealthResponse> {
    const result = await this.healthService.readiness();

    if (result.status !== 'ok') {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return result;
  }

  @RequireAction('identity.principal.read')
  @Get('deployment')
  deploymentRevision(): DeploymentRevisionResponse {
    return this.healthService.deploymentRevision();
  }
}
