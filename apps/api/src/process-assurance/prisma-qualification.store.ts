// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  G4GateSnapshotSchema,
  GateEvaluationResultSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  QualificationBindingSchema,
  QualificationDeviationSchema,
  QualificationEvidenceLinkSchema,
  QualificationPackageSchema,
  QualificationRequirementSchema,
  RequalificationTriggerSchema,
  workItemTypeForGapCode,
  type AuthoritySeatKey,
  type DataClassification,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaWorkStore } from '../work/prisma-work.store';
import type { StoredGap, StoredGapWorkItem, StoredIssuedArtifact } from './process-assurance.store';
import type {
  QualificationStore,
  StoredQualificationEvaluation,
  StoredQualificationPackage,
} from './qualification.store';

type SqlClient = Pick<PrismaService, '$queryRaw' | '$executeRaw'>;
type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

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

interface PackageRow {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  displayKey: string;
  revision: number;
  state: string;
  scope: string;
  limits: unknown;
  approvalMethod: string;
  binding: unknown;
  requiredSeats: unknown;
  snapshotSha256: string;
  validity: string;
  invalidationReason: string | null;
  gateEvaluationId: string | null;
  powderQualificationState: string;
  processQualificationState: string;
  applicationQualificationState: string;
  productionReleaseState: string;
  createdByPersonId: string;
  createdAt: Date;
  updatedAt: Date;
}

interface RequirementRow {
  id: string;
  organizationId: string;
  packageId: string;
  ordinal: number;
  requirementKey: string;
  title: string;
  domain: string;
  scoped: boolean;
  scope: string;
  limits: unknown;
  requiredEvidenceClasses: unknown;
  disposition: string;
  ownerSeat: string;
  ownerPersonId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface EvidenceLinkRow {
  id: string;
  organizationId: string;
  packageId: string;
  requirementId: string;
  evidenceClass: string;
  sourceRecordType: string;
  sourceRecordId: string;
  sourceRevision: number;
  title: string;
  contentSha256: string;
  accepted: boolean;
  current: boolean;
  representative: boolean;
  acceptanceRationale: string | null;
  acceptedByPersonId: string | null;
  acceptedAt: Date | null;
  dataClassification: string;
  createdAt: Date;
}

interface DeviationRow {
  id: string;
  organizationId: string;
  packageId: string;
  requirementId: string;
  reason: string;
  limits: unknown;
  approved: boolean;
  approvedByPersonId: string | null;
  approvalEventId: string | null;
  boundPackageRevision: number;
  boundSnapshotSha256: string;
  expiresAt: Date | null;
  createdAt: Date;
}

interface TriggerRow {
  id: string;
  organizationId: string;
  packageId: string;
  triggerKey: string;
  description: string;
  monitoredRecordType: string;
  monitoredRecordId: string;
  baselineRevision: number;
  baselineSha256: string;
  active: boolean;
  ownerSeat: string;
  createdAt: Date;
}

interface EvaluationRow {
  id: string;
  organizationId: string;
  pilotId: string;
  qualificationPackageId: string;
  evaluatorPersonId: string;
  snapshot: unknown;
  snapshotSha256: string;
  result: unknown;
  validity: string;
  createdAt: Date;
}

interface GapRow {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  qualificationPackageId: string;
  gateEvaluationId: string;
  domain: string | null;
  code: string;
  message: string;
  ownerSeat: string;
  ownerPersonId: string | null;
  state: string;
  createdAt: Date;
}

interface GapWorkItemRow {
  id: string;
  organizationId: string;
  projectId: string;
  gapId: string;
  workItemId: string;
  workItemDisplayId: string;
  createdAt: Date;
}

interface ArtifactRow {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  passportId: string;
  envelopeId: string;
  readinessReviewId: string;
  qualificationPackageId: string;
  kind: string;
  generatorVersion: string;
  content: Uint8Array;
  contentSha256: string;
  inputSnapshot: unknown;
  inputSnapshotSha256: string;
  approvalState: string;
  dataClassification: string;
  createdAt: Date;
}

@Injectable()
export class PrismaQualificationStore implements QualificationStore {
  private readonly workStore: Pick<PrismaWorkStore, 'createLinkedClosureAction'>;

  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(PrismaWorkStore)
    workStore?: Pick<PrismaWorkStore, 'createLinkedClosureAction'>,
  ) {
    this.workStore = workStore ?? new PrismaWorkStore(prisma, audit);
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
    if (!existing) return null;
    if (existing.requestFingerprint !== fingerprint) return 'mismatch';
    return { resultRef: existing.status === 'COMPLETED' ? existing.resultRef : null };
  }

