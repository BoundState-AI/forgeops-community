// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  buildG1SnapshotFromRecords,
  buildG2SnapshotFromRecords,
  evaluateG1,
  evaluateG2,
  evaluateGate,
  evaluateTransferAssessment,
  mergeG1Evaluation,
  mergeG2Evaluation,
} from '@forgeops/policy';
import { createHash } from 'node:crypto';
import {
  ApplicabilityRuleSchema,
  ApplicationAnalogueSchema,
  ApplicationAssumptionSchema,
  CouponSchema,
  DoePlanSchema,
  EquipmentConfigurationSchema,
  FeasibilityClaimSchema,
  FeasibilityLimitSchema,
  FeedstockG1SnapshotSchema,
  G0GateSnapshotSchema,
  G2GateSnapshotSchema,
  G3GateSnapshotSchema,
  GateEvaluationResultSchema,
  GateSnapshotSchema,
  ProcessConfigurationSchema,
  ProcessEnvelopeSchema,
  RunRecordSchema,
  TestResultSchema,
  TransferAssessmentSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  hashCanonicalJson,
  isGroundedProcessValue,
  ownerSeatForGapCode,
  selectCurrentPowderSample,
  workItemTypeForGapCode,
  type ApplicabilityRule,
  type AuthoritySeatKey,
  type CharacterizationMethod,
  type CharacterizationResult,
  type ContainerCustodyEvent,
  type Coupon,
  type DoePlan,
  type EquipmentConfiguration,
  type ExposureEvent,
  type FeedstockContainer,
  type FeedstockG1Snapshot,
  type FeedstockGenealogyEdge,
  type FeedstockLot,
  type FeedstockPassport,
  type FeedstockProduct,
  type FeedstockWaiver,
  type G2GateSnapshot,
  type GateEvaluationResult,
  type GateSnapshot,
  type PowderSample,
  type ProcessConfiguration,
  type ProcessEnvelope,
  type RunRecord,
  type TestResult,
  type TransferAssessment,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaWorkStore } from '../work/prisma-work.store';
import type {
  ProcessAssuranceStore,
  StoredApplicationCase,
  StoredApproval,
  StoredBaselineRevision,
  StoredDisposition,
  StoredEvaluation,
  StoredGap,
  StoredGapWorkItem,
  StoredIssuedArtifact,
  StoredMaterialIdentity,
  StoredMatrix,
  StoredPilot,
} from './process-assurance.store';

function isApprovalActorTargetRevisionConflict(error: unknown): boolean {
  if (
    typeof error !== 'object' ||
    error === null ||
    (error as { code?: unknown }).code !== 'P2002'
  ) {
    return false;
  }

  const target = (error as { meta?: { target?: unknown } }).meta?.target;

  if (target === 'approval_events_actor_target_rev_key') {
    return true;
  }

  const approvalConflictColumns = [
    'organization_id',
    'actor_person_id',
    'target_type',
    'target_id',
    'target_revision',
  ];

  return (
    Array.isArray(target) &&
    target.length === approvalConflictColumns.length &&
    target.every((column, index) => column === approvalConflictColumns[index])
  );
}

function isApprovalReadinessSeatConflict(error: unknown): boolean {
  if (
    typeof error !== 'object' ||
    error === null ||
    (error as { code?: unknown }).code !== 'P2002'
  ) {
    return false;
  }

  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  return (
    target === 'approval_events_one_readiness_seat_key' ||
    (Array.isArray(target) &&
      ['organization_id', 'target_id', 'target_revision', 'seat'].every((column) =>
        target.includes(column),
      ))
  );
}

