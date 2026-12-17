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
  CreateCouponRequestSchema,
  CreateDoePlanRequestSchema,
  CreateEquipmentConfigurationRequestSchema,
  CreateProcessConfigurationRequestSchema,
  CreateProcessEnvelopeRequestSchema,
  CreateRunRecordRequestSchema,
  CreateTestResultRequestSchema,
  CreateTransferAssessmentRequestSchema,
  EvaluateProcessG2RequestSchema,
  EvaluateTransferRequestSchema,
  IssueProcessDecisionPacketRequestSchema,
  IssueTransferExportRequestSchema,
  PromoteProcessEnvelopeRequestSchema,
  ReviewTestResultRequestSchema,
  ReviewTransferAssessmentRequestSchema,
  type AuthenticatedPrincipal,
  type Coupon,
  type CreateCouponRequest,
  type CreateDoePlanRequest,
  type CreateEquipmentConfigurationRequest,
  type CreateProcessConfigurationRequest,
  type CreateProcessEnvelopeRequest,
  type CreateRunRecordRequest,
  type CreateTestResultRequest,
  type CreateTransferAssessmentRequest,
  type DoePlan,
  type EquipmentConfiguration,
  type EvaluateProcessG2Request,
  type EvaluateTransferRequest,
  type IssueProcessDecisionPacketRequest,
  type IssueTransferExportRequest,
  type ProcessAssuranceProcessWorkbench,
  type ProcessConfiguration,
  type ProcessEnvelopeDetail,
  type PromoteProcessEnvelopeRequest,
  type RunRecord,
  type ReviewTestResultRequest,
  type ReviewTransferAssessmentRequest,
  type TestResult,
  type TransferAssessmentDetail,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { ProcessEvidenceService } from './process-evidence.service';

@Controller('process-assurance')
export class ProcessEvidenceController {
  constructor(
    @Inject(ProcessEvidenceService)
    private readonly processEvidence: ProcessEvidenceService,
  ) {}

  @Get('projects/:projectId/pilots/:pilotId/process')
  @RequireAction('processAssurance.process.read')
  readWorkbench(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
    @Param('pilotId') pilotId: string,
  ): Promise<ProcessAssuranceProcessWorkbench> {
    return this.processEvidence.readWorkbench(principal, projectId, pilotId);
  }

