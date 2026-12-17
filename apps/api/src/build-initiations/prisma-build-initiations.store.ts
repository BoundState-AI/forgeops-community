// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  BuildInitiationDraftSchema,
  evaluateBuildInitiationReadiness,
  hashCanonicalJson,
  type BuildInitiationDraft,
  type BuildInitiationReleaseReceipt,
  type BuildInitiationSections,
  type BuildInitiationStep,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  BuildInitiationReferenceAvailability,
  BuildInitiationReferenceAvailabilityInput,
  BuildInitiationsStore,
  CreateBuildInitiationInput,
  ReleaseBuildInitiationInput,
  ReleaseBuildInitiationResult,
  UpdateBuildInitiationStepInput,
  UpdateBuildInitiationStepResult,
} from './build-initiations.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

const CREATE_SCOPE = 'build.initiation.create';
const UPDATE_SCOPE = 'build.initiation.update';
const RELEASE_SCOPE = 'build.initiation.release';
// A full release may persist all 200 governed source entries plus its deferred
// graph/audit checks. Keep the interactive transaction bounded but above
// Prisma's short default so valid maximum-size releases are not cut off.
const RELEASE_TRANSACTION_TIMEOUT_MS = 30_000;
const MUTATION_ROLE_KEYS = ['PROGRAM_PROJECT_MANAGER'] as const;

interface BuildInitiationRow {
  id: string;
  contractVersion: number;
  organizationId: string;
  programId: string;
  state: 'DRAFT' | 'RELEASED';
  currentStep: BuildInitiationStep;
  version: number;
  draftJson: unknown;
  explicitUnknownsJson: unknown;
  createdByPersonId: string;
  createdBySessionId: string;
  updatedByPersonId: string;
  updatedBySessionId: string;
  createdAt: Date;
  updatedAt: Date;
  releasedAt: Date | null;
  transactionId: bigint;
}

interface BuildInitiationRevisionRow {
  id: string;
  organizationId: string;
  buildInitiationId: string;
  contractVersion: number;
  programId: string;
  state: 'DRAFT' | 'RELEASED';
  currentStep: BuildInitiationStep;
  version: number;
  draftJson: unknown;
  explicitUnknownsJson: unknown;
  updatedByPersonId: string;
  updatedBySessionId: string;
  updatedAt: Date;
  releasedAt: Date | null;
  transactionId: bigint;
}

interface ActiveMutationContextRow {
  authorized: boolean;
}

interface BuildReleaseReceiptRow {
  contractVersion: number;
  buildId: string;
  organizationId: string;
  programId: string;
  projectId: string;
  buildInitiationId: string;
  releasedInitiationVersion: number;
  draftDigestSha256: string;
  validationDigestSha256: string;
  sourceSetId: string;
  tailoringEffortId: string;
  processAssuranceCaseId: string;
  workPlanId: string;
  travelerDraftRevisionId: string;
  releasedByPersonId: string;
  releasedAt: Date;
}

class UnavailableMutationContextError extends Error {}

class LostCompareAndSwapError extends Error {
  constructor(readonly result: UpdateBuildInitiationStepResult) {
    super('Build initiation compare-and-swap lost.');
  }
}

