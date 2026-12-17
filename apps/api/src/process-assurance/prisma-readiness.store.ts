// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  G3GateSnapshotSchema,
  GateEvaluationResultSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  ReadinessBindingSchema,
  ReadinessItemDefinitionSchema,
  ReadinessItemSchema,
  ReadinessPolicySchema,
  ReadinessReviewSchema,
  workItemTypeForGapCode,
  type AuthoritySeatKey,
  type DataClassification,
  type ReadinessItemDefinition,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaWorkStore } from '../work/prisma-work.store';
import type { StoredGap, StoredGapWorkItem, StoredIssuedArtifact } from './process-assurance.store';
import type {
  ReadinessStore,
  StoredReadinessEvaluation,
  StoredReadinessPolicy,
  StoredReadinessReview,
} from './readiness.store';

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

interface PolicyRow {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  displayKey: string;
  revision: number;
  state: string;
  sourceCitation: string;
  sourceIssue: string | null;
  sourceIssueVerified: boolean;
  requiredSeats: unknown;
  snapshotSha256: string;
  validity: string;
  invalidationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DefinitionRow {
  id: string;
  policyId: string;
  category: string;
  itemKey: string;
  title: string;
  description: string;
  requirement: string;
  ownerSeat: string;
  allowedEvidenceTypes: unknown;
  constraintAllowed: boolean;
  ordinal: number;
}

interface ReviewRow {
  id: string;
  organizationId: string;
  projectId: string;
  pilotId: string;
  policyId: string;
  policyRevision: number;
  displayKey: string;
  revision: number;
  binding: unknown;
  result: string;
  validity: string;
  invalidationReason: string | null;
  invalidatedAt: Date | null;
  snapshotSha256: string;
  gateEvaluationId: string | null;
  productionReleaseState: string;
  createdByPersonId: string;
  createdAt: Date;
  updatedAt: Date;
}

interface ItemRow {
  id: string;
  reviewId: string;
  definitionId: string;
  category: string;
  itemKey: string;
  title: string;
  requirement: string;
  ownerSeat: string;
  disposition: string;
  evidence: unknown;
  constraintRationale: string | null;
  ownerPersonId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface EvaluationRow {
  id: string;
  organizationId: string;
  pilotId: string;
  readinessReviewId: string;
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
  readinessReviewId: string;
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
  containerId: string;
  envelopeId: string;
  runId: string | null;
  readinessReviewId: string;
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
export class PrismaReadinessStore implements ReadinessStore {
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

  async createPolicy(
    input: Parameters<ReadinessStore['createPolicy']>[0],
  ): Promise<StoredReadinessPolicy> {
    const policyId = await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.readiness-policy.create',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "readiness_policies" (
          "readiness_policy_id", "organization_id", "project_id", "pilot_id", "display_key",
          "source_citation", "source_issue", "source_issue_verified", "required_seats",
          "snapshot_sha256", "created_by_person_id", "created_session_id"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
          ${input.pilotId}::uuid, ${input.displayKey}, ${input.sourceCitation}, ${input.sourceIssue},
          ${input.sourceIssueVerified}, ${JSON.stringify(input.requiredSeats)}::jsonb,
          ${input.snapshotSha256}, ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
        )
      `);

        for (const definition of input.definitions) {
          await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "readiness_item_definitions" (
            "readiness_item_definition_id", "organization_id", "project_id", "pilot_id", "policy_id",
            "category", "item_key", "title", "description", "requirement", "owner_seat",
            "allowed_evidence_types", "constraint_allowed", "ordinal"
          ) VALUES (
            ${definition.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${input.pilotId}::uuid, ${input.id}::uuid, ${definition.category}::"readiness_category",
            ${definition.itemKey}, ${definition.title}, ${definition.description},
            ${definition.requirement}::"process_assurance_evidence_requirement",
            ${definition.ownerSeat}::"process_assurance_authority_seat_key",
            ${JSON.stringify(definition.allowedEvidenceTypes)}::jsonb,
            ${definition.constraintAllowed}, ${definition.ordinal}
          )
        `);
        }

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.readiness.manage',
          objectType: 'ReadinessPolicy',
          objectId: input.id,
          summary: 'Created a draft pre-spray readiness policy.',
          details: {
            definitionCount: input.definitions.length,
            snapshotSha256: input.snapshotSha256,
          },
        });
        return input.id;
      },
    );

    return this.requirePolicy(input.organizationId, policyId);
  }

  async freezePolicy(
    input: Parameters<ReadinessStore['freezePolicy']>[0],
  ): Promise<StoredReadinessPolicy | null> {
    const policyId = await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.readiness-policy.freeze',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const rows = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        UPDATE "readiness_policies"
           SET "state" = 'FROZEN', "revision" = "revision" + 1,
               "snapshot_sha256" = ${input.snapshotSha256}, "updated_at" = CURRENT_TIMESTAMP
         WHERE "organization_id" = ${input.organizationId}::uuid
           AND "readiness_policy_id" = ${input.policyId}::uuid
           AND "state" = 'DRAFT' AND "validity" = 'VALID'
           AND "revision" = ${input.expectedRevision}
        RETURNING "readiness_policy_id" AS id
      `);
        if (rows.length === 0) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The readiness policy changed before freeze.',
          );
        }
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.readiness.manage',
          objectType: 'ReadinessPolicy',
          objectId: input.policyId,
          summary: 'Froze the pre-spray readiness policy.',
          details: {
            expectedRevision: input.expectedRevision,
            snapshotSha256: input.snapshotSha256,
          },
        });
        return input.policyId;
      },
    );
    return this.requirePolicy(input.organizationId, policyId);
  }

  async findPolicy(
    organizationId: string,
    policyId: string,
  ): Promise<StoredReadinessPolicy | null> {
    const policies = await this.readPolicies(
      this.prisma,
      organizationId,
      Prisma.sql`AND p."readiness_policy_id" = ${policyId}::uuid`,
    );
    return policies[0] ?? null;
  }

  async listPolicies(organizationId: string, pilotId: string): Promise<StoredReadinessPolicy[]> {
    return this.readPolicies(
      this.prisma,
      organizationId,
      Prisma.sql`AND p."pilot_id" = ${pilotId}::uuid ORDER BY p."created_at" DESC`,
    );
  }

  async createReview(
    input: Parameters<ReadinessStore['createReview']>[0],
  ): Promise<StoredReadinessReview> {
    const binding = input.binding;
    const reviewId = await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.readiness-review.create',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "readiness_reviews" (
          "readiness_review_id", "organization_id", "project_id", "pilot_id", "policy_id",
          "policy_revision", "display_key", "material_identity_id", "material_identity_key",
          "container_id", "passport_id", "g1_evaluation_id", "equipment_configuration_id",
          "process_configuration_id", "process_envelope_id", "g2_evaluation_id",
          "procedure_revision_id", "preparation_record_id", "personnel_roster_revision_id",
          "conditions_record_id", "binding", "snapshot_sha256", "created_by_person_id", "created_session_id"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
          ${input.pilotId}::uuid, ${input.policyId}::uuid, ${input.policyRevision}, ${input.displayKey},
          ${binding.materialIdentityId}::uuid, ${binding.materialIdentityKey}, ${binding.containerId}::uuid,
          ${binding.passportId}::uuid, ${binding.g1EvaluationId}::uuid,
          ${binding.equipmentConfigurationId}::uuid, ${binding.processConfigurationId}::uuid,
          ${binding.processEnvelopeId}::uuid, ${binding.g2EvaluationId}::uuid,
          ${binding.procedureRevisionId}::uuid, ${binding.preparationRecordId}::uuid,
          ${binding.personnelRosterRevisionId}::uuid, ${binding.conditionsRecordId}::uuid,
          ${JSON.stringify(binding)}::jsonb, ${input.snapshotSha256},
          ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
        )
      `);

        for (const item of input.items) {
          await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "readiness_items" (
            "readiness_item_id", "organization_id", "project_id", "pilot_id", "review_id",
            "definition_id", "category", "item_key", "title", "requirement", "owner_seat",
            "disposition", "evidence", "constraint_rationale", "owner_person_id"
          ) VALUES (
            ${item.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${input.pilotId}::uuid, ${input.id}::uuid, ${item.definitionId}::uuid,
            ${item.definition.category}::"readiness_category", ${item.definition.itemKey},
            ${item.definition.title}, ${item.definition.requirement}::"process_assurance_evidence_requirement",
            ${item.definition.ownerSeat}::"process_assurance_authority_seat_key",
            ${item.disposition}::"readiness_item_disposition", ${JSON.stringify(item.evidence)}::jsonb,
            ${item.constraintRationale}, ${item.ownerPersonId}::uuid
          )
        `);
        }

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.readiness.manage',
          objectType: 'ReadinessReview',
          objectId: input.id,
          summary: 'Created an immutable pre-spray readiness review snapshot.',
          details: {
            policyId: input.policyId,
            itemCount: input.items.length,
            snapshotSha256: input.snapshotSha256,
          },
        });
        return input.id;
      },
    );
    return this.requireReview(input.organizationId, reviewId);
  }

  async findReview(
    organizationId: string,
    reviewId: string,
  ): Promise<StoredReadinessReview | null> {
    const reviews = await this.readReviews(
      this.prisma,
      organizationId,
      Prisma.sql`AND r."readiness_review_id" = ${reviewId}::uuid`,
    );
    return reviews[0] ?? null;
  }

  async listReviews(organizationId: string, pilotId: string): Promise<StoredReadinessReview[]> {
    return this.readReviews(
      this.prisma,
      organizationId,
      Prisma.sql`AND r."pilot_id" = ${pilotId}::uuid ORDER BY r."created_at" DESC`,
    );
  }

  async persistEvaluation(
    input: Parameters<ReadinessStore['persistEvaluation']>[0],
  ): Promise<Awaited<ReturnType<ReadinessStore['persistEvaluation']>>> {
    const evaluationId = await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.readiness-review.evaluate',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        const locked = await transaction.$queryRaw<
          Array<{ revision: number; gateEvaluationId: string | null; validity: string }>
        >(Prisma.sql`
        SELECT "revision", "gate_evaluation_id" AS "gateEvaluationId", "validity"::text AS validity
          FROM "readiness_reviews"
         WHERE "organization_id" = ${input.organizationId}::uuid
           AND "readiness_review_id" = ${input.reviewId}::uuid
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
            'The readiness review changed before G3 evaluation.',
          );
        }

        await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "process_assurance_gate_evaluations" (
          "process_assurance_gate_evaluation_id", "organization_id", "pilot_id", "readiness_review_id",
          "evaluator_person_id", "evaluator_session_id", "gate", "status", "snapshot_sha256", "snapshot", "result"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.pilotId}::uuid,
          ${input.reviewId}::uuid, ${input.evaluatorPersonId}::uuid, ${input.evaluatorSessionId}::uuid,
          'G3', ${input.result.status}, ${input.snapshotSha256},
          ${JSON.stringify(input.snapshot)}::jsonb, ${JSON.stringify(input.result)}::jsonb
        )
      `);

        const gapIds: string[] = [];
        for (const gap of input.result.gaps) {
          const gapId = uuidv7();
          const owner = input.gapOwners[gap.code];
          if (!owner)
            throw new ForgeOpsError('FORBIDDEN', `No deterministic owner exists for ${gap.code}.`);
          await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "process_assurance_gaps" (
            "process_assurance_gap_id", "organization_id", "project_id", "pilot_id",
            "readiness_review_id", "gate_evaluation_id", "origin", "domain", "code", "message",
            "owner_seat", "owner_person_id", "created_by_person_id", "created_session_id"
          ) VALUES (
            ${gapId}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${input.pilotId}::uuid, ${input.reviewId}::uuid, ${input.id}::uuid,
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
            title: `Close G3 readiness gap ${gap.code}`,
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
            "process_assurance_gap_work_item_id", "organization_id", "project_id", "gap_id", "work_item_id", "link_type"
          ) VALUES (
            ${uuidv7()}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
            ${gapId}::uuid, ${workItem.id}::uuid, 'CLOSURE_ACTION'
          )
        `);
          gapIds.push(gapId);
        }

        const updated = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        UPDATE "readiness_reviews"
           SET "result" = ${input.readinessResult}::"readiness_result",
               "gate_evaluation_id" = ${input.id}::uuid,
               "snapshot_sha256" = ${input.snapshotSha256},
               "revision" = "revision" + 1,
               "updated_at" = CURRENT_TIMESTAMP
         WHERE "organization_id" = ${input.organizationId}::uuid
           AND "readiness_review_id" = ${input.reviewId}::uuid
           AND "revision" = ${input.expectedRevision}
        RETURNING "readiness_review_id" AS id
      `);
        if (updated.length !== 1)
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The readiness review changed during G3 evaluation.',
          );

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.evaluatorPersonId,
          actorSessionId: input.evaluatorSessionId,
          action: 'processAssurance.gate.evaluate',
          objectType: 'ReadinessReview',
          objectId: input.reviewId,
          summary: `Evaluated G3 as ${input.result.status}.`,
          details: { evaluationId: input.id, snapshotSha256: input.snapshotSha256, gapIds },
        });
        return input.id;
      },
    );
    const [review, evaluation, gaps, workItems] = await Promise.all([
      this.requireReview(input.organizationId, input.reviewId),
      this.findEvaluation(input.organizationId, input.reviewId, evaluationId),
      this.listGaps(input.organizationId, input.reviewId),
      this.listGapWorkItems(input.organizationId, input.reviewId),
    ]);
    if (!evaluation)
      throw new ForgeOpsError('INTERNAL', 'The persisted G3 evaluation is unavailable.');
    return { review, evaluation, gaps, workItems };
  }

  async findEvaluation(
    organizationId: string,
    reviewId: string,
    evaluationId?: string,
  ): Promise<StoredReadinessEvaluation | null> {
    const idFilter = evaluationId
      ? Prisma.sql`AND "process_assurance_gate_evaluation_id" = ${evaluationId}::uuid`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<EvaluationRow[]>(Prisma.sql`
      SELECT "process_assurance_gate_evaluation_id" AS id, "organization_id" AS "organizationId",
             "pilot_id" AS "pilotId", "readiness_review_id" AS "readinessReviewId",
             "evaluator_person_id" AS "evaluatorPersonId", "snapshot", "snapshot_sha256" AS "snapshotSha256",
             "result", "validity"::text AS validity, "created_at" AS "createdAt"
        FROM "process_assurance_gate_evaluations"
       WHERE "organization_id" = ${organizationId}::uuid AND "readiness_review_id" = ${reviewId}::uuid
         AND "gate" = 'G3' ${idFilter}
       ORDER BY "created_at" DESC LIMIT 1
    `);
    return rows[0] ? this.toEvaluation(rows[0]) : null;
  }

  async listGaps(organizationId: string, reviewId: string): Promise<StoredGap[]> {
    const rows = await this.prisma.$queryRaw<GapRow[]>(Prisma.sql`
      SELECT "process_assurance_gap_id" AS id, "organization_id" AS "organizationId",
             "project_id" AS "projectId", "pilot_id" AS "pilotId",
             "readiness_review_id" AS "readinessReviewId", "gate_evaluation_id" AS "gateEvaluationId",
             "domain", "code", "message", "owner_seat"::text AS "ownerSeat",
             "owner_person_id" AS "ownerPersonId", "state"::text AS state, "created_at" AS "createdAt"
        FROM "process_assurance_gaps"
       WHERE "organization_id" = ${organizationId}::uuid AND "readiness_review_id" = ${reviewId}::uuid
       ORDER BY "created_at", "process_assurance_gap_id"
    `);
    return rows.map((row) => this.toGap(row));
  }

  async listGapWorkItems(organizationId: string, reviewId: string): Promise<StoredGapWorkItem[]> {
    const rows = await this.prisma.$queryRaw<GapWorkItemRow[]>(Prisma.sql`
      SELECT link."process_assurance_gap_work_item_id" AS id, link."organization_id" AS "organizationId",
             link."project_id" AS "projectId", link."gap_id" AS "gapId", link."work_item_id" AS "workItemId",
             work."display_id" AS "workItemDisplayId", link."created_at" AS "createdAt"
        FROM "process_assurance_gap_work_items" link
        JOIN "process_assurance_gaps" gap ON gap."organization_id" = link."organization_id" AND gap."process_assurance_gap_id" = link."gap_id"
        JOIN "work_items" work ON work."organization_id" = link."organization_id" AND work."work_item_id" = link."work_item_id"
       WHERE link."organization_id" = ${organizationId}::uuid AND gap."readiness_review_id" = ${reviewId}::uuid
       ORDER BY link."created_at", link."process_assurance_gap_work_item_id"
    `);
    return rows.map((row) => ({
      ...row,
      linkType: 'CLOSURE_ACTION',
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async issueArtifact(
    input: Parameters<ReadinessStore['issueArtifact']>[0],
  ): Promise<StoredIssuedArtifact> {
    await this.withIdempotency(
      {
        organizationId: input.organizationId,
        scope: 'process-assurance.readiness-go.issue',
        key: input.idempotencyKey,
        fingerprint: input.requestFingerprint,
      },
      async (transaction) => {
        await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "process_assurance_issued_artifacts" (
          "process_assurance_issued_artifact_id", "organization_id", "project_id", "pilot_id",
          "passport_id", "container_id", "envelope_id", "run_id", "readiness_review_id", "kind",
          "generator_version", "content", "content_sha256", "input_snapshot", "input_snapshot_sha256",
          "approval_state", "data_classification", "production_release_label", "production_release_state"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid, ${input.pilotId}::uuid,
          ${input.passportId}::uuid, ${input.containerId}::uuid, ${input.envelopeId}::uuid, ${input.runId}::uuid,
          ${input.reviewId}::uuid, 'READINESS_GO', ${input.generatorVersion}, ${Buffer.from(input.content)},
          ${input.contentSha256}, ${JSON.stringify(input.inputSnapshot)}::jsonb, ${input.inputSnapshotSha256},
          ${input.approvalState}, ${input.dataClassification}::"process_assurance_data_classification",
          ${PILOT_NOT_PRODUCTION_RELEASE_LABEL}, 'NOT_AUTHORIZED'
        )
      `);
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'processAssurance.readiness.issue',
          objectType: 'ProcessAssuranceIssuedArtifact',
          objectId: input.id,
          summary: 'Issued an immutable pre-spray readiness GO artifact.',
          details: { readinessReviewId: input.reviewId, contentSha256: input.contentSha256 },
        });
        return input.id;
      },
    );
    const artifact = await this.findArtifact(input.organizationId, input.reviewId);
    if (!artifact) throw new ForgeOpsError('INTERNAL', 'The readiness artifact did not persist.');
    return artifact;
  }

  async findArtifact(
    organizationId: string,
    reviewId: string,
  ): Promise<StoredIssuedArtifact | null> {
    const rows = await this.prisma.$queryRaw<ArtifactRow[]>(Prisma.sql`
      SELECT "process_assurance_issued_artifact_id" AS id, "organization_id" AS "organizationId",
             "project_id" AS "projectId", "pilot_id" AS "pilotId", "passport_id" AS "passportId",
             "container_id" AS "containerId", "envelope_id" AS "envelopeId", "run_id" AS "runId",
             "readiness_review_id" AS "readinessReviewId", "kind"::text AS kind,
             "generator_version" AS "generatorVersion", "content", "content_sha256" AS "contentSha256",
             "input_snapshot" AS "inputSnapshot", "input_snapshot_sha256" AS "inputSnapshotSha256",
             "approval_state" AS "approvalState", "data_classification"::text AS "dataClassification",
             "created_at" AS "createdAt"
        FROM "process_assurance_issued_artifacts"
       WHERE "organization_id" = ${organizationId}::uuid AND "readiness_review_id" = ${reviewId}::uuid
         AND "kind" = 'READINESS_GO'
       ORDER BY "created_at" DESC LIMIT 1
    `);
    return rows[0] ? this.toArtifact(rows[0]) : null;
  }

  private async readPolicies(
    client: SqlClient,
    organizationId: string,
    filter: Prisma.Sql,
  ): Promise<StoredReadinessPolicy[]> {
    const rows = await client.$queryRaw<PolicyRow[]>(Prisma.sql`
      SELECT p."readiness_policy_id" AS id, p."organization_id" AS "organizationId",
             p."project_id" AS "projectId", p."pilot_id" AS "pilotId", p."display_key" AS "displayKey",
             p."revision", p."state"::text AS state, p."source_citation" AS "sourceCitation",
             p."source_issue" AS "sourceIssue", p."source_issue_verified" AS "sourceIssueVerified",
             p."required_seats" AS "requiredSeats", p."snapshot_sha256" AS "snapshotSha256",
             p."validity"::text AS validity, p."invalidation_reason" AS "invalidationReason",
             p."created_at" AS "createdAt", p."updated_at" AS "updatedAt"
        FROM "readiness_policies" p
       WHERE p."organization_id" = ${organizationId}::uuid ${filter}
    `);
    return Promise.all(
      rows.map(async (row) => ({
        ...this.toPolicy(row),
        itemDefinitions: await this.readDefinitions(client, organizationId, row.id),
      })),
    );
  }

  private async readDefinitions(
    client: SqlClient,
    organizationId: string,
    policyId: string,
  ): Promise<ReadinessItemDefinition[]> {
    const rows = await client.$queryRaw<DefinitionRow[]>(Prisma.sql`
      SELECT "readiness_item_definition_id" AS id, "policy_id" AS "policyId", "category"::text AS category,
             "item_key" AS "itemKey", "title", "description", "requirement"::text AS requirement,
             "owner_seat"::text AS "ownerSeat", "allowed_evidence_types" AS "allowedEvidenceTypes",
             "constraint_allowed" AS "constraintAllowed", "ordinal"
        FROM "readiness_item_definitions"
       WHERE "organization_id" = ${organizationId}::uuid AND "policy_id" = ${policyId}::uuid
       ORDER BY "ordinal", "item_key"
    `);
    return rows.map((row) => ReadinessItemDefinitionSchema.parse(row));
  }

  private async readReviews(
    client: SqlClient,
    organizationId: string,
    filter: Prisma.Sql,
  ): Promise<StoredReadinessReview[]> {
    const rows = await client.$queryRaw<ReviewRow[]>(Prisma.sql`
      SELECT r."readiness_review_id" AS id, r."organization_id" AS "organizationId",
             r."project_id" AS "projectId", r."pilot_id" AS "pilotId", r."policy_id" AS "policyId",
             r."policy_revision" AS "policyRevision", r."display_key" AS "displayKey", r."revision",
             r."binding", r."result"::text AS result, r."validity"::text AS validity,
             r."invalidation_reason" AS "invalidationReason", r."invalidated_at" AS "invalidatedAt",
             r."snapshot_sha256" AS "snapshotSha256", r."gate_evaluation_id" AS "gateEvaluationId",
             r."production_release_state" AS "productionReleaseState",
             r."created_by_person_id" AS "createdByPersonId", r."created_at" AS "createdAt", r."updated_at" AS "updatedAt"
        FROM "readiness_reviews" r
       WHERE r."organization_id" = ${organizationId}::uuid ${filter}
    `);
    return Promise.all(
      rows.map(async (row) => ({
        ...this.toReview(row),
        items: await this.readItems(client, organizationId, row.id),
      })),
    );
  }

  private async readItems(client: SqlClient, organizationId: string, reviewId: string) {
    const rows = await client.$queryRaw<ItemRow[]>(Prisma.sql`
      SELECT "readiness_item_id" AS id, "review_id" AS "reviewId", "definition_id" AS "definitionId",
             "category"::text AS category, "item_key" AS "itemKey", "title",
             "requirement"::text AS requirement, "owner_seat"::text AS "ownerSeat",
             "disposition"::text AS disposition, "evidence", "constraint_rationale" AS "constraintRationale",
             "owner_person_id" AS "ownerPersonId", "created_at" AS "createdAt", "updated_at" AS "updatedAt"
        FROM "readiness_items"
       WHERE "organization_id" = ${organizationId}::uuid AND "review_id" = ${reviewId}::uuid
       ORDER BY "category", "item_key"
    `);
    return rows.map((row) =>
      ReadinessItemSchema.parse({
        ...row,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }),
    );
  }

  private toPolicy(row: PolicyRow) {
    return ReadinessPolicySchema.parse({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  private toReview(row: ReviewRow) {
    return ReadinessReviewSchema.parse({
      ...row,
      binding: ReadinessBindingSchema.parse(row.binding),
      invalidatedAt: row.invalidatedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }

  private toEvaluation(row: EvaluationRow): StoredReadinessEvaluation {
    return {
      ...row,
      snapshot: G3GateSnapshotSchema.parse(row.snapshot),
      result: GateEvaluationResultSchema.parse(row.result),
      validity: row.validity as StoredReadinessEvaluation['validity'],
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
      containerId: row.containerId,
      transferAssessmentId: null,
      envelopeId: row.envelopeId,
      runId: row.runId,
      readinessReviewId: row.readinessReviewId,
      kind: 'READINESS_GO',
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

  private async requirePolicy(organizationId: string, policyId: string) {
    const policy = await this.findPolicy(organizationId, policyId);
    if (!policy) throw new ForgeOpsError('INTERNAL', 'The readiness policy did not persist.');
    return policy;
  }

  private async requireReview(organizationId: string, reviewId: string) {
    const review = await this.findReview(organizationId, reviewId);
    if (!review) throw new ForgeOpsError('INTERNAL', 'The readiness review did not persist.');
    return review;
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