function isIdempotencyClaimConflict(error: unknown): boolean {
  if (
    typeof error !== 'object' ||
    error === null ||
    (error as { code?: unknown }).code !== 'P2002'
  ) {
    return false;
  }

  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  return (
    target === 'idempotency_records_organization_id_scope_key_key' ||
    (Array.isArray(target) &&
      ['organization_id', 'scope', 'key'].every((column) => target.includes(column)))
  );
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

@Injectable()
export class PrismaProcessAssuranceStore implements ProcessAssuranceStore {
  private readonly workStore: Pick<PrismaWorkStore, 'createLinkedClosureAction'>;

  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(PrismaWorkStore)
    workStore?: Pick<PrismaWorkStore, 'createLinkedClosureAction'>,
  ) {
    // Integration and migration contract tests construct stores directly
    // outside Nest. They must still traverse the governed work-store boundary.
    this.workStore = workStore ?? new PrismaWorkStore(prisma, audit);
  }

  async findPilot(organizationId: string, pilotId: string): Promise<StoredPilot | null> {
    const row = await this.prisma.processAssurancePilot.findFirst({
      where: { organizationId, id: pilotId },
    });

    return row ? this.toPilot(row) : null;
  }

  async listPilots(organizationId: string, projectId: string): Promise<StoredPilot[]> {
    const rows = await this.prisma.processAssurancePilot.findMany({
      where: { organizationId, projectId },
      orderBy: { displayKey: 'asc' },
    });

    return rows.map((row) => this.toPilot(row));
  }

  async listMaterialIdentities(organizationId: string): Promise<StoredMaterialIdentity[]> {
    const rows = await this.prisma.processAssuranceMaterialIdentity.findMany({
      where: { organizationId },
      orderBy: { identityKey: 'asc' },
    });

    return rows.map((row) => this.toIdentity(row));
  }

  async findMatrix(organizationId: string, matrixId: string): Promise<StoredMatrix | null> {
    const row = await this.prisma.processAssuranceApplicabilityMatrix.findFirst({
      where: { organizationId, id: matrixId },
      include: { rules: { orderBy: { sortOrder: 'asc' } } },
    });

    return row ? this.toMatrix(row) : null;
  }

  async findReleasedMatrix(organizationId: string, pilotId: string): Promise<StoredMatrix | null> {
    const row = await this.prisma.processAssuranceApplicabilityMatrix.findFirst({
      where: { organizationId, pilotId, state: 'RELEASED' },
      orderBy: { version: 'desc' },
      include: { rules: { orderBy: { sortOrder: 'asc' } } },
    });

    return row ? this.toMatrix(row) : null;
  }

  async findReleasedBaseline(
    organizationId: string,
    revisionId: string,
  ): Promise<StoredBaselineRevision | null> {
    const row = await this.prisma.documentRevision.findFirst({
      where: { organizationId, id: revisionId, state: 'RELEASED' },
    });

    return row
      ? {
          id: row.id,
          organizationId: row.organizationId,
          documentId: row.documentId,
          state: row.state,
          releasedAt: row.releasedAt,
        }
      : null;
  }

  async findNewerReleasedBaseline(
    organizationId: string,
    documentId: string,
    currentRevisionId: string,
  ): Promise<StoredBaselineRevision | null> {
    const current = await this.prisma.documentRevision.findFirst({
      where: { organizationId, id: currentRevisionId },
    });

    if (!current) {
      return null;
    }

    const newer = await this.prisma.documentRevision.findFirst({
      where: {
        organizationId,
        documentId,
        state: 'RELEASED',
        id: { not: currentRevisionId },
        ...(current.releasedAt ? { releasedAt: { gt: current.releasedAt } } : {}),
      },
      orderBy: { releasedAt: 'desc' },
    });

    return newer
      ? {
          id: newer.id,
          organizationId: newer.organizationId,
          documentId: newer.documentId,
          state: newer.state,
          releasedAt: newer.releasedAt,
        }
      : null;
  }

  async recordApproval(input: {
    id: string;
    organizationId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    seat?: AuthoritySeatKey | null;
    roleContext?: string | null;
    authenticationContext?: Record<string, unknown> | null;
    targetType: string;
    targetId: string;
    targetRevision: number;
    decision: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES';
    auditAction?: string;
    idempotencyKey?: string;
    requestFingerprint?: string;
    idempotencyScope?: string;
  }): Promise<StoredApproval> {
    const approvalWhere = {
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      targetType: input.targetType,
      targetId: input.targetId,
      targetRevision: input.targetRevision,
    };

    const writeApproval = async (
      transaction: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    ) => {
      const existing = await transaction.approvalEvent.findFirst({ where: approvalWhere });

      if (existing) {
        return this.toApproval(existing);
      }

      const created = await transaction.approvalEvent.create({
        data: {
          id: input.id,
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          seat: input.seat ?? null,
          roleContext: input.roleContext ?? null,
          ...(input.authenticationContext === undefined
            ? {}
            : {
                authenticationContext:
                  input.authenticationContext === null
                    ? Prisma.JsonNull
                    : asJson(input.authenticationContext),
              }),
          targetType: input.targetType,
          targetId: input.targetId,
          targetRevision: input.targetRevision,
          decision: input.decision,
        },
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: input.auditAction ?? 'processAssurance.matrix.review',
        objectType: input.targetType,
        objectId: input.targetId,
        summary: 'Recorded an authenticated approval event.',
        details: {
          approvalEventId: created.id,
          decision: input.decision,
          targetRevision: input.targetRevision,
          seat: input.seat ?? null,
        },
      });

      return this.toApproval(created);
    };

    const hasAnyIdempotency = Boolean(
      input.idempotencyKey || input.requestFingerprint || input.idempotencyScope,
    );
    if (
      hasAnyIdempotency &&
      (!input.idempotencyKey || !input.requestFingerprint || !input.idempotencyScope)
    ) {
      throw new ForgeOpsError(
        'INTERNAL',
        'Approval idempotency requires a key, scope, and request fingerprint.',
      );
    }

    try {
      if (input.idempotencyKey && input.requestFingerprint && input.idempotencyScope) {
        return await this.withIdempotency(
          {
            organizationId: input.organizationId,
            scope: input.idempotencyScope,
            key: input.idempotencyKey,
            fingerprint: input.requestFingerprint,
          },
          async (transaction) => {
            const approval = await writeApproval(transaction);
            return { result: approval, resultRef: approval.id };
          },
        );
      }

      return await this.prisma.$transaction(writeApproval);
    } catch (error) {
      const actorConflict = isApprovalActorTargetRevisionConflict(error);
      const approvalSeat = input.seat ?? null;
      const readinessSeatConflict =
        input.targetType === 'ReadinessReview' &&
        approvalSeat !== null &&
        isApprovalReadinessSeatConflict(error);
      if (!actorConflict && !readinessSeatConflict) {
        throw error;
      }

      const concurrentApproval = await this.prisma.approvalEvent.findFirst({
        where: readinessSeatConflict
          ? {
              organizationId: input.organizationId,
              targetType: input.targetType,
              targetId: input.targetId,
              targetRevision: input.targetRevision,
              seat: approvalSeat,
            }
          : approvalWhere,
      });

      if (!concurrentApproval) {
        throw error;
      }

      return this.toApproval(concurrentApproval);
    }
  }

  async listApprovals(
    organizationId: string,
    targetType: string,
    targetId: string,
    targetRevision: number,
  ): Promise<StoredApproval[]> {
    const rows = await this.prisma.approvalEvent.findMany({
      where: { organizationId, targetType, targetId, targetRevision, decision: 'APPROVE' },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => this.toApproval(row));
  }

  async publishMatrix(input: {
    organizationId: string;
    pilotId: string;
    matrixId: string;
    actorPersonId: string;
    actorSessionId: string | null;
    firstReviewerPersonId: string;
    secondReviewerPersonId: string;
    publishedAt: Date;
  }): Promise<StoredMatrix> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.processAssuranceApplicabilityMatrix.updateMany({
        where: {
          organizationId: input.organizationId,
          pilotId: input.pilotId,
          state: 'RELEASED',
          id: { not: input.matrixId },
        },
        data: { state: 'SUPERSEDED' },
      });

      const updated = await transaction.processAssuranceApplicabilityMatrix.update({
        where: {
          organizationId_id: {
            organizationId: input.organizationId,
            id: input.matrixId,
          },
          pilotId: input.pilotId,
        },
        data: {
          state: 'RELEASED',
          firstReviewerPersonId: input.firstReviewerPersonId,
          secondReviewerPersonId: input.secondReviewerPersonId,
          publishedAt: input.publishedAt,
        },
        include: { rules: { orderBy: { sortOrder: 'asc' } } },
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'processAssurance.matrix.publish',
        objectType: 'ProcessAssuranceApplicabilityMatrix',
        objectId: input.matrixId,
        summary: 'Applicability matrix published after authenticated dual review.',
        details: {
          firstReviewerPersonId: input.firstReviewerPersonId,
          secondReviewerPersonId: input.secondReviewerPersonId,
        },
      });

      return this.toMatrix(updated);
    });
  }

  async upsertSeat(input: {
    id: string;
    organizationId: string;
    pilotId: string;
    seat: AuthoritySeatKey;
    holderPersonId: string;
    deputyPersonId: string;
    actorPersonId: string;
    actorSessionId: string | null;
  }): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const previousSeat = await transaction.processAssuranceAuthoritySeat.findUnique({
        where: {
          organizationId_pilotId_seat: {
            organizationId: input.organizationId,
            pilotId: input.pilotId,
            seat: input.seat,
          },
        },
      });
      const persistedSeat = await transaction.processAssuranceAuthoritySeat.upsert({
        where: {
          organizationId_pilotId_seat: {
            organizationId: input.organizationId,
            pilotId: input.pilotId,
            seat: input.seat,
          },
        },
        create: {
          id: input.id,
          organizationId: input.organizationId,
          pilotId: input.pilotId,
          seat: input.seat,
          holderPersonId: input.holderPersonId,
          deputyPersonId: input.deputyPersonId,
        },
        update: {
          holderPersonId: input.holderPersonId,
          deputyPersonId: input.deputyPersonId,
        },
      });

      const authorityChanged =
        input.seat === 'TECHNICAL' &&
        previousSeat !== null &&
        (previousSeat.holderPersonId !== input.holderPersonId ||
          previousSeat.deputyPersonId !== input.deputyPersonId);

      if (authorityChanged) {
        await transaction.processAssuranceFeasibilityDisposition.updateMany({
          where: {
            organizationId: input.organizationId,
            pilotId: input.pilotId,
            outcome: 'FEASIBLE',
            validity: 'VALID',
          },
          data: {
            validity: 'INVALIDATED',
            invalidationReason: 'TECHNICAL seat assignment changed.',
            invalidatedAt: new Date(),
          },
        });
      }

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'processAssurance.seats.assign',
        objectType: 'ProcessAssuranceAuthoritySeat',
        objectId: persistedSeat.id,
        summary: `Assigned ${input.seat} seat.`,
        details: {
          seat: input.seat,
          holderPersonId: input.holderPersonId,
          deputyPersonId: input.deputyPersonId,
          invalidatedFeasibleDispositions: authorityChanged,
        },
      });
    });
  }

  async findSeat(
    organizationId: string,
    pilotId: string,
    seat: AuthoritySeatKey,
  ): Promise<{ holderPersonId: string; deputyPersonId: string } | null> {
    const row = await this.prisma.processAssuranceAuthoritySeat.findFirst({
      where: { organizationId, pilotId, seat },
    });

    return row ? { holderPersonId: row.holderPersonId, deputyPersonId: row.deputyPersonId } : null;
  }

  async createEvaluation(input: {
    id: string;
    organizationId: string;
    pilotId: string;
    caseId?: string | null;
    caseRevision?: number | null;
    matrixId: string | null;
    matrixVersion: number | null;
    manifestId: string | null;
    evaluatorPersonId: string;
    evaluatorSessionId: string | null;
    snapshot: GateSnapshot;
    snapshotSha256: string;
    result: GateEvaluationResult;
  }): Promise<StoredEvaluation> {
    return this.prisma.$transaction(async (transaction) => {
      const created = await transaction.processAssuranceGateEvaluation.create({
        data: {
          id: input.id,
          organizationId: input.organizationId,
          pilotId: input.pilotId,
          caseId: input.caseId ?? null,
          caseRevision: input.caseRevision ?? null,
          matrixId: input.matrixId,
          matrixVersion: input.matrixVersion,
          manifestId: input.manifestId,
          evaluatorPersonId: input.evaluatorPersonId,
          evaluatorSessionId: input.evaluatorSessionId,
          gate: input.result.gate,
          status: input.result.status,
          snapshotSha256: input.snapshotSha256,
          snapshot: input.snapshot,
          result: input.result,
        },
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.evaluatorPersonId,
        actorSessionId: input.evaluatorSessionId,
        action: 'processAssurance.gate.evaluate',
        objectType: 'ProcessAssuranceGateEvaluation',
        objectId: input.id,
        summary: 'A deterministic process-assurance gate evaluation was recorded.',
        details: {
          pilotId: input.pilotId,
          matrixId: input.matrixId,
          matrixVersion: input.matrixVersion,
          manifestId: input.manifestId,
          snapshotSha256: input.snapshotSha256,
          gate: input.result.gate,
          status: input.result.status,
        },
      });

      return this.toEvaluation(created, input.snapshot, input.result);
    });
  }

  async findEvaluation(
    organizationId: string,
    pilotId: string,
    evaluationId: string,
  ): Promise<StoredEvaluation | null> {
    const row = await this.prisma.processAssuranceGateEvaluation.findFirst({
      where: { organizationId, pilotId, id: evaluationId },
    });

    if (!row) {
      return null;
    }

    return this.toEvaluation(row);
  }

  async findIdempotentResult(
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<{ resultRef: string | null } | 'mismatch' | null> {
    const existing = await this.prisma.idempotencyRecord.findFirst({
      where: { organizationId, scope, key },
    });

    if (!existing) {
      return null;
    }

    if (existing.requestFingerprint !== fingerprint) {
      return 'mismatch';
    }

    return { resultRef: existing.resultRef };
  }

  async createCase(
    input: Parameters<ProcessAssuranceStore['createCase']>[0],
  ): Promise<StoredApplicationCase> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.case.create',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await transaction.processAssuranceApplicationCase.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            displayKey: input.displayKey,
            function: input.function,
            criticality: input.criticality,
            substrate: input.substrate,
            substrateCondition: input.substrateCondition,
            geometryAccess: input.geometryAccess,
            environment: input.environment,
            requiredProperties: input.requiredProperties,
            finishingInspection: input.finishingInspection,
            assumptions: input.assumptions,
            analogues: input.analogues,
            requirementsBaselineRevisionId: input.requirementsBaselineRevisionId,
          },
        });

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.case.manage',
          objectType: 'ProcessAssuranceApplicationCase',
          objectId: created.id,
          summary: 'Created a process-assurance application case.',
          details: {
            pilotId: input.pilotId,
            projectId: input.projectId,
            displayKey: input.displayKey,
            criticality: input.criticality,
            revision: created.revision,
          },
        });

        return { result: this.toCase(created), resultRef: created.id };
      },
    );
  }

  async updateCase(
    input: Parameters<ProcessAssuranceStore['updateCase']>[0],
  ): Promise<StoredApplicationCase> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.case.update',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.processAssuranceApplicationCase.findFirst({
          where: { organizationId: input.organizationId, id: input.caseId },
        });

        if (!current) {
          throw new ForgeOpsError('NOT_FOUND', 'The application case is unavailable.', {
            caseId: input.caseId,
          });
        }

        if (current.state !== 'DRAFT') {
          throw new ForgeOpsError(
            'TRANSITION_NOT_ALLOWED',
            'Only a draft application case can be edited.',
            { caseId: input.caseId, state: current.state },
          );
        }

        if (current.revision !== input.expectedRevision) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The application case revision does not match the expected revision.',
            { caseId: input.caseId, expectedRevision: input.expectedRevision },
          );
        }

        const updated = await transaction.processAssuranceApplicationCase.update({
          where: {
            organizationId_id: {
              organizationId: input.organizationId,
              id: input.caseId,
            },
          },
          data: {
            ...input.changes,
            revision: { increment: 1 },
          },
        });

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.case.manage',
          objectType: 'ProcessAssuranceApplicationCase',
          objectId: updated.id,
          summary: 'Updated a draft process-assurance application case.',
          details: { revision: updated.revision, expectedRevision: input.expectedRevision },
        });

        return { result: this.toCase(updated), resultRef: updated.id };
      },
    );
  }

  async freezeCase(
    input: Parameters<ProcessAssuranceStore['freezeCase']>[0],
  ): Promise<StoredApplicationCase> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.case.freeze',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.processAssuranceApplicationCase.findFirst({
          where: { organizationId: input.organizationId, id: input.caseId },
        });

        if (!current) {
          throw new ForgeOpsError('NOT_FOUND', 'The application case is unavailable.', {
            caseId: input.caseId,
          });
        }

        if (current.state !== 'DRAFT') {
          throw new ForgeOpsError(
            'TRANSITION_NOT_ALLOWED',
            'Only a draft application case can be frozen.',
            { caseId: input.caseId, state: current.state },
          );
        }

        if (current.revision !== input.expectedRevision) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The application case revision does not match the expected revision.',
            { caseId: input.caseId, expectedRevision: input.expectedRevision },
          );
        }

        const updated = await transaction.processAssuranceApplicationCase.update({
          where: {
            organizationId_id: {
              organizationId: input.organizationId,
              id: input.caseId,
            },
          },
          data: {
            state: 'FROZEN',
            revision: { increment: 1 },
            frozenSnapshot: asJson(input.frozenSnapshot),
            frozenSnapshotSha256: input.frozenSnapshotSha256,
            frozenAt: new Date(),
            frozenByPersonId: input.actorPersonId,
            frozenBySessionId: input.actorSessionId,
          },
        });

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.case.freeze',
          objectType: 'ProcessAssuranceApplicationCase',
          objectId: updated.id,
          summary: 'Froze a process-assurance application case revision.',
          details: {
            revision: updated.revision,
            frozenSnapshotSha256: input.frozenSnapshotSha256,
          },
        });

        return { result: this.toCase(updated), resultRef: updated.id };
      },
    );
  }

  async invalidateCase(
    input: Parameters<ProcessAssuranceStore['invalidateCase']>[0],
  ): Promise<StoredApplicationCase> {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.processAssuranceApplicationCase.findFirst({
        where: { organizationId: input.organizationId, id: input.caseId },
      });

      if (!current) {
        throw new ForgeOpsError('NOT_FOUND', 'The application case is unavailable.', {
          caseId: input.caseId,
        });
      }

      const updated = await transaction.processAssuranceApplicationCase.update({
        where: {
          organizationId_id: {
            organizationId: input.organizationId,
            id: input.caseId,
          },
        },
        data: { state: 'INVALIDATED' },
      });

      await transaction.processAssuranceFeasibilityDisposition.updateMany({
        where: {
          organizationId: input.organizationId,
          caseId: input.caseId,
          validity: 'VALID',
        },
        data: {
          validity: 'INVALIDATED',
          invalidationReason: input.reason,
          invalidatedAt: new Date(),
        },
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'processAssurance.case.freeze',
        objectType: 'ProcessAssuranceApplicationCase',
        objectId: updated.id,
        summary: 'Invalidated a process-assurance application case.',
        details: { reason: input.reason, triggers: input.triggers },
      });

      return this.toCase(updated);
    });
  }

  async findCase(organizationId: string, caseId: string): Promise<StoredApplicationCase | null> {
    const row = await this.prisma.processAssuranceApplicationCase.findFirst({
      where: { organizationId, id: caseId },
    });

    return row ? this.toCase(row) : null;
  }

  async listCases(
    organizationId: string,
    projectId: string,
    pilotId: string,
  ): Promise<StoredApplicationCase[]> {
    const rows = await this.prisma.processAssuranceApplicationCase.findMany({
      where: { organizationId, projectId, pilotId },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((row) => this.toCase(row));
  }

  async persistG0Result(input: Parameters<ProcessAssuranceStore['persistG0Result']>[0]): Promise<{
    evaluation: StoredEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }> {
    const snapshot = G0GateSnapshotSchema.parse(input.evaluation.snapshot);
    const result = GateEvaluationResultSchema.parse(input.evaluation.result);
    const recomputed = evaluateGate({ snapshot });

    if (
      snapshot.gate !== 'G0' ||
      hashCanonicalJson(snapshot) !== input.evaluation.snapshotSha256 ||
      hashCanonicalJson(result) !== hashCanonicalJson(recomputed)
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'The G0 result or snapshot digest does not match deterministic evaluation.',
      );
    }

    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.case.g0',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        await transaction.$queryRaw(Prisma.sql`
          SELECT "process_assurance_application_case_id"
            FROM "process_assurance_application_cases"
           WHERE "organization_id" = ${input.organizationId}::uuid
             AND "process_assurance_application_case_id" = ${input.caseId}::uuid
           FOR UPDATE
        `);

        const created = await transaction.processAssuranceGateEvaluation.create({
          data: {
            id: input.evaluation.id,
            organizationId: input.organizationId,
            pilotId: input.pilotId,
            caseId: input.caseId,
            caseRevision: input.caseRevision,
            matrixId: input.evaluation.matrixId,
            matrixVersion: input.evaluation.matrixVersion,
            manifestId: input.evaluation.manifestId,
            evaluatorPersonId: input.evaluation.evaluatorPersonId,
            evaluatorSessionId: input.evaluation.evaluatorSessionId,
            gate: input.evaluation.result.gate,
            status: input.evaluation.result.status,
            snapshotSha256: input.evaluation.snapshotSha256,
            snapshot: input.evaluation.snapshot,
            result: input.evaluation.result,
          },
        });

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.gate.evaluate',
          objectType: 'ProcessAssuranceGateEvaluation',
          objectId: created.id,
          summary: 'Recorded a G0 evaluation against a frozen application case.',
          details: {
            caseId: input.caseId,
            caseRevision: input.caseRevision,
            snapshotSha256: input.evaluation.snapshotSha256,
            status: input.evaluation.result.status,
          },
        });

        const gaps: StoredGap[] = [];
        const workItems: StoredGapWorkItem[] = [];

        if (input.persistGaps) {
          const priorOpenGaps = await transaction.processAssuranceGap.findMany({
            where: {
              organizationId: input.organizationId,
              caseId: input.caseId,
              origin: 'GATE_EVALUATION',
              state: 'OPEN',
            },
            include: {
              workItems: {
                include: { workItem: true },
                orderBy: { createdAt: 'asc' },
                take: 1,
              },
            },
          });
          if (priorOpenGaps.length > 0) {
            await transaction.processAssuranceGap.updateMany({
              where: { id: { in: priorOpenGaps.map((gap) => gap.id) }, state: 'OPEN' },
              data: { state: 'SUPERSEDED' },
            });
          }

          for (const spec of input.evaluation.result.gaps) {
            const existingGap = priorOpenGaps.find((gap) => gap.code === spec.code);
            const createdGap = await this.createGapWithWorkItem(transaction, {
              organizationId: input.organizationId,
              projectId: input.projectId,
              pilotId: input.pilotId,
              caseId: input.caseId,
              gateEvaluationId: created.id,
              origin: 'GATE_EVALUATION',
              domain: spec.domain,
              code: spec.code,
              message: spec.message,
              ownerSeat: ownerSeatForGapCode(spec.code),
              ownerPersonId: input.gapOwnerPersonIds[ownerSeatForGapCode(spec.code)] ?? null,
              actorPersonId: input.actorPersonId,
              actorSessionId: input.actorSessionId,
              ...(existingGap?.workItems[0]?.workItem
                ? { existingWorkItem: existingGap.workItems[0].workItem }
                : {}),
            });
            gaps.push(createdGap.gap);
            workItems.push(createdGap.workItem);
          }
        }

        return {
          result: {
            evaluation: this.toEvaluation(
              created,
              input.evaluation.snapshot,
              input.evaluation.result,
            ),
            gaps,
            workItems,
          },
          resultRef: created.id,
        };
      },
    );
  }

  async createDisposition(
    input: Parameters<ProcessAssuranceStore['createDisposition']>[0],
  ): Promise<StoredDisposition> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.disposition.create',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        await transaction.$queryRaw(Prisma.sql`
          SELECT "process_assurance_application_case_id"
            FROM "process_assurance_application_cases"
           WHERE "organization_id" = ${input.organizationId}::uuid
             AND "process_assurance_application_case_id" = ${input.caseId}::uuid
           FOR UPDATE
        `);

        const existingDisposition =
          await transaction.processAssuranceFeasibilityDisposition.findFirst({
            where: {
              organizationId: input.organizationId,
              caseId: input.caseId,
              caseRevision: input.caseRevision,
            },
            select: { id: true },
          });
        if (existingDisposition) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'A disposition already exists for this frozen application-case revision; create a new case revision for a new decision.',
          );
        }

        let technicalApprovalEventId: string | null = null;

        if (input.outcome === 'FEASIBLE') {
          if (!input.technicalApprovalEventId) {
            throw new ForgeOpsError(
              'TRANSITION_NOT_AUTHORIZED',
              'FEASIBLE requires an authenticated TECHNICAL approval event.',
            );
          }

          const existingApproval = await transaction.approvalEvent.findFirst({
            where: {
              organizationId: input.organizationId,
              targetType: 'ProcessAssuranceApplicationCase',
              targetId: input.caseId,
              targetRevision: input.caseRevision,
              seat: 'TECHNICAL',
            },
          });

          if (existingApproval) {
            throw new ForgeOpsError(
              'VERSION_CONFLICT',
              'A TECHNICAL decision already exists for this application-case revision; create a new case revision for a new decision.',
            );
          } else {
            const dispositionPayloadSha256 = hashCanonicalJson({
              caseId: input.caseId,
              caseRevision: input.caseRevision,
              outcome: input.outcome,
              analogueLinks: input.analogueLinks,
              claims: input.claims,
              limits: input.limits,
              invalidationTriggers: input.invalidationTriggers,
              gateEvaluationId: input.gateEvaluationId,
            });
            const approval = await transaction.approvalEvent.create({
              data: {
                id: input.technicalApprovalEventId,
                organizationId: input.organizationId,
                actorPersonId: input.actorPersonId,
                actorSessionId: input.actorSessionId,
                seat: 'TECHNICAL',
                roleContext: input.actorRoleContext,
                authenticationContext: {
                  sessionId: input.actorSessionId,
                  authenticated: true,
                  dispositionPayloadSha256,
                },
                targetType: 'ProcessAssuranceApplicationCase',
                targetId: input.caseId,
                targetRevision: input.caseRevision,
                decision: 'APPROVE',
              },
            });
            technicalApprovalEventId = approval.id;

            await this.audit.record(transaction, {
              organizationId: input.organizationId,
              actorPersonId: input.actorPersonId,
              actorSessionId: input.actorSessionId,
              action: 'processAssurance.disposition.create',
              objectType: 'ApprovalEvent',
              objectId: approval.id,
              summary: 'Recorded an authenticated TECHNICAL feasibility approval.',
              details: {
                targetType: 'ProcessAssuranceApplicationCase',
                targetId: input.caseId,
                targetRevision: input.caseRevision,
                seat: 'TECHNICAL',
              },
            });
          }
        }

        const created = await transaction.processAssuranceFeasibilityDisposition.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            caseId: input.caseId,
            caseRevision: input.caseRevision,
            outcome: input.outcome,
            analogueLinks: input.analogueLinks,
            claims: input.claims,
            limits: input.limits,
            invalidationTriggers: input.invalidationTriggers,
            gateEvaluationId: input.gateEvaluationId,
            technicalApprovalEventId,
            productionReleaseState: 'NOT_AUTHORIZED',
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
          },
        });

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.disposition.create',
          objectType: 'ProcessAssuranceFeasibilityDisposition',
          objectId: created.id,
          summary: 'Recorded a feasibility disposition.',
          details: {
            caseId: input.caseId,
            outcome: input.outcome,
            productionReleaseState: 'NOT_AUTHORIZED',
            gateEvaluationId: input.gateEvaluationId,
          },
        });

        return { result: this.toDisposition(created), resultRef: created.id };
      },
    );
  }

  async createHumanGap(
    input: Parameters<ProcessAssuranceStore['createHumanGap']>[0],
  ): Promise<{ gap: StoredGap; workItem: StoredGapWorkItem }> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.gap.command',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await this.createGapWithWorkItem(transaction, {
          id: input.id,
          organizationId: input.organizationId,
          projectId: input.projectId,
          pilotId: input.pilotId,
          caseId: input.caseId,
          origin: 'HUMAN_COMMAND',
          domain: input.domain,
          code: input.code,
          message: input.message,
          ownerSeat: input.ownerSeat,
          ownerPersonId: input.ownerPersonId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
        });

        return { result: created, resultRef: created.gap.id };
      },
    );
  }

  async issueFeasibilityArtifact(
    input: Parameters<ProcessAssuranceStore['issueFeasibilityArtifact']>[0],
  ): Promise<StoredIssuedArtifact> {
    if (
      createHash('sha256').update(input.content).digest('hex') !== input.contentSha256 ||
      hashCanonicalJson(input.inputSnapshot) !== input.inputSnapshotSha256
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The feasibility artifact content or input snapshot digest is invalid.',
      );
    }

    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.artifact.export',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await transaction.processAssuranceIssuedArtifact.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            caseId: input.caseId,
            dispositionId: input.dispositionId,
            kind: input.kind,
            generatorVersion: input.generatorVersion,
            content: Buffer.from(input.content),
            contentSha256: input.contentSha256,
            inputSnapshot: asJson(input.inputSnapshot),
            inputSnapshotSha256: input.inputSnapshotSha256,
            approvalState: input.approvalState,
            dataClassification: input.dataClassification,
            productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.artifact.export',
          objectType: 'ProcessAssuranceIssuedArtifact',
          objectId: created.id,
          summary: 'Issued an immutable feasibility artifact.',
          details: {
            caseId: input.caseId,
            dispositionId: input.dispositionId,
            contentSha256: input.contentSha256,
            productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
          },
        });

        return { result: this.toArtifact(created), resultRef: created.id };
      },
    );
  }

  async listDispositions(organizationId: string, caseId: string): Promise<StoredDisposition[]> {
    const rows = await this.prisma.processAssuranceFeasibilityDisposition.findMany({
      where: { organizationId, caseId },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((row) => this.toDisposition(row));
  }

  async listGaps(organizationId: string, caseId: string): Promise<StoredGap[]> {
    const rows = await this.prisma.processAssuranceGap.findMany({
      where: { organizationId, caseId },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => this.toGap(row));
  }

  async listGapWorkItems(organizationId: string, caseId: string): Promise<StoredGapWorkItem[]> {
    const rows = await this.prisma.processAssuranceGapWorkItem.findMany({
      where: { organizationId, gap: { caseId } },
      include: { workItem: true },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => this.toGapWorkItem(row, row.workItem.displayId));
  }

  async listArtifacts(organizationId: string, caseId: string): Promise<StoredIssuedArtifact[]> {
    const rows = await this.prisma.processAssuranceIssuedArtifact.findMany({
      where: { organizationId, caseId },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((row) => this.toArtifact(row));
  }

  async findArtifact(
    organizationId: string,
    artifactId: string,
  ): Promise<StoredIssuedArtifact | null> {
    const row = await this.prisma.processAssuranceIssuedArtifact.findFirst({
      where: { organizationId, id: artifactId },
    });

    return row ? this.toArtifact(row) : null;
  }

  async findLatestEvaluationForCase(
    organizationId: string,
    caseId: string,
    caseRevision: number,
  ): Promise<StoredEvaluation | null> {
    const row = await this.prisma.processAssuranceGateEvaluation.findFirst({
      where: { organizationId, caseId, caseRevision, gate: 'G0' },
      orderBy: { createdAt: 'desc' },
    });

    return row ? this.toEvaluation(row) : null;
  }

  async seedContract(input: Parameters<ProcessAssuranceStore['seedContract']>[0]): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const existingPilot = await transaction.processAssurancePilot.findFirst({
        where: { organizationId: input.organizationId, id: input.pilotId },
      });

      if (!existingPilot) {
        await transaction.processAssurancePilot.create({
          data: {
            id: input.pilotId,
            organizationId: input.organizationId,
            projectId: input.projectId,
            displayKey: input.displayKey,
            dataClassification: 'SYNTHETIC',
            retentionMethod: 'synthetic-pilot-retention',
          },
        });
      }

      const existingManifest = await transaction.processAssuranceFixtureManifestRevision.findFirst({
        where: { organizationId: input.organizationId, id: input.manifestId },
      });

      if (!existingManifest) {
        await transaction.processAssuranceFixtureManifestRevision.create({
          data: {
            id: input.manifestId,
            organizationId: input.organizationId,
            pilotId: input.pilotId,
            version: input.manifestVersion,
            format: input.manifestFormat,
            contentSha256: input.contentSha256,
            pins: input.pins,
          },
        });
      }

      if (!existingPilot?.currentManifestId) {
        await transaction.processAssurancePilot.update({
          where: { id: input.pilotId },
          data: { currentManifestId: input.manifestId },
        });
      }

      for (const identity of input.identities) {
        const existingIdentity = await transaction.processAssuranceMaterialIdentity.findFirst({
          where: { organizationId: identity.organizationId, id: identity.id },
        });

        if (existingIdentity) {
          continue;
        }

        await transaction.processAssuranceMaterialIdentity.create({
          data: {
            id: identity.id,
            organizationId: identity.organizationId,
            identityKey: identity.identityKey,
            designationSystem: identity.designationSystem,
            designation: identity.designation,
            gradeVariant: identity.gradeVariant,
            governingSpecFamily: identity.governingSpecFamily,
            governingSpecRevision: identity.governingSpecRevision,
            productForm: identity.productForm,
            condition: identity.condition,
            manufacturingRoute: identity.manufacturingRoute,
            fieldClassifications: identity.fieldClassifications,
            revision: identity.revision,
          },
        });
      }

      const existingMatrix = await transaction.processAssuranceApplicabilityMatrix.findFirst({
        where: { organizationId: input.organizationId, id: input.matrixId },
      });

      if (existingMatrix) {
        return;
      }

      await transaction.processAssuranceApplicabilityMatrix.create({
        data: {
          id: input.matrixId,
          organizationId: input.organizationId,
          pilotId: input.pilotId,
          version: input.matrixVersion,
          state: 'DRAFT',
          ownerPersonId: input.matrixOwnerPersonId,
        },
      });

      for (const rule of input.rules) {
        await transaction.processAssuranceApplicabilityRule.create({
          data: {
            id: uuidv7(),
            organizationId: input.organizationId,
            matrixId: input.matrixId,
            ruleKey: rule.id,
            sortOrder: rule.order,
            predicates: rule.predicates,
            requiredDomains: rule.requiredDomains,
            permittedEvidenceTypes: rule.permittedEvidenceTypes,
            defaultAction: rule.defaultAction,
          },
        });
      }
    });
  }

  private toPilot(row: {
    id: string;
    organizationId: string;
    projectId: string;
    displayKey: string;
    dataClassification: StoredPilot['dataClassification'];
    retentionMethod: string;
    currentManifestId: string | null;
    version: number;
  }): StoredPilot {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      displayKey: row.displayKey,
      dataClassification: row.dataClassification,
      retentionMethod: row.retentionMethod,
      currentManifestId: row.currentManifestId,
      version: row.version,
    };
  }

  private toIdentity(row: {
    id: string;
    organizationId: string;
    identityKey: string;
    designationSystem: string;
    designation: string;
    gradeVariant: string | null;
    governingSpecFamily: string | null;
    governingSpecRevision: string;
    productForm: string | null;
    condition: string | null;
    manufacturingRoute: string | null;
    fieldClassifications: unknown;
    revision: number;
  }): StoredMaterialIdentity {
    return {
      id: row.id,
      organizationId: row.organizationId,
      identityKey: row.identityKey,
      designationSystem: row.designationSystem,
      designation: row.designation,
      gradeVariant: row.gradeVariant,
      governingSpecFamily: row.governingSpecFamily,
      governingSpecRevision: row.governingSpecRevision,
      productForm: row.productForm,
      condition: row.condition,
      manufacturingRoute: row.manufacturingRoute,
      fieldClassifications: (row.fieldClassifications ?? {}) as Record<string, string>,
      revision: row.revision,
    };
  }

  private toMatrix(row: {
    id: string;
    organizationId: string;
    pilotId: string;
    version: number;
    reviewRevision: number;
    state: StoredMatrix['state'];
    ownerPersonId: string;
    firstReviewerPersonId: string | null;
    secondReviewerPersonId: string | null;
    rules: Array<{
      ruleKey: string;
      sortOrder: number;
      predicates: unknown;
      requiredDomains: unknown;
      permittedEvidenceTypes: unknown;
      defaultAction: string;
    }>;
  }): StoredMatrix {
    const rules: ApplicabilityRule[] = row.rules.map((rule) =>
      ApplicabilityRuleSchema.parse({
        id: rule.ruleKey,
        order: rule.sortOrder,
        predicates: rule.predicates,
        requiredDomains: rule.requiredDomains,
        permittedEvidenceTypes: rule.permittedEvidenceTypes,
        defaultAction: rule.defaultAction,
      }),
    );

    return {
      id: row.id,
      organizationId: row.organizationId,
      pilotId: row.pilotId,
      version: row.version,
      reviewRevision: row.reviewRevision,
      state: row.state,
      ownerPersonId: row.ownerPersonId,
      firstReviewerPersonId: row.firstReviewerPersonId,
      secondReviewerPersonId: row.secondReviewerPersonId,
      rules,
    };
  }

  private toEvaluation(
    row: {
      id: string;
      organizationId: string;
      pilotId: string;
      caseId?: string | null;
      caseRevision?: number | null;
      lotId?: string | null;
      containerId?: string | null;
      sampleId?: string | null;
      transferAssessmentId?: string | null;
      envelopeId?: string | null;
      runId?: string | null;
      readinessReviewId?: string | null;
      qualificationPackageId?: string | null;
      validity?: StoredEvaluation['validity'];
      matrixId: string | null;
      matrixVersion: number | null;
      manifestId: string | null;
      evaluatorPersonId: string;
      snapshotSha256: string;
      snapshot: unknown;
      result: unknown;
    },
    snapshot?: GateSnapshot,
    result?: GateEvaluationResult,
  ): StoredEvaluation {
    const rawGate = (row.snapshot as { gate?: unknown } | null)?.gate;
    const parsedSnapshot =
      snapshot ??
      (rawGate === 'G2'
        ? (G2GateSnapshotSchema.parse(row.snapshot) as unknown as GateSnapshot)
        : rawGate === 'G3'
          ? (G3GateSnapshotSchema.parse(row.snapshot) as unknown as GateSnapshot)
          : (row.snapshot as { gate?: unknown; feedstockContext?: unknown })?.gate === 'G1' &&
              (row.snapshot as { feedstockContext?: unknown })?.feedstockContext
            ? FeedstockG1SnapshotSchema.parse(row.snapshot)
            : GateSnapshotSchema.parse(row.snapshot));
    return {
      id: row.id,
      organizationId: row.organizationId,
      pilotId: row.pilotId,
      caseId: row.caseId ?? null,
      caseRevision: row.caseRevision ?? null,
      lotId: row.lotId ?? null,
      containerId: row.containerId ?? null,
      sampleId: row.sampleId ?? null,
      transferAssessmentId: row.transferAssessmentId ?? null,
      envelopeId: row.envelopeId ?? null,
      runId: row.runId ?? null,
      readinessReviewId: row.readinessReviewId ?? null,
      qualificationPackageId: row.qualificationPackageId ?? null,
      validity: row.validity ?? 'VALID',
      matrixId: row.matrixId,
      matrixVersion: row.matrixVersion,
      manifestId: row.manifestId,
      evaluatorPersonId: row.evaluatorPersonId,
      snapshotSha256: row.snapshotSha256,
      snapshot: parsedSnapshot,
      result: result ?? GateEvaluationResultSchema.parse(row.result),
    };
  }

  private toApproval(row: {
    id: string;
    actorPersonId: string;
    actorSessionId: string | null;
    seat?: AuthoritySeatKey | null;
    roleContext?: string | null;
    decision: StoredApproval['decision'];
    targetRevision: number;
  }): StoredApproval {
    return {
      id: row.id,
      actorPersonId: row.actorPersonId,
      actorSessionId: row.actorSessionId,
      seat: row.seat ?? null,
      roleContext: row.roleContext ?? null,
      decision: row.decision,
      targetRevision: row.targetRevision,
    };
  }

  private toCase(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    function: string;
    criticality: StoredApplicationCase['criticality'];
    substrate: string;
    substrateCondition: string;
    geometryAccess: string;
    environment: string;
    requiredProperties: string;
    finishingInspection: string;
    assumptions: unknown;
    analogues: unknown;
    requirementsBaselineRevisionId: string;
    state: StoredApplicationCase['state'];
    revision: number;
    frozenSnapshot: unknown;
    frozenSnapshotSha256: string | null;
    frozenAt: Date | null;
    frozenByPersonId: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): StoredApplicationCase {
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
      assumptions: zArray(ApplicationAssumptionSchema, row.assumptions),
      analogues: zArray(ApplicationAnalogueSchema, row.analogues),
      requirementsBaselineRevisionId: row.requirementsBaselineRevisionId,
      state: row.state,
      revision: row.revision,
      frozenSnapshot:
        row.frozenSnapshot && typeof row.frozenSnapshot === 'object'
          ? (row.frozenSnapshot as Record<string, unknown>)
          : null,
      frozenSnapshotSha256: row.frozenSnapshotSha256,
      frozenAt: row.frozenAt ? row.frozenAt.toISOString() : null,
      frozenByPersonId: row.frozenByPersonId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDisposition(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    caseId: string;
    caseRevision: number;
    outcome: StoredDisposition['outcome'];
    analogueLinks: unknown;
    claims: unknown;
    limits: unknown;
    validity: StoredDisposition['validity'];
    invalidationTriggers: unknown;
    invalidationReason: string | null;
    invalidatedAt: Date | null;
    gateEvaluationId: string;
    technicalApprovalEventId: string | null;
    createdByPersonId: string;
    createdSessionId: string;
    createdAt: Date;
  }): StoredDisposition {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      caseId: row.caseId,
      caseRevision: row.caseRevision,
      outcome: row.outcome,
      analogueLinks: zArray(ApplicationAnalogueSchema, row.analogueLinks),
      claims: zArray(FeasibilityClaimSchema, row.claims),
      limits: zArray(FeasibilityLimitSchema, row.limits),
      validity: row.validity,
      invalidationTriggers: Array.isArray(row.invalidationTriggers)
        ? row.invalidationTriggers.filter((value): value is string => typeof value === 'string')
        : [],
      invalidationReason: row.invalidationReason,
      invalidatedAt: row.invalidatedAt ? row.invalidatedAt.toISOString() : null,
      gateEvaluationId: row.gateEvaluationId,
      technicalApprovalEventId: row.technicalApprovalEventId,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdByPersonId: row.createdByPersonId,
      createdSessionId: row.createdSessionId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toGap(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    caseId: string | null;
    lotId?: string | null;
    containerId?: string | null;
    passportId?: string | null;
    transferAssessmentId?: string | null;
    envelopeId?: string | null;
    runId?: string | null;
    dispositionId: string | null;
    gateEvaluationId: string | null;
    origin: StoredGap['origin'];
    domain: string | null;
    code: string;
    message: string;
    ownerSeat: AuthoritySeatKey;
    ownerPersonId: string | null;
    state: StoredGap['state'];
    createdAt: Date;
  }): StoredGap {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      caseId: row.caseId,
      lotId: row.lotId ?? null,
      containerId: row.containerId ?? null,
      passportId: row.passportId ?? null,
      transferAssessmentId: row.transferAssessmentId ?? null,
      envelopeId: row.envelopeId ?? null,
      runId: row.runId ?? null,
      dispositionId: row.dispositionId,
      gateEvaluationId: row.gateEvaluationId,
      origin: row.origin,
      domain: row.domain,
      code: row.code,
      message: row.message,
      ownerSeat: row.ownerSeat,
      ownerPersonId: row.ownerPersonId,
      state: row.state,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toGapWorkItem(
    row: {
      id: string;
      organizationId: string;
      projectId: string;
      gapId: string;
      workItemId: string;
      createdAt: Date;
    },
    workItemDisplayId: string,
  ): StoredGapWorkItem {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      gapId: row.gapId,
      workItemId: row.workItemId,
      workItemDisplayId,
      linkType: 'CLOSURE_ACTION',
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toArtifact(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    caseId: string | null;
    dispositionId: string | null;
    passportId?: string | null;
    lotId?: string | null;
    containerId?: string | null;
    transferAssessmentId?: string | null;
    envelopeId?: string | null;
    runId?: string | null;
    kind: StoredIssuedArtifact['kind'];
    generatorVersion: string;
    content: Uint8Array;
    contentSha256: string;
    inputSnapshot: unknown;
    inputSnapshotSha256: string;
    approvalState: string;
    dataClassification: StoredIssuedArtifact['dataClassification'];
    createdAt: Date;
  }): StoredIssuedArtifact {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      caseId: row.caseId,
      dispositionId: row.dispositionId,
      passportId: row.passportId ?? null,
      lotId: row.lotId ?? null,
      containerId: row.containerId ?? null,
      transferAssessmentId: row.transferAssessmentId ?? null,
      envelopeId: row.envelopeId ?? null,
      runId: row.runId ?? null,
      kind: row.kind,
      generatorVersion: row.generatorVersion,
      content: row.content,
      contentSha256: row.contentSha256,
      inputSnapshot:
        row.inputSnapshot && typeof row.inputSnapshot === 'object'
          ? (row.inputSnapshot as Record<string, unknown>)
          : {},
      inputSnapshotSha256: row.inputSnapshotSha256,
      approvalState: row.approvalState,
      dataClassification: row.dataClassification,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listCharacterizationMethods(organizationId: string): Promise<CharacterizationMethod[]> {
    const rows = await this.prisma.characterizationMethod.findMany({
      where: { organizationId },
      orderBy: { methodKey: 'asc' },
    });
    return rows.map((row) => this.toMethod(row));
  }

  async seedCharacterizationMethods(
    organizationId: string,
    methods: CharacterizationMethod[],
  ): Promise<void> {
    for (const method of methods) {
      await this.prisma.characterizationMethod.upsert({
        where: { organizationId_methodKey: { organizationId, methodKey: method.methodKey } },
        create: {
          id: method.id,
          organizationId,
          methodKey: method.methodKey,
          family: method.family,
          domain: method.domain,
          displayName: method.displayName,
          defaultUnits: method.defaultUnits,
        },
        update: {},
      });
    }
  }

  async createProduct(
    input: Parameters<ProcessAssuranceStore['createProduct']>[0],
  ): Promise<FeedstockProduct> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.product',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await transaction.feedstockProduct.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            materialIdentityId: input.materialIdentityId,
            materialIdentityKey: input.materialIdentityKey,
            designation: input.designation,
            displayKey: input.displayKey,
            supplierName: input.supplierName,
            supplierSite: input.supplierSite,
            packaging: input.packaging,
            dataRights: input.dataRights,
            isCandidate: input.isCandidate,
            isNewProduct: input.isNewProduct,
            supplierChanged: input.supplierChanged,
            manufacturingRouteChanged: input.manufacturingRouteChanged,
            fieldClassifications: input.fieldClassifications,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'FeedstockProduct',
          objectId: created.id,
          summary: 'Created a feedstock product.',
          details: { displayKey: input.displayKey, materialIdentityKey: input.materialIdentityKey },
        });
        return { result: this.toProduct(created), resultRef: created.id };
      },
    );
  }

  async findProduct(organizationId: string, productId: string): Promise<FeedstockProduct | null> {
    const row = await this.prisma.feedstockProduct.findFirst({
      where: { organizationId, id: productId },
    });
    return row ? this.toProduct(row) : null;
  }

  async listProducts(organizationId: string, pilotId: string): Promise<FeedstockProduct[]> {
    const rows = await this.prisma.feedstockProduct.findMany({
      where: { organizationId, pilotId },
      orderBy: { displayKey: 'asc' },
    });
    return rows.map((row) => this.toProduct(row));
  }

  async receiveLot(
    input: Parameters<ProcessAssuranceStore['receiveLot']>[0],
  ): Promise<FeedstockLot> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.lot.receive',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const product = await transaction.feedstockProduct.findFirst({
          where: { organizationId: input.organizationId, id: input.productId },
        });
        if (!product) {
          throw new ForgeOpsError('NOT_FOUND', 'The feedstock product is unavailable.');
        }
        if (product.projectId !== input.projectId || product.pilotId !== input.pilotId) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'A received lot must use a product from the same project and pilot.',
          );
        }
        const operationId = uuidv7();
        await transaction.feedstockGenealogyOperation.create({
          data: {
            id: operationId,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            type: 'RECEIVED',
            payload: { productId: input.productId, displayKey: input.displayKey },
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
          },
        });
        const created = await transaction.feedstockLot.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            productId: product.id,
            materialIdentityId: product.materialIdentityId,
            materialIdentityKey: product.materialIdentityKey,
            displayKey: input.displayKey,
            originOperation: 'RECEIVED',
            originOperationId: operationId,
            supplierLotCode: input.supplierLotCode,
            receivedAt: input.receivedAt,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'FeedstockLot',
          objectId: created.id,
          summary: 'Received a feedstock lot.',
          details: { displayKey: input.displayKey, productId: product.id },
        });
        return { result: this.toLot(created), resultRef: created.id };
      },
    );
  }

  async findLot(organizationId: string, lotId: string): Promise<FeedstockLot | null> {
    const row = await this.prisma.feedstockLot.findFirst({ where: { organizationId, id: lotId } });
    return row ? this.toLot(row) : null;
  }

  async listLots(organizationId: string, pilotId: string): Promise<FeedstockLot[]> {
    const rows = await this.prisma.feedstockLot.findMany({
      where: { organizationId, pilotId },
      orderBy: { displayKey: 'asc' },
    });
    return rows.map((row) => this.toLot(row));
  }

  async listGenealogyEdges(
    organizationId: string,
    lotId: string,
  ): Promise<FeedstockGenealogyEdge[]> {
    const rows = await this.prisma.feedstockGenealogyEdge.findMany({
      where: { organizationId, descendantLotId: lotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toEdge(row));
  }

  async mintGenealogyLots(
    input: Parameters<ProcessAssuranceStore['mintGenealogyLots']>[0],
  ): Promise<FeedstockLot[]> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: `process-assurance.feedstock.lot.${input.operationType.toLowerCase()}`,
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        if (input.inputLotIds.includes(input.outputLots[0]?.id ?? '')) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'A lot cannot be its own ancestor; genealogy operations mint new objects.',
          );
        }
        const parents = await transaction.feedstockLot.findMany({
          where: { organizationId: input.organizationId, id: { in: input.inputLotIds } },
        });
        if (parents.length !== input.inputLotIds.length) {
          throw new ForgeOpsError('NOT_FOUND', 'One or more input lots are unavailable.');
        }
        if (
          parents.some((lot) => lot.projectId !== input.projectId || lot.pilotId !== input.pilotId)
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'Genealogy operations cannot cross project or pilot boundaries.',
          );
        }
        const identityKeys = new Set(parents.map((lot) => lot.materialIdentityId));
        if (identityKeys.size !== 1) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'Genealogy cannot mix distinct material identities.',
          );
        }
        await transaction.feedstockGenealogyOperation.create({
          data: {
            id: input.operationId,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            type: input.operationType,
            payload: asJson(input.operationPayload),
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
          },
        });
        const createdLots: FeedstockLot[] = [];
        for (const output of input.outputLots) {
          const created = await transaction.feedstockLot.create({
            data: {
              id: output.id,
              organizationId: input.organizationId,
              projectId: input.projectId,
              pilotId: input.pilotId,
              productId: output.productId,
              materialIdentityId: output.materialIdentityId,
              materialIdentityKey: output.materialIdentityKey,
              displayKey: output.displayKey,
              originOperation: input.operationType,
              originOperationId: input.operationId,
              supplierLotCode: output.supplierLotCode,
              receivedAt: output.receivedAt,
            },
          });
          for (const parent of parents) {
            await transaction.feedstockGenealogyEdge.create({
              data: {
                id: uuidv7(),
                organizationId: input.organizationId,
                operationId: input.operationId,
                operationType: input.operationType,
                ancestorLotId: parent.id,
                descendantLotId: created.id,
              },
            });
            const ancestors = await transaction.feedstockGenealogyEdge.findMany({
              where: { organizationId: input.organizationId, descendantLotId: parent.id },
            });
            for (const ancestor of ancestors) {
              await transaction.feedstockGenealogyEdge.create({
                data: {
                  id: uuidv7(),
                  organizationId: input.organizationId,
                  operationId: input.operationId,
                  operationType: input.operationType,
                  ancestorLotId: ancestor.ancestorLotId,
                  descendantLotId: created.id,
                },
              });
            }
          }
          createdLots.push(this.toLot(created));
        }
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'FeedstockGenealogyOperation',
          objectId: input.operationId,
          summary: `Minted ${input.operationType} genealogy lots.`,
          details: {
            inputLotIds: input.inputLotIds,
            outputLotIds: createdLots.map((lot) => lot.id),
          },
        });
        return { result: createdLots, resultRef: createdLots[0]?.id ?? input.operationId };
      },
    );
  }

  async createContainer(
    input: Parameters<ProcessAssuranceStore['createContainer']>[0],
  ): Promise<FeedstockContainer> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.container',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const lot = await transaction.feedstockLot.findFirst({
          where: { organizationId: input.organizationId, id: input.lotId },
        });
        if (!lot) {
          throw new ForgeOpsError('NOT_FOUND', 'The feedstock lot is unavailable.');
        }
        const created = await transaction.feedstockContainer.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            lotId: lot.id,
            displayKey: input.displayKey,
            status: input.status,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'FeedstockContainer',
          objectId: created.id,
          summary: 'Created a feedstock container with its own status.',
          details: { lotId: lot.id, status: input.status },
        });
        return { result: this.toContainer(created), resultRef: created.id };
      },
    );
  }

  async findContainer(
    organizationId: string,
    containerId: string,
  ): Promise<FeedstockContainer | null> {
    const row = await this.prisma.feedstockContainer.findFirst({
      where: { organizationId, id: containerId },
    });
    return row ? this.toContainer(row) : null;
  }

  async listContainers(organizationId: string, pilotId: string): Promise<FeedstockContainer[]> {
    const rows = await this.prisma.feedstockContainer.findMany({
      where: { organizationId, pilotId },
      orderBy: { displayKey: 'asc' },
    });
    return rows.map((row) => this.toContainer(row));
  }

  async recordCustody(
    input: Parameters<ProcessAssuranceStore['recordCustody']>[0],
  ): Promise<FeedstockContainer> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.custody',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.feedstockContainer.findFirst({
          where: { organizationId: input.organizationId, id: input.containerId },
        });
        if (!current) {
          throw new ForgeOpsError('NOT_FOUND', 'The feedstock container is unavailable.');
        }
        if (current.version !== input.expectedRevision) {
          throw new ForgeOpsError('VERSION_CONFLICT', 'Container revision does not match.');
        }
        const recordedAt = new Date();
        await transaction.containerCustodyEvent.create({
          data: {
            id: input.eventId,
            organizationId: input.organizationId,
            projectId: current.projectId,
            pilotId: current.pilotId,
            containerId: current.id,
            custodyHolderPersonId: input.custodyHolderPersonId,
            custodyLocation: input.custodyLocation,
            recordedAt,
            recordedByPersonId: input.actorPersonId,
            recordedSessionId: input.actorSessionId,
          },
        });
        const updated = await transaction.feedstockContainer.update({
          where: { id: current.id },
          data: {
            custodyHolderPersonId: input.custodyHolderPersonId,
            custodyLocation: input.custodyLocation,
            custodyRecordedAt: recordedAt,
            version: { increment: 1 },
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'FeedstockContainer',
          objectId: updated.id,
          summary: 'Recorded container custody on the container, not the lot.',
          details: { custodyHolderPersonId: input.custodyHolderPersonId },
        });
        return { result: this.toContainer(updated), resultRef: updated.id };
      },
    );
  }

  async listCustodyEvents(
    organizationId: string,
    containerId: string,
  ): Promise<ContainerCustodyEvent[]> {
    const rows = await this.prisma.containerCustodyEvent.findMany({
      where: { organizationId, containerId },
      orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => this.toCustodyEvent(row));
  }

  async recordExposure(
    input: Parameters<ProcessAssuranceStore['recordExposure']>[0],
  ): Promise<ExposureEvent> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.exposure',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const container = await transaction.feedstockContainer.findFirst({
          where: { organizationId: input.organizationId, id: input.containerId },
        });
        if (!container) {
          throw new ForgeOpsError('NOT_FOUND', 'The feedstock container is unavailable.');
        }
        const created = await transaction.exposureEvent.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            containerId: container.id,
            kind: input.kind,
            occurredAt: input.occurredAt,
            details: input.details,
            recordedByPersonId: input.actorPersonId,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'ExposureEvent',
          objectId: created.id,
          summary: 'Recorded a container exposure event.',
          details: { containerId: container.id, kind: input.kind },
        });
        return { result: this.toExposure(created), resultRef: created.id };
      },
    );
  }

  async listExposures(organizationId: string, containerId: string): Promise<ExposureEvent[]> {
    const rows = await this.prisma.exposureEvent.findMany({
      where: { organizationId, containerId },
      orderBy: { occurredAt: 'desc' },
    });
    return rows.map((row) => this.toExposure(row));
  }

  async createSample(
    input: Parameters<ProcessAssuranceStore['createSample']>[0],
  ): Promise<PowderSample> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.sample',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const container = await transaction.feedstockContainer.findFirst({
          where: { organizationId: input.organizationId, id: input.containerId },
        });
        if (!container) {
          throw new ForgeOpsError('NOT_FOUND', 'The feedstock container is unavailable.');
        }
        const lot = await transaction.feedstockLot.findFirst({
          where: { organizationId: input.organizationId, id: container.lotId },
        });
        if (!lot) {
          throw new ForgeOpsError('NOT_FOUND', 'The container lot is unavailable.');
        }
        const method = await transaction.characterizationMethod.findFirst({
          where: { organizationId: input.organizationId, id: input.methodId },
        });
        if (!method || method.family !== 'SAMPLING_RECORD' || method.domain !== 'SAMPLING') {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'A sample must cite a registered SAMPLING_RECORD method in the SAMPLING domain.',
          );
        }
        if (
          container.projectId !== input.projectId ||
          container.pilotId !== input.pilotId ||
          lot.projectId !== input.projectId ||
          lot.pilotId !== input.pilotId
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'Sample, container, lot, project, and pilot boundaries must match.',
          );
        }
        const created = await transaction.powderSample.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            lotId: lot.id,
            containerId: container.id,
            materialIdentityId: lot.materialIdentityId,
            displayKey: input.displayKey,
            representative: input.representative,
            samplingEventAt: input.samplingEventAt,
            methodId: input.methodId,
            sampledByPersonId: input.actorPersonId,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'PowderSample',
          objectId: created.id,
          summary: 'Recorded a powder sample on a container.',
          details: { containerId: container.id, representative: input.representative },
        });
        return { result: this.toSample(created), resultRef: created.id };
      },
    );
  }

  async findSample(organizationId: string, sampleId: string): Promise<PowderSample | null> {
    const row = await this.prisma.powderSample.findFirst({
      where: { organizationId, id: sampleId },
    });
    return row ? this.toSample(row) : null;
  }

  async listSamples(organizationId: string, containerId: string): Promise<PowderSample[]> {
    const rows = await this.prisma.powderSample.findMany({
      where: { organizationId, containerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => this.toSample(row));
  }

  async createCharacterizationResult(
    input: Parameters<ProcessAssuranceStore['createCharacterizationResult']>[0],
  ): Promise<CharacterizationResult> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.characterize',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const sample = await transaction.powderSample.findFirst({
          where: { organizationId: input.organizationId, id: input.sampleId },
        });
        if (!sample) {
          throw new ForgeOpsError('NOT_FOUND', 'The powder sample is unavailable.');
        }
        const lot = await transaction.feedstockLot.findFirst({
          where: { organizationId: input.organizationId, id: sample.lotId },
        });
        const method = await transaction.characterizationMethod.findFirst({
          where: { organizationId: input.organizationId, id: input.methodId },
        });
        if (!lot || !method) {
          throw new ForgeOpsError(
            'NOT_FOUND',
            'The lot or characterization method is unavailable.',
          );
        }
        if (method.domain !== input.domain) {
          throw new ForgeOpsError(
            'NON_COMPARABLE',
            'The characterization method domain does not match the result domain.',
          );
        }
        if (input.evidenceType === 'ASSUMED' && input.validity === 'VERIFIED') {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'ASSUMED evidence cannot become verified or measured.',
          );
        }
        const created = await transaction.characterizationResult.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            methodId: method.id,
            methodKey: method.methodKey,
            methodFamily: method.family,
            sampleId: sample.id,
            containerId: sample.containerId,
            lotId: sample.lotId,
            materialIdentityId: sample.materialIdentityId,
            materialIdentityKey: lot.materialIdentityKey,
            domain: input.domain,
            evidenceType: input.evidenceType,
            pinKind: input.pinKind,
            validity: input.validity,
            dataClassification: 'SYNTHETIC',
            sourcePath: input.sourcePath,
            rawAssetSha256: input.rawAssetSha256,
            instrumentId: input.instrumentId,
            laboratoryId: input.laboratoryId,
            payload: asJson(input.payload),
            basis: input.basis,
            units: input.units,
            confidence: input.confidence,
            reviewerPersonId: input.reviewerPersonId,
            reviewedAt: input.reviewerPersonId ? new Date() : null,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
            realWorldAuthority: false,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.characterize',
          objectType: 'CharacterizationResult',
          objectId: created.id,
          summary: 'Recorded a characterization result.',
          details: {
            domain: input.domain,
            evidenceType: input.evidenceType,
            sourcePath: input.sourcePath,
          },
        });
        return { result: this.toResult(created), resultRef: created.id };
      },
    );
  }

  async findResult(
    organizationId: string,
    resultId: string,
  ): Promise<CharacterizationResult | null> {
    const row = await this.prisma.characterizationResult.findFirst({
      where: { organizationId, id: resultId },
    });
    return row ? this.toResult(row) : null;
  }

  async listResults(organizationId: string, sampleId: string): Promise<CharacterizationResult[]> {
    const rows = await this.prisma.characterizationResult.findMany({
      where: { organizationId, sampleId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toResult(row));
  }

  async persistG1Result(input: Parameters<ProcessAssuranceStore['persistG1Result']>[0]): Promise<{
    evaluation: StoredEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }> {
    const released = await this.findReleasedMatrix(input.organizationId, input.pilotId);
    if (!released) {
      throw new ForgeOpsError('GATE_FAILED', 'A released applicability matrix is required for G1.');
    }
    const submitted = FeedstockG1SnapshotSchema.parse(input.evaluation.snapshot);
    const live = await this.buildLiveG1(input.organizationId, input.containerId, submitted);
    const snapshot = live.snapshot;
    const recomputed = mergeG1Evaluation(
      evaluateG1({ snapshot, rules: released.rules }),
      live.builderGaps,
    );
    if (
      snapshot.gate !== 'G1' ||
      hashCanonicalJson(snapshot) !== input.evaluation.snapshotSha256 ||
      hashCanonicalJson(recomputed) !== hashCanonicalJson(input.evaluation.result) ||
      live.lot.id !== input.lotId ||
      live.container.id !== input.containerId
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'The G1 result or snapshot digest does not match deterministic evaluation of live records.',
      );
    }

    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.g1',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await transaction.processAssuranceGateEvaluation.create({
          data: {
            id: input.evaluation.id,
            organizationId: input.organizationId,
            pilotId: input.pilotId,
            lotId: input.lotId,
            containerId: input.containerId,
            sampleId: input.sampleId,
            matrixId: released.id,
            matrixVersion: released.version,
            manifestId: input.evaluation.manifestId,
            evaluatorPersonId: input.evaluation.evaluatorPersonId,
            evaluatorSessionId: input.evaluation.evaluatorSessionId,
            gate: recomputed.gate,
            status: recomputed.status,
            snapshotSha256: input.evaluation.snapshotSha256,
            snapshot,
            result: recomputed,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.gate.evaluate',
          objectType: 'ProcessAssuranceGateEvaluation',
          objectId: created.id,
          summary: 'Recorded a G1 evaluation against persisted feedstock records.',
          details: {
            containerId: input.containerId,
            snapshotSha256: input.evaluation.snapshotSha256,
            status: recomputed.status,
          },
        });
        const gaps: StoredGap[] = [];
        const workItems: StoredGapWorkItem[] = [];
        if (input.persistGaps) {
          const priorOpenGaps = await transaction.processAssuranceGap.findMany({
            where: {
              organizationId: input.organizationId,
              containerId: input.containerId,
              origin: 'GATE_EVALUATION',
              state: 'OPEN',
            },
            include: {
              workItems: { include: { workItem: true }, orderBy: { createdAt: 'asc' }, take: 1 },
            },
          });
          if (priorOpenGaps.length > 0) {
            await transaction.processAssuranceGap.updateMany({
              where: { id: { in: priorOpenGaps.map((gap) => gap.id) }, state: 'OPEN' },
              data: { state: 'SUPERSEDED' },
            });
          }
          for (const spec of recomputed.gaps) {
            const existingGap = priorOpenGaps.find((gap) => gap.code === spec.code);
            const createdGap = await this.createGapWithWorkItem(transaction, {
              organizationId: input.organizationId,
              projectId: input.projectId,
              pilotId: input.pilotId,
              lotId: input.lotId,
              containerId: input.containerId,
              gateEvaluationId: created.id,
              origin: 'GATE_EVALUATION',
              domain: spec.domain,
              code: spec.code,
              message: spec.message,
              ownerSeat: ownerSeatForGapCode(spec.code),
              ownerPersonId: input.gapOwnerPersonIds[ownerSeatForGapCode(spec.code)] ?? null,
              actorPersonId: input.actorPersonId,
              actorSessionId: input.actorSessionId,
              ...(existingGap?.workItems[0]?.workItem
                ? { existingWorkItem: existingGap.workItems[0].workItem }
                : {}),
            });
            gaps.push(createdGap.gap);
            workItems.push(createdGap.workItem);
          }
        }
        return {
          result: {
            evaluation: this.toEvaluation(created, snapshot, recomputed),
            gaps,
            workItems,
          },
          resultRef: created.id,
        };
      },
    );
  }

  async createWaiver(
    input: Parameters<ProcessAssuranceStore['createWaiver']>[0],
  ): Promise<FeedstockWaiver> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.waiver',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await transaction.feedstockWaiver.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            lotId: input.lotId,
            containerId: input.containerId,
            sampleId: input.sampleId,
            domain: input.domain,
            rationale: input.rationale,
            residualRisk: input.residualRisk,
            expiry: input.expiry,
            reopeningTriggers: input.reopeningTriggers,
            setsFieldVerified: false,
            createdByPersonId: input.actorPersonId,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.feedstock.manage',
          objectType: 'FeedstockWaiver',
          objectId: created.id,
          summary: 'Created a feedstock waiver that does not set any field to VERIFIED.',
          details: { domain: input.domain, setsFieldVerified: false },
        });
        return { result: this.toWaiver(created), resultRef: created.id };
      },
    );
  }

  async issuePassport(
    input: Parameters<ProcessAssuranceStore['issuePassport']>[0],
  ): Promise<{ passport: FeedstockPassport; artifact: StoredIssuedArtifact }> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.feedstock.passport',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const evaluation = await transaction.processAssuranceGateEvaluation.findFirst({
          where: { organizationId: input.organizationId, id: input.evaluationId },
        });
        if (!evaluation || evaluation.gate !== 'G1' || evaluation.validity !== 'VALID') {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'A current valid G1 evaluation is required to issue a feedstock passport.',
          );
        }
        if (evaluation.status !== 'PASS' && evaluation.status !== 'PASS_WITH_CONSTRAINT') {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'The named G1 evaluation is not an eligible passing result.',
          );
        }
        if (
          evaluation.pilotId !== input.pilotId ||
          evaluation.lotId !== input.lotId ||
          evaluation.containerId !== input.containerId ||
          evaluation.sampleId !== input.sampleId
        ) {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'The G1 evaluation does not match the passport pilot, lot, container, and sample.',
          );
        }
        const latestEvaluation = await transaction.processAssuranceGateEvaluation.findFirst({
          where: {
            organizationId: input.organizationId,
            containerId: input.containerId,
            gate: 'G1',
          },
          orderBy: { createdAt: 'desc' },
        });
        if (!latestEvaluation || latestEvaluation.id !== evaluation.id) {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'Only the latest G1 evaluation for a container can issue a passport.',
          );
        }
        const prior = await transaction.feedstockPassport.findFirst({
          where: { organizationId: input.organizationId, containerId: input.containerId },
          orderBy: { revision: 'desc' },
        });
        const created = await transaction.feedstockPassport.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            productId: input.productId,
            lotId: input.lotId,
            containerId: input.containerId,
            sampleId: input.sampleId,
            evaluationId: input.evaluationId,
            displayKey: input.displayKey,
            revision: (prior?.revision ?? 0) + 1,
            snapshot: asJson(input.snapshot),
            snapshotSha256: input.snapshotSha256,
            issuedByPersonId: input.actorPersonId,
            issuedSessionId: input.actorSessionId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        const artifact = await transaction.processAssuranceIssuedArtifact.create({
          data: {
            id: input.artifactId,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            passportId: created.id,
            lotId: input.lotId,
            containerId: input.containerId,
            kind: 'FEEDSTOCK_PASSPORT',
            generatorVersion: input.generatorVersion,
            content: Buffer.from(input.content),
            contentSha256: input.contentSha256,
            inputSnapshot: asJson(input.inputSnapshot),
            inputSnapshotSha256: input.inputSnapshotSha256,
            approvalState: input.approvalState,
            dataClassification: input.dataClassification,
            productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.passport.issue',
          objectType: 'FeedstockPassport',
          objectId: created.id,
          summary: 'Issued a byte-immutable feedstock passport. PILOT / NOT PRODUCTION RELEASE.',
          details: {
            contentSha256: input.contentSha256,
            evaluationId: input.evaluationId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        return {
          result: {
            passport: this.toPassport(created),
            artifact: this.toArtifact(artifact),
          },
          resultRef: created.id,
        };
      },
    );
  }

  async findPassport(
    organizationId: string,
    passportId: string,
  ): Promise<FeedstockPassport | null> {
    const row = await this.prisma.feedstockPassport.findFirst({
      where: { organizationId, id: passportId },
    });
    return row ? this.toPassport(row) : null;
  }

  async listPassports(organizationId: string, pilotId: string): Promise<FeedstockPassport[]> {
    const rows = await this.prisma.feedstockPassport.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toPassport(row));
  }

  async listGapsForContainer(organizationId: string, containerId: string): Promise<StoredGap[]> {
    const rows = await this.prisma.processAssuranceGap.findMany({
      where: { organizationId, containerId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toGap(row));
  }

  async listGapWorkItemsForContainer(
    organizationId: string,
    containerId: string,
  ): Promise<StoredGapWorkItem[]> {
    const gaps = await this.prisma.processAssuranceGap.findMany({
      where: { organizationId, containerId },
      select: { id: true },
    });
    const rows = await this.prisma.processAssuranceGapWorkItem.findMany({
      where: { organizationId, gapId: { in: gaps.map((gap) => gap.id) } },
      include: { workItem: true },
    });
    return rows.map((row) => this.toGapWorkItem(row, row.workItem.displayId));
  }

  async findPassportArtifact(
    organizationId: string,
    passportId: string,
  ): Promise<StoredIssuedArtifact | null> {
    const row = await this.prisma.processAssuranceIssuedArtifact.findFirst({
      where: { organizationId, passportId, kind: 'FEEDSTOCK_PASSPORT' },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.toArtifact(row) : null;
  }

  private async buildLiveG1(
    organizationId: string,
    containerId: string,
    submitted: FeedstockG1Snapshot,
  ): Promise<{
    snapshot: FeedstockG1Snapshot;
    builderGaps: ReturnType<typeof buildG1SnapshotFromRecords>['builderGaps'];
    lot: FeedstockLot;
    container: FeedstockContainer;
  }> {
    const container = await this.findContainer(organizationId, containerId);
    if (!container) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock container is unavailable.');
    }
    const lot = await this.findLot(organizationId, container.lotId);
    const product = lot ? await this.findProduct(organizationId, lot.productId) : null;
    if (!lot || !product) {
      throw new ForgeOpsError('NOT_FOUND', 'The feedstock lot or product is unavailable.');
    }
    const samples = await this.listSamples(organizationId, container.id);
    const sample = selectCurrentPowderSample(samples);
    const [exposures, custodyEvents] = await Promise.all([
      this.listExposures(organizationId, container.id),
      this.listCustodyEvents(organizationId, container.id),
    ]);
    const results = sample ? await this.listResults(organizationId, sample.id) : [];
    const [methods, released, pilot, identities, materialsAuthority, qualityAuthority] =
      await Promise.all([
        this.listCharacterizationMethods(organizationId),
        this.findReleasedMatrix(organizationId, lot.pilotId),
        this.findPilot(organizationId, lot.pilotId),
        this.listMaterialIdentities(organizationId),
        this.findSeat(organizationId, lot.pilotId, 'MATERIALS'),
        this.findSeat(organizationId, lot.pilotId, 'QUALITY'),
      ]);
    const materialIdentity = identities.find((identity) => identity.id === lot.materialIdentityId);
    if (!released || !pilot || !materialIdentity) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'Live G1 evaluation requires its released authority pack, pilot, and material identity.',
      );
    }
    const built = buildG1SnapshotFromRecords({
      product,
      lot,
      container,
      custodyEvents,
      sample,
      exposures,
      results,
      methods,
      criticality: submitted.criticality,
      intendedEvidenceUse: submitted.intendedEvidenceUse ?? 'DEVELOPMENT',
      invokedRequirements: submitted.invokedRequirements,
      dataClassification: pilot.dataClassification,
      governingSpecRevision: materialIdentity.governingSpecRevision,
      requirementsAuthorityPresent: true,
      materialsAuthorityPresent: materialsAuthority !== null,
      qualityAuthorityPresent: qualityAuthority !== null,
      asOf: submitted.feedstockContext.asOf,
    });
    return { snapshot: built.snapshot, builderGaps: built.builderGaps, lot, container };
  }

  async findLatestG1ForContainer(
    organizationId: string,
    containerId: string,
  ): Promise<StoredEvaluation | null> {
    const row = await this.prisma.processAssuranceGateEvaluation.findFirst({
      where: { organizationId, containerId, gate: 'G1' },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.toEvaluation(row) : null;
  }

  async findCurrentPassportedG1ForContainer(
    organizationId: string,
    containerId: string,
  ): Promise<StoredEvaluation | null> {
    const row = await this.prisma.processAssuranceGateEvaluation.findFirst({
      where: { organizationId, containerId, gate: 'G1' },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) return null;
    if (row.validity !== 'VALID') return null;
    if (row.status === 'PASS' || row.status === 'PASS_WITH_CONSTRAINT') {
      const passport = await this.prisma.feedstockPassport.findFirst({
        where: {
          organizationId,
          containerId,
          evaluationId: row.id,
          validity: 'VALID',
        },
      });
      if (!passport) {
        return null;
      }
    }
    return this.toEvaluation(row);
  }

  async createEquipmentConfiguration(
    input: Parameters<ProcessAssuranceStore['createEquipmentConfiguration']>[0],
  ): Promise<EquipmentConfiguration> {
    const contentSha256 = hashCanonicalJson({
      cellId: input.cellId,
      machineId: input.machineId,
      gunId: input.gunId,
      nozzleId: input.nozzleId,
      nozzleRevision: input.nozzleRevision,
      feederId: input.feederId,
    });
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.equipment',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await transaction.equipmentConfiguration.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            displayKey: input.displayKey,
            cellId: input.cellId,
            machineId: input.machineId,
            gunId: input.gunId,
            nozzleId: input.nozzleId,
            nozzleRevision: input.nozzleRevision,
            feederId: input.feederId,
            contentSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.manage',
          objectType: 'EquipmentConfiguration',
          objectId: created.id,
          summary: 'Recorded a version-bound equipment configuration.',
          details: { contentSha256 },
        });
        return { result: this.toEquipment(created), resultRef: created.id };
      },
    );
  }

  async findEquipmentConfiguration(
    organizationId: string,
    equipmentId: string,
  ): Promise<EquipmentConfiguration | null> {
    const row = await this.prisma.equipmentConfiguration.findFirst({
      where: { organizationId, id: equipmentId },
    });
    return row ? this.toEquipment(row) : null;
  }

  async listEquipmentConfigurations(
    organizationId: string,
    pilotId: string,
  ): Promise<EquipmentConfiguration[]> {
    const rows = await this.prisma.equipmentConfiguration.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toEquipment(row));
  }

  async createProcessConfiguration(
    input: Parameters<ProcessAssuranceStore['createProcessConfiguration']>[0],
  ): Promise<ProcessConfiguration> {
    const contentSha256 = hashCanonicalJson({
      equipmentConfigurationId: input.equipmentConfigurationId,
      materialIdentityKey: input.materialIdentityKey,
      parameters: input.parameters,
      copiedFromMaterialIdentityKey: input.copiedFromMaterialIdentityKey,
    });
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.configuration',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const [equipment, identity] = await Promise.all([
          transaction.equipmentConfiguration.findFirst({
            where: { organizationId: input.organizationId, id: input.equipmentConfigurationId },
          }),
          transaction.processAssuranceMaterialIdentity.findFirst({
            where: { organizationId: input.organizationId, id: input.materialIdentityId },
          }),
        ]);
        if (
          !equipment ||
          !identity ||
          equipment.projectId !== input.projectId ||
          equipment.pilotId !== input.pilotId ||
          equipment.validity !== 'VALID' ||
          identity.identityKey !== input.materialIdentityKey
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'A process configuration requires current same-pilot equipment and MaterialIdentity bindings.',
          );
        }
        const created = await transaction.processConfiguration.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            equipmentConfigurationId: input.equipmentConfigurationId,
            materialIdentityId: input.materialIdentityId,
            materialIdentityKey: input.materialIdentityKey,
            displayKey: input.displayKey,
            parameters: asJson(input.parameters),
            copiedFromMaterialIdentityKey: input.copiedFromMaterialIdentityKey,
            authority: 'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL',
            contentSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.manage',
          objectType: 'ProcessConfiguration',
          objectId: created.id,
          summary: 'Recorded a material-bound process configuration.',
          details: { materialIdentityKey: input.materialIdentityKey, contentSha256 },
        });
        return { result: this.toProcessConfiguration(created), resultRef: created.id };
      },
    );
  }

  async findProcessConfiguration(
    organizationId: string,
    configurationId: string,
  ): Promise<ProcessConfiguration | null> {
    const row = await this.prisma.processConfiguration.findFirst({
      where: { organizationId, id: configurationId },
    });
    return row ? this.toProcessConfiguration(row) : null;
  }

  async listProcessConfigurations(
    organizationId: string,
    pilotId: string,
  ): Promise<ProcessConfiguration[]> {
    const rows = await this.prisma.processConfiguration.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toProcessConfiguration(row));
  }

  async createRunRecord(
    input: Parameters<ProcessAssuranceStore['createRunRecord']>[0],
  ): Promise<RunRecord> {
    const contentSha256 = hashCanonicalJson({
      equipmentConfigurationId: input.equipmentConfigurationId,
      processConfigurationId: input.processConfigurationId,
      materialIdentityKey: input.materialIdentityKey,
      containerId: input.containerId,
      startedAt: input.startedAt.toISOString(),
    });
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.run',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const [processConfig, equipment, identity, container] = await Promise.all([
          transaction.processConfiguration.findFirst({
            where: { organizationId: input.organizationId, id: input.processConfigurationId },
          }),
          transaction.equipmentConfiguration.findFirst({
            where: { organizationId: input.organizationId, id: input.equipmentConfigurationId },
          }),
          transaction.processAssuranceMaterialIdentity.findFirst({
            where: { organizationId: input.organizationId, id: input.materialIdentityId },
          }),
          input.containerId
            ? transaction.feedstockContainer.findFirst({
                where: { organizationId: input.organizationId, id: input.containerId },
                include: { lot: true },
              })
            : Promise.resolve(null),
        ]);
        if (
          !processConfig ||
          !equipment ||
          !identity ||
          processConfig.materialIdentityKey !== input.materialIdentityKey ||
          identity.identityKey !== input.materialIdentityKey ||
          processConfig.equipmentConfigurationId !== equipment.id ||
          processConfig.projectId !== input.projectId ||
          processConfig.pilotId !== input.pilotId ||
          processConfig.validity !== 'VALID' ||
          equipment.projectId !== input.projectId ||
          equipment.pilotId !== input.pilotId ||
          equipment.validity !== 'VALID' ||
          (input.containerId !== null &&
            (!container ||
              container.projectId !== input.projectId ||
              container.pilotId !== input.pilotId ||
              container.lot.materialIdentityKey !== input.materialIdentityKey))
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'A run requires current same-pilot equipment, process, container, and MaterialIdentity bindings.',
          );
        }
        const created = await transaction.runRecord.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            equipmentConfigurationId: input.equipmentConfigurationId,
            processConfigurationId: input.processConfigurationId,
            materialIdentityId: input.materialIdentityId,
            materialIdentityKey: input.materialIdentityKey,
            containerId: input.containerId,
            displayKey: input.displayKey,
            startedAt: input.startedAt,
            notes: input.notes,
            contentSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.manage',
          objectType: 'RunRecord',
          objectId: created.id,
          summary: 'Recorded a material-bound process run.',
          details: { contentSha256 },
        });
        return { result: this.toRun(created), resultRef: created.id };
      },
    );
  }

  async findRunRecord(organizationId: string, runId: string): Promise<RunRecord | null> {
    const row = await this.prisma.runRecord.findFirst({ where: { organizationId, id: runId } });
    return row ? this.toRun(row) : null;
  }

  async listRunRecords(organizationId: string, pilotId: string): Promise<RunRecord[]> {
    const rows = await this.prisma.runRecord.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toRun(row));
  }

  async createCoupon(input: Parameters<ProcessAssuranceStore['createCoupon']>[0]): Promise<Coupon> {
    const contentSha256 = hashCanonicalJson({
      runId: input.runId,
      materialIdentityKey: input.materialIdentityKey,
      displayKey: input.displayKey,
      substrateNote: input.substrateNote,
    });
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.coupon',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const run = await transaction.runRecord.findFirst({
          where: { organizationId: input.organizationId, id: input.runId },
        });
        if (
          !run ||
          run.projectId !== input.projectId ||
          run.pilotId !== input.pilotId ||
          run.materialIdentityId !== input.materialIdentityId ||
          run.materialIdentityKey !== input.materialIdentityKey ||
          run.validity !== 'VALID'
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'A coupon cannot leave the run material identity.',
          );
        }
        const created = await transaction.coupon.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            runId: input.runId,
            materialIdentityId: input.materialIdentityId,
            materialIdentityKey: input.materialIdentityKey,
            displayKey: input.displayKey,
            substrateNote: input.substrateNote,
            contentSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.manage',
          objectType: 'Coupon',
          objectId: created.id,
          summary: 'Recorded a run-bound coupon.',
          details: { runId: input.runId },
        });
        return { result: this.toCoupon(created), resultRef: created.id };
      },
    );
  }

  async findCoupon(organizationId: string, couponId: string): Promise<Coupon | null> {
    const row = await this.prisma.coupon.findFirst({ where: { organizationId, id: couponId } });
    return row ? this.toCoupon(row) : null;
  }

  async listCouponsForRun(organizationId: string, runId: string): Promise<Coupon[]> {
    const rows = await this.prisma.coupon.findMany({
      where: { organizationId, runId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toCoupon(row));
  }

  async listCouponsForPilot(organizationId: string, pilotId: string): Promise<Coupon[]> {
    const rows = await this.prisma.coupon.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toCoupon(row));
  }

  async createTestResult(
    input: Parameters<ProcessAssuranceStore['createTestResult']>[0],
  ): Promise<TestResult> {
    const contentSha256 = hashCanonicalJson({
      couponId: input.couponId,
      materialIdentityId: input.materialIdentityId,
      materialIdentityKey: input.materialIdentityKey,
      displayKey: input.displayKey,
      methodKey: input.methodKey,
      evidenceType: input.evidenceType,
      pinKind: input.pinKind,
      response: input.response,
      measuredValue: input.measuredValue,
      unit: input.unit,
      source: input.source,
    });
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.test',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const coupon = await transaction.coupon.findFirst({
          where: { organizationId: input.organizationId, id: input.couponId },
        });
        if (
          !coupon ||
          coupon.projectId !== input.projectId ||
          coupon.pilotId !== input.pilotId ||
          coupon.materialIdentityId !== input.materialIdentityId ||
          coupon.materialIdentityKey !== input.materialIdentityKey
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'A test result cannot leave the coupon material identity.',
          );
        }
        const created = await transaction.testResult.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            couponId: input.couponId,
            materialIdentityId: input.materialIdentityId,
            materialIdentityKey: input.materialIdentityKey,
            displayKey: input.displayKey,
            methodKey: input.methodKey,
            evidenceType: input.evidenceType,
            pinKind: input.pinKind,
            validity: 'PENDING_REVIEW',
            approvalEventId: null,
            response: input.response,
            measuredValue: input.measuredValue,
            unit: input.unit,
            source: input.source,
            inferred: false,
            contentSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.manage',
          objectType: 'TestResult',
          objectId: created.id,
          summary: 'Recorded a coupon-bound test result.',
          details: { couponId: input.couponId },
        });
        return { result: this.toTestResult(created), resultRef: created.id };
      },
    );
  }

  async findTestResult(organizationId: string, resultId: string): Promise<TestResult | null> {
    const row = await this.prisma.testResult.findFirst({ where: { organizationId, id: resultId } });
    return row ? this.toTestResult(row) : null;
  }

  async applyTestResultReview(
    input: Parameters<ProcessAssuranceStore['applyTestResultReview']>[0],
  ): Promise<TestResult> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.test.review',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.testResult.findFirst({
          where: { organizationId: input.organizationId, id: input.resultId },
        });
        if (!current || current.validity !== 'PENDING_REVIEW') {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'Only a pending test result can receive a review decision.',
          );
        }
        if (current.createdByPersonId === input.actorPersonId) {
          throw new ForgeOpsError(
            'TRANSITION_NOT_AUTHORIZED',
            'A test result requires review by a person independent of its creator.',
          );
        }
        const approval = await transaction.approvalEvent.findFirst({
          where: {
            organizationId: input.organizationId,
            id: input.approvalEventId,
            targetType: 'TestResult',
            targetId: current.id,
            targetRevision: 1,
            actorPersonId: input.actorPersonId,
            seat: 'TECHNICAL',
            decision: input.decision,
          },
        });
        if (!approval) {
          throw new ForgeOpsError(
            'TRANSITION_NOT_AUTHORIZED',
            'The test review requires its authenticated TECHNICAL approval event.',
          );
        }
        const updated = await transaction.testResult.update({
          where: { id: current.id },
          data: {
            validity: input.decision === 'APPROVE' ? 'VERIFIED' : 'INVALID',
            approvalEventId: approval.id,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.test.review',
          objectType: 'TestResult',
          objectId: updated.id,
          summary: 'Applied an authenticated TECHNICAL review to a test result.',
          details: { decision: input.decision, approvalEventId: approval.id },
        });
        return { result: this.toTestResult(updated), resultRef: updated.id };
      },
    );
  }

  async listTestResultsForCoupon(organizationId: string, couponId: string): Promise<TestResult[]> {
    const rows = await this.prisma.testResult.findMany({
      where: { organizationId, couponId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toTestResult(row));
  }

  async listTestResultsForPilot(organizationId: string, pilotId: string): Promise<TestResult[]> {
    const rows = await this.prisma.testResult.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toTestResult(row));
  }

  async createDoePlan(
    input: Parameters<ProcessAssuranceStore['createDoePlan']>[0],
  ): Promise<DoePlan> {
    const contentSha256 = hashCanonicalJson({
      materialIdentityKey: input.materialIdentityKey,
      literatureOrModelOnly: input.literatureOrModelOnly,
      notes: input.notes,
    });
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.doe',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const created = await transaction.doePlan.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            materialIdentityId: input.materialIdentityId,
            materialIdentityKey: input.materialIdentityKey,
            displayKey: input.displayKey,
            authority: 'NOT_RUN_AUTHORITY',
            literatureOrModelOnly: input.literatureOrModelOnly,
            notes: input.notes,
            contentSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.manage',
          objectType: 'DoePlan',
          objectId: created.id,
          summary: 'Recorded a DOE plan that is not run authority.',
          details: { authority: 'NOT_RUN_AUTHORITY' },
        });
        return { result: this.toDoePlan(created), resultRef: created.id };
      },
    );
  }

  async listDoePlans(organizationId: string, pilotId: string): Promise<DoePlan[]> {
    const rows = await this.prisma.doePlan.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toDoePlan(row));
  }

  async createTransferAssessment(
    input: Parameters<ProcessAssuranceStore['createTransferAssessment']>[0],
  ): Promise<TransferAssessment> {
    if (input.referenceMaterialIdentityKey === input.candidateMaterialIdentityKey) {
      throw new ForgeOpsError(
        'EQUIVALENCE_REFUSED',
        'A transfer assessment requires two distinct MaterialIdentity keys.',
      );
    }
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.transfer.create',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const [referenceRow, candidateRow] = await Promise.all([
          transaction.processAssuranceMaterialIdentity.findFirst({
            where: {
              organizationId: input.organizationId,
              id: input.referenceMaterialIdentityId,
              identityKey: input.referenceMaterialIdentityKey,
              revision: input.referenceIdentityRevision,
            },
          }),
          transaction.processAssuranceMaterialIdentity.findFirst({
            where: {
              organizationId: input.organizationId,
              id: input.candidateMaterialIdentityId,
              identityKey: input.candidateMaterialIdentityKey,
              revision: input.candidateIdentityRevision,
            },
          }),
        ]);
        if (!referenceRow || !candidateRow) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'A transfer assessment requires its exact MaterialIdentity revisions.',
          );
        }
        const reference = this.toIdentity(referenceRow);
        const candidate = this.toIdentity(candidateRow);
        const frozenSnapshot = {
          referenceMaterialIdentityKey: reference.identityKey,
          candidateMaterialIdentityKey: candidate.identityKey,
          referenceDesignation: reference.designation,
          candidateDesignation: candidate.designation,
          referenceIdentityRevision: reference.revision,
          candidateIdentityRevision: candidate.revision,
          referenceIdentity: reference,
          candidateIdentity: candidate,
          evidence: input.evidence,
          assumptions: input.assumptions,
        };
        const evaluated = evaluateTransferAssessment(frozenSnapshot);
        if (
          hashCanonicalJson(frozenSnapshot) !== input.snapshotSha256 ||
          evaluated.conclusion !== input.conclusion ||
          hashCanonicalJson(evaluated.domainComparisons) !==
            hashCanonicalJson(input.domainComparisons) ||
          evaluated.generatedNarrative !== input.generatedNarrative
        ) {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'The transfer snapshot or deterministic evaluation does not match live identity records.',
          );
        }
        const created = await transaction.transferAssessment.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            displayKey: input.displayKey,
            referenceMaterialIdentityId: input.referenceMaterialIdentityId,
            referenceMaterialIdentityKey: input.referenceMaterialIdentityKey,
            referenceIdentityRevision: input.referenceIdentityRevision,
            candidateMaterialIdentityId: input.candidateMaterialIdentityId,
            candidateMaterialIdentityKey: input.candidateMaterialIdentityKey,
            candidateIdentityRevision: input.candidateIdentityRevision,
            domainComparisons: asJson(input.domainComparisons),
            assumptions: asJson(input.assumptions),
            evidence: asJson(input.evidence),
            conclusion: input.conclusion,
            generatedNarrative: input.generatedNarrative,
            quotedEvidenceTitles: asJson(input.quotedEvidenceTitles),
            snapshotSha256: input.snapshotSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.transfer.manage',
          objectType: 'TransferAssessment',
          objectId: created.id,
          summary: 'Created a transfer assessment across distinct material identities.',
          details: { conclusion: input.conclusion },
        });
        return { result: this.toTransfer(created), resultRef: created.id };
      },
    );
  }

  async findTransferAssessment(
    organizationId: string,
    assessmentId: string,
  ): Promise<TransferAssessment | null> {
    const row = await this.prisma.transferAssessment.findFirst({
      where: { organizationId, id: assessmentId },
    });
    return row ? this.toTransfer(row) : null;
  }

  async listTransferAssessments(
    organizationId: string,
    pilotId: string,
  ): Promise<TransferAssessment[]> {
    const rows = await this.prisma.transferAssessment.findMany({
      where: { organizationId, pilotId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) => this.toTransfer(row));
  }

  async persistTransferEvaluation(
    input: Parameters<ProcessAssuranceStore['persistTransferEvaluation']>[0],
  ): Promise<{
    assessment: TransferAssessment;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.transfer.evaluate',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.transferAssessment.findFirst({
          where: { organizationId: input.organizationId, id: input.transferAssessmentId },
        });
        if (!current || current.revision !== input.expectedRevision) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'Transfer assessment revision does not match.',
          );
        }
        if (current.validity !== 'VALID') {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'An invalidated transfer assessment cannot be evaluated.',
          );
        }
        const [referenceRow, candidateRow] = await Promise.all([
          transaction.processAssuranceMaterialIdentity.findFirst({
            where: {
              organizationId: input.organizationId,
              id: current.referenceMaterialIdentityId,
              identityKey: current.referenceMaterialIdentityKey,
              revision: current.referenceIdentityRevision,
            },
          }),
          transaction.processAssuranceMaterialIdentity.findFirst({
            where: {
              organizationId: input.organizationId,
              id: current.candidateMaterialIdentityId,
              identityKey: current.candidateMaterialIdentityKey,
              revision: current.candidateIdentityRevision,
            },
          }),
        ]);
        if (!referenceRow || !candidateRow) {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'The transfer assessment is stale against its MaterialIdentity revisions.',
          );
        }
        const reference = this.toIdentity(referenceRow);
        const candidate = this.toIdentity(candidateRow);
        const frozenSnapshot = {
          referenceMaterialIdentityKey: reference.identityKey,
          candidateMaterialIdentityKey: candidate.identityKey,
          referenceDesignation: reference.designation,
          candidateDesignation: candidate.designation,
          referenceIdentityRevision: reference.revision,
          candidateIdentityRevision: candidate.revision,
          referenceIdentity: reference,
          candidateIdentity: candidate,
          evidence: current.evidence,
          assumptions: current.assumptions,
        };
        const evaluated = evaluateTransferAssessment(frozenSnapshot);
        if (
          hashCanonicalJson(frozenSnapshot) !== input.snapshotSha256 ||
          evaluated.conclusion !== input.conclusion ||
          hashCanonicalJson(evaluated.domainComparisons) !==
            hashCanonicalJson(input.domainComparisons) ||
          evaluated.generatedNarrative !== input.generatedNarrative
        ) {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'The submitted transfer evaluation does not match live frozen records.',
          );
        }
        const updated = await transaction.transferAssessment.update({
          where: { id: current.id },
          data: {
            conclusion: input.conclusion,
            domainComparisons: asJson(input.domainComparisons),
            generatedNarrative: input.generatedNarrative,
            snapshotSha256: input.snapshotSha256,
            evaluationResult: asJson(input.evaluationResult),
            evaluatedByPersonId: input.actorPersonId,
            evaluatedSessionId: input.actorSessionId,
            evaluatedAt: new Date(),
            approvalEventId: null,
            revision: current.revision + 1,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.gate.evaluate',
          objectType: 'TransferAssessment',
          objectId: updated.id,
          summary: 'Recorded a deterministic transfer evaluation.',
          details: { conclusion: input.conclusion },
        });
        const gaps: StoredGap[] = [];
        const workItems: StoredGapWorkItem[] = [];
        if (input.persistGaps) {
          for (const spec of input.evaluationResult.gaps) {
            const createdGap = await this.createGapWithWorkItem(transaction, {
              organizationId: input.organizationId,
              projectId: input.projectId,
              pilotId: input.pilotId,
              transferAssessmentId: input.transferAssessmentId,
              gateEvaluationId: null,
              origin: 'GATE_EVALUATION',
              domain: spec.domain,
              code: spec.code,
              message: spec.message,
              ownerSeat: ownerSeatForGapCode(spec.code),
              ownerPersonId: input.gapOwnerPersonIds[ownerSeatForGapCode(spec.code)] ?? null,
              actorPersonId: input.actorPersonId,
              actorSessionId: input.actorSessionId,
            });
            gaps.push(createdGap.gap);
            workItems.push(createdGap.workItem);
          }
        }
        return {
          result: {
            assessment: this.toTransfer(updated),
            gaps,
            workItems,
          },
          resultRef: updated.id,
        };
      },
    );
  }

  async applyTransferReview(
    input: Parameters<ProcessAssuranceStore['applyTransferReview']>[0],
  ): Promise<TransferAssessment> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.transfer.review',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.transferAssessment.findFirst({
          where: {
            organizationId: input.organizationId,
            id: input.transferAssessmentId,
          },
        });
        if (!current || current.revision !== input.expectedRevision) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'Transfer assessment revision does not match.',
          );
        }
        if (!current.evaluationResult || !current.evaluatedAt || current.validity !== 'VALID') {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'A current deterministic evaluation is required before transfer review.',
          );
        }
        if (current.createdByPersonId === input.actorPersonId) {
          throw new ForgeOpsError(
            'TRANSITION_NOT_AUTHORIZED',
            'A transfer assessment requires review by a person independent of its creator.',
          );
        }
        const approval = await transaction.approvalEvent.findFirst({
          where: {
            organizationId: input.organizationId,
            id: input.approvalEventId,
            targetType: 'TransferAssessment',
            targetId: current.id,
            targetRevision: current.revision,
            actorPersonId: input.actorPersonId,
            seat: 'TECHNICAL',
            decision: input.decision,
          },
        });
        if (!approval) {
          throw new ForgeOpsError(
            'TRANSITION_NOT_AUTHORIZED',
            'Transfer review requires its authenticated TECHNICAL approval event.',
          );
        }
        const updated = await transaction.transferAssessment.update({
          where: { id: current.id },
          data: {
            approvalEventId: input.decision === 'APPROVE' ? approval.id : null,
            validity: input.decision === 'APPROVE' ? 'VALID' : 'INVALIDATED',
            invalidationReason:
              input.decision === 'APPROVE' ? null : `TECHNICAL review: ${input.decision}`,
            invalidatedAt: input.decision === 'APPROVE' ? null : new Date(),
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.transfer.review',
          objectType: 'TransferAssessment',
          objectId: updated.id,
          summary: 'Applied an authenticated TECHNICAL review to a transfer assessment.',
          details: { decision: input.decision, approvalEventId: approval.id },
        });
        return { result: this.toTransfer(updated), resultRef: updated.id };
      },
    );
  }

  async createProcessEnvelope(
    input: Parameters<ProcessAssuranceStore['createProcessEnvelope']>[0],
  ): Promise<ProcessEnvelope> {
    if (input.state !== 'OBSERVED_POINT') {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'A new process envelope must begin as OBSERVED_POINT.',
      );
    }
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.envelope.create',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const [equipment, processConfiguration, run, coupons, tests] = await Promise.all([
          transaction.equipmentConfiguration.findFirst({
            where: { organizationId: input.organizationId, id: input.equipmentConfigurationId },
          }),
          transaction.processConfiguration.findFirst({
            where: { organizationId: input.organizationId, id: input.processConfigurationId },
          }),
          transaction.runRecord.findFirst({
            where: { organizationId: input.organizationId, id: input.runId },
          }),
          transaction.coupon.findMany({
            where: { organizationId: input.organizationId, id: { in: input.couponIds } },
          }),
          transaction.testResult.findMany({
            where: { organizationId: input.organizationId, id: { in: input.testResultIds } },
          }),
        ]);
        if (
          !equipment ||
          !processConfiguration ||
          equipment.projectId !== input.projectId ||
          equipment.pilotId !== input.pilotId ||
          equipment.validity !== 'VALID' ||
          processConfiguration.projectId !== input.projectId ||
          processConfiguration.pilotId !== input.pilotId ||
          processConfiguration.validity !== 'VALID' ||
          processConfiguration.equipmentConfigurationId !== equipment.id ||
          processConfiguration.materialIdentityId !== input.materialIdentityId ||
          processConfiguration.materialIdentityKey !== input.materialIdentityKey ||
          !run ||
          run.projectId !== input.projectId ||
          run.pilotId !== input.pilotId ||
          run.materialIdentityId !== input.materialIdentityId ||
          run.materialIdentityKey !== input.materialIdentityKey ||
          run.equipmentConfigurationId !== equipment.id ||
          run.processConfigurationId !== processConfiguration.id ||
          run.validity !== 'VALID'
        ) {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'Envelope configuration and run bindings are stale or inconsistent.',
          );
        }
        if (
          new Set(input.couponIds).size !== input.couponIds.length ||
          coupons.length !== input.couponIds.length ||
          coupons.some(
            (coupon) =>
              coupon.projectId !== input.projectId ||
              coupon.pilotId !== input.pilotId ||
              coupon.materialIdentityId !== input.materialIdentityId ||
              coupon.materialIdentityKey !== input.materialIdentityKey ||
              coupon.runId !== run.id,
          )
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'Envelope coupons must be complete and bound to its run and MaterialIdentity.',
          );
        }
        const couponIds = new Set(input.couponIds);
        if (
          new Set(input.testResultIds).size !== input.testResultIds.length ||
          tests.length !== input.testResultIds.length ||
          tests.some(
            (test) =>
              test.projectId !== input.projectId ||
              test.pilotId !== input.pilotId ||
              test.materialIdentityId !== input.materialIdentityId ||
              test.materialIdentityKey !== input.materialIdentityKey ||
              !couponIds.has(test.couponId),
          )
        ) {
          throw new ForgeOpsError(
            'EQUIVALENCE_REFUSED',
            'Envelope test results must be complete and bound to its listed coupons.',
          );
        }
        const created = await transaction.processEnvelope.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            displayKey: input.displayKey,
            materialIdentityId: input.materialIdentityId,
            materialIdentityKey: input.materialIdentityKey,
            equipmentConfigurationId: input.equipmentConfigurationId,
            processConfigurationId: input.processConfigurationId,
            runId: input.runId,
            state: input.state,
            testResultIds: asJson(input.testResultIds),
            scope: input.scope,
            empiricalBounds: asJson(input.empiricalBounds),
            responses: asJson(input.responses),
            identifiedGaps: asJson(input.identifiedGaps),
            allowedUse: input.allowedUse,
            snapshotSha256: input.snapshotSha256,
            createdByPersonId: input.actorPersonId,
            createdSessionId: input.actorSessionId,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        for (const couponId of input.couponIds) {
          await transaction.processEnvelopeCoupon.create({
            data: {
              id: uuidv7(),
              organizationId: input.organizationId,
              projectId: input.projectId,
              pilotId: input.pilotId,
              envelopeId: created.id,
              couponId,
            },
          });
        }
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.process.manage',
          objectType: 'ProcessEnvelope',
          objectId: created.id,
          summary: 'Recorded a process envelope.',
          details: { state: input.state, couponCount: input.couponIds.length },
        });
        return {
          result: this.toEnvelope(created, input.couponIds),
          resultRef: created.id,
        };
      },
    );
  }

  async findProcessEnvelope(
    organizationId: string,
    envelopeId: string,
  ): Promise<ProcessEnvelope | null> {
    const row = await this.prisma.processEnvelope.findFirst({
      where: { organizationId, id: envelopeId },
      include: { coupons: true },
    });
    return row
      ? this.toEnvelope(
          row,
          row.coupons.map((link) => link.couponId),
        )
      : null;
  }

  async listProcessEnvelopes(organizationId: string, pilotId: string): Promise<ProcessEnvelope[]> {
    const rows = await this.prisma.processEnvelope.findMany({
      where: { organizationId, pilotId },
      include: { coupons: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((row) =>
      this.toEnvelope(
        row,
        row.coupons.map((link) => link.couponId),
      ),
    );
  }

  async persistG2Result(input: Parameters<ProcessAssuranceStore['persistG2Result']>[0]): Promise<{
    evaluation: StoredEvaluation;
    gaps: StoredGap[];
    workItems: StoredGapWorkItem[];
  }> {
    const envelope = await this.findProcessEnvelope(input.organizationId, input.envelopeId);
    if (!envelope) {
      throw new ForgeOpsError('NOT_FOUND', 'The process envelope is unavailable.');
    }
    const submitted = G2GateSnapshotSchema.parse(input.evaluation.snapshot);
    if (
      submitted.claimedEnvelopeState !== envelope.state &&
      !(
        envelope.state === 'OBSERVED_POINT' &&
        submitted.claimedEnvelopeState === 'DEVELOPMENT_REGION'
      )
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'G2 may evaluate only the current envelope state or its next authorized development state.',
      );
    }
    const live = await this.buildLiveG2(input.organizationId, envelope, submitted);
    const recomputed = mergeG2Evaluation(evaluateG2({ snapshot: live.snapshot }), live.builderGaps);
    if (
      hashCanonicalJson(live.snapshot) !== input.evaluation.snapshotSha256 ||
      hashCanonicalJson(recomputed) !== hashCanonicalJson(input.evaluation.result)
    ) {
      throw new ForgeOpsError(
        'GATE_FAILED',
        'The G2 result or snapshot digest does not match deterministic evaluation of live records.',
      );
    }
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.g2',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.processEnvelope.findFirst({
          where: { organizationId: input.organizationId, id: input.envelopeId },
        });
        if (
          !current ||
          current.revision !== envelope.revision ||
          current.snapshotSha256 !== envelope.snapshotSha256 ||
          current.validity !== 'VALID'
        ) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The process envelope changed during G2 evaluation.',
          );
        }
        const created = await transaction.processAssuranceGateEvaluation.create({
          data: {
            id: input.evaluation.id,
            organizationId: input.organizationId,
            pilotId: input.pilotId,
            envelopeId: input.envelopeId,
            runId: input.runId,
            matrixId: input.evaluation.matrixId,
            matrixVersion: input.evaluation.matrixVersion,
            manifestId: input.evaluation.manifestId,
            evaluatorPersonId: input.evaluation.evaluatorPersonId,
            evaluatorSessionId: input.evaluation.evaluatorSessionId,
            gate: recomputed.gate,
            status: recomputed.status,
            snapshotSha256: input.evaluation.snapshotSha256,
            snapshot: asJson(live.snapshot),
            result: asJson(recomputed),
          },
        });
        await transaction.processEnvelope.update({
          where: { id: envelope.id },
          data: { gateEvaluationId: created.id },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.gate.evaluate',
          objectType: 'ProcessAssuranceGateEvaluation',
          objectId: created.id,
          summary: 'Recorded a G2 evaluation against persisted process-evidence records.',
          details: { envelopeId: input.envelopeId, status: recomputed.status },
        });
        const gaps: StoredGap[] = [];
        const workItems: StoredGapWorkItem[] = [];
        if (input.persistGaps) {
          for (const spec of recomputed.gaps) {
            const createdGap = await this.createGapWithWorkItem(transaction, {
              organizationId: input.organizationId,
              projectId: input.projectId,
              pilotId: input.pilotId,
              envelopeId: input.envelopeId,
              runId: input.runId,
              gateEvaluationId: created.id,
              origin: 'GATE_EVALUATION',
              domain: spec.domain,
              code: spec.code,
              message: spec.message,
              ownerSeat: ownerSeatForGapCode(spec.code),
              ownerPersonId: input.gapOwnerPersonIds[ownerSeatForGapCode(spec.code)] ?? null,
              actorPersonId: input.actorPersonId,
              actorSessionId: input.actorSessionId,
            });
            gaps.push(createdGap.gap);
            workItems.push(createdGap.workItem);
          }
        }
        return {
          result: {
            evaluation: this.toEvaluation(
              created,
              live.snapshot as unknown as GateSnapshot,
              recomputed,
            ),
            gaps,
            workItems,
          },
          resultRef: created.id,
        };
      },
    );
  }

  async promoteProcessEnvelope(
    input: Parameters<ProcessAssuranceStore['promoteProcessEnvelope']>[0],
  ): Promise<ProcessEnvelope> {
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.envelope.promote',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const current = await transaction.processEnvelope.findFirst({
          where: { organizationId: input.organizationId, id: input.envelopeId },
          include: { coupons: true },
        });
        if (!current || current.revision !== input.expectedRevision) {
          throw new ForgeOpsError('VERSION_CONFLICT', 'Envelope revision does not match.');
        }
        const evaluation = await transaction.processAssuranceGateEvaluation.findFirst({
          where: {
            organizationId: input.organizationId,
            id: input.gateEvaluationId,
            envelopeId: current.id,
            runId: current.runId,
            gate: 'G2',
            validity: 'VALID',
          },
        });
        if (
          !evaluation ||
          current.gateEvaluationId !== evaluation.id ||
          evaluation.snapshotSha256 !== input.gateSnapshotSha256 ||
          (evaluation.status !== 'PASS' && evaluation.status !== 'PASS_WITH_CONSTRAINT') ||
          (evaluation.snapshot as { claimedEnvelopeState?: unknown }).claimedEnvelopeState !==
            input.targetState
        ) {
          throw new ForgeOpsError(
            'GATE_FAILED',
            'Envelope promotion requires its current passing target-state G2 evaluation.',
          );
        }
        if (input.targetState !== 'OBSERVED_POINT' && current.coupons.length < 2) {
          throw new ForgeOpsError('GATE_FAILED', 'A single coupon may create only OBSERVED_POINT.');
        }
        if (
          input.targetState === 'QUALIFICATION_CANDIDATE' ||
          input.targetState === 'APPROVED_PROCESS_REGION'
        ) {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'Higher envelope claims are not authorized in CS3.',
          );
        }
        const updated = await transaction.processEnvelope.update({
          where: { id: current.id },
          data: {
            state: input.targetState,
            snapshotSha256: input.snapshotSha256,
            revision: current.revision + 1,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.envelope.promote',
          objectType: 'ProcessEnvelope',
          objectId: updated.id,
          summary: 'Promoted a process envelope under G2 rules.',
          details: { from: current.state, to: input.targetState },
        });
        return {
          result: this.toEnvelope(
            updated,
            current.coupons.map((link) => link.couponId),
          ),
          resultRef: updated.id,
        };
      },
    );
  }

  async invalidateProcessEnvelope(
    input: Parameters<ProcessAssuranceStore['invalidateProcessEnvelope']>[0],
  ): Promise<ProcessEnvelope> {
    const current = await this.prisma.processEnvelope.findFirst({
      where: { organizationId: input.organizationId, id: input.envelopeId },
      include: { coupons: true },
    });
    if (!current) {
      throw new ForgeOpsError('NOT_FOUND', 'The process envelope is unavailable.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.processEnvelope.update({
        where: { id: current.id },
        data: {
          state: 'INVALIDATED',
          validity: 'INVALIDATED',
          invalidationReason: input.reason,
          invalidatedAt: new Date(),
          revision: current.revision + 1,
        },
      });
      await transaction.processAssuranceGateEvaluation.updateMany({
        where: { organizationId: input.organizationId, envelopeId: current.id, validity: 'VALID' },
        data: { validity: 'INVALIDATED' },
      });
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'processAssurance.process.manage',
        objectType: 'ProcessEnvelope',
        objectId: updated.id,
        summary: 'Invalidated a process envelope after a late change.',
        details: { reason: input.reason },
      });
      return this.toEnvelope(
        updated,
        current.coupons.map((link) => link.couponId),
      );
    });
  }

  async issueTransferArtifact(
    input: Parameters<ProcessAssuranceStore['issueTransferArtifact']>[0],
  ): Promise<StoredIssuedArtifact> {
    if (
      createHash('sha256').update(input.content).digest('hex') !== input.contentSha256 ||
      hashCanonicalJson(input.inputSnapshot) !== input.inputSnapshotSha256
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The transfer artifact content or input snapshot digest is invalid.',
      );
    }
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.transfer.export',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const assessment = await transaction.transferAssessment.findFirst({
          where: {
            organizationId: input.organizationId,
            id: input.transferAssessmentId,
            validity: 'VALID',
            approvalEventId: input.approvalEventId,
          },
        });
        const approval = assessment
          ? await transaction.approvalEvent.findFirst({
              where: {
                organizationId: input.organizationId,
                id: input.approvalEventId,
                targetType: 'TransferAssessment',
                targetId: assessment.id,
                targetRevision: assessment.revision,
                seat: 'TECHNICAL',
                decision: 'APPROVE',
              },
            })
          : null;
        if (!assessment || !approval || !assessment.evaluationResult || !assessment.evaluatedAt) {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'A current evaluated and human-approved transfer assessment is required for export.',
          );
        }
        const created = await transaction.processAssuranceIssuedArtifact.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            transferAssessmentId: input.transferAssessmentId,
            kind: 'TRANSFER_EXPORT',
            generatorVersion: input.generatorVersion,
            content: Buffer.from(input.content),
            contentSha256: input.contentSha256,
            inputSnapshot: asJson(input.inputSnapshot),
            inputSnapshotSha256: input.inputSnapshotSha256,
            approvalState: input.approvalState,
            dataClassification: input.dataClassification,
            productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.artifact.export',
          objectType: 'ProcessAssuranceIssuedArtifact',
          objectId: created.id,
          summary: 'Issued an immutable transfer export.',
          details: { transferAssessmentId: input.transferAssessmentId },
        });
        return { result: this.toArtifact(created), resultRef: created.id };
      },
    );
  }

  async issueProcessDecisionPacket(
    input: Parameters<ProcessAssuranceStore['issueProcessDecisionPacket']>[0],
  ): Promise<StoredIssuedArtifact> {
    if (
      createHash('sha256').update(input.content).digest('hex') !== input.contentSha256 ||
      hashCanonicalJson(input.inputSnapshot) !== input.inputSnapshotSha256
    ) {
      throw new ForgeOpsError(
        'ARTIFACT_NOT_ELIGIBLE',
        'The process decision packet content or input snapshot digest is invalid.',
      );
    }
    return this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.process.packet',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const envelope = await transaction.processEnvelope.findFirst({
          where: {
            organizationId: input.organizationId,
            id: input.envelopeId,
            validity: 'VALID',
          },
        });
        const evaluation = await transaction.processAssuranceGateEvaluation.findFirst({
          where: {
            organizationId: input.organizationId,
            id: input.evaluationId,
            envelopeId: input.envelopeId,
            runId: input.runId,
          },
        });
        if (
          !envelope ||
          !evaluation ||
          envelope.gateEvaluationId !== evaluation.id ||
          envelope.runId !== input.runId ||
          evaluation.gate !== 'G2' ||
          evaluation.validity !== 'VALID' ||
          evaluation.snapshotSha256 !== input.gateSnapshotSha256
        ) {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'A current valid G2 evaluation is required to issue a process decision packet.',
          );
        }
        if (evaluation.status !== 'PASS' && evaluation.status !== 'PASS_WITH_CONSTRAINT') {
          throw new ForgeOpsError(
            'ARTIFACT_NOT_ELIGIBLE',
            'The named G2 evaluation is not an eligible passing result.',
          );
        }
        const created = await transaction.processAssuranceIssuedArtifact.create({
          data: {
            id: input.id,
            organizationId: input.organizationId,
            projectId: input.projectId,
            pilotId: input.pilotId,
            envelopeId: input.envelopeId,
            runId: input.runId,
            kind: 'PROCESS_DECISION_PACKET',
            generatorVersion: input.generatorVersion,
            content: Buffer.from(input.content),
            contentSha256: input.contentSha256,
            inputSnapshot: asJson(input.inputSnapshot),
            inputSnapshotSha256: input.inputSnapshotSha256,
            approvalState: input.approvalState,
            dataClassification: input.dataClassification,
            productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.artifact.export',
          objectType: 'ProcessAssuranceIssuedArtifact',
          objectId: created.id,
          summary: 'Issued an immutable process decision packet.',
          details: { envelopeId: input.envelopeId },
        });
        return { result: this.toArtifact(created), resultRef: created.id };
      },
    );
  }

  async findTransferArtifact(
    organizationId: string,
    transferAssessmentId: string,
  ): Promise<StoredIssuedArtifact | null> {
    const row = await this.prisma.processAssuranceIssuedArtifact.findFirst({
      where: { organizationId, transferAssessmentId, kind: 'TRANSFER_EXPORT' },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.toArtifact(row) : null;
  }

  async findEnvelopeArtifact(
    organizationId: string,
    envelopeId: string,
  ): Promise<StoredIssuedArtifact | null> {
    const row = await this.prisma.processAssuranceIssuedArtifact.findFirst({
      where: { organizationId, envelopeId, kind: 'PROCESS_DECISION_PACKET' },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.toArtifact(row) : null;
  }

  async listGapsForTransfer(
    organizationId: string,
    transferAssessmentId: string,
  ): Promise<StoredGap[]> {
    const rows = await this.prisma.processAssuranceGap.findMany({
      where: { organizationId, transferAssessmentId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toGap(row));
  }

  async listGapWorkItemsForTransfer(
    organizationId: string,
    transferAssessmentId: string,
  ): Promise<StoredGapWorkItem[]> {
    const gaps = await this.prisma.processAssuranceGap.findMany({
      where: { organizationId, transferAssessmentId },
      select: { id: true },
    });
    const rows = await this.prisma.processAssuranceGapWorkItem.findMany({
      where: { organizationId, gapId: { in: gaps.map((gap) => gap.id) } },
      include: { workItem: true },
    });
    return rows.map((row) => this.toGapWorkItem(row, row.workItem.displayId));
  }

  async listGapsForEnvelope(organizationId: string, envelopeId: string): Promise<StoredGap[]> {
    const rows = await this.prisma.processAssuranceGap.findMany({
      where: { organizationId, envelopeId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.toGap(row));
  }

  async listGapWorkItemsForEnvelope(
    organizationId: string,
    envelopeId: string,
  ): Promise<StoredGapWorkItem[]> {
    const gaps = await this.prisma.processAssuranceGap.findMany({
      where: { organizationId, envelopeId },
      select: { id: true },
    });
    const rows = await this.prisma.processAssuranceGapWorkItem.findMany({
      where: { organizationId, gapId: { in: gaps.map((gap) => gap.id) } },
      include: { workItem: true },
    });
    return rows.map((row) => this.toGapWorkItem(row, row.workItem.displayId));
  }

  async findLatestG2ForEnvelope(
    organizationId: string,
    envelopeId: string,
  ): Promise<StoredEvaluation | null> {
    const row = await this.prisma.processAssuranceGateEvaluation.findFirst({
      where: { organizationId, envelopeId, gate: 'G2' },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.toEvaluation(row) : null;
  }

  private async buildLiveG2(
    organizationId: string,
    envelope: ProcessEnvelope,
    submitted: G2GateSnapshot,
  ): Promise<{
    snapshot: G2GateSnapshot;
    builderGaps: ReturnType<typeof buildG2SnapshotFromRecords>['builderGaps'];
  }> {
    const coupons = await this.prisma.coupon.findMany({
      where: { organizationId, id: { in: envelope.couponIds } },
    });
    const tests = await this.prisma.testResult.findMany({
      where: { organizationId, id: { in: envelope.testResultIds } },
    });
    const [processConfiguration, equipment, pilot] = await Promise.all([
      this.prisma.processConfiguration.findFirst({
        where: { organizationId, id: envelope.processConfigurationId },
      }),
      this.prisma.equipmentConfiguration.findFirst({
        where: { organizationId, id: envelope.equipmentConfigurationId },
      }),
      this.prisma.processAssurancePilot.findFirst({
        where: { organizationId, id: envelope.pilotId },
      }),
    ]);
    const safety = await this.findSeat(organizationId, envelope.pilotId, 'SAFETY');
    const latestG1 = envelope.runId
      ? await this.prisma.runRecord.findFirst({ where: { organizationId, id: envelope.runId } })
      : null;
    const containerId = latestG1?.containerId ?? null;
    const g1 = containerId
      ? await this.findCurrentPassportedG1ForContainer(organizationId, containerId)
      : null;
    return buildG2SnapshotFromRecords({
      targetMaterialIdentityKey: envelope.materialIdentityKey,
      evidenceMaterialIdentityKey: tests[0]?.materialIdentityKey ?? envelope.materialIdentityKey,
      claimedEnvelopeState: submitted.claimedEnvelopeState,
      couponCount: coupons.length,
      testResultCount: tests.length,
      scope: envelope.scope,
      empiricalBounds: envelope.empiricalBounds,
      responses: envelope.responses,
      identifiedGaps: envelope.identifiedGaps,
      allowedUse: envelope.allowedUse,
      safetySeatOccupied: safety !== null,
      literatureOrModelOnly:
        tests.length > 0 &&
        tests.every(
          (test) => test.evidenceType === 'LITERATURE' || test.evidenceType === 'MODELED',
        ),
      doePlanOnly: false,
      physicalSettingsPresent:
        ProcessConfigurationSchema.safeParse(
          processConfiguration
            ? {
                ...processConfiguration,
                productionReleaseState: 'NOT_AUTHORIZED',
                createdAt: processConfiguration.createdAt.toISOString(),
                updatedAt: processConfiguration.updatedAt.toISOString(),
              }
            : null,
        ).data?.parameters.some((parameter) => isGroundedProcessValue(parameter.value)) ?? false,
      g1Status: g1?.result.status ?? null,
      g1Stale: g1 !== null && g1.validity !== 'VALID',
      g2InputsStale:
        envelope.validity !== 'VALID' ||
        processConfiguration === null ||
        processConfiguration.validity !== 'VALID' ||
        equipment === null ||
        equipment.validity !== 'VALID' ||
        (latestG1 !== null && latestG1.validity !== 'VALID') ||
        coupons.length !== new Set(envelope.couponIds).size ||
        tests.length !== new Set(envelope.testResultIds).size,
      copiesParametersAcrossIdentities:
        processConfiguration?.copiedFromMaterialIdentityKey !== null &&
        processConfiguration?.copiedFromMaterialIdentityKey !== envelope.materialIdentityKey,
      treatsFixtureAssumptionAsMeasured: tests.some(
        (test) => test.pinKind === 'FIXTURE_ASSUMPTION',
      ),
      productionReleaseRequested: false,
      dataClassification: pilot?.dataClassification ?? 'SYNTHETIC',
      evidence: tests.map((test) => ({
        kind: 'TEST' as const,
        evidenceType: test.evidenceType as G2GateSnapshot['evidence'][number]['evidenceType'],
        pinKind: test.pinKind as G2GateSnapshot['evidence'][number]['pinKind'],
        validity: test.validity as G2GateSnapshot['evidence'][number]['validity'],
        materialIdentityKey: test.materialIdentityKey,
        approved:
          test.validity === 'VERIFIED' &&
          test.approvalEventId !== null &&
          (test.evidenceType === 'MEASURED' || test.evidenceType === 'HUMAN_APPROVED'),
      })),
    });
  }

  private toEquipment(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    cellId: string;
    machineId: string;
    gunId: string;
    nozzleId: string;
    nozzleRevision: string;
    feederId: string;
    contentSha256: string;
    revision: number;
    validity: ProcessEnvelope['validity'];
    productionReleaseState: string;
    createdByPersonId: string;
    createdAt: Date;
    updatedAt: Date;
  }): EquipmentConfiguration {
    return EquipmentConfigurationSchema.parse({
      ...row,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  private toProcessConfiguration(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    equipmentConfigurationId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    parameters: unknown;
    copiedFromMaterialIdentityKey: string | null;
    authority: ProcessConfiguration['authority'];
    contentSha256: string;
    revision: number;
    validity: ProcessEnvelope['validity'];
    productionReleaseState: string;
    createdAt: Date;
    updatedAt: Date;
  }): ProcessConfiguration {
    return ProcessConfigurationSchema.parse({
      ...row,
      parameters: row.parameters,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  private toRun(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    equipmentConfigurationId: string;
    processConfigurationId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    containerId: string | null;
    displayKey: string;
    startedAt: Date;
    completedAt: Date | null;
    notes: string | null;
    contentSha256: string;
    revision: number;
    validity: ProcessEnvelope['validity'];
    productionReleaseState: string;
    createdAt: Date;
  }): RunRecord {
    return RunRecordSchema.parse({
      ...row,
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
    });
  }

  private toCoupon(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    runId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    substrateNote: string;
    contentSha256: string;
    createdAt: Date;
  }): Coupon {
    return CouponSchema.parse({ ...row, createdAt: row.createdAt.toISOString() });
  }

  private toTestResult(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    couponId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    methodKey: string;
    evidenceType: string;
    pinKind: string;
    validity: string;
    approvalEventId: string | null;
    response: string;
    measuredValue: string | null;
    unit: string | null;
    source: string | null;
    inferred: boolean;
    contentSha256: string;
    createdByPersonId: string;
    createdAt: Date;
  }): TestResult {
    return TestResultSchema.parse({
      ...row,
      inferred: false,
      createdAt: row.createdAt.toISOString(),
    });
  }

  private toDoePlan(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    literatureOrModelOnly: boolean;
    notes: string;
    contentSha256: string;
    revision: number;
    productionReleaseState: string;
    createdAt: Date;
  }): DoePlan {
    return DoePlanSchema.parse({
      ...row,
      authority: 'NOT_RUN_AUTHORITY',
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
    });
  }

  private toTransfer(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    displayKey: string;
    referenceMaterialIdentityId: string;
    referenceMaterialIdentityKey: string;
    referenceIdentityRevision: number;
    candidateMaterialIdentityId: string;
    candidateMaterialIdentityKey: string;
    candidateIdentityRevision: number;
    domainComparisons: unknown;
    assumptions: unknown;
    evidence: unknown;
    conclusion: TransferAssessment['conclusion'];
    generatedNarrative: string;
    quotedEvidenceTitles: unknown;
    snapshotSha256: string;
    revision: number;
    validity: ProcessEnvelope['validity'];
    invalidationReason: string | null;
    invalidatedAt: Date | null;
    approvalEventId: string | null;
    evaluationResult: unknown;
    evaluatedByPersonId: string | null;
    evaluatedAt: Date | null;
    productionReleaseState: string;
    createdByPersonId: string;
    createdAt: Date;
    updatedAt: Date;
  }): TransferAssessment {
    return TransferAssessmentSchema.parse({
      ...row,
      domainComparisons: row.domainComparisons,
      assumptions: row.assumptions,
      evidence: row.evidence,
      quotedEvidenceTitles: row.quotedEvidenceTitles,
      invalidationReason: row.invalidationReason,
      invalidatedAt: row.invalidatedAt ? row.invalidatedAt.toISOString() : null,
      evaluationResult: row.evaluationResult,
      evaluatedAt: row.evaluatedAt ? row.evaluatedAt.toISOString() : null,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  private toEnvelope(
    row: {
      id: string;
      organizationId: string;
      projectId: string;
      pilotId: string;
      displayKey: string;
      materialIdentityId: string;
      materialIdentityKey: string;
      equipmentConfigurationId: string;
      processConfigurationId: string;
      runId: string;
      state: ProcessEnvelope['state'];
      testResultIds: unknown;
      scope: string;
      empiricalBounds: unknown;
      responses: unknown;
      identifiedGaps: unknown;
      allowedUse: string;
      snapshotSha256: string;
      revision: number;
      validity: ProcessEnvelope['validity'];
      invalidationReason: string | null;
      invalidatedAt: Date | null;
      gateEvaluationId: string | null;
      productionReleaseState: string;
      createdAt: Date;
      updatedAt: Date;
    },
    couponIds: string[],
  ): ProcessEnvelope {
    return ProcessEnvelopeSchema.parse({
      ...row,
      couponIds,
      testResultIds: row.testResultIds,
      empiricalBounds: row.empiricalBounds,
      responses: row.responses,
      identifiedGaps: row.identifiedGaps,
      invalidationReason: row.invalidationReason,
      invalidatedAt: row.invalidatedAt ? row.invalidatedAt.toISOString() : null,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  private toMethod(row: {
    id: string;
    organizationId: string;
    methodKey: string;
    family: CharacterizationMethod['family'];
    domain: string;
    displayName: string;
    defaultUnits: string;
    createdAt: Date;
  }): CharacterizationMethod {
    return {
      id: row.id,
      organizationId: row.organizationId,
      methodKey: row.methodKey,
      family: row.family,
      domain: row.domain as CharacterizationMethod['domain'],
      displayName: row.displayName,
      defaultUnits: row.defaultUnits,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toProduct(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    designation: string;
    displayKey: string;
    supplierName: string;
    supplierSite: string;
    packaging: string;
    dataRights: string;
    isCandidate: boolean;
    isNewProduct: boolean;
    supplierChanged: boolean;
    manufacturingRouteChanged: boolean;
    fieldClassifications: unknown;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  }): FeedstockProduct {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      materialIdentityId: row.materialIdentityId,
      materialIdentityKey: row.materialIdentityKey,
      designation: row.designation,
      displayKey: row.displayKey,
      supplierName: row.supplierName,
      supplierSite: row.supplierSite,
      packaging: row.packaging,
      dataRights: row.dataRights,
      isCandidate: row.isCandidate,
      isNewProduct: row.isNewProduct,
      supplierManufacturingChange: {
        supplierChanged: row.supplierChanged,
        manufacturingRouteChanged: row.manufacturingRouteChanged,
      },
      fieldClassifications: (row.fieldClassifications ??
        {}) as FeedstockProduct['fieldClassifications'],
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toLot(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    productId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    displayKey: string;
    originOperation: FeedstockLot['originOperation'];
    originOperationId: string;
    supplierLotCode: string;
    receivedAt: Date;
    version: number;
    createdAt: Date;
  }): FeedstockLot {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      productId: row.productId,
      materialIdentityId: row.materialIdentityId,
      materialIdentityKey: row.materialIdentityKey,
      displayKey: row.displayKey,
      originOperation: row.originOperation,
      originOperationId: row.originOperationId,
      supplierLotCode: row.supplierLotCode,
      receivedAt: row.receivedAt.toISOString(),
      version: row.version,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toEdge(row: {
    id: string;
    organizationId: string;
    operationId: string;
    operationType: FeedstockGenealogyEdge['operationType'];
    ancestorLotId: string;
    descendantLotId: string;
    createdAt: Date;
  }): FeedstockGenealogyEdge {
    return {
      id: row.id,
      organizationId: row.organizationId,
      operationId: row.operationId,
      operationType: row.operationType,
      ancestorLotId: row.ancestorLotId,
      descendantLotId: row.descendantLotId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toContainer(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    lotId: string;
    displayKey: string;
    status: FeedstockContainer['status'];
    custodyHolderPersonId: string | null;
    custodyRecordedAt: Date | null;
    custodyLocation: string | null;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  }): FeedstockContainer {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      lotId: row.lotId,
      displayKey: row.displayKey,
      status: row.status,
      custodyHolderPersonId: row.custodyHolderPersonId,
      custodyRecordedAt: row.custodyRecordedAt ? row.custodyRecordedAt.toISOString() : null,
      custodyLocation: row.custodyLocation,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toSample(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    lotId: string;
    containerId: string;
    materialIdentityId: string;
    displayKey: string;
    representative: boolean;
    samplingEventAt: Date;
    methodId: string;
    sampledByPersonId: string;
    createdAt: Date;
  }): PowderSample {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      lotId: row.lotId,
      containerId: row.containerId,
      materialIdentityId: row.materialIdentityId,
      displayKey: row.displayKey,
      representative: row.representative,
      samplingEventAt: row.samplingEventAt.toISOString(),
      methodId: row.methodId,
      sampledByPersonId: row.sampledByPersonId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toCustodyEvent(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    containerId: string;
    custodyHolderPersonId: string;
    custodyLocation: string;
    recordedAt: Date;
    recordedByPersonId: string;
    recordedSessionId: string;
  }): ContainerCustodyEvent {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      containerId: row.containerId,
      custodyHolderPersonId: row.custodyHolderPersonId,
      custodyLocation: row.custodyLocation,
      recordedAt: row.recordedAt.toISOString(),
      recordedByPersonId: row.recordedByPersonId,
      recordedSessionId: row.recordedSessionId,
    };
  }

  private toExposure(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    containerId: string;
    kind: ExposureEvent['kind'];
    occurredAt: Date;
    recordedAt: Date;
    details: string;
    recordedByPersonId: string;
  }): ExposureEvent {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      containerId: row.containerId,
      kind: row.kind,
      occurredAt: row.occurredAt.toISOString(),
      recordedAt: row.recordedAt.toISOString(),
      details: row.details,
      recordedByPersonId: row.recordedByPersonId,
    };
  }

  private toResult(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    methodId: string;
    methodKey: string;
    methodFamily: CharacterizationResult['methodFamily'];
    sampleId: string;
    containerId: string;
    lotId: string;
    materialIdentityId: string;
    materialIdentityKey: string;
    domain: string;
    evidenceType: string;
    pinKind: string;
    validity: string;
    dataClassification: CharacterizationResult['dataClassification'];
    sourcePath: CharacterizationResult['sourcePath'];
    rawAssetSha256: string;
    instrumentId: string;
    laboratoryId: string;
    payload: unknown;
    basis: CharacterizationResult['basis'];
    units: string | null;
    confidence: { toNumber(): number } | number | null;
    reviewerPersonId: string | null;
    reviewedAt: Date | null;
    createdByPersonId: string;
    createdSessionId: string;
    realWorldAuthority: boolean;
    createdAt: Date;
  }): CharacterizationResult {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      methodId: row.methodId,
      methodKey: row.methodKey,
      methodFamily: row.methodFamily,
      sampleId: row.sampleId,
      containerId: row.containerId,
      lotId: row.lotId,
      materialIdentityId: row.materialIdentityId,
      materialIdentityKey: row.materialIdentityKey,
      domain: row.domain as CharacterizationResult['domain'],
      evidenceType: row.evidenceType as CharacterizationResult['evidenceType'],
      pinKind: row.pinKind as CharacterizationResult['pinKind'],
      validity: row.validity as CharacterizationResult['validity'],
      dataClassification: row.dataClassification,
      sourcePath: row.sourcePath,
      rawAssetSha256: row.rawAssetSha256,
      instrumentId: row.instrumentId,
      laboratoryId: row.laboratoryId,
      payload: (row.payload ?? {}) as CharacterizationResult['payload'],
      basis: row.basis,
      units: row.units,
      confidence:
        row.confidence === null
          ? null
          : typeof row.confidence === 'number'
            ? row.confidence
            : row.confidence.toNumber(),
      reviewerPersonId: row.reviewerPersonId,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      createdByPersonId: row.createdByPersonId,
      createdSessionId: row.createdSessionId,
      realWorldAuthority: false,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toWaiver(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    lotId: string | null;
    containerId: string | null;
    sampleId: string | null;
    domain: string;
    rationale: string;
    residualRisk: string;
    expiry: Date;
    reopeningTriggers: unknown;
    approvalEventId: string | null;
    createdAt: Date;
  }): FeedstockWaiver {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      lotId: row.lotId,
      containerId: row.containerId,
      sampleId: row.sampleId,
      domain: row.domain as FeedstockWaiver['domain'],
      rationale: row.rationale,
      residualRisk: row.residualRisk,
      expiry: row.expiry.toISOString(),
      reopeningTriggers: Array.isArray(row.reopeningTriggers)
        ? row.reopeningTriggers.filter((value): value is string => typeof value === 'string')
        : [],
      approvalEventId: row.approvalEventId,
      setsFieldVerified: false,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toPassport(row: {
    id: string;
    organizationId: string;
    projectId: string;
    pilotId: string;
    productId: string;
    lotId: string;
    containerId: string;
    sampleId: string | null;
    evaluationId: string;
    displayKey: string;
    revision: number;
    snapshotSha256: string;
    validity: FeedstockPassport['validity'];
    createdAt: Date;
  }): FeedstockPassport {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      productId: row.productId,
      lotId: row.lotId,
      containerId: row.containerId,
      sampleId: row.sampleId,
      evaluationId: row.evaluationId,
      displayKey: row.displayKey,
      revision: row.revision,
      snapshotSha256: row.snapshotSha256,
      validity: row.validity,
      productionReleaseState: 'NOT_AUTHORIZED',
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async withIdempotency<T>(
    claim: {
      organizationId: string;
      scope: string;
      key: string;
      fingerprint: string;
    },
    execute: (
      transaction: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    ) => Promise<{ result: T; resultRef: string }>,
  ): Promise<T> {
    const run = () =>
      this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.idempotencyRecord.findFirst({
          where: {
            organizationId: claim.organizationId,
            scope: claim.scope,
            key: claim.key,
          },
        });

        if (existing) {
          if (existing.requestFingerprint !== claim.fingerprint) {
            throw new ForgeOpsError(
              'IDEMPOTENCY_KEY_REUSED',
              'This idempotency key was already used for a different command.',
              { idempotencyKey: claim.key },
            );
          }

          if (existing.status === 'COMPLETED' && existing.resultRef) {
            const replayed = await this.loadIdempotentReplay(
              transaction,
              claim.scope,
              existing.resultRef,
              claim.organizationId,
            );

            if (replayed !== null) {
              return replayed as T;
            }
          }

          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The matching idempotent command is incomplete or its result is unavailable.',
            { idempotencyKey: claim.key },
          );
        } else {
          await transaction.idempotencyRecord.create({
            data: {
              id: uuidv7(),
              organizationId: claim.organizationId,
              scope: claim.scope,
              key: claim.key,
              requestFingerprint: claim.fingerprint,
              status: 'IN_FLIGHT',
            },
          });
        }

        const executed = await execute(transaction);

        await transaction.idempotencyRecord.update({
          where: {
            organizationId_scope_key: {
              organizationId: claim.organizationId,
              scope: claim.scope,
              key: claim.key,
            },
          },
          data: {
            status: 'COMPLETED',
            resultRef: executed.resultRef,
            completedAt: new Date(),
          },
        });

        return executed.result;
      });

    try {
      return await run();
    } catch (error) {
      if (!isIdempotencyClaimConflict(error)) {
        throw error;
      }

      return this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.idempotencyRecord.findFirst({
          where: {
            organizationId: claim.organizationId,
            scope: claim.scope,
            key: claim.key,
          },
        });

        if (!existing || existing.requestFingerprint !== claim.fingerprint) {
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was already used for a different command.',
            { idempotencyKey: claim.key },
          );
        }

        if (existing.status !== 'COMPLETED' || !existing.resultRef) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The matching idempotent command is still in progress.',
            { idempotencyKey: claim.key },
          );
        }

        const replayed = await this.loadIdempotentReplay(
          transaction,
          claim.scope,
          existing.resultRef,
          claim.organizationId,
        );

        if (replayed === null) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The matching idempotent result is unavailable.',
            { idempotencyKey: claim.key },
          );
        }

        return replayed as T;
      });
    }
  }

  private async loadIdempotentReplay(
    transaction: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    scope: string,
    resultRef: string,
    organizationId: string,
  ): Promise<unknown> {
    if (scope === 'process-assurance.readiness-review.approve') {
      const row = await transaction.approvalEvent.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toApproval(row) : null;
    }

    if (scope === 'process-assurance.case.create' || scope === 'process-assurance.case.update') {
      const row = await transaction.processAssuranceApplicationCase.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toCase(row) : null;
    }

    if (scope === 'process-assurance.case.freeze') {
      const row = await transaction.processAssuranceApplicationCase.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toCase(row) : null;
    }

    if (scope === 'process-assurance.case.g0') {
      const evaluation = await transaction.processAssuranceGateEvaluation.findFirst({
        where: { organizationId, id: resultRef },
      });
      if (!evaluation) {
        return null;
      }
      const gaps = await transaction.processAssuranceGap.findMany({
        where: { organizationId, gateEvaluationId: resultRef },
      });
      const workItems = await transaction.processAssuranceGapWorkItem.findMany({
        where: { organizationId, gapId: { in: gaps.map((gap) => gap.id) } },
        include: { workItem: true },
      });
      return {
        evaluation: this.toEvaluation(evaluation),
        gaps: gaps.map((gap) => this.toGap(gap)),
        workItems: workItems.map((item) => this.toGapWorkItem(item, item.workItem.displayId)),
      };
    }

    if (scope === 'process-assurance.disposition.create') {
      const row = await transaction.processAssuranceFeasibilityDisposition.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toDisposition(row) : null;
    }

    if (scope === 'process-assurance.gap.command') {
      const gap = await transaction.processAssuranceGap.findFirst({
        where: { organizationId, id: resultRef },
      });
      if (!gap) {
        return null;
      }
      const workItem = await transaction.processAssuranceGapWorkItem.findFirst({
        where: { organizationId, gapId: gap.id },
        include: { workItem: true },
      });
      return workItem
        ? {
            gap: this.toGap(gap),
            workItem: this.toGapWorkItem(workItem, workItem.workItem.displayId),
          }
        : null;
    }

    if (scope.startsWith('process-assurance.feedstock.product')) {
      const row = await transaction.feedstockProduct.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toProduct(row) : null;
    }
    if (scope.startsWith('process-assurance.feedstock.lot')) {
      const row = await transaction.feedstockLot.findFirst({
        where: { organizationId, id: resultRef },
      });
      if (!row) {
        return null;
      }
      if (scope.endsWith('blend') || scope.endsWith('split') || scope.endsWith('condition')) {
        const siblings = await transaction.feedstockLot.findMany({
          where: { organizationId, originOperationId: row.originOperationId },
        });
        return siblings.map((item) => this.toLot(item));
      }
      return this.toLot(row);
    }
    if (
      scope === 'process-assurance.feedstock.container' ||
      scope === 'process-assurance.feedstock.custody'
    ) {
      const row = await transaction.feedstockContainer.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toContainer(row) : null;
    }
    if (scope === 'process-assurance.feedstock.exposure') {
      const row = await transaction.exposureEvent.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toExposure(row) : null;
    }
    if (scope === 'process-assurance.feedstock.sample') {
      const row = await transaction.powderSample.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toSample(row) : null;
    }
    if (scope === 'process-assurance.feedstock.characterize') {
      const row = await transaction.characterizationResult.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toResult(row) : null;
    }
    if (scope === 'process-assurance.feedstock.g1') {
      const evaluation = await transaction.processAssuranceGateEvaluation.findFirst({
        where: { organizationId, id: resultRef },
      });
      if (!evaluation) {
        return null;
      }
      const gaps = await transaction.processAssuranceGap.findMany({
        where: { organizationId, gateEvaluationId: resultRef },
      });
      const workItems = await transaction.processAssuranceGapWorkItem.findMany({
        where: { organizationId, gapId: { in: gaps.map((gap) => gap.id) } },
        include: { workItem: true },
      });
      return {
        evaluation: this.toEvaluation(evaluation),
        gaps: gaps.map((gap) => this.toGap(gap)),
        workItems: workItems.map((item) => this.toGapWorkItem(item, item.workItem.displayId)),
      };
    }
    if (scope === 'process-assurance.feedstock.waiver') {
      const row = await transaction.feedstockWaiver.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toWaiver(row) : null;
    }
    if (scope === 'process-assurance.feedstock.passport') {
      const passport = await transaction.feedstockPassport.findFirst({
        where: { organizationId, id: resultRef },
      });
      const artifact = await transaction.processAssuranceIssuedArtifact.findFirst({
        where: { organizationId, passportId: resultRef },
      });
      return passport && artifact
        ? { passport: this.toPassport(passport), artifact: this.toArtifact(artifact) }
        : null;
    }

    if (scope === 'process-assurance.artifact.export') {
      const row = await transaction.processAssuranceIssuedArtifact.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toArtifact(row) : null;
    }

    if (
      scope === 'process-assurance.process.equipment' ||
      scope === 'process-assurance.process.configuration' ||
      scope === 'process-assurance.process.run' ||
      scope === 'process-assurance.process.coupon' ||
      scope === 'process-assurance.process.test' ||
      scope === 'process-assurance.process.doe' ||
      scope === 'process-assurance.transfer.create' ||
      scope === 'process-assurance.transfer.review' ||
      scope === 'process-assurance.envelope.create' ||
      scope === 'process-assurance.envelope.promote'
    ) {
      if (scope === 'process-assurance.process.equipment') {
        const row = await transaction.equipmentConfiguration.findFirst({
          where: { organizationId, id: resultRef },
        });
        return row ? this.toEquipment(row) : null;
      }
      if (scope === 'process-assurance.process.configuration') {
        const row = await transaction.processConfiguration.findFirst({
          where: { organizationId, id: resultRef },
        });
        return row ? this.toProcessConfiguration(row) : null;
      }
      if (scope === 'process-assurance.process.run') {
        const row = await transaction.runRecord.findFirst({
          where: { organizationId, id: resultRef },
        });
        return row ? this.toRun(row) : null;
      }
      if (scope === 'process-assurance.process.coupon') {
        const row = await transaction.coupon.findFirst({
          where: { organizationId, id: resultRef },
        });
        return row ? this.toCoupon(row) : null;
      }
      if (scope === 'process-assurance.process.test') {
        const row = await transaction.testResult.findFirst({
          where: { organizationId, id: resultRef },
        });
        return row ? this.toTestResult(row) : null;
      }
      if (scope === 'process-assurance.process.doe') {
        const row = await transaction.doePlan.findFirst({
          where: { organizationId, id: resultRef },
        });
        return row ? this.toDoePlan(row) : null;
      }
      if (
        scope === 'process-assurance.transfer.create' ||
        scope === 'process-assurance.transfer.review'
      ) {
        const row = await transaction.transferAssessment.findFirst({
          where: { organizationId, id: resultRef },
        });
        return row ? this.toTransfer(row) : null;
      }
      const row = await transaction.processEnvelope.findFirst({
        where: { organizationId, id: resultRef },
        include: { coupons: true },
      });
      return row
        ? this.toEnvelope(
            row,
            row.coupons.map((link) => link.couponId),
          )
        : null;
    }

    if (scope === 'process-assurance.transfer.evaluate') {
      const assessment = await transaction.transferAssessment.findFirst({
        where: { organizationId, id: resultRef },
      });
      if (!assessment) {
        return null;
      }
      const gaps = await transaction.processAssuranceGap.findMany({
        where: { organizationId, transferAssessmentId: resultRef },
      });
      const workItems = await transaction.processAssuranceGapWorkItem.findMany({
        where: { organizationId, gapId: { in: gaps.map((gap) => gap.id) } },
        include: { workItem: true },
      });
      return {
        assessment: this.toTransfer(assessment),
        gaps: gaps.map((gap) => this.toGap(gap)),
        workItems: workItems.map((item) => this.toGapWorkItem(item, item.workItem.displayId)),
      };
    }

    if (scope === 'process-assurance.process.g2') {
      const row = await transaction.processAssuranceGateEvaluation.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toEvaluation(row) : null;
    }

    if (
      scope === 'process-assurance.transfer.export' ||
      scope === 'process-assurance.process.packet'
    ) {
      const row = await transaction.processAssuranceIssuedArtifact.findFirst({
        where: { organizationId, id: resultRef },
      });
      return row ? this.toArtifact(row) : null;
    }

    return null;
  }

  private async createGapWithWorkItem(
    transaction: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    input: {
      id?: string;
      organizationId: string;
      projectId: string;
      pilotId: string;
      caseId?: string | null;
      lotId?: string | null;
      containerId?: string | null;
      passportId?: string | null;
      transferAssessmentId?: string | null;
      envelopeId?: string | null;
      runId?: string | null;
      gateEvaluationId?: string | null;
      origin: StoredGap['origin'];
      domain: string | null;
      code: string;
      message: string;
      ownerSeat: AuthoritySeatKey;
      ownerPersonId: string | null;
      actorPersonId: string;
      actorSessionId: string;
      existingWorkItem?: { id: string; displayId: string };
    },
  ): Promise<{ gap: StoredGap; workItem: StoredGapWorkItem }> {
    const gapId = input.id ?? uuidv7();
    const gap = await transaction.processAssuranceGap.create({
      data: {
        id: gapId,
        organizationId: input.organizationId,
        projectId: input.projectId,
        pilotId: input.pilotId,
        caseId: input.caseId ?? null,
        lotId: input.lotId ?? null,
        containerId: input.containerId ?? null,
        passportId: input.passportId ?? null,
        transferAssessmentId: input.transferAssessmentId ?? null,
        envelopeId: input.envelopeId ?? null,
        runId: input.runId ?? null,
        gateEvaluationId: input.gateEvaluationId ?? null,
        origin: input.origin,
        domain: input.domain,
        code: input.code,
        message: input.message,
        ownerSeat: input.ownerSeat,
        ownerPersonId: input.ownerPersonId,
        createdByPersonId: input.actorPersonId,
        createdSessionId: input.actorSessionId,
      },
    });

    let workItemId: string;
    let workItemDisplayId: string;
    if (input.existingWorkItem) {
      workItemId = input.existingWorkItem.id;
      workItemDisplayId = input.existingWorkItem.displayId;
    } else {
      const title = `Close process-assurance gap ${input.code}`;
      const workItem = await this.workStore.createLinkedClosureAction(transaction, {
        organizationId: input.organizationId,
        projectId: input.projectId,
        requesterPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        title,
        description: input.message,
        type: workItemTypeForGapCode(input.code),
        accountableOwnerPersonId: input.ownerPersonId,
        nextAction: `Resolve ${input.code} under the ${input.ownerSeat} seat.`,
        acceptanceCriteria: input.message,
        linkedObjectType: 'ProcessAssuranceGap',
        linkedObjectId: gap.id,
      });
      workItemId = workItem.id;
      workItemDisplayId = workItem.displayId;
    }

    const link = await transaction.processAssuranceGapWorkItem.create({
      data: {
        id: uuidv7(),
        organizationId: input.organizationId,
        projectId: input.projectId,
        gapId: gap.id,
        workItemId,
        linkType: 'CLOSURE_ACTION',
      },
    });

    await this.audit.record(transaction, {
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      action:
        input.origin === 'HUMAN_COMMAND'
          ? 'processAssurance.gap.command'
          : 'processAssurance.gate.evaluate',
      objectType: 'ProcessAssuranceGap',
      objectId: gap.id,
      summary: 'Created a governed process-assurance gap and linked WorkItem.',
      details: {
        origin: input.origin,
        code: input.code,
        ownerSeat: input.ownerSeat,
        workItemId,
      },
    });

    return {
      gap: this.toGap(gap),
      workItem: this.toGapWorkItem(link, workItemDisplayId),
    };
  }
}

function zArray<T>(schema: { parse(value: unknown): T }, value: unknown): T[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((entry) => schema.parse(entry));
}
