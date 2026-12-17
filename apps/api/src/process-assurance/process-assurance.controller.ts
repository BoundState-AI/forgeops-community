// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  StreamableFile,
} from '@nestjs/common';
import {
  ArtifactEligibilityCommandSchema,
  CreateApplicationCaseRequestSchema,
  CreateFeasibilityDispositionRequestSchema,
  CreateProcessAssuranceGapCommandSchema,
  EvaluateApplicationCaseG0RequestSchema,
  ExportFeasibilityArtifactRequestSchema,
  FreezeApplicationCaseRequestSchema,
  GateSnapshotSchema,
  SeatAssignmentCommandSchema,
  UpdateApplicationCaseRequestSchema,
  type ApplicationCase,
  type ApplicationCaseDetail,
  type ArtifactEligibilityCommand,
  type AuthenticatedPrincipal,
  type CreateApplicationCaseRequest,
  type CreateFeasibilityDispositionRequest,
  type CreateProcessAssuranceGapCommand,
  type EvaluateApplicationCaseG0Request,
  type ExportFeasibilityArtifactRequest,
  type FreezeApplicationCaseRequest,
  type GateSnapshot,
  type SeatAssignmentCommand,
  type UpdateApplicationCaseRequest,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { ProcessAssuranceService } from './process-assurance.service';
import type {
  StoredEvaluation,
  StoredIssuedArtifact,
  StoredMaterialIdentity,
  StoredPilot,
} from './process-assurance.store';

@Controller('process-assurance')
export class ProcessAssuranceController {
  constructor(
    @Inject(ProcessAssuranceService)
    private readonly processAssurance: ProcessAssuranceService,
  ) {}

  @Get('pilots/:pilotId')
  @RequireAction('processAssurance.pilot.read')
  readPilot(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('pilotId') pilotId: string,
  ): Promise<{ pilot: StoredPilot; identities: StoredMaterialIdentity[] }> {
    return this.processAssurance.readPilot(principal, pilotId);
  }

  @Get('projects/:projectId/pilots')
  @RequireAction('processAssurance.pilot.read')
  listPilots(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('projectId') projectId: string,
  ): Promise<{ pilots: StoredPilot[]; identities: StoredMaterialIdentity[] }> {
    return this.processAssurance.listPilots(principal, projectId);
  }

  @Get('pilots/:pilotId/cases')
  @RequireAction('processAssurance.case.read')
  async listCases(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('pilotId') pilotId: string,
  ): Promise<ApplicationCase[]> {
    const { pilot } = await this.processAssurance.readPilot(principal, pilotId);
    return this.processAssurance.listCases(principal, pilot.projectId, pilotId);
  }

  @Get('cases/:id')
  @RequireAction('processAssurance.case.read')
  readCase(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') caseId: string,
  ): Promise<ApplicationCaseDetail> {
    return this.processAssurance.readCase(principal, caseId);
  }

  @Post('cases')
  @RequireAction('processAssurance.case.manage')
  createCase(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ApplicationCase> {
    const request = parseRequest<CreateApplicationCaseRequest>(
      CreateApplicationCaseRequestSchema,
      body,
    );
    return this.processAssurance.createCase(principal, request, idempotencyKey ?? '');
  }

  @Patch('cases/:id')
  @RequireAction('processAssurance.case.manage')
  updateCase(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') caseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ApplicationCase> {
    const request = parseRequest<UpdateApplicationCaseRequest>(
      UpdateApplicationCaseRequestSchema,
      body,
    );
    return this.processAssurance.updateCase(principal, caseId, request, idempotencyKey ?? '');
  }

  @Post('cases/:id/freeze')
  @RequireAction('processAssurance.case.freeze')
  freezeCase(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') caseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ApplicationCase> {
    const request = parseRequest<FreezeApplicationCaseRequest>(
      FreezeApplicationCaseRequestSchema,
      body,
    );
    return this.processAssurance.freezeCase(principal, caseId, request, idempotencyKey ?? '');
  }

  @Post('cases/:id/g0')
  @RequireAction('processAssurance.gate.evaluate')
  evaluateCaseG0(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') caseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ApplicationCaseDetail> {
    const request = parseRequest<EvaluateApplicationCaseG0Request>(
      EvaluateApplicationCaseG0RequestSchema,
      body,
    );
    return this.processAssurance.evaluateCaseG0(principal, caseId, request, idempotencyKey ?? '');
  }

  @Post('cases/:id/dispositions')
  @RequireAction('processAssurance.disposition.create')
  createDisposition(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') caseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ApplicationCaseDetail> {
    const request = parseRequest<CreateFeasibilityDispositionRequest>(
      CreateFeasibilityDispositionRequestSchema,
      body,
    );
    return this.processAssurance.createDisposition(
      principal,
      caseId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Post('cases/:id/gaps')
  @RequireAction('processAssurance.gap.command')
  createHumanGap(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') caseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<ApplicationCaseDetail> {
    const request = parseRequest<CreateProcessAssuranceGapCommand>(
      CreateProcessAssuranceGapCommandSchema,
      body,
    );
    return this.processAssurance.createHumanGap(principal, caseId, request, idempotencyKey ?? '');
  }

  @Post('cases/:id/export')
  @RequireAction('processAssurance.artifact.export')
  exportFeasibility(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('id') caseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
  ): Promise<StoredIssuedArtifact> {
    const request = parseRequest<ExportFeasibilityArtifactRequest>(
      ExportFeasibilityArtifactRequestSchema,
      body,
    );
    return this.processAssurance.exportFeasibility(
      principal,
      caseId,
      request,
      idempotencyKey ?? '',
    );
  }

  @Get('artifacts/:artifactId')
  @RequireAction('processAssurance.artifact.export')
  async readArtifact(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('artifactId') artifactId: string,
  ): Promise<StreamableFile> {
    const artifact = await this.processAssurance.readArtifact(principal, artifactId);
    return new StreamableFile(Buffer.from(artifact.content), {
      type: 'application/json; charset=utf-8',
      disposition: `attachment; filename="feasibility-${artifact.id}.json"`,
    });
  }

  @Post('applicability-matrices/:matrixId/reviews')
  @RequireAction('processAssurance.matrix.review')
  reviewMatrix(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('matrixId') matrixId: string,
  ): Promise<void> {
    return this.processAssurance.reviewMatrix(principal, matrixId);
  }

  @Post('applicability-matrices/:matrixId/publish')
  @RequireAction('processAssurance.matrix.publish')
  publishMatrix(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('matrixId') matrixId: string,
  ): Promise<void> {
    return this.processAssurance.publishMatrix(principal, matrixId);
  }

  @Post('pilots/:pilotId/seats')
  @RequireAction('processAssurance.seats.assign')
  assignSeat(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('pilotId') pilotId: string,
    @Body() body: unknown,
  ): Promise<void> {
    const request = parseRequest<SeatAssignmentCommand>(SeatAssignmentCommandSchema, body);
    return this.processAssurance.assignSeat(principal, pilotId, request);
  }

  @Post('pilots/:pilotId/gates/evaluate')
  @RequireAction('processAssurance.gate.evaluate')
  evaluate(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('pilotId') pilotId: string,
    @Body() body: unknown,
  ): Promise<StoredEvaluation> {
    const snapshot = parseRequest<GateSnapshot>(GateSnapshotSchema, body);
    return this.processAssurance.evaluateSnapshot(principal, pilotId, snapshot);
  }

  @Post('pilots/:pilotId/artifacts/eligibility')
  @RequireAction('processAssurance.gate.evaluate')
  eligibility(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('pilotId') pilotId: string,
    @Body() body: unknown,
  ): Promise<{ eligible: true }> {
    const request = parseRequest<ArtifactEligibilityCommand>(
      ArtifactEligibilityCommandSchema,
      body,
    );
    return this.processAssurance
      .assertArtifactEligible(principal, pilotId, request)
      .then(() => ({ eligible: true }));
  }
}