@Injectable()
export class PrismaBuildInitiationsStore implements BuildInitiationsStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string): Promise<BuildInitiationDraft[]> {
    const rows = await this.prisma.buildInitiation.findMany({
      where: { organizationId, state: 'DRAFT' },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map((row) => mapBuildInitiation(row));
  }

  async get(
    organizationId: string,
    buildInitiationId: string,
  ): Promise<BuildInitiationDraft | null> {
    const row = await this.prisma.buildInitiation.findFirst({
      where: { id: buildInitiationId, organizationId },
    });
    return row ? mapBuildInitiation(row) : null;
  }

  async getReleaseReceipt(
    organizationId: string,
    buildInitiationId: string,
  ): Promise<BuildInitiationReleaseReceipt | null> {
    const rows = await this.prisma.$queryRaw<BuildReleaseReceiptRow[]>(Prisma.sql`
      SELECT
        receipt."contract_version" AS "contractVersion",
        receipt."build_id" AS "buildId",
        receipt."organization_id" AS "organizationId",
        receipt."program_id" AS "programId",
        receipt."project_id" AS "projectId",
        receipt."build_initiation_id" AS "buildInitiationId",
        receipt."released_initiation_version" AS "releasedInitiationVersion",
        receipt."draft_digest_sha256" AS "draftDigestSha256",
        receipt."validation_digest_sha256" AS "validationDigestSha256",
        receipt."source_set_id" AS "sourceSetId",
        receipt."tailoring_effort_id" AS "tailoringEffortId",
        receipt."process_assurance_case_id" AS "processAssuranceCaseId",
        receipt."work_plan_id" AS "workPlanId",
        receipt."traveler_draft_revision_id" AS "travelerDraftRevisionId",
        receipt."released_by_person_id" AS "releasedByPersonId",
        receipt."released_at" AS "releasedAt"
      FROM "build_release_receipts" receipt
      WHERE receipt."organization_id" = ${organizationId}::uuid
        AND receipt."build_initiation_id" = ${buildInitiationId}::uuid
    `);
    return rows[0] ? mapReleaseReceipt(rows[0]) : null;
  }

  async getReferenceAvailability(
    input: BuildInitiationReferenceAvailabilityInput,
  ): Promise<BuildInitiationReferenceAvailability> {
    const personIds = [...new Set(input.personIds)].sort();
    const [program, people] = await Promise.all([
      this.prisma.program.findFirst({
        where: {
          id: input.programId,
          organizationId: input.organizationId,
          status: 'ACTIVE',
        },
        select: { id: true },
      }),
      personIds.length === 0
        ? Promise.resolve([])
        : this.prisma.person.findMany({
            where: {
              id: { in: personIds },
              organizationId: input.organizationId,
              status: 'ACTIVE',
            },
            select: { id: true },
          }),
    ]);

    return {
      programAvailable: program !== null,
      availablePersonIds: people.map(({ id }) => id),
    };
  }

  async create(input: CreateBuildInitiationInput): Promise<BuildInitiationDraft | null> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.lockIdempotency(
          transaction,
          input.organizationId,
          CREATE_SCOPE,
          input.idempotencyKey,
        );
        await this.requireActiveMutationContext(
          transaction,
          input.organizationId,
          input.request.scope.programId,
          input.actorPersonId,
          input.actorSessionId,
          MUTATION_ROLE_KEYS,
        );

        const replay = await this.readIdempotentReplay(
          transaction,
          input.organizationId,
          CREATE_SCOPE,
          input.idempotencyKey,
          input.requestFingerprint,
        );
        if (replay) {
          return this.requireRevisionReplay(
            transaction,
            input.organizationId,
            replay.resultRef,
            replay.resultVersion,
          );
        }

        await this.beginIdempotency(
          transaction,
          input.organizationId,
          CREATE_SCOPE,
          input.idempotencyKey,
          input.requestFingerprint,
        );

        const sections: BuildInitiationSections = {
          scope: input.request.scope,
          product: null,
          controls: null,
          team: null,
          sources: null,
          process: null,
          quality: null,
          reviewRelease: null,
        };
        const row = await transaction.buildInitiation.create({
          data: {
            id: input.buildInitiationId,
            contractVersion: 1,
            organizationId: input.organizationId,
            programId: input.request.scope.programId,
            state: 'DRAFT',
            currentStep: 'SCOPE',
            version: 1,
            draftJson: asJson(sections),
            explicitUnknownsJson: asJson(input.request.explicitUnknowns),
            createdByPersonId: input.actorPersonId,
            createdBySessionId: input.actorSessionId,
            updatedByPersonId: input.actorPersonId,
            updatedBySessionId: input.actorSessionId,
          },
        });
        const draft = mapBuildInitiation(row);
        await this.captureRevision(transaction, draft.organizationId, draft.id);
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'build.initiation.created',
          objectType: 'BuildInitiation',
          objectId: draft.id,
          summary: 'Created a resumable build initiation draft.',
          details: {
            contractVersion: draft.contractVersion,
            programId: draft.programId,
            currentStep: draft.currentStep,
            version: draft.version,
            explicitUnknownCount: draft.explicitUnknowns.length,
          },
        });
        await this.completeIdempotency(
          transaction,
          input.organizationId,
          CREATE_SCOPE,
          input.idempotencyKey,
          draft.id,
          draft.version,
        );
        return draft;
      });
    } catch (error) {
      if (error instanceof UnavailableMutationContextError) return null;
      throw error;
    }
  }

  async updateStep(
    input: UpdateBuildInitiationStepInput,
  ): Promise<UpdateBuildInitiationStepResult> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        await this.lockIdempotency(
          transaction,
          input.organizationId,
          UPDATE_SCOPE,
          input.idempotencyKey,
        );

        const currentRow = await transaction.buildInitiation.findFirst({
          where: { id: input.buildInitiationId, organizationId: input.organizationId },
        });
        if (!currentRow) return { status: 'NOT_FOUND' };
        const current = mapBuildInitiation(currentRow);

        try {
          await this.requireActiveMutationContext(
            transaction,
            input.organizationId,
            current.programId,
            input.actorPersonId,
            input.actorSessionId,
            MUTATION_ROLE_KEYS,
          );
        } catch (error) {
          if (error instanceof UnavailableMutationContextError) return { status: 'NOT_FOUND' };
          throw error;
        }

        const replay = await this.readIdempotentReplay(
          transaction,
          input.organizationId,
          UPDATE_SCOPE,
          input.idempotencyKey,
          input.requestFingerprint,
        );
        if (replay) {
          return {
            status: 'UPDATED',
            draft: await this.requireRevisionReplay(
              transaction,
              input.organizationId,
              replay.resultRef,
              replay.resultVersion,
            ),
          };
        }

        if (current.state !== 'DRAFT') return { status: 'NOT_DRAFT' };
        if (current.version !== input.request.expectedVersion) {
          return { status: 'VERSION_CONFLICT', currentVersion: current.version };
        }

        const nextProgramId =
          input.request.step === 'SCOPE' ? input.request.data.programId : current.programId;
        if (nextProgramId !== current.programId) {
          try {
            await this.requireActiveMutationContext(
              transaction,
              input.organizationId,
              nextProgramId,
              input.actorPersonId,
              input.actorSessionId,
              MUTATION_ROLE_KEYS,
            );
          } catch (error) {
            if (error instanceof UnavailableMutationContextError) return { status: 'NOT_FOUND' };
            throw error;
          }
        }

        await this.beginIdempotency(
          transaction,
          input.organizationId,
          UPDATE_SCOPE,
          input.idempotencyKey,
          input.requestFingerprint,
        );

        const sections = replaceSection(current.sections, input.request.step, input.request.data);
        const nextVersion = current.version + 1;
        const data = {
          ...(input.request.step === 'SCOPE' ? { programId: nextProgramId } : {}),
          currentStep: input.request.currentStep,
          version: nextVersion,
          draftJson: asJson(sections),
          explicitUnknownsJson: asJson(input.request.explicitUnknowns),
          updatedByPersonId: input.actorPersonId,
          updatedBySessionId: input.actorSessionId,
        };
        const mutation = await transaction.buildInitiation.updateMany({
          where: {
            id: input.buildInitiationId,
            organizationId: input.organizationId,
            state: 'DRAFT',
            version: input.request.expectedVersion,
          },
          data,
        });
        if (mutation.count !== 1) {
          const postRace = await transaction.buildInitiation.findFirst({
            where: { id: input.buildInitiationId, organizationId: input.organizationId },
          });
          const result: UpdateBuildInitiationStepResult = !postRace
            ? { status: 'NOT_FOUND' }
            : postRace.state !== 'DRAFT'
              ? { status: 'NOT_DRAFT' }
              : { status: 'VERSION_CONFLICT', currentVersion: postRace.version };
          throw new LostCompareAndSwapError(result);
        }

        const updatedRow = await transaction.buildInitiation.findFirst({
          where: { id: input.buildInitiationId, organizationId: input.organizationId },
        });
        if (!updatedRow) {
          throw new ForgeOpsError('INTERNAL', 'The saved build initiation could not be reloaded.');
        }
        const updated = mapBuildInitiation(updatedRow);
        await this.captureRevision(transaction, updated.organizationId, updated.id);
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'build.initiation.saved',
          objectType: 'BuildInitiation',
          objectId: updated.id,
          summary: 'Saved a build initiation wizard step.',
          details: {
            contractVersion: updated.contractVersion,
            programId: updated.programId,
            step: input.request.step,
            currentStep: updated.currentStep,
            previousVersion: input.request.expectedVersion,
            version: updated.version,
            explicitUnknownCount: updated.explicitUnknowns.length,
          },
        });
        await this.completeIdempotency(
          transaction,
          input.organizationId,
          UPDATE_SCOPE,
          input.idempotencyKey,
          updated.id,
          updated.version,
        );
        return { status: 'UPDATED', draft: updated };
      });
    } catch (error) {
      if (error instanceof LostCompareAndSwapError) return error.result;
      throw error;
    }
  }

  /**
   * Atomic BUILD-02 release persistence boundary. The service remains
   * responsible for request parsing/policy; this transaction independently
   * revalidates the live principal, references, locked draft, digests, and
   * acknowledgements before creating any common-build identity.
   */
  async release(input: ReleaseBuildInitiationInput): Promise<ReleaseBuildInitiationResult> {
    try {
      return await this.runReleaseTransaction(async (transaction) => {
        await this.lockIdempotency(
          transaction,
          input.organizationId,
          RELEASE_SCOPE,
          input.idempotencyKey,
        );
        await transaction.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.organizationId}:${input.buildInitiationId}:release`}, 0))`,
        );

        const lockedRows = await transaction.$queryRaw<BuildInitiationRow[]>(Prisma.sql`
          SELECT
            draft."build_initiation_id" AS "id",
            draft."contract_version" AS "contractVersion",
            draft."organization_id" AS "organizationId",
            draft."program_id" AS "programId",
            draft."state"::text AS "state",
            draft."current_step"::text AS "currentStep",
            draft."version",
            draft."draft_json" AS "draftJson",
            draft."explicit_unknowns_json" AS "explicitUnknownsJson",
            draft."created_by_person_id" AS "createdByPersonId",
            draft."created_by_session_id" AS "createdBySessionId",
            draft."updated_by_person_id" AS "updatedByPersonId",
            draft."updated_by_session_id" AS "updatedBySessionId",
            draft."created_at" AS "createdAt",
            draft."updated_at" AS "updatedAt",
            draft."released_at" AS "releasedAt",
            draft."transaction_id" AS "transactionId"
          FROM "build_initiations" draft
          WHERE draft."organization_id" = ${input.organizationId}::uuid
            AND draft."build_initiation_id" = ${input.buildInitiationId}::uuid
          FOR UPDATE
        `);
        const lockedRow = lockedRows[0];
        if (!lockedRow) return { status: 'NOT_FOUND' };

        await this.requireActiveMutationContext(
          transaction,
          input.organizationId,
          lockedRow.programId,
          input.actorPersonId,
          input.actorSessionId,
          MUTATION_ROLE_KEYS,
        );

        // Replay is deliberately resolved before lifecycle/version rejection:
        // an exact retry returns the immutable original receipt after release.
        const replay = await this.readReleaseReplay(
          transaction,
          input.organizationId,
          input.idempotencyKey,
          input.requestFingerprint,
        );
        if (replay) return { status: 'RELEASED', receipt: replay, replayed: true };

        if (lockedRow.state !== 'DRAFT') return { status: 'NOT_DRAFT' };
        if (lockedRow.version !== input.request.expectedVersion) {
          return { status: 'VERSION_CONFLICT', currentVersion: lockedRow.version };
        }
        if (input.request.contractVersion !== 1 || lockedRow.contractVersion !== 1) {
          throw new ForgeOpsError('INTERNAL', 'The persisted BUILD-02 contract is unsupported.');
        }

        const draft = mapBuildInitiation(lockedRow);
        const referencedPersonIds = collectReleasePersonIds(draft);
        const availablePersonIds = await this.releaseAvailablePersonIds(
          transaction,
          input.organizationId,
          referencedPersonIds,
        );
        const readiness = evaluateBuildInitiationReadiness({
          draft,
          validatedByPersonId: input.actorPersonId,
          releaseAuthorized: true,
          referenceAvailability: { programAvailable: true, availablePersonIds },
          hashCanonicalJson,
        });
        if (!readiness.readyForRelease) {
          return { status: 'NOT_READY', report: readiness };
        }
        if (input.request.draftDigestSha256 !== readiness.draftDigestSha256) {
          return { status: 'DIGEST_MISMATCH', digest: 'DRAFT' };
        }
        if (input.request.validationDigestSha256 !== readiness.validationDigestSha256) {
          return { status: 'DIGEST_MISMATCH', digest: 'VALIDATION' };
        }
        if (
          !sameOrderedStrings(
            input.request.acknowledgedUnknownPaths,
            readiness.acknowledgedUnknownPaths,
          )
        ) {
          return { status: 'DIGEST_MISMATCH', digest: 'ACKNOWLEDGED_UNKNOWNS' };
        }

        const scope = draft.sections.scope;
        const projectName = scope.projectName;
        const projectDescription = scope.projectDescription;
        const controls = draft.sections.controls;
        const team = draft.sections.team;
        const sources = draft.sections.sources;
        const process = draft.sections.process;
        const quality = draft.sections.quality;
        if (
          projectName === null ||
          projectDescription === null ||
          controls === null ||
          team === null ||
          sources === null ||
          process === null ||
          quality === null
        ) {
          throw new ForgeOpsError(
            'INTERNAL',
            'The locked BUILD-02 release readiness result was internally inconsistent.',
          );
        }
        const projectId = uuidv7();
        const projectMembershipId = uuidv7();
        const buildId = uuidv7();
        const releaseRevisionId = uuidv7();
        const sourceSetId = uuidv7();
        const tailoringEffortId = uuidv7();
        const processAssuranceCaseId = uuidv7();
        const workPlanId = uuidv7();
        const travelerDefinitionId = uuidv7();
        const travelerDraftRevisionId = uuidv7();
        const receiptId = uuidv7();

        await this.beginIdempotency(
          transaction,
          input.organizationId,
          RELEASE_SCOPE,
          input.idempotencyKey,
          input.requestFingerprint,
        );

        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "projects" (
            "project_id", "organization_id", "program_id", "name", "description",
            "customer_reference", "contract_reference", "governance_classification",
            "lead_person_id", "status", "updated_at"
          ) VALUES (
            ${projectId}::uuid, ${input.organizationId}::uuid, ${draft.programId}::uuid,
            ${projectName}, ${projectDescription}, ${scope.customerReference},
            ${scope.contractReference}, ${controls.governanceClassification}::"project_governance_classification",
            ${team.responsibleEngineerPersonId}::uuid, 'ACTIVE'::"directory_record_status",
            CURRENT_TIMESTAMP
          )
        `);

        const membershipRows = await transaction.$queryRaw<Array<{ roleId: string }>>(Prisma.sql`
          INSERT INTO "project_memberships" (
            "project_membership_id", "organization_id", "project_id", "person_id",
            "role_id", "assigned_by_person_id"
          )
          SELECT
            ${projectMembershipId}::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${input.actorPersonId}::uuid, role."role_id", ${input.actorPersonId}::uuid
          FROM "roles" role
          JOIN "role_assignments" assignment
            ON assignment."organization_id" = role."organization_id"
           AND assignment."role_id" = role."role_id"
           AND assignment."person_id" = ${input.actorPersonId}::uuid
          WHERE role."organization_id" = ${input.organizationId}::uuid
            AND role."key" = 'PROGRAM_PROJECT_MANAGER'
            AND role."active" = TRUE
          RETURNING "role_id" AS "roleId"
        `);
        const membership = membershipRows[0];
        if (!membership) throw new UnavailableMutationContextError();

        const releasedRows = await transaction.$queryRaw<BuildInitiationRow[]>(Prisma.sql`
          UPDATE "build_initiations"
          SET
            "state" = 'RELEASED'::"build_initiation_state",
            "version" = ${draft.version + 1},
            "updated_by_person_id" = ${input.actorPersonId}::uuid,
            "updated_by_session_id" = ${input.actorSessionId}::uuid,
            "released_at" = clock_timestamp()
          WHERE "organization_id" = ${input.organizationId}::uuid
            AND "build_initiation_id" = ${input.buildInitiationId}::uuid
            AND "state" = 'DRAFT'::"build_initiation_state"
            AND "version" = ${draft.version}
          RETURNING
            "build_initiation_id" AS "id", "contract_version" AS "contractVersion",
            "organization_id" AS "organizationId", "program_id" AS "programId",
            "state"::text AS "state", "current_step"::text AS "currentStep", "version",
            "draft_json" AS "draftJson", "explicit_unknowns_json" AS "explicitUnknownsJson",
            "created_by_person_id" AS "createdByPersonId",
            "created_by_session_id" AS "createdBySessionId",
            "updated_by_person_id" AS "updatedByPersonId",
            "updated_by_session_id" AS "updatedBySessionId",
            "created_at" AS "createdAt", "updated_at" AS "updatedAt",
            "released_at" AS "releasedAt", "transaction_id" AS "transactionId"
        `);
        const releasedRow = releasedRows[0];
        if (!releasedRow?.releasedAt) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The BUILD-02 release compare-and-swap lost.',
          );
        }
        await this.captureRevision(
          transaction,
          input.organizationId,
          input.buildInitiationId,
          releaseRevisionId,
        );

        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "builds" (
            "build_id", "organization_id", "program_id", "project_id",
            "source_build_initiation_id", "source_initiation_revision_id",
            "created_by_person_id", "created_by_session_id"
          ) VALUES (
            ${buildId}::uuid, ${input.organizationId}::uuid, ${draft.programId}::uuid,
            ${projectId}::uuid, ${draft.id}::uuid, ${releaseRevisionId}::uuid,
            ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
          )
        `);
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "build_source_sets" (
            "build_source_set_id", "organization_id", "project_id", "build_id",
            "created_by_person_id", "created_by_session_id"
          ) VALUES (
            ${sourceSetId}::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${buildId}::uuid, ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
          )
        `);
        const sourceEntries = sources.plannedSources.map((source, index) => ({
          entry_id: uuidv7(),
          ordinal: index + 1,
          kind: source.kind,
          title: source.title,
          reference: source.reference ?? null,
          notes: source.notes ?? null,
        }));
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "build_source_set_entries" (
            "build_source_set_entry_id", "organization_id", "project_id", "source_set_id",
            "ordinal", "kind", "title", "reference", "notes"
          )
          SELECT
            entry.entry_id::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${sourceSetId}::uuid, entry.ordinal, entry.kind, entry.title,
            entry.reference, entry.notes
          FROM jsonb_to_recordset(${JSON.stringify(sourceEntries)}::jsonb) AS entry(
            entry_id text, ordinal integer, kind text, title text, reference text, notes text
          )
          ORDER BY entry.ordinal
        `);
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "tailoring_efforts" (
            "tailoring_effort_id", "organization_id", "project_id", "build_id",
            "explicit_unknowns_json", "created_by_person_id", "created_by_session_id"
          ) VALUES (
            ${tailoringEffortId}::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${buildId}::uuid, ${JSON.stringify(draft.explicitUnknowns)}::jsonb,
            ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
          )
        `);
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "process_assurance_cases" (
            "process_assurance_case_id", "organization_id", "project_id", "build_id",
            "acceptance_basis", "evidence_requirements_json",
            "created_by_person_id", "created_by_session_id"
          ) VALUES (
            ${processAssuranceCaseId}::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${buildId}::uuid, ${quality.acceptanceBasis},
            ${JSON.stringify(quality.evidenceRequirements)}::jsonb,
            ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
          )
        `);
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "work_plans" (
            "work_plan_id", "organization_id", "project_id", "build_id", "route_summary",
            "created_by_person_id", "created_by_session_id"
          ) VALUES (
            ${workPlanId}::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${buildId}::uuid, ${process.routeSummary},
            ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
          )
        `);
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "traveler_definitions" (
            "traveler_definition_id", "organization_id", "project_id", "display_id",
            "process_family", "visibility_json", "production_release_state", "origin_type",
            "source_build_id", "created_by_person_id", "created_by_session_id"
          ) VALUES (
            ${travelerDefinitionId}::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${`BUILD-SYN-${buildId.toUpperCase()}`}, NULL, NULL, 'NOT_AUTHORIZED', 'BUILD_INITIATION',
            ${buildId}::uuid, ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
          )
        `);
        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "traveler_revisions" (
            "traveler_revision_id", "organization_id", "project_id", "definition_id",
            "revision_number", "state", "process_family", "process_baseline_id",
            "content_digest_sha256", "visibility_json", "production_release_state", "origin_type",
            "build_initiation_revision_id", "work_plan_id",
            "created_by_person_id", "created_by_session_id"
          ) VALUES (
            ${travelerDraftRevisionId}::uuid, ${input.organizationId}::uuid, ${projectId}::uuid,
            ${travelerDefinitionId}::uuid, 1, 'DRAFT'::"traveler_revision_state", NULL, NULL,
            ${readiness.draftDigestSha256}, NULL, 'NOT_AUTHORIZED', 'BUILD_INITIATION',
            ${releaseRevisionId}::uuid, ${workPlanId}::uuid,
            ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid
          )
        `);

        await transaction.$executeRaw(Prisma.sql`
          INSERT INTO "build_release_receipts" (
            "build_release_receipt_id", "contract_version", "organization_id", "program_id",
            "project_id", "build_id", "build_initiation_id", "released_initiation_version",
            "draft_digest_sha256", "validation_digest_sha256", "acknowledged_unknowns_json",
            "source_set_id", "tailoring_effort_id", "process_assurance_case_id", "work_plan_id",
            "traveler_draft_revision_id", "released_by_person_id", "released_by_session_id",
            "released_at"
          ) VALUES (
            ${receiptId}::uuid, 1, ${input.organizationId}::uuid, ${draft.programId}::uuid,
            ${projectId}::uuid, ${buildId}::uuid, ${draft.id}::uuid, ${releasedRow.version},
            ${readiness.draftDigestSha256}, ${readiness.validationDigestSha256},
            ${JSON.stringify(readiness.acknowledgedUnknownPaths)}::jsonb,
            ${sourceSetId}::uuid, ${tailoringEffortId}::uuid,
            ${processAssuranceCaseId}::uuid, ${workPlanId}::uuid,
            ${travelerDraftRevisionId}::uuid, ${input.actorPersonId}::uuid,
            ${input.actorSessionId}::uuid, (
              SELECT initiation."released_at"
              FROM "build_initiations" initiation
              WHERE initiation."organization_id" = ${input.organizationId}::uuid
                AND initiation."build_initiation_id" = ${draft.id}::uuid
            )
          )
        `);

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'programs.project.create',
          objectType: 'Project',
          objectId: projectId,
          summary: 'Created the project governed by a released build initiation.',
          details: { buildInitiationId: draft.id, programId: draft.programId },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'programs.project_membership.assign',
          objectType: 'ProjectMembership',
          objectId: projectMembershipId,
          summary: 'Scoped the releasing manager to the new build project.',
          details: { projectId, personId: input.actorPersonId, roleId: membership.roleId },
        });
        for (const [objectType, objectId] of [
          ['TravelerDefinition', travelerDefinitionId],
          ['TravelerRevision', travelerDraftRevisionId],
        ] as const) {
          await this.audit.record(transaction, {
            organizationId: input.organizationId,
            actorPersonId: input.actorPersonId,
            actorSessionId: input.actorSessionId,
            action: 'mes.traveler.draft',
            objectType,
            objectId,
            summary: 'Created a BUILD_INITIATION-origin traveler draft.',
            details: { buildId, buildInitiationId: draft.id, productionReleaseAuthorized: false },
          });
        }
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'build.initiation.released',
          objectType: 'BuildInitiation',
          objectId: draft.id,
          summary: 'Released the build initiation into its atomic common-build graph.',
          details: {
            version: releasedRow.version,
            buildId,
            projectId,
            draftDigestSha256: readiness.draftDigestSha256,
            validationDigestSha256: readiness.validationDigestSha256,
          },
        });
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'build.release.created',
          objectType: 'Build',
          objectId: buildId,
          summary: 'Created the common build identity and governed draft bindings.',
          details: {
            buildInitiationId: draft.id,
            releasedInitiationVersion: releasedRow.version,
            projectId,
            sourceSetId,
            tailoringEffortId,
            processAssuranceCaseId,
            workPlanId,
            travelerDraftRevisionId,
          },
        });

        await this.completeIdempotency(
          transaction,
          input.organizationId,
          RELEASE_SCOPE,
          input.idempotencyKey,
          receiptId,
          releasedRow.version,
        );
        return {
          status: 'RELEASED',
          receipt: mapReleaseReceipt({
            contractVersion: 1,
            buildId,
            organizationId: input.organizationId,
            programId: draft.programId,
            projectId,
            buildInitiationId: draft.id,
            releasedInitiationVersion: releasedRow.version,
            draftDigestSha256: readiness.draftDigestSha256,
            validationDigestSha256: readiness.validationDigestSha256,
            sourceSetId,
            tailoringEffortId,
            processAssuranceCaseId,
            workPlanId,
            travelerDraftRevisionId,
            releasedByPersonId: input.actorPersonId,
            releasedAt: releasedRow.releasedAt,
          }),
          replayed: false,
        };
      });
    } catch (error) {
      if (error instanceof UnavailableMutationContextError) return { status: 'NOT_FOUND' };
      if (isProjectNameUniqueViolation(error)) return { status: 'PROJECT_CONFLICT' };
      throw error;
    }
  }

  private runReleaseTransaction<T>(
    operation: (transaction: TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(operation, { timeout: RELEASE_TRANSACTION_TIMEOUT_MS });
  }

  private async requireActiveMutationContext(
    transaction: TransactionClient,
    organizationId: string,
    programId: string,
    actorPersonId: string,
    actorSessionId: string,
    allowedRoleKeys: readonly string[],
  ): Promise<void> {
    const rows = await transaction.$queryRaw<ActiveMutationContextRow[]>(Prisma.sql`
      SELECT TRUE AS "authorized"
      FROM "programs" AS program
      JOIN "people" AS actor
        ON actor."organization_id" = program."organization_id"
       AND actor."person_id" = ${actorPersonId}::uuid
       AND actor."status" = 'ACTIVE'::"directory_record_status"
      JOIN "auth_sessions" AS session
        ON session."organization_id" = actor."organization_id"
       AND session."person_id" = actor."person_id"
       AND session."auth_session_id" = ${actorSessionId}::uuid
       AND session."revoked_at" IS NULL
       AND session."expires_at" > NOW()
      JOIN "auth_identities" AS identity
        ON identity."organization_id" = session."organization_id"
       AND identity."person_id" = session."person_id"
       AND identity."auth_identity_id" = session."auth_identity_id"
       AND identity."active" = TRUE
      JOIN "role_assignments" AS assignment
        ON assignment."organization_id" = actor."organization_id"
       AND assignment."person_id" = actor."person_id"
      JOIN "roles" AS role
        ON role."organization_id" = assignment."organization_id"
       AND role."role_id" = assignment."role_id"
       AND role."active" = TRUE
      WHERE program."organization_id" = ${organizationId}::uuid
        AND program."program_id" = ${programId}::uuid
        AND program."status" = 'ACTIVE'::"directory_record_status"
        AND role."key" IN (${Prisma.join([...allowedRoleKeys])})
      LIMIT 1
    `);
    if (rows[0]?.authorized !== true) throw new UnavailableMutationContextError();
  }

  private async releaseAvailablePersonIds(
    transaction: TransactionClient,
    organizationId: string,
    personIds: readonly string[],
  ): Promise<string[]> {
    if (personIds.length === 0) return [];
    const rows = await transaction.$queryRaw<Array<{ personId: string }>>(Prisma.sql`
      SELECT person."person_id" AS "personId"
      FROM "people" person
      WHERE person."organization_id" = ${organizationId}::uuid
        AND person."person_id" IN (${Prisma.join([...personIds])})
        AND person."status" = 'ACTIVE'::"directory_record_status"
      ORDER BY person."person_id"
    `);
    return rows.map(({ personId }) => personId);
  }

  private async captureRevision(
    transaction: TransactionClient,
    organizationId: string,
    buildInitiationId: string,
    revisionId = uuidv7(),
  ): Promise<string> {
    const inserted = await transaction.$executeRaw(Prisma.sql`
      INSERT INTO "build_initiation_revisions" (
        "build_initiation_revision_id",
        "organization_id",
        "build_initiation_id",
        "contract_version",
        "program_id",
        "state",
        "current_step",
        "version",
        "draft_json",
        "explicit_unknowns_json",
        "updated_by_person_id",
        "updated_by_session_id",
        "updated_at",
        "released_at",
        "transaction_id"
      )
      SELECT
        ${revisionId}::uuid,
        draft."organization_id",
        draft."build_initiation_id",
        draft."contract_version",
        draft."program_id",
        draft."state",
        draft."current_step",
        draft."version",
        draft."draft_json",
        draft."explicit_unknowns_json",
        draft."updated_by_person_id",
        draft."updated_by_session_id",
        draft."updated_at",
        draft."released_at",
        draft."transaction_id"
      FROM "build_initiations" AS draft
      WHERE draft."organization_id" = ${organizationId}::uuid
        AND draft."build_initiation_id" = ${buildInitiationId}::uuid
    `);
    if (inserted !== 1) {
      throw new ForgeOpsError(
        'INTERNAL',
        'The saved build initiation could not be captured as an immutable revision.',
      );
    }
    return revisionId;
  }

  private async requireRevisionReplay(
    transaction: TransactionClient,
    organizationId: string,
    buildInitiationId: string,
    version: number,
  ): Promise<BuildInitiationDraft> {
    const [current, revision] = await Promise.all([
      transaction.buildInitiation.findFirst({
        where: { id: buildInitiationId, organizationId },
      }),
      transaction.buildInitiationRevision.findFirst({
        where: { organizationId, buildInitiationId, version },
      }),
    ]);
    if (!current || !revision) {
      throw new ForgeOpsError(
        'INTERNAL',
        'The idempotency record no longer resolves to its immutable result snapshot.',
      );
    }
    return mapBuildInitiationRevision(revision, current);
  }

  private async lockIdempotency(
    transaction: TransactionClient,
    organizationId: string,
    scope: string,
    key: string,
  ): Promise<void> {
    await transaction.$executeRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${organizationId}:${scope}:${key}`}, 0))`,
    );
  }

  private async readReleaseReplay(
    transaction: TransactionClient,
    organizationId: string,
    key: string,
    fingerprint: string,
  ): Promise<BuildInitiationReleaseReceipt | null> {
    const existing = await transaction.idempotencyRecord.findFirst({
      where: { organizationId, scope: RELEASE_SCOPE, key },
    });
    if (!existing) return null;
    if (existing.requestFingerprint !== fingerprint) {
      throw new ForgeOpsError(
        'IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used for a different BUILD-02 release.',
      );
    }
    if (existing.status !== 'COMPLETED' || !existing.resultRef) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent BUILD-02 release is incomplete.');
    }
    const rows = await transaction.$queryRaw<BuildReleaseReceiptRow[]>(Prisma.sql`
      SELECT
        receipt."contract_version" AS "contractVersion",
        receipt."build_id" AS "buildId",
        receipt."organization_id" AS "organizationId",
        receipt."program_id" AS "programId",
        receipt."project_id" AS "projectId",
        receipt."build_initiation_id" AS "buildInitiationId",
        receipt."released_initiation_version" AS "releasedInitiationVersion",
        receipt."draft_digest_sha256" AS "draftDigestSha256",
        receipt."validation_digest_sha256" AS "validationDigestSha256",
        receipt."source_set_id" AS "sourceSetId",
        receipt."tailoring_effort_id" AS "tailoringEffortId",
        receipt."process_assurance_case_id" AS "processAssuranceCaseId",
        receipt."work_plan_id" AS "workPlanId",
        receipt."traveler_draft_revision_id" AS "travelerDraftRevisionId",
        receipt."released_by_person_id" AS "releasedByPersonId",
        receipt."released_at" AS "releasedAt"
      FROM "build_release_receipts" receipt
      WHERE receipt."organization_id" = ${organizationId}::uuid
        AND receipt."build_release_receipt_id" = ${existing.resultRef}::uuid
    `);
    const row = rows[0];
    if (!row) {
      throw new ForgeOpsError(
        'INTERNAL',
        'The idempotent BUILD-02 release no longer resolves to its immutable receipt.',
      );
    }
    return mapReleaseReceipt(row);
  }

  private async readIdempotentReplay(
    transaction: TransactionClient,
    organizationId: string,
    scope: string,
    key: string,
    fingerprint: string,
  ): Promise<{ resultRef: string; resultVersion: number } | null> {
    const existing = await transaction.idempotencyRecord.findFirst({
      where: { organizationId, scope, key },
    });
    if (!existing) return null;
    if (existing.requestFingerprint !== fingerprint) {
      throw new ForgeOpsError(
        'IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used for a different BUILD-02 command.',
      );
    }
    if (existing.status !== 'COMPLETED' || !existing.resultRef || !existing.resultState) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent BUILD-02 command is incomplete.');
    }
    const resultVersion = Number(existing.resultState);
    if (!Number.isSafeInteger(resultVersion) || resultVersion < 1) {
      throw new ForgeOpsError('INTERNAL', 'The BUILD-02 idempotency result version is invalid.');
    }
    return { resultRef: existing.resultRef, resultVersion };
  }

  private async beginIdempotency(
    transaction: TransactionClient,
    organizationId: string,
    scope: string,
    key: string,
    requestFingerprint: string,
  ): Promise<void> {
    await transaction.idempotencyRecord.create({
      data: {
        id: uuidv7(),
        organizationId,
        scope,
        key,
        requestFingerprint,
        status: 'IN_FLIGHT',
      },
    });
  }

  private async completeIdempotency(
    transaction: TransactionClient,
    organizationId: string,
    scope: string,
    key: string,
    resultRef: string,
    resultVersion: number,
  ): Promise<void> {
    await transaction.idempotencyRecord.update({
      where: { organizationId_scope_key: { organizationId, scope, key } },
      data: {
        status: 'COMPLETED',
        resultRef,
        resultState: String(resultVersion),
        completedAt: new Date(),
      },
    });
  }
}

function replaceSection(
  sections: BuildInitiationSections,
  step: BuildInitiationStep,
  data: unknown,
): BuildInitiationSections {
  switch (step) {
    case 'SCOPE':
      return { ...sections, scope: data as BuildInitiationSections['scope'] };
    case 'PRODUCT':
      return { ...sections, product: data as NonNullable<BuildInitiationSections['product']> };
    case 'CONTROLS':
      return { ...sections, controls: data as NonNullable<BuildInitiationSections['controls']> };
    case 'TEAM':
      return { ...sections, team: data as NonNullable<BuildInitiationSections['team']> };
    case 'SOURCES':
      return { ...sections, sources: data as NonNullable<BuildInitiationSections['sources']> };
    case 'PROCESS':
      return { ...sections, process: data as NonNullable<BuildInitiationSections['process']> };
    case 'QUALITY':
      return { ...sections, quality: data as NonNullable<BuildInitiationSections['quality']> };
    case 'REVIEW_RELEASE':
      return {
        ...sections,
        reviewRelease: data as NonNullable<BuildInitiationSections['reviewRelease']>,
      };
  }
}

function mapBuildInitiation(row: BuildInitiationRow): BuildInitiationDraft {
  return BuildInitiationDraftSchema.parse({
    id: row.id,
    contractVersion: row.contractVersion,
    organizationId: row.organizationId,
    programId: row.programId,
    state: row.state,
    currentStep: row.currentStep,
    version: row.version,
    sections: row.draftJson,
    explicitUnknowns: row.explicitUnknownsJson,
    createdByPersonId: row.createdByPersonId,
    updatedByPersonId: row.updatedByPersonId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    releasedAt: row.releasedAt?.toISOString() ?? null,
  });
}

function mapBuildInitiationRevision(
  revision: BuildInitiationRevisionRow,
  current: BuildInitiationRow,
): BuildInitiationDraft {
  return BuildInitiationDraftSchema.parse({
    id: revision.buildInitiationId,
    contractVersion: revision.contractVersion,
    organizationId: revision.organizationId,
    programId: revision.programId,
    state: revision.state,
    currentStep: revision.currentStep,
    version: revision.version,
    sections: revision.draftJson,
    explicitUnknowns: revision.explicitUnknownsJson,
    createdByPersonId: current.createdByPersonId,
    updatedByPersonId: revision.updatedByPersonId,
    createdAt: current.createdAt.toISOString(),
    updatedAt: revision.updatedAt.toISOString(),
    releasedAt: revision.releasedAt?.toISOString() ?? null,
  });
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function collectReleasePersonIds(draft: BuildInitiationDraft): string[] {
  const ids = new Set<string>();
  const team = draft.sections.team;
  if (team) {
    for (const personId of [
      team.responsibleEngineerPersonId,
      team.qualityEngineerPersonId,
      team.manufacturingEngineerPersonId,
      team.materialsEngineerPersonId,
      ...team.approverPersonIds,
      ...team.deputyPersonIds,
    ]) {
      if (personId) ids.add(personId);
    }
  }
  for (const unknown of draft.explicitUnknowns) {
    if (unknown.resolutionOwnerPersonId) ids.add(unknown.resolutionOwnerPersonId);
  }
  return [...ids].sort();
}

function sameOrderedStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function mapReleaseReceipt(row: BuildReleaseReceiptRow): BuildInitiationReleaseReceipt {
  if (row.contractVersion !== 1) {
    throw new ForgeOpsError('INTERNAL', 'The BUILD-02 release receipt contract is unsupported.');
  }
  return {
    contractVersion: 1,
    buildId: row.buildId,
    organizationId: row.organizationId,
    programId: row.programId,
    projectId: row.projectId,
    buildInitiationId: row.buildInitiationId,
    releasedInitiationVersion: row.releasedInitiationVersion,
    draftDigestSha256: row.draftDigestSha256,
    validationDigestSha256: row.validationDigestSha256,
    releasedByPersonId: row.releasedByPersonId,
    releasedAt: row.releasedAt.toISOString(),
    bindings: {
      sourceSetId: row.sourceSetId,
      tailoringEffortId: row.tailoringEffortId,
      processAssuranceCaseId: row.processAssuranceCaseId,
      workPlanId: row.workPlanId,
      travelerDraftRevisionId: row.travelerDraftRevisionId,
    },
  };
}

function isProjectNameUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; meta?: { code?: unknown; [key: string]: unknown } };
  const uniqueViolation =
    candidate.code === 'P2002' || candidate.code === '23505' || candidate.meta?.code === '23505';
  if (!uniqueViolation) return false;
  const detail = JSON.stringify(candidate.meta ?? candidate);
  return (
    detail.includes('projects_organization_id_program_id_name_key') ||
    detail.includes('projects_org_program_name')
  );
}