  async createPackage(
    input: Parameters<QualificationStore['createPackage']>[0],
  ): Promise<StoredQualificationPackage> {
    const binding = input.binding;
    const packageId = await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.qualification-package.create',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "qualification_packages" (
          "qualification_package_id", "organization_id", "project_id", "pilot_id", "display_key",
          "scope", "limits", "approval_method", "binding", "required_seats",
          "material_identity_id", "material_identity_key", "passport_id", "g0_evaluation_id",
          "g1_evaluation_id", "process_envelope_id", "g2_evaluation_id", "readiness_review_id",
          "g3_evaluation_id", "snapshot_sha256", "powder_qualification_state",
          "process_qualification_state", "application_qualification_state",
          "created_by_person_id", "created_session_id"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
          ${input.pilotId}::uuid, ${input.displayKey}, ${input.scope},
          ${JSON.stringify(input.limits)}::jsonb, ${input.approvalMethod},
          ${JSON.stringify(binding)}::jsonb, ${JSON.stringify(input.requiredSeats)}::jsonb,
          ${binding.materialIdentityId}::uuid, ${binding.materialIdentityKey},
          ${binding.passportId}::uuid, ${binding.g0EvaluationId}::uuid,
          ${binding.g1EvaluationId}::uuid, ${binding.processEnvelopeId}::uuid,
          ${binding.g2EvaluationId}::uuid, ${binding.readinessReviewId}::uuid,
          ${binding.g3EvaluationId}::uuid, ${input.snapshotSha256},
          ${input.powderQualificationState}::"qualification_package_state",
          ${input.processQualificationState}::"qualification_package_state",
          ${input.applicationQualificationState}::"qualification_package_state",
          ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
        )
      `);

        for (const requirement of input.requirements) {
          await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "qualification_requirements" (
            "qualification_requirement_id", "organization_id", "project_id", "pilot_id", "package_id",
            "requirement_key", "title", "domain", "scoped", "scope", "limits",
            "required_evidence_classes", "disposition", "owner_seat", "owner_person_id", "ordinal"
          ) VALUES (
            ${requirement.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${input.pilotId}::uuid, ${input.id}::uuid, ${requirement.requirementKey},
            ${requirement.title}, ${requirement.domain}::"qualification_domain",
            ${requirement.scoped}, ${requirement.scope}, ${JSON.stringify(requirement.limits)}::jsonb,
            ${JSON.stringify(requirement.requiredEvidenceClasses)}::jsonb,
            ${requirement.disposition}::"qualification_requirement_disposition",
            ${requirement.ownerSeat}::"process_assurance_authority_seat_key",
            ${requirement.ownerPersonId}::uuid, ${requirement.ordinal}
          )
        `);

          for (const link of requirement.evidenceLinks) {
            await transaction.$executeRaw(Prisma.sql`
            INSERT INTO "qualification_evidence_links" (
              "qualification_evidence_link_id", "organization_id", "project_id", "pilot_id",
              "package_id", "requirement_id", "evidence_class", "source_record_type",
              "source_record_id", "source_revision", "title", "content_sha256", "accepted",
              "current", "representative", "acceptance_rationale", "accepted_by_person_id",
              "accepted_at", "data_classification"
            ) VALUES (
              ${link.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
              ${input.pilotId}::uuid, ${input.id}::uuid, ${requirement.id}::uuid,
              ${link.evidenceClass}::"qualification_evidence_class", ${link.sourceRecordType},
              ${link.sourceRecordId}::uuid, ${link.sourceRevision}, ${link.title},
              ${link.contentSha256}, ${link.accepted}, ${link.current}, ${link.representative},
              ${link.acceptanceRationale}, ${link.acceptedByPersonId}::uuid,
              ${link.acceptedAt}::timestamptz,
              ${link.dataClassification}::"process_assurance_data_classification"
            )
          `);
          }

          if (requirement.deviation) {
            const deviation = requirement.deviation;
            await transaction.$executeRaw(Prisma.sql`
            INSERT INTO "qualification_deviations" (
              "qualification_deviation_id", "organization_id", "project_id", "pilot_id",
              "package_id", "requirement_id", "reason", "limits", "approved",
              "approved_by_person_id", "approval_event_id", "bound_package_revision",
              "bound_snapshot_sha256", "expires_at"
            ) VALUES (
              ${deviation.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
              ${input.pilotId}::uuid, ${input.id}::uuid, ${requirement.id}::uuid,
              ${deviation.reason}, ${JSON.stringify(deviation.limits)}::jsonb, ${deviation.approved},
              ${deviation.approvedByPersonId}::uuid, ${deviation.approvalEventId}::uuid,
              ${deviation.boundPackageRevision}, ${deviation.boundSnapshotSha256},
              ${deviation.expiresAt}::timestamptz
            )
          `);
          }
        }

        for (const trigger of input.triggers) {
          await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "requalification_triggers" (
            "requalification_trigger_id", "organization_id", "project_id", "pilot_id", "package_id",
            "trigger_key", "description", "monitored_record_type", "monitored_record_id",
            "baseline_revision", "baseline_sha256", "active", "owner_seat"
          ) VALUES (
            ${trigger.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${input.pilotId}::uuid, ${input.id}::uuid, ${trigger.triggerKey}, ${trigger.description},
            ${trigger.monitoredRecordType}, ${trigger.monitoredRecordId}::uuid,
            ${trigger.baselineRevision}, ${trigger.baselineSha256}, ${trigger.active},
            ${trigger.ownerSeat}::"process_assurance_authority_seat_key"
          )
        `);
        }

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.qualification.manage',
          objectType: 'QualificationPackage',
          objectId: input.id,
          summary: 'Created an immutable qualification package snapshot.',
          details: {
            requirementCount: input.requirements.length,
            triggerCount: input.triggers.length,
            snapshotSha256: input.snapshotSha256,
          },
        });
        return input.id;
      },
    );

    return this.requirePackage(input.organizationId, packageId);
  }

  async findPackage(
    organizationId: string,
    packageId: string,
  ): Promise<StoredQualificationPackage | null> {
    const packages = await this.readPackages(
      this.prisma,
      organizationId,
      Prisma.sql`AND p."qualification_package_id" = ${packageId}::uuid`,
    );
    return packages[0] ?? null;
  }

  async listPackages(
    organizationId: string,
    pilotId: string,
  ): Promise<StoredQualificationPackage[]> {
    return this.readPackages(
      this.prisma,
      organizationId,
      Prisma.sql`AND p."pilot_id" = ${pilotId}::uuid ORDER BY p."created_at" DESC`,
    );
  }

  async approveDeviation(
    input: Parameters<QualificationStore['approveDeviation']>[0],
  ): Promise<void> {
    const updated = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE "qualification_deviations" deviation
         SET "approved" = TRUE,
             "approved_by_person_id" = ${input.approvedByPersonId}::uuid,
             "approval_event_id" = ${input.approvalEventId}::uuid
       WHERE deviation."organization_id" = ${input.organizationId}::uuid
         AND deviation."package_id" = ${input.packageId}::uuid
         AND deviation."qualification_deviation_id" = ${input.deviationId}::uuid
         AND deviation."approved" = FALSE
         AND deviation."bound_package_revision" = ${input.expectedRevision}
         AND deviation."bound_snapshot_sha256" = ${input.snapshotSha256}
         AND EXISTS (
           SELECT 1
             FROM "qualification_packages" package
            WHERE package."organization_id" = deviation."organization_id"
              AND package."qualification_package_id" = deviation."package_id"
              AND package."revision" = deviation."bound_package_revision"
              AND package."snapshot_sha256" = deviation."bound_snapshot_sha256"
              AND package."validity" = 'VALID'
              AND package."gate_evaluation_id" IS NULL
         )
         AND EXISTS (
           SELECT 1
             FROM "approval_events" approval
            WHERE approval."organization_id" = deviation."organization_id"
              AND approval."approval_event_id" = ${input.approvalEventId}::uuid
              AND approval."target_type" = 'QualificationDeviation'
              AND approval."target_id" = deviation."qualification_deviation_id"
              AND approval."target_revision" = deviation."bound_package_revision"
              AND approval."decision" = 'APPROVE'
              AND approval."actor_person_id" = ${input.approvedByPersonId}::uuid
              AND approval."actor_session_id" IS NOT NULL
         )
    `);
    if (updated > 0) return;

    const existing = await this.prisma.$queryRaw<Array<{ approved: boolean }>>(Prisma.sql`
      SELECT "approved"
        FROM "qualification_deviations"
       WHERE "organization_id" = ${input.organizationId}::uuid
         AND "package_id" = ${input.packageId}::uuid
         AND "qualification_deviation_id" = ${input.deviationId}::uuid
         AND "approved" = TRUE
         AND "approved_by_person_id" = ${input.approvedByPersonId}::uuid
         AND "approval_event_id" = ${input.approvalEventId}::uuid
         AND "bound_package_revision" = ${input.expectedRevision}
         AND "bound_snapshot_sha256" = ${input.snapshotSha256}
    `);
    if (existing.length === 0) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The deviation approval no longer targets the current qualification snapshot.',
      );
    }
  }

  async persistEvaluation(
    input: Parameters<QualificationStore['persistEvaluation']>[0],
  ): Promise<Awaited<ReturnType<QualificationStore['persistEvaluation']>>> {
    const evaluationId = await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.qualification-package.evaluate',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const locked = await transaction.$queryRaw<
          Array<{ revision: number; gateEvaluationId: string | null; validity: string }>
        >(Prisma.sql`
        SELECT "revision", "gate_evaluation_id" AS "gateEvaluationId", "validity"::text AS validity
          FROM "qualification_packages"
         WHERE "organization_id" = ${input.organizationId}::uuid
           AND "qualification_package_id" = ${input.packageId}::uuid
         FOR UPDATE
      `);
        const current = locked[0];
        if (
          !current ||
          current.revision !== input.expectedRevision ||
          current.gateEvaluationId !== null ||
          current.validity !== 'VALID'
        ) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The qualification package changed before G4 evaluation.',
          );
        }

        await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "process_assurance_gate_evaluations" (
          "process_assurance_gate_evaluation_id", "organization_id", "pilot_id",
          "qualification_package_id", "evaluator_person_id", "evaluator_session_id",
          "gate", "status", "snapshot_sha256", "snapshot", "result"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.pilotId}::uuid,
          ${input.packageId}::uuid, ${input.evaluatorPersonId}::uuid,
          ${input.evaluatorSessionId}::uuid, 'G4', ${input.result.status},
          ${input.snapshotSha256}, ${JSON.stringify(input.snapshot)}::jsonb,
          ${JSON.stringify(input.result)}::jsonb
        )
      `);

        const gapIds: string[] = [];
        for (const gap of input.result.gaps) {
          const gapId = uuidv7();
          const owner = input.gapOwners[gap.code];
          if (!owner) {
            throw new ForgeOpsError('FORBIDDEN', `No deterministic owner exists for ${gap.code}.`);
          }
          await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "process_assurance_gaps" (
            "process_assurance_gap_id", "organization_id", "project_id", "pilot_id",
            "qualification_package_id", "gate_evaluation_id", "origin", "domain", "code",
            "message", "owner_seat", "owner_person_id", "created_by_person_id", "created_session_id"
          ) VALUES (
            ${gapId}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${input.pilotId}::uuid, ${input.packageId}::uuid, ${input.id}::uuid,
            'GATE_EVALUATION', ${gap.domain}, ${gap.code}, ${gap.message},
            ${owner.seat}::"process_assurance_authority_seat_key", ${owner.personId}::uuid,
            ${input.evaluatorPersonId}::uuid, ${input.evaluatorSessionId}::uuid
          )
        `);
          const workItem = await this.workStore.createLinkedClosureAction(transaction, {
            organizationId: input.organizationId,
            projectId: input.projectId,
            requesterPersonId: input.evaluatorPersonId,
            actorSessionId: input.evaluatorSessionId,
            title: `Close G4 qualification gap ${gap.code}`,
            description: gap.message,
            type: workItemTypeForGapCode(gap.code),
            accountableOwnerPersonId: owner.personId,
            nextAction: `Resolve ${gap.code} under the ${owner.seat} seat.`,
            acceptanceCriteria: gap.message,
            linkedObjectType: 'ProcessAssuranceGap',
            linkedObjectId: gapId,
          });
          await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "process_assurance_gap_work_items" (
            "process_assurance_gap_work_item_id", "organization_id", "project_id", "gap_id",
            "work_item_id", "link_type"
          ) VALUES (
            ${uuidv7()}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${gapId}::uuid, ${workItem.id}::uuid, 'CLOSURE_ACTION'
          )
        `);
          gapIds.push(gapId);
        }

        const updated = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        UPDATE "qualification_packages"
           SET "state" = ${input.packageState}::"qualification_package_state",
               "powder_qualification_state" = ${input.domainStates.powder}::"qualification_package_state",
               "process_qualification_state" = ${input.domainStates.process}::"qualification_package_state",
               "application_qualification_state" = ${input.domainStates.application}::"qualification_package_state",
               "gate_evaluation_id" = ${input.id}::uuid,
               "revision" = "revision" + 1,
               "updated_at" = CURRENT_TIMESTAMP
         WHERE "organization_id" = ${input.organizationId}::uuid
           AND "qualification_package_id" = ${input.packageId}::uuid
           AND "revision" = ${input.expectedRevision}
        RETURNING "qualification_package_id" AS id
      `);
        if (updated.length !== 1) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The qualification package changed during G4 evaluation.',
          );
        }

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.evaluatorPersonId,
          actorSessionId: input.evaluatorSessionId,
          action: 'processAssurance.gate.evaluate',
          objectType: 'QualificationPackage',
          objectId: input.packageId,
          summary: `Evaluated G4 as ${input.result.status}.`,
          details: { evaluationId: input.id, snapshotSha256: input.snapshotSha256, gapIds },
        });
        return input.id;
      },
    );

    const [qualificationPackage, evaluation, gaps, workItems] = await Promise.all([
      this.requirePackage(input.organizationId, input.packageId),
      this.findEvaluation(input.organizationId, input.packageId, evaluationId),
      this.listGaps(input.organizationId, input.packageId),
      this.listGapWorkItems(input.organizationId, input.packageId),
    ]);
    if (!evaluation) {
      throw new ForgeOpsError('INTERNAL', 'The persisted G4 evaluation is unavailable.');
    }
    return { package: qualificationPackage, evaluation, gaps, workItems };
  }

  async findEvaluation(
    organizationId: string,
    packageId: string,
    evaluationId?: string,
  ): Promise<StoredQualificationEvaluation | null> {
    const idFilter = evaluationId
      ? Prisma.sql`AND "process_assurance_gate_evaluation_id" = ${evaluationId}::uuid`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<EvaluationRow[]>(Prisma.sql`
      SELECT "process_assurance_gate_evaluation_id" AS id, "organization_id" AS "organizationId",
             "pilot_id" AS "pilotId", "qualification_package_id" AS "qualificationPackageId",
             "evaluator_person_id" AS "evaluatorPersonId", "snapshot",
             "snapshot_sha256" AS "snapshotSha256", "result", "validity"::text AS validity,
             "created_at" AS "createdAt"
        FROM "process_assurance_gate_evaluations"
       WHERE "organization_id" = ${organizationId}::uuid
         AND "qualification_package_id" = ${packageId}::uuid
         AND "gate" = 'G4' ${idFilter}
       ORDER BY "created_at" DESC LIMIT 1
    `);
    return rows[0] ? this.toEvaluation(rows[0]) : null;
  }

  async listGaps(organizationId: string, packageId: string): Promise<StoredGap[]> {
    const rows = await this.prisma.$queryRaw<GapRow[]>(Prisma.sql`
      SELECT "process_assurance_gap_id" AS id, "organization_id" AS "organizationId",
             "project_id" AS "projectId", "pilot_id" AS "pilotId",
             "qualification_package_id" AS "qualificationPackageId",
             "gate_evaluation_id" AS "gateEvaluationId", "domain", "code", "message",
             "owner_seat"::text AS "ownerSeat", "owner_person_id" AS "ownerPersonId",
             "state"::text AS state, "created_at" AS "createdAt"
        FROM "process_assurance_gaps"
       WHERE "organization_id" = ${organizationId}::uuid
         AND "qualification_package_id" = ${packageId}::uuid
       ORDER BY "created_at", "process_assurance_gap_id"
    `);
    return rows.map((row) => this.toGap(row));
  }

  async listGapWorkItems(organizationId: string, packageId: string): Promise<StoredGapWorkItem[]> {
    const rows = await this.prisma.$queryRaw<GapWorkItemRow[]>(Prisma.sql`
      SELECT link."process_assurance_gap_work_item_id" AS id,
             link."organization_id" AS "organizationId", link."project_id" AS "projectId",
             link."gap_id" AS "gapId", link."work_item_id" AS "workItemId",
             work."display_id" AS "workItemDisplayId", link."created_at" AS "createdAt"
        FROM "process_assurance_gap_work_items" link
        JOIN "process_assurance_gaps" gap
          ON gap."organization_id" = link."organization_id"
         AND gap."process_assurance_gap_id" = link."gap_id"
        JOIN "work_items" work
          ON work."organization_id" = link."organization_id"
         AND work."work_item_id" = link."work_item_id"
       WHERE link."organization_id" = ${organizationId}::uuid
         AND gap."qualification_package_id" = ${packageId}::uuid
       ORDER BY link."created_at", link."process_assurance_gap_work_item_id"
    `);
    return rows.map((row) => ({
      ...row,
      linkType: 'CLOSURE_ACTION',
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async issueArtifact(
    input: Parameters<QualificationStore['issueArtifact']>[0],
  ): Promise<StoredIssuedArtifact> {
    await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.qualification-claim.issue',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "process_assurance_issued_artifacts" (
          "process_assurance_issued_artifact_id", "organization_id", "project_id", "pilot_id",
          "passport_id", "envelope_id", "readiness_review_id", "qualification_package_id", "kind",
          "generator_version", "content", "content_sha256", "input_snapshot", "input_snapshot_sha256",
          "approval_state", "data_classification", "production_release_label",
          "production_release_state"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
          ${input.pilotId}::uuid, ${input.passportId}::uuid, ${input.envelopeId}::uuid,
          ${input.readinessReviewId}::uuid, ${input.packageId}::uuid, 'QUALIFICATION_CLAIM',
          ${input.generatorVersion}, ${Buffer.from(input.content)}, ${input.contentSha256},
          ${JSON.stringify(input.inputSnapshot)}::jsonb, ${input.inputSnapshotSha256},
          ${input.approvalState},
          ${input.dataClassification}::"process_assurance_data_classification",
          ${PILOT_NOT_PRODUCTION_RELEASE_LABEL}, 'NOT_AUTHORIZED'
        )
      `);
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.qualification.issue',
          objectType: 'ProcessAssuranceIssuedArtifact',
          objectId: input.id,
          summary: 'Issued an immutable qualification claim artifact.',
          details: {
            qualificationPackageId: input.packageId,
            contentSha256: input.contentSha256,
          },
        });
        return input.id;
      },
    );
    const artifact = await this.findArtifact(input.organizationId, input.packageId);
    if (!artifact) {
      throw new ForgeOpsError('INTERNAL', 'The qualification artifact did not persist.');
    }
    return artifact;
  }

  async findArtifact(
    organizationId: string,
    packageId: string,
  ): Promise<StoredIssuedArtifact | null> {
    const rows = await this.prisma.$queryRaw<ArtifactRow[]>(Prisma.sql`
      SELECT "process_assurance_issued_artifact_id" AS id, "organization_id" AS "organizationId",
             "project_id" AS "projectId", "pilot_id" AS "pilotId", "passport_id" AS "passportId",
             "envelope_id" AS "envelopeId", "readiness_review_id" AS "readinessReviewId",
             "qualification_package_id" AS "qualificationPackageId", "kind"::text AS kind,
             "generator_version" AS "generatorVersion", "content",
             "content_sha256" AS "contentSha256", "input_snapshot" AS "inputSnapshot",
             "input_snapshot_sha256" AS "inputSnapshotSha256",
             "approval_state" AS "approvalState",
             "data_classification"::text AS "dataClassification", "created_at" AS "createdAt"
        FROM "process_assurance_issued_artifacts"
       WHERE "organization_id" = ${organizationId}::uuid
         AND "qualification_package_id" = ${packageId}::uuid
         AND "kind" = 'QUALIFICATION_CLAIM'
       ORDER BY "created_at" DESC LIMIT 1
    `);
    return rows[0] ? this.toArtifact(rows[0]) : null;
  }

  private async readPackages(
    client: SqlClient,
    organizationId: string,
    filter: Prisma.Sql,
  ): Promise<StoredQualificationPackage[]> {
    const rows = await client.$queryRaw<PackageRow[]>(Prisma.sql`
      SELECT p."qualification_package_id" AS id, p."organization_id" AS "organizationId",
             p."project_id" AS "projectId", p."pilot_id" AS "pilotId",
             p."display_key" AS "displayKey", p."revision", p."state"::text AS state,
             p."scope", p."limits", p."approval_method" AS "approvalMethod", p."binding",
             p."required_seats" AS "requiredSeats", p."snapshot_sha256" AS "snapshotSha256",
             p."validity"::text AS validity, p."invalidation_reason" AS "invalidationReason",
             p."gate_evaluation_id" AS "gateEvaluationId",
             p."powder_qualification_state"::text AS "powderQualificationState",
             p."process_qualification_state"::text AS "processQualificationState",
             p."application_qualification_state"::text AS "applicationQualificationState",
             p."production_release_state" AS "productionReleaseState",
             p."created_by_person_id" AS "createdByPersonId",
             p."created_at" AS "createdAt", p."updated_at" AS "updatedAt"
        FROM "qualification_packages" p
       WHERE p."organization_id" = ${organizationId}::uuid ${filter}
    `);
    return Promise.all(
      rows.map(async (row) => {
        const [requirements, triggers] = await Promise.all([
          this.readRequirements(client, organizationId, row.id),
          this.readTriggers(client, organizationId, row.id),
        ]);
        return {
          ...this.toPackage(row),
          requirements,
          triggers,
        };
      }),
    );
  }

  private async readRequirements(client: SqlClient, organizationId: string, packageId: string) {
    const rows = await client.$queryRaw<RequirementRow[]>(Prisma.sql`
      SELECT "qualification_requirement_id" AS id, "organization_id" AS "organizationId",
             "package_id" AS "packageId", "ordinal", "requirement_key" AS "requirementKey",
             "title", "domain"::text AS domain, "scoped", "scope", "limits",
             "required_evidence_classes" AS "requiredEvidenceClasses",
             "disposition"::text AS disposition, "owner_seat"::text AS "ownerSeat",
             "owner_person_id" AS "ownerPersonId", "created_at" AS "createdAt",
             "updated_at" AS "updatedAt"
        FROM "qualification_requirements"
       WHERE "organization_id" = ${organizationId}::uuid AND "package_id" = ${packageId}::uuid
       ORDER BY "ordinal", "requirement_key"
    `);
    return Promise.all(
      rows.map(async (row) => {
        const [evidenceLinks, deviation] = await Promise.all([
          this.readEvidenceLinks(client, organizationId, row.id),
          this.readDeviation(client, organizationId, row.id),
        ]);
        return QualificationRequirementSchema.parse({
          ...row,
          evidenceLinks,
          deviation,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        });
      }),
    );
  }

  private async readEvidenceLinks(
    client: SqlClient,
    organizationId: string,
    requirementId: string,
  ) {
    const rows = await client.$queryRaw<EvidenceLinkRow[]>(Prisma.sql`
      SELECT "qualification_evidence_link_id" AS id, "organization_id" AS "organizationId",
             "package_id" AS "packageId", "requirement_id" AS "requirementId",
             "evidence_class"::text AS "evidenceClass",
             "source_record_type" AS "sourceRecordType",
             "source_record_id" AS "sourceRecordId", "source_revision" AS "sourceRevision",
             "title", "content_sha256" AS "contentSha256", "accepted", "current",
             "representative", "acceptance_rationale" AS "acceptanceRationale",
             "accepted_by_person_id" AS "acceptedByPersonId", "accepted_at" AS "acceptedAt",
             "data_classification"::text AS "dataClassification", "created_at" AS "createdAt"
        FROM "qualification_evidence_links"
       WHERE "organization_id" = ${organizationId}::uuid
         AND "requirement_id" = ${requirementId}::uuid
       ORDER BY "created_at", "qualification_evidence_link_id"
    `);
    return rows.map((row) =>
      QualificationEvidenceLinkSchema.parse({
        ...row,
        acceptedAt: row.acceptedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      }),
    );
  }

  private async readDeviation(client: SqlClient, organizationId: string, requirementId: string) {
    const rows = await client.$queryRaw<DeviationRow[]>(Prisma.sql`
      SELECT "qualification_deviation_id" AS id, "organization_id" AS "organizationId",
             "package_id" AS "packageId", "requirement_id" AS "requirementId", "reason",
             "limits", "approved", "approved_by_person_id" AS "approvedByPersonId",
             "approval_event_id" AS "approvalEventId",
             "bound_package_revision" AS "boundPackageRevision",
             "bound_snapshot_sha256" AS "boundSnapshotSha256",
             "expires_at" AS "expiresAt", "created_at" AS "createdAt"
        FROM "qualification_deviations"
       WHERE "organization_id" = ${organizationId}::uuid
         AND "requirement_id" = ${requirementId}::uuid
       LIMIT 1
    `);
    const row = rows[0];
    if (!row) return null;
    return QualificationDeviationSchema.parse({
      ...row,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    });
  }

  private async readTriggers(client: SqlClient, organizationId: string, packageId: string) {
    const rows = await client.$queryRaw<TriggerRow[]>(Prisma.sql`
      SELECT "requalification_trigger_id" AS id, "organization_id" AS "organizationId",
             "package_id" AS "packageId", "trigger_key" AS "triggerKey", "description",
             "monitored_record_type" AS "monitoredRecordType",
             "monitored_record_id" AS "monitoredRecordId",
             "baseline_revision" AS "baselineRevision",
             "baseline_sha256" AS "baselineSha256", "active",
             "owner_seat"::text AS "ownerSeat", "created_at" AS "createdAt"
        FROM "requalification_triggers"
       WHERE "organization_id" = ${organizationId}::uuid AND "package_id" = ${packageId}::uuid
       ORDER BY "trigger_key"
    `);
    return rows.map((row) =>
      RequalificationTriggerSchema.parse({
        ...row,
        createdAt: row.createdAt.toISOString(),
      }),
    );
  }

  private toPackage(row: PackageRow) {
    return QualificationPackageSchema.parse({
      ...row,
      binding: QualificationBindingSchema.parse(row.binding),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  private toEvaluation(row: EvaluationRow): StoredQualificationEvaluation {
    return {
      ...row,
      snapshot: G4GateSnapshotSchema.parse(row.snapshot),
      result: GateEvaluationResultSchema.parse(row.result),
      validity: row.validity as StoredQualificationEvaluation['validity'],
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toGap(row: GapRow): StoredGap {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      caseId: null,
      lotId: null,
      containerId: null,
      passportId: null,
      transferAssessmentId: null,
      envelopeId: null,
      runId: null,
      dispositionId: null,
      readinessReviewId: null,
      qualificationPackageId: row.qualificationPackageId,
      gateEvaluationId: row.gateEvaluationId,
      origin: 'GATE_EVALUATION',
      domain: row.domain,
      code: row.code,
      message: row.message,
      ownerSeat: row.ownerSeat as AuthoritySeatKey,
      ownerPersonId: row.ownerPersonId,
      state: row.state as StoredGap['state'],
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toArtifact(row: ArtifactRow): StoredIssuedArtifact {
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      pilotId: row.pilotId,
      caseId: null,
      dispositionId: null,
      passportId: row.passportId,
      lotId: null,
      containerId: null,
      transferAssessmentId: null,
      envelopeId: row.envelopeId,
      runId: null,
      readinessReviewId: row.readinessReviewId,
      qualificationPackageId: row.qualificationPackageId,
      kind: 'QUALIFICATION_CLAIM',
      generatorVersion: row.generatorVersion,
      content: row.content,
      contentSha256: row.contentSha256,
      inputSnapshot: row.inputSnapshot as Record<string, unknown>,
      inputSnapshotSha256: row.inputSnapshotSha256,
      approvalState: row.approvalState,
      dataClassification: row.dataClassification as DataClassification,
      productionReleaseLabel: PILOT_NOT_PRODUCTION_RELEASE_LABEL,
      productionReleaseState: 'NOT_AUTHORIZED',
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async requirePackage(organizationId: string, packageId: string) {
    const qualificationPackage = await this.findPackage(organizationId, packageId);
    if (!qualificationPackage) {
      throw new ForgeOpsError('INTERNAL', 'The qualification package did not persist.');
    }
    return qualificationPackage;
  }

  private async withIdempotency(
    claim: {
      organizationId: string;
      scope: string;
      key: string;
      fingerprint: string;
    },
    execute: (transaction: TransactionClient) => Promise<string>,
  ): Promise<string> {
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
            return existing.resultRef;
          }
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The matching idempotent command is incomplete.',
            { idempotencyKey: claim.key },
          );
        }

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

        const resultRef = await execute(transaction);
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
            resultRef,
            completedAt: new Date(),
          },
        });
        return resultRef;
      });

    try {
      return await run();
    } catch (error) {
      if (!isIdempotencyClaimConflict(error)) throw error;
      const existing = await this.prisma.idempotencyRecord.findFirst({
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
      return existing.resultRef;
    }
  }
}
