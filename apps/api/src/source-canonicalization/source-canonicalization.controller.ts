// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Headers, Inject, Param, Post, Query } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import type {
  AuthenticatedPrincipal,
  SourceCanonicalizationCollection,
  SourceCanonicalizationResult,
} from '@forgeops/shared';

import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { SourceCanonicalizationService } from './source-canonicalization.service';

const CREATE_ACTION = 'tailoring.canonical_source.freeze' satisfies PolicyAction;
const READ_ACTION = 'tailoring.source_intake.read' satisfies PolicyAction;

@Controller('projects/:projectId/source-intakes/canonicalizations')
export class SourceCanonicalizationController {
  constructor(
    @Inject(SourceCanonicalizationService)
    private readonly canonicalizations: SourceCanonicalizationService,
  ) {}

  @Post()
  @RequireAction(CREATE_ACTION)
  create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<SourceCanonicalizationResult> {
    return this.canonicalizations.create(principal, projectId, body, idempotencyKey ?? '');
  }

  @Get()
  @RequireAction(READ_ACTION)
  list(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Query() query: unknown = {},
  ): Promise<SourceCanonicalizationCollection> {
    return this.canonicalizations.list(principal, projectId, query);
  }

  @Post(':sourceIntakeId/release')
  @RequireAction(CREATE_ACTION)
  release(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('sourceIntakeId') sourceIntakeId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
  ): Promise<SourceCanonicalizationResult> {
    return this.canonicalizations.release(principal, projectId, sourceIntakeId, body, key ?? '');
  }
}
