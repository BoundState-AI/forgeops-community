// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Inject, Post } from '@nestjs/common';
import {
  OperationalAnalysisRequestSchema,
  type AuthenticatedPrincipal,
  type OperationalAnalysisResult,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import {
  OPERATIONAL_ANALYSIS_SERVICE,
  type OperationalAnalysisService,
} from './operational-analysis.service';

@Controller('analysis')
export class OperationalAnalysisController {
  constructor(
    @Inject(OPERATIONAL_ANALYSIS_SERVICE)
    private readonly service: Pick<OperationalAnalysisService, 'analyze'>,
  ) {}

  @Post('operational')
  @RequireAction('work.dashboard.manager.read')
  analyze(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<OperationalAnalysisResult> {
    return this.service.analyze(
      principal,
      parseRequest(OperationalAnalysisRequestSchema, body ?? {}),
    );
  }
}
