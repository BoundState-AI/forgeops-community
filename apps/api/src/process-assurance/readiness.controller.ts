// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  StreamableFile,
} from '@nestjs/common';
import {
  CreateReadinessPolicyRequestSchema,
  CreateReadinessReviewRequestSchema,
  EvaluateReadinessG3RequestSchema,
  FreezeReadinessPolicyRequestSchema,
  IssueReadinessGoRequestSchema,
  ReviewReadinessRequestSchema,
  type AuthenticatedPrincipal,
  type CreateReadinessPolicyRequest,
  type CreateReadinessReviewRequest,
  type EvaluateReadinessG3Request,
  type FreezeReadinessPolicyRequest,
  type IssueReadinessGoRequest,
  type ReadinessReviewDetail,
  type ReviewReadinessRequest,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { ReadinessService } from './readiness.service';

@Controller('process-assurance')
export class ReadinessController {
  constructor(@Inject(ReadinessService) private readonly readiness: ReadinessService) {}

  @Get('projects/:projectId/pilots/:pilotId/readiness-policies')
  @RequireAction('processAssurance.readiness.read')
  listPolicies(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('pilotId') pilotId: string,
  ) {
    return this.readiness.listPolicies(principal, projectId, pilotId);
  }

  @Get('projects/:projectId/pilots/:pilotId/readiness-reviews')
  @RequireAction('processAssurance.readiness.read')
  listReviews(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('pilotId') pilotId: string,
  ) {
    return this.readiness.listReviews(principal, projectId, pilotId);
  }

  @Post('readiness-policies')
  @RequireAction('processAssurance.readiness.manage')
  createPolicy(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.readiness.createPolicy(
      principal,
      parseRequest<CreateReadinessPolicyRequest>(CreateReadinessPolicyRequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Post('readiness-policies/:id/freeze')
  @RequireAction('processAssurance.readiness.manage')
  freezePolicy(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') policyId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    return this.readiness.freezePolicy(
      principal,
      policyId,
      parseRequest<FreezeReadinessPolicyRequest>(FreezeReadinessPolicyRequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Post('readiness-reviews')
  @RequireAction('processAssurance.readiness.manage')
  createReview(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ReadinessReviewDetail> {
    return this.readiness.createReview(
      principal,
      parseRequest<CreateReadinessReviewRequest>(CreateReadinessReviewRequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Get('readiness-reviews/:id')
  @RequireAction('processAssurance.readiness.read')
  readReview(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') reviewId: string,
  ): Promise<ReadinessReviewDetail> {
    return this.readiness.readReview(principal, reviewId);
  }

  @Post('readiness-reviews/:id/review')
  @RequireAction('processAssurance.readiness.review')
  review(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') reviewId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ReadinessReviewDetail> {
    return this.readiness.review(
      principal,
      reviewId,
      parseRequest<ReviewReadinessRequest>(ReviewReadinessRequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Post('readiness-reviews/:id/g3')
  @RequireAction('processAssurance.gate.evaluate')
  evaluate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') reviewId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ReadinessReviewDetail> {
    return this.readiness.evaluate(
      principal,
      reviewId,
      parseRequest<EvaluateReadinessG3Request>(EvaluateReadinessG3RequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Post('readiness-reviews/:id/issue')
  @RequireAction('processAssurance.readiness.issue')
  issue(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') reviewId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ReadinessReviewDetail> {
    return this.readiness.issue(
      principal,
      reviewId,
      parseRequest<IssueReadinessGoRequest>(IssueReadinessGoRequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Get('readiness-reviews/:id/export')
  @RequireAction('processAssurance.readiness.read')
  async export(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') reviewId: string,
  ): Promise<StreamableFile> {
    return new StreamableFile(Buffer.from(await this.readiness.readArtifact(principal, reviewId)), {
      type: 'application/json; charset=utf-8',
      disposition: `attachment; filename="readiness-go-${reviewId}.json"`,
    });
  }
}
