// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  evaluateApplicationCaseTransition,
  evaluateArtifactEligibility,
  evaluateFeasibilityDisposition,
  evaluateGapOrigin,
  evaluateGate,
  evaluateMatrixRelease,
  evaluateMatrixReview,
  evaluateSeatAssignment,
} from '@forgeops/policy';
import {
  ApplicationCaseDetailSchema,
  ApplicationCaseFrozenSnapshotSchema,
  ArtifactEligibilityCommandSchema,
  CreateApplicationCaseRequestSchema,
  CreateFeasibilityDispositionRequestSchema,
  CreateProcessAssuranceGapCommandSchema,
  EvaluateApplicationCaseG0RequestSchema,
  ExportFeasibilityArtifactRequestSchema,
  FEASIBILITY_GENERATOR_VERSION,
  FreezeApplicationCaseRequestSchema,
  G0GateSnapshotSchema,
  GateSnapshotSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssuranceIdempotencyKeySchema,
  SeatAssignmentCommandSchema,
  UpdateApplicationCaseRequestSchema,
  hashCanonicalJson,
  isIntakeComplete,
  ownerSeatForGapCode,
  type ApplicationCase,
  type ApplicationCaseDetail,
  type ApplicationCaseIntake,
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
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DirectoryService } from '../directory/directory.service';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import {
  PROCESS_ASSURANCE_STORE,
  type ProcessAssuranceStore,
  type StoredApplicationCase,
  type StoredEvaluation,
  type StoredIssuedArtifact,
  type StoredMaterialIdentity,
  type StoredPilot,
} from './process-assurance.store';

const MATRIX_TARGET = 'ProcessAssuranceApplicabilityMatrix';
const DISPOSITION_ROLE_CONTEXTS = new Set([
  'ENGINEER',
  'QUALITY_ENGINEER',
  'MANUFACTURING_ENGINEER',
]);

@Injectable()
export class ProcessAssuranceService {
  constructor(
    @Inject(PROCESS_ASSURANCE_STORE)
    private readonly store: ProcessAssuranceStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
    @Inject(DirectoryService)
    private readonly directory: DirectoryService,
    @Inject(ProgramsService)
    private readonly programs: ProgramsService,
  ) {}