  @Post('equipment-configurations')
  @RequireAction('processAssurance.process.manage')
  createEquipment(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<EquipmentConfiguration> {
    const request = parseRequest<CreateEquipmentConfigurationRequest>(
      CreateEquipmentConfigurationRequestSchema,
      body,
    );
    return this.processEvidence.createEquipment(principal, request, idempotencyKey ?? '');
  }

  @Post('process-configurations')
  @RequireAction('processAssurance.process.manage')
  createProcessConfiguration(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ProcessConfiguration> {
    const request = parseRequest<CreateProcessConfigurationRequest>(
      CreateProcessConfigurationRequestSchema,
      body,
    );
    return this.processEvidence.createProcessConfiguration(
      principal,
      request,
      idempotencyKey ?? '',
    );
  }

  @Post('runs')
  @RequireAction('processAssurance.process.manage')
  createRun(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<RunRecord> {
    const request = parseRequest<CreateRunRecordRequest>(CreateRunRecordRequestSchema, body);
    return this.processEvidence.createRun(principal, request, idempotencyKey ?? '');
  }

  @Post('coupons')
  @RequireAction('processAssurance.process.manage')
  createCoupon(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<Coupon> {
    const request = parseRequest<CreateCouponRequest>(CreateCouponRequestSchema, body);
    return this.processEvidence.createCoupon(principal, request, idempotencyKey ?? '');
  }

  @Post('test-results')
  @RequireAction('processAssurance.process.manage')
  createTestResult(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<TestResult> {
    const request = parseRequest<CreateTestResultRequest>(CreateTestResultRequestSchema, body);
    return this.processEvidence.createTestResult(principal, request, idempotencyKey ?? '');
  }

  @Post('test-results/:id/review')
  @RequireAction('processAssurance.process.manage')
  reviewTestResult(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') resultId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<TestResult> {
    const request = parseRequest<ReviewTestResultRequest>(ReviewTestResultRequestSchema, body);
    return this.processEvidence.reviewTestResult(
      principal,
      resultId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Post('doe-plans')
  @RequireAction('processAssurance.process.manage')
  createDoePlan(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<DoePlan> {
    const request = parseRequest<CreateDoePlanRequest>(CreateDoePlanRequestSchema, body);
    return this.processEvidence.createDoePlan(principal, request, idempotencyKey ?? '');
  }

  @Post('transfers')
  @RequireAction('processAssurance.transfer.manage')
  createTransfer(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<TransferAssessmentDetail> {
    const request = parseRequest<CreateTransferAssessmentRequest>(
      CreateTransferAssessmentRequestSchema,
      body,
    );
    return this.processEvidence.createTransfer(principal, request, idempotencyKey ?? '');
  }

  @Get('transfers/:id')
  @RequireAction('processAssurance.transfer.read')
  readTransfer(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') assessmentId: string,
  ): Promise<TransferAssessmentDetail> {
    return this.processEvidence.readTransfer(principal, assessmentId);
  }

  @Post('transfers/:id/evaluate')
  @RequireAction('processAssurance.gate.evaluate')
  evaluateTransfer(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') assessmentId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<TransferAssessmentDetail> {
    const request = parseRequest<EvaluateTransferRequest>(EvaluateTransferRequestSchema, body);
    return this.processEvidence.evaluateTransfer(
      principal,
      assessmentId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Post('transfers/:id/review')
  @RequireAction('processAssurance.transfer.manage')
  reviewTransfer(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') assessmentId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<TransferAssessmentDetail> {
    const request = parseRequest<ReviewTransferAssessmentRequest>(
      ReviewTransferAssessmentRequestSchema,
      body,
    );
    return this.processEvidence.reviewTransfer(
      principal,
      assessmentId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Post('transfers/:id/export')
  @RequireAction('processAssurance.artifact.export')
  issueTransferExport(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') assessmentId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<TransferAssessmentDetail> {
    const request = parseRequest<IssueTransferExportRequest>(
      IssueTransferExportRequestSchema,
      body,
    );
    return this.processEvidence.issueTransferExport(
      principal,
      assessmentId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Get('transfers/:id/export')
  @RequireAction('processAssurance.artifact.export')
  async downloadTransferExport(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') assessmentId: string,
  ): Promise<StreamableFile> {
    const detail = await this.processEvidence.readTransfer(principal, assessmentId);
    if (!detail.artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The transfer assessment has no issued artifact.');
    }
    const artifact = await this.processEvidence.readArtifact(principal, detail.artifact.id);
    return new StreamableFile(Buffer.from(artifact.content), {
      type: 'application/json; charset=utf-8',
      disposition: `attachment; filename="transfer-assessment-${artifact.id}.json"`,
    });
  }

  @Post('envelopes')
  @RequireAction('processAssurance.process.manage')
  createEnvelope(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ProcessEnvelopeDetail> {
    const request = parseRequest<CreateProcessEnvelopeRequest>(
      CreateProcessEnvelopeRequestSchema,
      body,
    );
    return this.processEvidence.createEnvelope(principal, request, idempotencyKey ?? '');
  }

  @Get('envelopes/:id')
  @RequireAction('processAssurance.process.read')
  readEnvelope(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') envelopeId: string,
  ): Promise<ProcessEnvelopeDetail> {
    return this.processEvidence.readEnvelope(principal, envelopeId);
  }

  @Post('envelopes/:id/g2')
  @RequireAction('processAssurance.gate.evaluate')
  evaluateG2(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') envelopeId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ProcessEnvelopeDetail> {
    const request = parseRequest<EvaluateProcessG2Request>(EvaluateProcessG2RequestSchema, {
      ...(typeof body === 'object' && body !== null ? body : {}),
      envelopeId,
    });
    return this.processEvidence.evaluateG2(principal, request, idempotencyKey ?? '');
  }

  @Post('envelopes/:id/promote')
  @RequireAction('processAssurance.envelope.promote')
  promoteEnvelope(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') envelopeId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ProcessEnvelopeDetail> {
    const request = parseRequest<PromoteProcessEnvelopeRequest>(
      PromoteProcessEnvelopeRequestSchema,
      body,
    );
    return this.processEvidence.promoteEnvelope(
      principal,
      envelopeId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Post('envelopes/:id/export')
  @RequireAction('processAssurance.artifact.export')
  issueDecisionPacket(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') envelopeId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ProcessEnvelopeDetail> {
    const request = parseRequest<IssueProcessDecisionPacketRequest>(
      IssueProcessDecisionPacketRequestSchema,
      body,
    );
    return this.processEvidence.issueDecisionPacket(
      principal,
      envelopeId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Get('envelopes/:id/export')
  @RequireAction('processAssurance.artifact.export')
  async downloadDecisionPacket(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') envelopeId: string,
  ): Promise<StreamableFile> {
    const detail = await this.processEvidence.readEnvelope(principal, envelopeId);
    if (!detail.artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The process envelope has no issued decision packet.');
    }
    const artifact = await this.processEvidence.readArtifact(principal, detail.artifact.id);
    return new StreamableFile(Buffer.from(artifact.content), {
      type: 'application/json; charset=utf-8',
      disposition: `attachment; filename="process-decision-packet-${artifact.id}.json"`,
    });
  }
}
