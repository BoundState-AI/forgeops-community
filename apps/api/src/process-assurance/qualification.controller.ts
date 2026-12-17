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
  ApproveQualificationDeviationRequestSchema,
  CreateQualificationPackageRequestSchema,
  EvaluateQualificationG4RequestSchema,
  IssueQualificationClaimRequestSchema,
  ReviewQualificationPackageRequestSchema,
  type ApproveQualificationDeviationRequest,
  type AuthenticatedPrincipal,
  type CreateQualificationPackageRequest,
  type EvaluateQualificationG4Request,
  type IssueQualificationClaimRequest,
  type QualificationPackageDetail,
  type ReviewQualificationPackageRequest,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { QualificationService } from './qualification.service';

@Controller('process-assurance')
export class QualificationController {
  constructor(@Inject(QualificationService) private readonly qualification: QualificationService) {}

  @Get('projects/:projectId/pilots/:pilotId/qualification-packages')
  @RequireAction('processAssurance.qualification.read')
  listPackages(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('pilotId') pilotId: string,
  ) {
    return this.qualification.listPackages(principal, projectId, pilotId);
  }

  @Post('qualification-packages')
  @RequireAction('processAssurance.qualification.manage')
  createPackage(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<QualificationPackageDetail> {
    return this.qualification.createPackage(
      principal,
      parseRequest<CreateQualificationPackageRequest>(
        CreateQualificationPackageRequestSchema,
        body,
      ),
      idempotencyKey ?? '',
    );
  }

  @Get('qualification-packages/:id')
  @RequireAction('processAssurance.qualification.read')
  readPackage(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') packageId: string,
  ): Promise<QualificationPackageDetail> {
    return this.qualification.readPackage(principal, packageId);
  }

  @Post('qualification-packages/:id/review')
  @RequireAction('processAssurance.qualification.review')
  review(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') packageId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<QualificationPackageDetail> {
    return this.qualification.review(
      principal,
      packageId,
      parseRequest<ReviewQualificationPackageRequest>(
        ReviewQualificationPackageRequestSchema,
        body,
      ),
      idempotencyKey ?? '',
    );
  }

  @Post('qualification-packages/:id/deviations/:deviationId/review')
  @RequireAction('processAssurance.qualification.review')
  reviewDeviation(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') packageId: string,
    @Param('deviationId') deviationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<QualificationPackageDetail> {
    return this.qualification.reviewDeviation(
      principal,
      packageId,
      deviationId,
      parseRequest<ApproveQualificationDeviationRequest>(
        ApproveQualificationDeviationRequestSchema,
        body,
      ),
      idempotencyKey ?? '',
    );
  }

  @Post('qualification-packages/:id/g4')
  @RequireAction('processAssurance.gate.evaluate')
  evaluate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') packageId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<QualificationPackageDetail> {
    return this.qualification.evaluate(
      principal,
      packageId,
      parseRequest<EvaluateQualificationG4Request>(EvaluateQualificationG4RequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Post('qualification-packages/:id/issue')
  @RequireAction('processAssurance.qualification.issue')
  issue(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') packageId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<QualificationPackageDetail> {
    return this.qualification.issue(
      principal,
      packageId,
      parseRequest<IssueQualificationClaimRequest>(IssueQualificationClaimRequestSchema, body),
      idempotencyKey ?? '',
    );
  }

  @Get('qualification-packages/:id/export')
  @RequireAction('processAssurance.qualification.read')
  async export(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') packageId: string,
  ): Promise<StreamableFile> {
    return new StreamableFile(
      Buffer.from(await this.qualification.readArtifact(principal, packageId)),
      {
        type: 'application/json; charset=utf-8',
        disposition: `attachment; filename="qualification-claim-${packageId}.json"`,
      },
    );
  }
}