  async readPilot(
    principal: AuthenticatedPrincipal,
    pilotId: string,
  ): Promise<{ pilot: StoredPilot; identities: StoredMaterialIdentity[] }> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.pilot.read',
      resource: { organizationId: principal.organizationId },
    });

    const pilot = await this.store.findPilot(principal.organizationId, pilotId);

    if (!pilot) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.', {
        pilotId,
      });
    }

    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    return { pilot, identities };
  }

  async listPilots(
    principal: AuthenticatedPrincipal,
    projectId: string,
  ): Promise<{ pilots: StoredPilot[]; identities: StoredMaterialIdentity[] }> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.pilot.read',
      resource: { organizationId: principal.organizationId },
    });
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    const [pilots, identities] = await Promise.all([
      this.store.listPilots(principal.organizationId, projectId),
      this.store.listMaterialIdentities(principal.organizationId),
    ]);
    return { pilots, identities };
  }

  async listCases(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<ApplicationCase[]> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.case.read',
      resource: { organizationId: principal.organizationId },
    });
    const pilot = await this.requirePilot(principal, projectId, pilotId);
    const cases = await this.store.listCases(principal.organizationId, pilot.projectId, pilot.id);
    return cases.map((row) => this.toCaseDto(row));
  }

  async readCase(
    principal: AuthenticatedPrincipal,
    caseId: string,
  ): Promise<ApplicationCaseDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.case.read',
      resource: { organizationId: principal.organizationId },
    });
    return this.buildCaseDetail(principal, caseId);
  }

  async createCase(
    principal: AuthenticatedPrincipal,
    request: CreateApplicationCaseRequest,
    idempotencyKey: string,
  ): Promise<ApplicationCase> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.case.manage',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = CreateApplicationCaseRequestSchema.parse(request);
    this.requireIdempotencyKey(idempotencyKey);
    await this.requirePilot(principal, parsed.projectId, parsed.pilotId);
    await this.requireReleasedBaseline(
      principal.organizationId,
      parsed.requirementsBaselineRevisionId,
    );

    const created = await this.store.createCase({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: parsed.projectId,
      pilotId: parsed.pilotId,
      displayKey: parsed.displayKey,
      function: parsed.function,
      criticality: parsed.criticality,
      substrate: parsed.substrate,
      substrateCondition: parsed.substrateCondition,
      geometryAccess: parsed.geometryAccess,
      environment: parsed.environment,
      requiredProperties: parsed.requiredProperties,
      finishingInspection: parsed.finishingInspection,
      assumptions: parsed.assumptions,
      analogues: parsed.analogues,
      requirementsBaselineRevisionId: parsed.requirementsBaselineRevisionId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ actorPersonId: principal.personId, ...parsed }),
    });

    return this.toCaseDto(created);
  }

  async updateCase(
    principal: AuthenticatedPrincipal,
    caseId: string,
    request: UpdateApplicationCaseRequest,
    idempotencyKey: string,
  ): Promise<ApplicationCase> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.case.manage',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = UpdateApplicationCaseRequestSchema.parse(request);
    this.requireIdempotencyKey(idempotencyKey);
    const current = await this.requireCase(principal, caseId);
    await this.requirePilot(principal, current.projectId, current.pilotId);

    if (parsed.requirementsBaselineRevisionId) {
      await this.requireReleasedBaseline(
        principal.organizationId,
        parsed.requirementsBaselineRevisionId,
      );
    }

    const { expectedRevision } = parsed;
    const changes = Object.fromEntries(
      Object.entries(parsed).filter(
        ([key, value]) => key !== 'expectedRevision' && value !== undefined,
      ),
    ) as Parameters<ProcessAssuranceStore['updateCase']>[0]['changes'];
    const updated = await this.store.updateCase({
      organizationId: principal.organizationId,
      caseId,
      expectedRevision,
      changes,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        actorPersonId: principal.personId,
        caseId,
        ...parsed,
      }),
    });

    return this.toCaseDto(updated);
  }

  async freezeCase(
    principal: AuthenticatedPrincipal,
    caseId: string,
    request: FreezeApplicationCaseRequest,
    idempotencyKey: string,
  ): Promise<ApplicationCase> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.case.freeze',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = FreezeApplicationCaseRequestSchema.parse(request);
    this.requireIdempotencyKey(idempotencyKey);
    const current = await this.requireCase(principal, caseId);
    const pilot = await this.requirePilot(principal, current.projectId, current.pilotId);

    const transition = evaluateApplicationCaseTransition({ from: current.state, to: 'FROZEN' });
    if (transition.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_ALLOWED',
        'The application case cannot be frozen from its current state.',
        { reason: transition.reason, state: current.state },
      );
    }

    await this.requireReleasedBaseline(
      principal.organizationId,
      current.requirementsBaselineRevisionId,
    );

    const identities = await this.store.listMaterialIdentities(principal.organizationId);
    const analogueIdentitySnapshots = current.analogues.map((analogue) => {
      const identity = identities.find(
        (candidate) => candidate.identityKey === analogue.materialIdentityKey,
      );
      return {
        materialIdentityKey: analogue.materialIdentityKey,
        role: analogue.role,
        designation: identity?.designation ?? null,
        governingSpecRevision: identity?.governingSpecRevision ?? null,
      };
    });

    const frozenSnapshot = ApplicationCaseFrozenSnapshotSchema.parse({
      displayKey: current.displayKey,
      function: current.function,
      criticality: current.criticality,
      substrate: current.substrate,
      substrateCondition: current.substrateCondition,
      geometryAccess: current.geometryAccess,
      environment: current.environment,
      requiredProperties: current.requiredProperties,
      finishingInspection: current.finishingInspection,
      assumptions: current.assumptions,
      analogues: current.analogues,
      requirementsBaselineRevisionId: current.requirementsBaselineRevisionId,
      caseId: current.id,
      organizationId: current.organizationId,
      projectId: current.projectId,
      pilotId: current.pilotId,
      revision: current.revision + 1,
      dataClassification: pilot.dataClassification,
      analogueIdentitySnapshots,
    });

    const frozen = await this.store.freezeCase({
      organizationId: principal.organizationId,
      caseId,
      expectedRevision: parsed.expectedRevision,
      frozenSnapshot,
      frozenSnapshotSha256: hashCanonicalJson(frozenSnapshot),
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        actorPersonId: principal.personId,
        caseId,
        ...parsed,
      }),
    });

    return this.toCaseDto(frozen);
  }

  async evaluateCaseG0(
    principal: AuthenticatedPrincipal,
    caseId: string,
    request: EvaluateApplicationCaseG0Request,
    idempotencyKey: string,
  ): Promise<ApplicationCaseDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.gate.evaluate',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = EvaluateApplicationCaseG0RequestSchema.parse(request);
    this.requireIdempotencyKey(idempotencyKey);
    const current = await this.requireCase(principal, caseId);
    const pilot = await this.requirePilot(principal, current.projectId, current.pilotId);

    if (current.state !== 'FROZEN') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_ALLOWED',
        'G0 can only be evaluated against a frozen application case.',
        { caseId, state: current.state },
      );
    }

    if (current.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The application case revision does not match the expected revision.',
        { caseId, expectedRevision: parsed.expectedRevision },
      );
    }

    const snapshot = await this.buildG0Snapshot(principal, current, parsed.requestedDisposition);
    const result = evaluateGate({ snapshot });
    const gapOwnerPersonIds: Parameters<
      ProcessAssuranceStore['persistG0Result']
    >[0]['gapOwnerPersonIds'] = {};
    for (const ownerSeat of new Set(result.gaps.map((gap) => ownerSeatForGapCode(gap.code)))) {
      const seat = await this.store.findSeat(principal.organizationId, current.pilotId, ownerSeat);
      gapOwnerPersonIds[ownerSeat] = seat?.holderPersonId ?? null;
    }

    await this.store.persistG0Result({
      organizationId: principal.organizationId,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      caseRevision: current.revision,
      evaluation: {
        id: uuidv7(),
        matrixId: null,
        matrixVersion: null,
        manifestId: pilot.currentManifestId,
        evaluatorPersonId: principal.personId,
        evaluatorSessionId: principal.sessionId,
        snapshot,
        snapshotSha256: hashCanonicalJson(snapshot),
        result,
      },
      persistGaps: parsed.persistGaps,
      gapOwnerPersonIds,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        actorPersonId: principal.personId,
        caseId,
        ...parsed,
      }),
    });

    return this.buildCaseDetail(principal, caseId);
  }

  async createDisposition(
    principal: AuthenticatedPrincipal,
    caseId: string,
    request: CreateFeasibilityDispositionRequest,
    idempotencyKey: string,
  ): Promise<ApplicationCaseDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.disposition.create',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = CreateFeasibilityDispositionRequestSchema.parse(request);
    this.requireIdempotencyKey(idempotencyKey);
    const current = await this.requireCase(principal, caseId);
    await this.requirePilot(principal, current.projectId, current.pilotId);

    if (current.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The application case revision does not match the expected revision.',
        { caseId, expectedRevision: parsed.expectedRevision },
      );
    }

    const evaluation = await this.store.findEvaluation(
      principal.organizationId,
      current.pilotId,
      parsed.gateEvaluationId,
    );

    if (
      !evaluation ||
      evaluation.pilotId !== current.pilotId ||
      evaluation.caseId !== current.id ||
      evaluation.caseRevision !== current.revision ||
      evaluation.result.gate !== 'G0'
    ) {
      throw new ForgeOpsError('NOT_FOUND', 'The G0 evaluation is unavailable.', {
        gateEvaluationId: parsed.gateEvaluationId,
      });
    }

    if (
      evaluation.snapshot.requestedDisposition !== parsed.outcome ||
      hashCanonicalJson(evaluation.snapshot) !== evaluation.snapshotSha256 ||
      hashCanonicalJson(evaluateGate({ snapshot: evaluation.snapshot })) !==
        hashCanonicalJson(evaluation.result)
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'The G0 evaluation does not match this case, outcome, or deterministic result.',
        { gateEvaluationId: parsed.gateEvaluationId },
      );
    }

    await this.requireCurrentReleasedBaseline(
      principal.organizationId,
      current.requirementsBaselineRevisionId,
    );

    const technicalSeat = await this.store.findSeat(
      principal.organizationId,
      current.pilotId,
      'TECHNICAL',
    );
    const actorHoldsTechnicalSeat = Boolean(
      technicalSeat &&
      (technicalSeat.holderPersonId === principal.personId ||
        technicalSeat.deputyPersonId === principal.personId),
    );
    const citedIssueUnverified = current.assumptions.some(
      (assumption) =>
        assumption.verificationState === 'UNVERIFIED' &&
        assumption.key.toLowerCase().includes('issue'),
    );
    const citedGoverningIssueUnverified =
      evaluation.snapshot.governingSpecRevision === 'ISSUE_UNVERIFIED';

    const eligibility = evaluateFeasibilityDisposition({
      caseState: current.state,
      outcome: parsed.outcome,
      g0Status: evaluation.result.status,
      technicalSeatOccupied: Boolean(technicalSeat),
      actorHoldsTechnicalSeat,
      citedUnverifiedAssumptions: current.assumptions.some(
        (assumption) => assumption.verificationState === 'UNVERIFIED',
      ),
      citedIssueUnverified: citedIssueUnverified || citedGoverningIssueUnverified,
    });

    if (eligibility.effect !== 'ALLOW') {
      if (eligibility.reason === 'seat-vacant') {
        throw new ForgeOpsError(
          'SEAT_VACANT',
          'FEASIBLE requires a current named TECHNICAL seat.',
          { caseId },
        );
      }

      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'The requested feasibility disposition is not authorized.',
        { reason: eligibility.reason, outcome: parsed.outcome },
      );
    }

    const actorRoleContext = principal.roleKeys.find((role) => DISPOSITION_ROLE_CONTEXTS.has(role));
    if (!actorRoleContext) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'A disposition requires an authenticated role context.',
      );
    }

    await this.store.createDisposition({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      caseRevision: current.revision,
      outcome: parsed.outcome,
      analogueLinks: current.analogues,
      claims: parsed.claims,
      limits: parsed.limits,
      invalidationTriggers: [
        'REQUIREMENTS_BASELINE',
        'APPLICATION_CASE_REVISION',
        'TECHNICAL_SEAT',
        'APPROVAL',
      ],
      gateEvaluationId: evaluation.id,
      technicalApprovalEventId: parsed.outcome === 'FEASIBLE' ? uuidv7() : null,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      actorRoleContext,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        actorPersonId: principal.personId,
        caseId,
        ...parsed,
      }),
    });

    return this.buildCaseDetail(principal, caseId);
  }

  async createHumanGap(
    principal: AuthenticatedPrincipal,
    caseId: string,
    request: CreateProcessAssuranceGapCommand,
    idempotencyKey: string,
  ): Promise<ApplicationCaseDetail> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.gap.command',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = CreateProcessAssuranceGapCommandSchema.parse(request);
    this.requireIdempotencyKey(idempotencyKey);
    const current = await this.requireCase(principal, caseId);
    await this.requirePilot(principal, current.projectId, current.pilotId);

    if (current.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The application case revision does not match the expected revision.',
        { caseId, expectedRevision: parsed.expectedRevision },
      );
    }

    if (current.state !== 'FROZEN') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_ALLOWED',
        'A human gap can only be recorded against a frozen application case.',
        { caseId, state: current.state },
      );
    }

    const origin = evaluateGapOrigin({ origin: 'HUMAN_COMMAND' });
    if (origin.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'The requested gap origin is not authorized.',
        { reason: origin.reason },
      );
    }

    const seat = await this.store.findSeat(
      principal.organizationId,
      current.pilotId,
      parsed.ownerSeat,
    );

    await this.store.createHumanGap({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      code: parsed.code,
      message: parsed.message,
      ownerSeat: parsed.ownerSeat,
      domain: parsed.domain,
      ownerPersonId: seat?.holderPersonId ?? null,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        actorPersonId: principal.personId,
        caseId,
        ...parsed,
      }),
    });

    return this.buildCaseDetail(principal, caseId);
  }

  async exportFeasibility(
    principal: AuthenticatedPrincipal,
    caseId: string,
    request: ExportFeasibilityArtifactRequest,
    idempotencyKey: string,
  ): Promise<StoredIssuedArtifact> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.artifact.export',
      resource: { organizationId: principal.organizationId },
    });
    const parsed = ExportFeasibilityArtifactRequestSchema.parse(request);
    this.requireIdempotencyKey(idempotencyKey);
    const current = await this.requireCase(principal, caseId);
    await this.requirePilot(principal, current.projectId, current.pilotId);

    if (current.revision !== parsed.expectedRevision) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The application case revision does not match the expected revision.',
        { caseId, expectedRevision: parsed.expectedRevision },
      );
    }

    const dispositions = await this.store.listDispositions(principal.organizationId, caseId);
    const disposition = dispositions.find((row) => row.id === parsed.dispositionId);

    if (
      !disposition ||
      disposition.validity !== 'VALID' ||
      disposition.caseRevision !== current.revision ||
      current.state !== 'FROZEN'
    ) {
      throw new ForgeOpsError('NOT_FOUND', 'The feasibility disposition is unavailable.', {
        dispositionId: parsed.dispositionId,
      });
    }

    await this.requireCurrentReleasedBaseline(
      principal.organizationId,
      current.requirementsBaselineRevisionId,
    );

    const evaluation = await this.store.findEvaluation(
      principal.organizationId,
      current.pilotId,
      disposition.gateEvaluationId,
    );
    if (
      !evaluation ||
      evaluation.caseId !== current.id ||
      evaluation.caseRevision !== current.revision ||
      evaluation.result.gate !== 'G0' ||
      evaluation.snapshot.requestedDisposition !== disposition.outcome ||
      hashCanonicalJson(evaluation.snapshot) !== evaluation.snapshotSha256 ||
      hashCanonicalJson(evaluateGate({ snapshot: evaluation.snapshot })) !==
        hashCanonicalJson(evaluation.result)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The disposition G0 basis is missing, stale, or inconsistent.',
        { dispositionId: disposition.id },
      );
    }
    const inputSnapshot = {
      case: current,
      disposition,
      evaluation: evaluation
        ? {
            id: evaluation.id,
            snapshotSha256: evaluation.snapshotSha256,
            result: evaluation.result,
          }
        : null,
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
    };
    const inputSnapshotSha256 = hashCanonicalJson(inputSnapshot);
    const contentObject = {
      label: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED',
      generatorVersion: FEASIBILITY_GENERATOR_VERSION,
      aiRole: PROCESS_ASSURANCE_AI_ROLE,
      caseId: current.id,
      caseRevision: current.revision,
      frozenSnapshotSha256: current.frozenSnapshotSha256,
      dispositionId: disposition.id,
      outcome: disposition.outcome,
      validity: disposition.validity,
      requirementsBaselineRevisionId: current.requirementsBaselineRevisionId,
      analogues: disposition.analogueLinks,
      claims: disposition.claims,
      limits: disposition.limits,
      approvalState: disposition.technicalApprovalEventId
        ? 'TECHNICAL_APPROVED'
        : 'PRELIMINARY_NO_TECHNICAL_APPROVAL',
      dataClassification: 'SYNTHETIC',
      failedPredicates: evaluation?.result.gaps ?? [],
      inputSnapshotSha256,
    };
    const content = Buffer.from(`${JSON.stringify(contentObject, null, 2)}\n`, 'utf8');

    return this.store.issueFeasibilityArtifact({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: current.projectId,
      pilotId: current.pilotId,
      caseId: current.id,
      dispositionId: disposition.id,
      kind: 'FEASIBILITY_EXPORT',
      generatorVersion: FEASIBILITY_GENERATOR_VERSION,
      content,
      contentSha256: createHash('sha256').update(content).digest('hex'),
      inputSnapshot,
      inputSnapshotSha256,
      approvalState: contentObject.approvalState,
      dataClassification: 'SYNTHETIC',
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        actorPersonId: principal.personId,
        caseId,
        ...parsed,
      }),
    });
  }

  async readArtifact(
    principal: AuthenticatedPrincipal,
    artifactId: string,
  ): Promise<StoredIssuedArtifact> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.artifact.export',
      resource: { organizationId: principal.organizationId },
    });
    const artifact = await this.store.findArtifact(principal.organizationId, artifactId);

    if (!artifact) {
      throw new ForgeOpsError('NOT_FOUND', 'The issued feasibility artifact is unavailable.', {
        artifactId,
      });
    }

    return artifact;
  }

  async reviewMatrix(principal: AuthenticatedPrincipal, matrixId: string): Promise<void> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.matrix.review',
      resource: { organizationId: principal.organizationId },
    });

    const matrix = await this.store.findMatrix(principal.organizationId, matrixId);

    if (!matrix) {
      throw new ForgeOpsError('NOT_FOUND', 'The applicability matrix is unavailable.', {
        matrixId,
      });
    }

    if (matrix.state !== 'DRAFT' && matrix.state !== 'IN_REVIEW') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'Only a draft or in-review matrix can receive approvals.',
        { matrixId, state: matrix.state },
      );
    }

    const decision = evaluateMatrixReview({
      ownerPersonId: matrix.ownerPersonId,
      reviewerPersonId: principal.personId,
    });

    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'The owner cannot review their own matrix.',
        { reason: decision.reason },
      );
    }

    await this.store.recordApproval({
      id: uuidv7(),
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      targetType: MATRIX_TARGET,
      targetId: matrixId,
      targetRevision: matrix.reviewRevision,
      decision: 'APPROVE',
    });
  }

  async publishMatrix(principal: AuthenticatedPrincipal, matrixId: string): Promise<void> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.matrix.publish',
      resource: { organizationId: principal.organizationId },
    });

    const matrix = await this.store.findMatrix(principal.organizationId, matrixId);

    if (!matrix) {
      throw new ForgeOpsError('NOT_FOUND', 'The applicability matrix is unavailable.', {
        matrixId,
      });
    }

    if (matrix.state !== 'DRAFT' && matrix.state !== 'IN_REVIEW') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'Only a draft or in-review matrix can be published.',
        { matrixId, state: matrix.state },
      );
    }

    const approvals = await this.store.listApprovals(
      principal.organizationId,
      MATRIX_TARGET,
      matrixId,
      matrix.reviewRevision,
    );
    const reviewerPersonIds = approvals
      .filter((approval) => approval.actorSessionId !== null)
      .map((approval) => approval.actorPersonId);
    const release = evaluateMatrixRelease({
      ownerPersonId: matrix.ownerPersonId,
      reviewerPersonIds,
    });

    if (release.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'Matrix publish requires two authenticated reviewer approvals.',
        { reason: release.reason },
      );
    }

    await this.store.publishMatrix({
      organizationId: principal.organizationId,
      pilotId: matrix.pilotId,
      matrixId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      firstReviewerPersonId: reviewerPersonIds[0] ?? principal.personId,
      secondReviewerPersonId: reviewerPersonIds[1] ?? principal.personId,
      publishedAt: new Date(),
    });
  }

  async assignSeat(
    principal: AuthenticatedPrincipal,
    pilotId: string,
    request: SeatAssignmentCommand,
  ): Promise<void> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.seats.assign',
      resource: { organizationId: principal.organizationId },
    });

    const parsed = SeatAssignmentCommandSchema.parse(request);
    const pilot = await this.store.findPilot(principal.organizationId, pilotId);

    if (!pilot) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.', {
        pilotId,
      });
    }

    await this.directory.assertPeopleInOrganization(principal.organizationId, [
      parsed.holderPersonId,
      parsed.deputyPersonId,
    ]);

    const snapshot = await this.directory.snapshot(principal);
    const holder = snapshot.people.find((person) => person.id === parsed.holderPersonId);
    const deputy = snapshot.people.find((person) => person.id === parsed.deputyPersonId);
    const decision = evaluateSeatAssignment({
      actorPersonId: principal.personId,
      seat: parsed.seat,
      holderPersonId: parsed.holderPersonId,
      deputyPersonId: parsed.deputyPersonId,
      holderRoleKeys: holder?.roleKeys ?? [],
      deputyRoleKeys: deputy?.roleKeys ?? [],
    });

    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'ASSIGNMENT_NOT_AUTHORIZED',
        'The requested authority seat cannot be assigned.',
        { reason: decision.reason },
      );
    }

    await this.store.upsertSeat({
      id: uuidv7(),
      organizationId: principal.organizationId,
      pilotId,
      seat: parsed.seat,
      holderPersonId: parsed.holderPersonId,
      deputyPersonId: parsed.deputyPersonId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
    });
  }

  async evaluateSnapshot(
    principal: AuthenticatedPrincipal,
    pilotId: string,
    snapshot: GateSnapshot,
  ): Promise<StoredEvaluation> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.gate.evaluate',
      resource: { organizationId: principal.organizationId },
    });

    const parsed = GateSnapshotSchema.parse(snapshot);
    if (parsed.gate === 'G0') {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'G0 persistence requires the case-bound /cases/:id/g0 endpoint.',
        { pilotId },
      );
    }
    if (parsed.gate === 'G2') {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'G2 persistence requires the envelope-bound /envelopes/:id/g2 endpoint.',
        { pilotId },
      );
    }
    const pilot = await this.store.findPilot(principal.organizationId, pilotId);

    if (!pilot) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.', {
        pilotId,
      });
    }

    const matrix =
      parsed.gate === 'G1'
        ? await this.store.findReleasedMatrix(principal.organizationId, pilotId)
        : null;

    if (parsed.gate === 'G1' && !matrix) {
      throw new ForgeOpsError('GATE_FAILED', 'No released applicability matrix is available.', {
        pilotId,
      });
    }

    const result = evaluateGate({
      snapshot: parsed,
      rules: matrix?.rules ?? [],
    });

    return this.store.createEvaluation({
      id: uuidv7(),
      organizationId: principal.organizationId,
      pilotId,
      matrixId: matrix?.id ?? null,
      matrixVersion: matrix?.version ?? null,
      manifestId: pilot.currentManifestId,
      evaluatorPersonId: principal.personId,
      evaluatorSessionId: principal.sessionId,
      snapshot: parsed,
      snapshotSha256: hashCanonicalJson(parsed),
      result,
    });
  }

  async assertArtifactEligible(
    principal: AuthenticatedPrincipal,
    pilotId: string,
    command: ArtifactEligibilityCommand,
  ): Promise<void> {
    this.policy.authorize({
      principal,
      action: 'processAssurance.gate.evaluate',
      resource: { organizationId: principal.organizationId },
    });

    const parsed = ArtifactEligibilityCommandSchema.parse(command);
    if (
      parsed.artifactKind === 'TRANSFER_EXPORT' ||
      parsed.artifactKind === 'PROCESS_DECISION_PACKET'
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'CS3 artifacts require their object-bound issuance endpoint and complete live authority checks.',
        { artifactKind: parsed.artifactKind, pilotId },
      );
    }
    const evaluation = await this.store.findEvaluation(
      principal.organizationId,
      pilotId,
      parsed.evaluationId,
    );

    if (!evaluation || evaluation.pilotId !== pilotId) {
      throw new ForgeOpsError('NOT_FOUND', 'The gate evaluation is unavailable.', {
        evaluationId: parsed.evaluationId,
        pilotId,
      });
    }

    if (evaluation.validity !== 'VALID') {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The named gate evaluation is not current and valid.',
        { evaluationId: parsed.evaluationId, validity: evaluation.validity ?? null },
      );
    }

    if (
      evaluation.result.gate === 'G1' &&
      (!evaluation.lotId || !evaluation.containerId || !evaluation.sampleId)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The named G1 evaluation is not bound to a lot, container, and representative sample.',
        { evaluationId: parsed.evaluationId },
      );
    }

    if (hashCanonicalJson(evaluation.snapshot) !== evaluation.snapshotSha256) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The stored evaluation snapshot does not match its hash.',
        { evaluationId: parsed.evaluationId },
      );
    }

    const currentMatrix = await this.store.findReleasedMatrix(principal.organizationId, pilotId);
    const currentPilot = await this.store.findPilot(principal.organizationId, pilotId);

    if (
      evaluation.result.gate === 'G1' &&
      (!currentMatrix ||
        currentMatrix.id !== evaluation.matrixId ||
        currentMatrix.version !== evaluation.matrixVersion)
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The evaluation cites a matrix revision that is no longer the released basis.',
        { evaluationId: parsed.evaluationId, pilotId },
      );
    }

    if (currentPilot && evaluation.manifestId !== currentPilot.currentManifestId) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The evaluation cites a fixture manifest that is no longer current.',
        { evaluationId: parsed.evaluationId, pilotId },
      );
    }

    const recomputed = evaluateGate({
      snapshot: evaluation.snapshot,
      rules: currentMatrix?.rules ?? [],
    });
    const g1Evaluation = recomputed.gate === 'G1' ? recomputed : null;
    let g2Evaluation = recomputed.gate === 'G2' ? recomputed : null;
    // The named evaluation was rejected above unless it is VALID. A separately
    // loaded envelope evaluation may still be invalidated and is checked below.
    let g2Stale = false;
    if (!g2Evaluation) {
      const envelopeId =
        evaluation.envelopeId ??
        (await this.findEnvelopeIdForContainer(
          principal.organizationId,
          evaluation.pilotId,
          evaluation.containerId ?? null,
        ));
      if (envelopeId) {
        const latestG2 = await this.store.findLatestG2ForEnvelope(
          principal.organizationId,
          envelopeId,
        );
        g2Evaluation = latestG2?.result.gate === 'G2' ? latestG2.result : null;
        g2Stale = latestG2?.validity === 'INVALIDATED';
      }
    }
    const decision = evaluateArtifactEligibility({
      artifactKind: parsed.artifactKind,
      evaluation: g1Evaluation ?? recomputed,
      g1Evaluation: g1Evaluation ?? undefined,
      g2Evaluation: g2Evaluation ?? undefined,
      g1Stale: false,
      g2Stale,
    });

    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The requested artifact is not eligible for the recomputed gate evaluation.',
        { reason: decision.reason, evaluationId: parsed.evaluationId },
      );
    }
  }

  private requireIdempotencyKey(idempotencyKey: string): void {
    const parsed = ProcessAssuranceIdempotencyKeySchema.safeParse(idempotencyKey);

    if (!parsed.success) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'Mutating process-assurance commands require an Idempotency-Key.',
      );
    }
  }

  private async requirePilot(
    principal: AuthenticatedPrincipal,
    projectId: string,
    pilotId: string,
  ): Promise<StoredPilot> {
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    const pilot = await this.store.findPilot(principal.organizationId, pilotId);

    if (!pilot || pilot.projectId !== projectId) {
      throw new ForgeOpsError('NOT_FOUND', 'The process-assurance pilot is unavailable.', {
        pilotId,
        projectId,
      });
    }

    return pilot;
  }

  private async findEnvelopeIdForContainer(
    organizationId: string,
    pilotId: string,
    containerId: string | null,
  ): Promise<string | null> {
    if (!containerId) {
      return null;
    }
    const envelopes = await this.store.listProcessEnvelopes(organizationId, pilotId);
    for (const envelope of envelopes) {
      if (!envelope.runId) {
        continue;
      }
      const run = await this.store.findRunRecord(organizationId, envelope.runId);
      if (run?.containerId === containerId) {
        return envelope.id;
      }
    }
    return null;
  }

  private async requireCase(
    principal: AuthenticatedPrincipal,
    caseId: string,
  ): Promise<StoredApplicationCase> {
    const row = await this.store.findCase(principal.organizationId, caseId);

    if (!row) {
      throw new ForgeOpsError('NOT_FOUND', 'The application case is unavailable.', { caseId });
    }

    return row;
  }

  private async requireReleasedBaseline(organizationId: string, revisionId: string): Promise<void> {
    const baseline = await this.store.findReleasedBaseline(organizationId, revisionId);

    if (!baseline) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'requirementsBaselineRevisionId must point to a released DocumentRevision.',
        { revisionId },
      );
    }
  }

  private async requireCurrentReleasedBaseline(
    organizationId: string,
    revisionId: string,
  ): Promise<void> {
    const baseline = await this.store.findReleasedBaseline(organizationId, revisionId);
    const newer = baseline
      ? await this.store.findNewerReleasedBaseline(organizationId, baseline.documentId, baseline.id)
      : null;

    if (!baseline || newer) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'The application case requirements baseline is missing, unreleased, or stale.',
        { revisionId },
      );
    }
  }

  private async buildG0Snapshot(
    principal: AuthenticatedPrincipal,
    current: StoredApplicationCase,
    requestedDisposition: GateSnapshot['requestedDisposition'],
  ): Promise<GateSnapshot> {
    const frozenSnapshot = ApplicationCaseFrozenSnapshotSchema.parse(current.frozenSnapshot);
    const referenceIdentity = frozenSnapshot.analogueIdentitySnapshots.find(
      (identity) => identity.role === 'REFERENCE',
    );
    const knownReferenceIdentities = frozenSnapshot.analogueIdentitySnapshots.filter(
      (identity) => identity.role === 'REFERENCE',
    );
    const identityFieldIsVerified = (value: string | null): value is string =>
      value !== null &&
      !['TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED'].includes(
        value.trim().toUpperCase(),
      );
    const baseline = await this.store.findReleasedBaseline(
      principal.organizationId,
      current.requirementsBaselineRevisionId,
    );
    const newer = baseline
      ? await this.store.findNewerReleasedBaseline(
          principal.organizationId,
          baseline.documentId,
          baseline.id,
        )
      : null;
    const technicalSeat = await this.store.findSeat(
      principal.organizationId,
      current.pilotId,
      'TECHNICAL',
    );
    const intake: ApplicationCaseIntake = {
      displayKey: current.displayKey,
      function: current.function,
      criticality: current.criticality,
      substrate: current.substrate,
      substrateCondition: current.substrateCondition,
      geometryAccess: current.geometryAccess,
      environment: current.environment,
      requiredProperties: current.requiredProperties,
      finishingInspection: current.finishingInspection,
      assumptions: current.assumptions,
      analogues: frozenSnapshot.analogues,
      requirementsBaselineRevisionId: current.requirementsBaselineRevisionId,
    };

    return G0GateSnapshotSchema.parse({
      gate: 'G0',
      targetMaterialIdentityKey: referenceIdentity?.materialIdentityKey ?? 'unspecified-identity',
      evidenceMaterialIdentityKey: referenceIdentity?.materialIdentityKey ?? 'unspecified-identity',
      criticality: current.criticality,
      isCandidate: null,
      isNewProduct: null,
      designation: referenceIdentity?.designation ?? 'TBD',
      intendedEvidenceUse: null,
      supplierManufacturingChange: null,
      invokedRequirements: [],
      dataClassification: frozenSnapshot.dataClassification,
      governingSpecRevision: referenceIdentity?.governingSpecRevision ?? 'ISSUE_UNVERIFIED',
      requestedDisposition,
      requirementsBaselinePresent: Boolean(baseline),
      technicalApproverPresent: Boolean(
        technicalSeat &&
        (technicalSeat.holderPersonId === principal.personId ||
          technicalSeat.deputyPersonId === principal.personId),
      ),
      intakeComplete: isIntakeComplete(intake),
      analoguesRecorded:
        knownReferenceIdentities.length > 0 &&
        frozenSnapshot.analogueIdentitySnapshots.length === frozenSnapshot.analogues.length &&
        frozenSnapshot.analogueIdentitySnapshots.every(
          (identity) =>
            identityFieldIsVerified(identity.designation) &&
            identityFieldIsVerified(identity.governingSpecRevision),
        ),
      baselineFrozen: current.state === 'FROZEN' || current.state === 'INVALIDATED',
      baselineReleased: Boolean(baseline) && !newer,
      citedFixtureAssumptions: current.assumptions.map((assumption) => ({
        key: assumption.key,
        verificationState: assumption.verificationState,
      })),
      evidence: [],
    });
  }

  private async buildCaseDetail(
    principal: AuthenticatedPrincipal,
    caseId: string,
  ): Promise<ApplicationCaseDetail> {
    const current = await this.requireCase(principal, caseId);
    const baseline = await this.store.findReleasedBaseline(
      principal.organizationId,
      current.requirementsBaselineRevisionId,
    );
    const newerBaseline = baseline
      ? await this.store.findNewerReleasedBaseline(
          principal.organizationId,
          baseline.documentId,
          baseline.id,
        )
      : null;
    const [evaluation, dispositions, gaps, gapWorkItems, artifacts, technicalSeat] =
      await Promise.all([
        this.store.findLatestEvaluationForCase(
          principal.organizationId,
          current.id,
          current.revision,
        ),
        this.store.listDispositions(principal.organizationId, current.id),
        this.store.listGaps(principal.organizationId, current.id),
        this.store.listGapWorkItems(principal.organizationId, current.id),
        this.store.listArtifacts(principal.organizationId, current.id),
        this.store.findSeat(principal.organizationId, current.pilotId, 'TECHNICAL'),
      ]);

    const latestDisposition =
      dispositions.find((disposition) => disposition.caseRevision === current.revision) ?? null;
    const validity =
      current.state !== 'FROZEN' ||
      !baseline ||
      Boolean(newerBaseline) ||
      latestDisposition?.validity !== 'VALID'
        ? 'INVALIDATED'
        : 'VALID';

    return ApplicationCaseDetailSchema.parse({
      ...this.toCaseDto(current),
      latestEvaluation: evaluation?.result ?? null,
      latestEvaluationId: evaluation?.id ?? null,
      latestEvaluationSnapshotSha256: evaluation?.snapshotSha256 ?? null,
      dispositions,
      gaps,
      gapWorkItems,
      artifacts: artifacts.map((artifact) => ({
        id: artifact.id,
        organizationId: artifact.organizationId,
        projectId: artifact.projectId,
        pilotId: artifact.pilotId,
        caseId: artifact.caseId,
        dispositionId: artifact.dispositionId,
        kind: artifact.kind,
        generatorVersion: artifact.generatorVersion,
        contentSha256: artifact.contentSha256,
        inputSnapshotSha256: artifact.inputSnapshotSha256,
        approvalState: artifact.approvalState,
        dataClassification: artifact.dataClassification,
        productionReleaseLabel: artifact.productionReleaseLabel,
        productionReleaseState: artifact.productionReleaseState,
        createdAt: artifact.createdAt,
      })),
      failedPredicates: (evaluation?.result.gaps ?? []).map((gap) => {
        const linked = gaps.find(
          (row) => row.gateEvaluationId === evaluation?.id && row.code === gap.code,
        );
        const workItem = gapWorkItems.find((item) => item.gapId === linked?.id);
        return {
          code: gap.code,
          message: gap.message,
          ownerSeat: linked?.ownerSeat ?? ownerSeatForGapCode(gap.code),
          ownerPersonId: linked?.ownerPersonId ?? null,
          workItemDisplayId: workItem?.workItemDisplayId ?? null,
        };
      }),
      authorityStrip: {
        gate: 'G0',
        gateStatus: evaluation?.result.status ?? null,
        snapshotHash: evaluation?.snapshotSha256 ?? current.frozenSnapshotSha256,
        validity,
        aiRole: PROCESS_ASSURANCE_AI_ROLE,
        namedApproverPersonId: latestDisposition?.technicalApprovalEventId
          ? latestDisposition.createdByPersonId
          : null,
        technicalSeatOccupied: Boolean(technicalSeat),
        productionReleaseState: 'NOT_AUTHORIZED',
        productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      },
    });
  }

  private toCaseDto(row: StoredApplicationCase): ApplicationCase {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      displayKey: row.displayKey,
      function: row.function,
      criticality: row.criticality,
      substrate: row.substrate,
      substrateCondition: row.substrateCondition,
      geometryAccess: row.geometryAccess,
      environment: row.environment,
      requiredProperties: row.requiredProperties,
      finishingInspection: row.finishingInspection,
      assumptions: row.assumptions,
      analogues: row.analogues,
      requirementsBaselineRevisionId: row.requirementsBaselineRevisionId,
      state: row.state,
      revision: row.revision,
      frozenSnapshot: row.frozenSnapshot
        ? ApplicationCaseFrozenSnapshotSchema.parse(row.frozenSnapshot)
        : null,
      frozenSnapshotSha256: row.frozenSnapshotSha256,
      frozenAt: row.frozenAt,
      frozenByPersonId: row.frozenByPersonId,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
