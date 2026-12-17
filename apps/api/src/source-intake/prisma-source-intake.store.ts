// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import { AuditService, type AuditTransaction } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  InternalSourceIntake,
  MalwareScanResult,
  MutationIdentity,
  SourceIntakeRecord,
  SourceIntakeStore,
  SourceRetention,
} from './source-intake.ports';

const CREATE_SCOPE = 'tailoring.source_intake.create';
const CONTENT_SCOPE = 'tailoring.source_intake.content';
const RETRY_SCOPE = 'tailoring.source_intake.scan_retry';
const MUTATION_ROLE = 'DOCUMENT_CONTROLLER_ADMIN';

type SourceRow = {
  id: string;
  organizationId: string;
  projectId: string;
  governanceClassification: string;
  fileName: string;
  extension: SourceIntakeRecord['extension'];
  declaredMediaType: SourceIntakeRecord['declaredMediaType'];
  mediaType: SourceIntakeRecord['mediaType'];
  declaredByteLength: number;
  clientSha256: string | null;
  byteLength: number | null;
  pageCount: number | null;
  sha256: string | null;
  status: SourceIntakeRecord['status'];
  uploadState: SourceIntakeRecord['uploadState'];
  scanState: SourceIntakeRecord['scanState'];
  scanEngine: string | null;
  scanSignatureVersion: string | null;
  scanAttemptId: string | null;
  scanCompletedAt: Date | null;
  quarantineReason: string | null;
  duplicateOfId: string | null;
  retentionPolicy: SourceRetention['policy'];
  retentionDays: number | null;
  retainedUntil: Date | null;
  failureCode: string | null;
  failureRetryable: boolean;
  receivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdByPersonId: string;
  actorSessionId: string;
  bucket: string;
  objectKey: string;
  objectVersion: string | null;
  storageEtag: string | null;
  uploadAttemptId: string | null;
  multipartUploadId: string | null;
};
type AccessRow = { roleKeys: string[]; governanceClassification: string };
type ActiveSessionRow = { active: boolean };
type IdempotencyRow = {
  key: string;
  requestFingerprint: string;
  status: 'IN_FLIGHT' | 'COMPLETED';
  resultRef: string | null;
  resultState: string | null;
};
type IdempotencyDelegate = {
  findFirst(args: object): Promise<IdempotencyRow | null>;
  create(args: object): Promise<unknown>;
  update(args: object): Promise<unknown>;
};
type Transaction = AuditTransaction & {
  $executeRaw(query: Prisma.Sql): Promise<number>;
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
  idempotencyRecord: IdempotencyDelegate;
};
type Database = {
  $transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T>;
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
};

@Injectable()
export class PrismaSourceIntakeStore implements SourceIntakeStore {
  private readonly database: Database;

  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {
    this.database = prisma as unknown as Database;
  }

  async consumeUploadCapability(input: {
    organizationId: string;
    personId: string;
    sessionId: string;
    sourceId: string;
    jti: string;
    requestFingerprint: string;
  }): Promise<boolean> {
    try {
      return await this.database.$transaction(async (transaction) => {
        const rows = await transaction.$queryRaw<ActiveSessionRow[]>(Prisma.sql`
          SELECT EXISTS (
            SELECT 1 FROM "auth_sessions" session
            JOIN "auth_identities" identity
              ON identity."organization_id" = session."organization_id"
             AND identity."auth_identity_id" = session."auth_identity_id"
             AND identity."person_id" = session."person_id"
             AND identity."active" = TRUE
            JOIN "people" person
              ON person."organization_id" = session."organization_id"
             AND person."person_id" = session."person_id"
             AND person."status" = 'ACTIVE'
            WHERE session."organization_id" = ${input.organizationId}::uuid
              AND session."person_id" = ${input.personId}::uuid
              AND session."auth_session_id" = ${input.sessionId}::uuid
              AND session."revoked_at" IS NULL
              AND session."expires_at" > NOW()
          ) AS "active"
        `);
        if (rows[0]?.active !== true) return false;
        await transaction.idempotencyRecord.create({
          data: {
            id: uuidv7(),
            organizationId: input.organizationId,
            scope: 'tailoring.source_intake.upload_capability',
            key: input.jti,
            requestFingerprint: input.requestFingerprint,
            status: 'COMPLETED',
            resultRef: input.sourceId,
            resultState: 'CONSUMED',
            completedAt: new Date(),
          },
        });
        return true;
      });
    } catch (error) {
      if (isUniqueConflict(error)) return false;
      throw error;
    }
  }

  async projectAccess(
    organizationId: string,
    projectId: string,
    personId: string,
  ): Promise<AccessRow | null> {
    const rows = await this.database.$queryRaw<AccessRow[]>(Prisma.sql`
      SELECT ARRAY_AGG(DISTINCT role."key" ORDER BY role."key")::text[] AS "roleKeys",
        project."governance_classification" AS "governanceClassification"
      FROM "projects" project
      JOIN "project_memberships" membership
        ON membership."organization_id" = project."organization_id"
       AND membership."project_id" = project."project_id"
      JOIN "people" person
        ON person."organization_id" = membership."organization_id"
       AND person."person_id" = membership."person_id" AND person."status" = 'ACTIVE'
      JOIN "role_assignments" assignment
        ON assignment."organization_id" = membership."organization_id"
       AND assignment."person_id" = membership."person_id"
       AND assignment."role_id" = membership."role_id"
      JOIN "roles" role
        ON role."organization_id" = membership."organization_id"
       AND role."role_id" = membership."role_id" AND role."active" = TRUE
      WHERE project."organization_id" = ${organizationId}::uuid
        AND project."project_id" = ${projectId}::uuid
        AND project."status" = 'ACTIVE'
        AND membership."person_id" = ${personId}::uuid
      GROUP BY project."governance_classification"
    `);
    return rows[0] ?? null;
  }

  async createIntent(
    input: Parameters<SourceIntakeStore['createIntent']>[0],
  ): ReturnType<SourceIntakeStore['createIntent']> {
    return this.database.$transaction(async (transaction) => {
      await transaction.$queryRaw(Prisma.sql`
        SELECT pg_advisory_xact_lock(
          hashtextextended(${`${input.organizationId}:${CREATE_SCOPE}:${input.idempotencyKey}`}, 0)
        )::text AS "lock"
      `);
      const access = await this.requireMutationAuthority(transaction, input);
      const existing = await this.idempotency(transaction, input, CREATE_SCOPE);
      if (existing) {
        this.requireFingerprint(existing, input.requestFingerprint);
        const replay = existing.resultRef
          ? await this.findTx(
              transaction,
              input.organizationId,
              input.projectId,
              existing.resultRef,
            )
          : null;
        if (!replay)
          throw new ForgeOpsError('VERSION_CONFLICT', 'The intake intent replay is incomplete.');
        return { kind: 'REPLAYED', source: toPublic(replay) };
      }
      await this.beginIdempotency(transaction, input, CREATE_SCOPE, input.id);
      await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "source_intakes" (
          "source_intake_id", "organization_id", "project_id", "governance_classification",
          "file_name", "sanitized_file_name", "extension", "declared_media_type",
          "declared_byte_length", "client_sha256", "storage_bucket", "storage_object_key", "status",
          "upload_state", "scan_state", "retention_policy", "retention_days", "retained_until",
          "failure_retryable", "created_by_person_id", "actor_session_id", "updated_at"
        ) VALUES (
          ${input.id}::uuid, ${input.organizationId}::uuid, ${input.projectId}::uuid,
          ${access.governanceClassification}::project_governance_classification,
          ${input.metadata.fileName}, ${input.sanitizedFileName}, ${input.extension},
          ${input.metadata.mediaType}, ${input.metadata.byteLength}, ${input.metadata.clientSha256},
          ${input.bucket}, ${input.objectKey},
          'PENDING_UPLOAD'::source_intake_status, 'PENDING'::source_intake_upload_state,
          'PENDING'::source_intake_scan_state, ${input.metadata.retention.policy},
          ${input.metadata.retention.policy === 'DAYS_AFTER_UPLOAD' ? input.metadata.retention.days : null},
          ${input.retainedUntil}, FALSE, ${input.actorPersonId}::uuid, ${input.actorSessionId}::uuid,
          NOW()
        )
      `);
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: CREATE_SCOPE,
        objectType: 'SourceIntake',
        objectId: input.id,
        summary: 'Created a controlled-source upload intent.',
        details: {
          projectId: input.projectId,
          extension: input.extension,
          declaredMediaType: input.metadata.mediaType,
          declaredByteLength: input.metadata.byteLength,
          clientSha256: input.metadata.clientSha256,
          governanceClassification: access.governanceClassification,
        },
      });
      await this.completeIdempotency(transaction, input, CREATE_SCOPE, input.id, 'CREATED');
      const created = await this.requiredTx(
        transaction,
        input.organizationId,
        input.projectId,
        input.id,
      );
      return { kind: 'CREATED', source: toPublic(created) };
    });
  }

  async beginContent(
    input: Parameters<SourceIntakeStore['beginContent']>[0],
  ): ReturnType<SourceIntakeStore['beginContent']> {
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const source = await this.lock(
        transaction,
        input.organizationId,
        input.projectId,
        input.sourceId,
      );
      if (!source) throw new ForgeOpsError('NOT_FOUND', 'The source intake was not found.');
      const existing = await this.idempotency(transaction, input, CONTENT_SCOPE);
      if (existing) {
        if (existing.status !== 'COMPLETED') {
          throw new ForgeOpsError('VERSION_CONFLICT', 'The content upload is already in progress.');
        }
        return {
          kind: 'VERIFY_REPLAY',
          source: toInternal(source),
          completedFingerprint: existing.requestFingerprint,
        };
      }
      if (!['PENDING', 'ABORTED'].includes(source.uploadState)) {
        throw new ForgeOpsError(
          'CONFLICT',
          'The source intake content is immutable after completion.',
        );
      }
      await this.beginIdempotency(transaction, input, CONTENT_SCOPE, input.sourceId);
      await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes"
        SET "upload_state" = 'UPLOADING'::source_intake_upload_state,
            "status" = 'PENDING_UPLOAD'::source_intake_status,
            "upload_attempt_id" = ${input.uploadAttemptId}::uuid,
            "multipart_upload_id" = NULL, "failure_code" = NULL,
            "failure_retryable" = FALSE, "upload_started_at" = NOW(), "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
      `);
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.content.started',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Started streaming controlled-source content.',
        details: { projectId: input.projectId, uploadAttemptId: input.uploadAttemptId },
      });
      return {
        kind: 'STARTED',
        source: toInternal(
          await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
        ),
      };
    });
  }

  async attachMultipart(input: Parameters<SourceIntakeStore['attachMultipart']>[0]): Promise<void> {
    await this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "multipart_upload_id" = ${input.multipartUploadId}, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "upload_attempt_id" = ${input.uploadAttemptId}::uuid
          AND "upload_state" = 'UPLOADING'::source_intake_upload_state
          AND "status" = 'PENDING_UPLOAD'::source_intake_status
      `);
      if (count !== 1) throw new ForgeOpsError('VERSION_CONFLICT', 'The upload attempt is stale.');
    });
  }

  async prepareContent(
    input: Parameters<SourceIntakeStore['prepareContent']>[0],
  ): ReturnType<SourceIntakeStore['prepareContent']> {
    try {
      return await this.prepareContentOnce(input);
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      return this.prepareContentOnce(input);
    }
  }

  private prepareContentOnce(
    input: Parameters<SourceIntakeStore['prepareContent']>[0],
  ): ReturnType<SourceIntakeStore['prepareContent']> {
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const replay = await this.idempotency(transaction, input, CONTENT_SCOPE);
      if (!replay)
        throw new ForgeOpsError('VERSION_CONFLICT', 'The content upload intent is missing.');
      if (replay.status === 'COMPLETED') {
        this.requireFingerprint(replay, input.finalFingerprint);
        const source = await this.requiredTx(
          transaction,
          input.organizationId,
          input.projectId,
          input.sourceId,
        );
        return { kind: 'REPLAYED', source: toPublic(source) };
      }
      const source = await this.lock(
        transaction,
        input.organizationId,
        input.projectId,
        input.sourceId,
      );
      if (!source || source.uploadAttemptId !== input.uploadAttemptId) {
        throw new ForgeOpsError('VERSION_CONFLICT', 'The upload attempt is stale.');
      }
      await transaction.$queryRaw(Prisma.sql`
        SELECT pg_advisory_xact_lock(
          hashtextextended(${`${input.organizationId}:${input.projectId}:${input.sha256}`}, 0)
        )::text AS "lock"
      `);
      const canonicalRows = await transaction.$queryRaw<SourceRow[]>(Prisma.sql`
        ${selectSource()}
        WHERE source."organization_id" = ${input.organizationId}::uuid
          AND source."project_id" = ${input.projectId}::uuid
          AND source."sha256" = ${input.sha256}
          AND source."duplicate_of_id" IS NULL
          AND source."source_intake_id" <> ${input.sourceId}::uuid
          AND (
            (
              ${source.retentionPolicy} = 'PROJECT_LIFETIME'
              AND source."retention_policy" = 'PROJECT_LIFETIME'
            )
            OR
            (
              ${source.retentionPolicy} = 'DAYS_AFTER_UPLOAD'
              AND (
                source."retention_policy" = 'PROJECT_LIFETIME'
                OR (
                  source."retention_policy" = 'DAYS_AFTER_UPLOAD'
                  AND source."retained_until" >= ${source.retainedUntil}
                )
              )
            )
          )
        ORDER BY CASE WHEN source."upload_state" = 'COMPLETED' THEN 0 ELSE 1 END,
          source."created_at", source."source_intake_id" LIMIT 1 FOR SHARE
      `);
      const canonical = canonicalRows[0] ?? null;
      await transaction.idempotencyRecord.update({
        where: {
          organizationId_scope_key: {
            organizationId: input.organizationId,
            scope: CONTENT_SCOPE,
            key: input.idempotencyKey,
          },
        },
        data: { requestFingerprint: input.finalFingerprint },
      });
      if (canonical && canonical.uploadState !== 'COMPLETED') {
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'Identical source content is still finalizing. Retry after reconciliation completes.',
        );
      }
      if (canonical) {
        return { kind: 'DUPLICATE_PENDING', canonicalId: canonical.id };
      }
      await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "media_type" = ${input.mediaType},
          "byte_length" = ${input.byteLength}, "page_count" = ${input.pageCount},
          "sha256" = ${input.sha256}, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
      `);
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.content.validated',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Validated controlled-source content before object completion.',
        details: {
          projectId: input.projectId,
          mediaType: input.mediaType,
          byteLength: input.byteLength,
          pageCount: input.pageCount,
          sha256: input.sha256,
        },
      });
      return {
        kind: 'WRITE_OBJECT',
        source: toInternal(
          await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
        ),
      };
    });
  }

  async recordDuplicate(
    input: Parameters<SourceIntakeStore['recordDuplicate']>[0],
  ): Promise<SourceIntakeRecord> {
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const canonical = await this.lock(
        transaction,
        input.organizationId,
        input.projectId,
        input.canonicalId,
      );
      if (
        !canonical ||
        canonical.uploadState !== 'COMPLETED' ||
        (canonical.status !== 'ACCEPTED' && canonical.status !== 'REJECTED')
      ) {
        throw new ForgeOpsError('VERSION_CONFLICT', 'Canonical source lineage is not complete.');
      }
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET
          "media_type" = ${input.mediaType}, "byte_length" = ${input.byteLength},
          "page_count" = ${input.pageCount}, "sha256" = ${input.sha256},
          "storage_bucket" = ${canonical.bucket}, "storage_object_key" = ${canonical.objectKey},
          "storage_object_version" = ${canonical.objectVersion}, "storage_etag" = ${canonical.storageEtag},
          "duplicate_of_id" = ${canonical.id}::uuid, "status" = ${canonical.status}::source_intake_status,
          "upload_state" = 'COMPLETED'::source_intake_upload_state,
          "scan_state" = ${canonical.scanState}::source_intake_scan_state,
          "scan_engine" = ${canonical.scanEngine},
          "scan_signature_version" = ${canonical.scanSignatureVersion},
          "quarantine_reason" = ${canonical.quarantineReason}, "received_at" = NOW(),
          "multipart_upload_id" = NULL, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "upload_state" = 'UPLOADING'::source_intake_upload_state
          AND "upload_attempt_id" = ${input.uploadAttemptId}::uuid
      `);
      if (count !== 1) throw new ForgeOpsError('VERSION_CONFLICT', 'The upload attempt is stale.');
      await this.completeIdempotency(
        transaction,
        input,
        CONTENT_SCOPE,
        input.sourceId,
        'DUPLICATE',
      );
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.content.duplicate',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Recorded duplicate controlled-source content without a second object.',
        details: {
          projectId: input.projectId,
          duplicateOfId: canonical.id,
          sha256: input.sha256,
        },
      });
      return toPublic(
        await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
      );
    });
  }

  async recordObjectComplete(
    input: Parameters<SourceIntakeStore['recordObjectComplete']>[0],
  ): Promise<InternalSourceIntake> {
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "storage_object_version" = ${input.objectVersion},
          "storage_etag" = ${input.storageEtag}, "status" = 'QUARANTINED'::source_intake_status,
          "upload_state" = 'OBJECT_COMPLETE'::source_intake_upload_state,
          "received_at" = NOW(), "multipart_upload_id" = NULL, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "upload_attempt_id" = ${input.uploadAttemptId}::uuid
          AND "upload_state" = 'UPLOADING'::source_intake_upload_state
      `);
      if (count !== 1) throw new ForgeOpsError('VERSION_CONFLICT', 'The upload attempt is stale.');
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.object.completed',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Completed the controlled-source object.',
        details: { projectId: input.projectId, uploadAttemptId: input.uploadAttemptId },
      });
      return toInternal(
        await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
      );
    });
  }

  async markScanning(
    input: MutationIdentity & { sourceId: string },
  ): ReturnType<SourceIntakeStore['markScanning']> {
    const scanAttemptId = uuidv7();
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "upload_state" = 'SCANNING'::source_intake_upload_state,
          "scan_attempt_id" = ${scanAttemptId}::uuid, "scan_started_at" = NOW(),
          "scan_completed_at" = NULL, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "upload_state" = 'OBJECT_COMPLETE'::source_intake_upload_state
          AND "scan_attempt_id" IS NULL
      `);
      if (count !== 1)
        throw new ForgeOpsError('VERSION_CONFLICT', 'The object is not ready to scan.');
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.scan.started',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Started controlled-source malware scanning.',
        details: { projectId: input.projectId },
      });
      const claimed = toInternal(
        await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
      );
      return { ...claimed, scanAttemptId };
    });
  }

  async recordScan(
    input: Parameters<SourceIntakeStore['recordScan']>[0],
  ): Promise<SourceIntakeRecord> {
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const updated = await this.updateScan(transaction, input, input.scan);
      if (!updated) throw new ForgeOpsError('VERSION_CONFLICT', 'The scan attempt is stale.');
      await this.completeIdempotency(
        transaction,
        input,
        CONTENT_SCOPE,
        input.sourceId,
        input.scan.state,
      );
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.scan.completed',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Completed controlled-source malware scanning.',
        details: { projectId: input.projectId, scanState: input.scan.state },
      });
      return toPublic(
        await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
      );
    });
  }

  async failContent(
    input: Parameters<SourceIntakeStore['failContent']>[0],
  ): Promise<SourceIntakeRecord | null> {
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "status" = 'FAILED'::source_intake_status,
          "upload_state" = 'ABORTED'::source_intake_upload_state,
          "multipart_upload_id" = NULL, "failure_code" = ${input.failureCode},
          "failure_retryable" = ${input.retryable}, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "upload_attempt_id" = ${input.uploadAttemptId}::uuid
          AND "upload_state" = 'UPLOADING'::source_intake_upload_state
          AND "status" = 'PENDING_UPLOAD'::source_intake_status
      `);
      if (count === 0) return null;
      const existing = await this.idempotency(transaction, input, CONTENT_SCOPE);
      if (existing?.status === 'IN_FLIGHT') {
        await this.completeIdempotency(transaction, input, CONTENT_SCOPE, input.sourceId, 'FAILED');
      }
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.content.failed',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Controlled-source content upload failed.',
        details: {
          projectId: input.projectId,
          failureCode: input.failureCode,
          retryable: input.retryable,
        },
      });
      return toPublic(
        await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
      );
    });
  }

  async list(organizationId: string, projectId: string): Promise<SourceIntakeRecord[]> {
    const rows = await this.database.$queryRaw<SourceRow[]>(Prisma.sql`
      ${selectSource()} WHERE source."organization_id" = ${organizationId}::uuid
        AND source."project_id" = ${projectId}::uuid
      ORDER BY source."created_at" DESC, source."source_intake_id" DESC
    `);
    return rows.map(toPublic);
  }

  async find(
    organizationId: string,
    projectId: string,
    sourceId: string,
  ): Promise<InternalSourceIntake | null> {
    const rows = await this.database.$queryRaw<SourceRow[]>(Prisma.sql`
      ${selectSource()} WHERE source."organization_id" = ${organizationId}::uuid
        AND source."project_id" = ${projectId}::uuid
        AND source."source_intake_id" = ${sourceId}::uuid LIMIT 1
    `);
    return rows[0] ? toInternal(rows[0]) : null;
  }

  async claimScanRetry(
    input: Parameters<SourceIntakeStore['claimScanRetry']>[0],
  ): ReturnType<SourceIntakeStore['claimScanRetry']> {
    const scanAttemptId = uuidv7();
    return this.database.$transaction(async (transaction) => {
      await transaction.$queryRaw(Prisma.sql`
        SELECT pg_advisory_xact_lock(
          hashtextextended(${`${input.organizationId}:${RETRY_SCOPE}:${input.idempotencyKey}`}, 0)
        )::text AS "lock"
      `);
      await this.requireMutationAuthority(transaction, input);
      const existing = await this.idempotency(transaction, input, RETRY_SCOPE);
      if (existing) {
        this.requireFingerprint(existing, input.requestFingerprint);
        if (existing.status !== 'COMPLETED') {
          throw new ForgeOpsError('VERSION_CONFLICT', 'The scan retry is already in progress.');
        }
        const replay = await this.findTx(
          transaction,
          input.organizationId,
          input.projectId,
          input.sourceId,
        );
        return replay ? { kind: 'REPLAYED', source: toPublic(replay) } : null;
      }
      const source = await this.lock(
        transaction,
        input.organizationId,
        input.projectId,
        input.sourceId,
      );
      if (!source) return null;
      const retryableFailed = source.uploadState === 'COMPLETED' && source.status === 'FAILED';
      const retryableUnavailable =
        source.uploadState === 'SCANNING' && source.status === 'QUARANTINED';
      if (
        (!retryableFailed && !retryableUnavailable) ||
        (source.scanState !== 'UNAVAILABLE' && source.scanState !== 'FAILED') ||
        !source.sha256 ||
        !source.byteLength ||
        !source.mediaType ||
        !source.objectVersion ||
        !source.storageEtag ||
        source.scanAttemptId !== null ||
        source.scanCompletedAt === null ||
        source.multipartUploadId !== null
      ) {
        throw new ForgeOpsError('CONFLICT', 'The source intake has no completed object to scan.');
      }
      await this.beginIdempotency(transaction, input, RETRY_SCOPE, input.sourceId);
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "status" = 'QUARANTINED'::source_intake_status,
          "upload_state" = 'SCANNING'::source_intake_upload_state,
          "quarantine_reason" = NULL, "failure_code" = NULL, "failure_retryable" = FALSE,
          "scan_attempt_id" = ${scanAttemptId}::uuid, "scan_started_at" = NOW(),
          "scan_completed_at" = NULL, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "scan_state" <> 'CLEAN'::source_intake_scan_state
          AND "scan_attempt_id" IS NULL
          AND "scan_completed_at" IS NOT NULL
      `);
      if (count !== 1) {
        throw new ForgeOpsError('VERSION_CONFLICT', 'The scan retry is stale.');
      }
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'tailoring.source_intake.scan_retry.started',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Started controlled-source malware scan retry.',
        details: { projectId: input.projectId, scanAttemptId },
      });
      const claimed = toInternal(
        await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
      );
      return { kind: 'STARTED', source: { ...claimed, scanAttemptId } };
    });
  }

  async completeScanRetry(
    input: Parameters<SourceIntakeStore['completeScanRetry']>[0],
  ): ReturnType<SourceIntakeStore['completeScanRetry']> {
    return this.database.$transaction(async (transaction) => {
      await this.requireMutationAuthority(transaction, input);
      const source = await this.lock(
        transaction,
        input.organizationId,
        input.projectId,
        input.sourceId,
      );
      if (!source) return null;
      const updated = await this.updateScan(transaction, input, input.scan);
      if (!updated) throw new ForgeOpsError('VERSION_CONFLICT', 'The scan retry is stale.');
      const finalized = await this.requiredTx(
        transaction,
        input.organizationId,
        input.projectId,
        input.sourceId,
      );
      await this.completeIdempotency(
        transaction,
        input,
        RETRY_SCOPE,
        input.sourceId,
        finalized.scanState,
      );
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: RETRY_SCOPE,
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Retried controlled-source malware scanning.',
        details: { projectId: input.projectId, scanState: finalized.scanState },
      });
      return toPublic(finalized);
    });
  }

  async recordReconciledScan(input: {
    organizationId: string;
    projectId: string;
    sourceId: string;
    scanAttemptId: string;
    scan: MalwareScanResult;
  }): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const source = await this.lock(
        transaction,
        input.organizationId,
        input.projectId,
        input.sourceId,
      );
      if (!source) return false;
      const updated = await this.updateScan(
        transaction,
        {
          organizationId: input.organizationId,
          projectId: input.projectId,
          sourceId: input.sourceId,
          actorPersonId: source.createdByPersonId,
          actorSessionId: source.actorSessionId,
          scanAttemptId: input.scanAttemptId,
        },
        input.scan,
      );
      if (!updated) return false;
      for (const scope of [CONTENT_SCOPE, RETRY_SCOPE]) {
        const pending = await transaction.idempotencyRecord.findFirst({
          where: {
            organizationId: input.organizationId,
            scope,
            resultRef: input.sourceId,
            status: 'IN_FLIGHT',
          },
        });
        if (pending) {
          await this.completeIdempotency(
            transaction,
            { organizationId: input.organizationId, idempotencyKey: pending.key },
            scope,
            input.sourceId,
            input.scan.state,
          );
        }
      }
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: null,
        actorSessionId: null,
        action: 'tailoring.source_intake.scan.reconciled',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Reconciled controlled-source scanning after an interrupted worker.',
        details: { projectId: input.projectId, scanState: input.scan.state },
      });
      return true;
    });
  }

  async claimScanRecovery(
    input: Parameters<SourceIntakeStore['claimScanRecovery']>[0],
  ): ReturnType<SourceIntakeStore['claimScanRecovery']> {
    const scanAttemptId = uuidv7();
    return this.database.$transaction(async (transaction) => {
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "scan_attempt_id" = ${scanAttemptId}::uuid,
          "scan_started_at" = NOW(), "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "upload_state" = 'SCANNING'::source_intake_upload_state
          AND "scan_state" <> 'CLEAN'::source_intake_scan_state
          AND "scan_completed_at" IS NULL
          AND "scan_attempt_id" IS NOT DISTINCT FROM ${input.expectedScanAttemptId}::uuid
          AND "updated_at" < ${input.before}
      `);
      if (count !== 1) return null;
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: null,
        actorSessionId: null,
        action: 'tailoring.source_intake.scan.recovery.started',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Claimed interrupted controlled-source malware scanning for recovery.',
        details: { projectId: input.projectId, scanAttemptId },
      });
      const claimed = toInternal(
        await this.requiredTx(transaction, input.organizationId, input.projectId, input.sourceId),
      );
      return { ...claimed, scanAttemptId };
    });
  }

  async listRecoverable(before: Date): Promise<InternalSourceIntake[]> {
    const rows = await this.database.$queryRaw<SourceRow[]>(Prisma.sql`
      ${selectSource()} WHERE (
          source."upload_state" IN ('UPLOADING', 'OBJECT_COMPLETE')
          OR (source."upload_state" = 'SCANNING' AND source."scan_completed_at" IS NULL)
        )
        AND source."updated_at" < ${before} ORDER BY source."updated_at" LIMIT 100
    `);
    return rows.map(toInternal);
  }

  async markReconciledFailure(input: {
    organizationId: string;
    projectId: string;
    sourceId: string;
    failureCode: string;
  }): Promise<void> {
    await this.database.$transaction(async (transaction) => {
      const count = await transaction.$executeRaw(Prisma.sql`
        UPDATE "source_intakes" SET "status" = 'FAILED'::source_intake_status,
          "upload_state" = 'ABORTED'::source_intake_upload_state,
          "multipart_upload_id" = NULL, "failure_code" = ${input.failureCode},
          "failure_retryable" = TRUE, "updated_at" = NOW()
        WHERE "organization_id" = ${input.organizationId}::uuid
          AND "project_id" = ${input.projectId}::uuid
          AND "source_intake_id" = ${input.sourceId}::uuid
          AND "upload_state" = 'UPLOADING'::source_intake_upload_state
      `);
      if (count === 0) return;
      const pending = await transaction.idempotencyRecord.findFirst({
        where: {
          organizationId: input.organizationId,
          scope: CONTENT_SCOPE,
          resultRef: input.sourceId,
          status: 'IN_FLIGHT',
        },
      });
      if (pending) {
        await this.completeIdempotency(
          transaction,
          { organizationId: input.organizationId, idempotencyKey: pending.key },
          CONTENT_SCOPE,
          input.sourceId,
          'RECONCILED_FAILED',
        );
      }
      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: null,
        actorSessionId: null,
        action: 'tailoring.source_intake.reconciled',
        objectType: 'SourceIntake',
        objectId: input.sourceId,
        summary: 'Reconciled an interrupted controlled-source upload.',
        details: { projectId: input.projectId, failureCode: input.failureCode, retryable: true },
      });
    });
  }

  private async updateScan(
    transaction: Transaction,
    input: MutationIdentity & { sourceId: string; scanAttemptId: string | null },
    scan: MalwareScanResult,
  ): Promise<boolean> {
    const status = statusForScan(scan);
    const uploadState = scan.state === 'UNAVAILABLE' ? 'SCANNING' : 'COMPLETED';
    const failureCode = scan.state === 'UNAVAILABLE' ? null : scanFailureCode(scan);
    const count = await transaction.$executeRaw(Prisma.sql`
      UPDATE "source_intakes" SET "status" = ${status}::source_intake_status,
        "upload_state" = ${uploadState}::source_intake_upload_state,
        "scan_state" = ${scan.state}::source_intake_scan_state, "scan_engine" = ${scan.engine},
        "scan_signature_version" = ${scan.signatureVersion}, "quarantine_reason" = ${scanReason(scan)},
        "failure_code" = ${failureCode}, "failure_retryable" = ${scan.state === 'FAILED'},
        "scan_attempt_id" = NULL, "scan_completed_at" = NOW(), "updated_at" = NOW()
      WHERE "organization_id" = ${input.organizationId}::uuid
        AND "project_id" = ${input.projectId}::uuid
        AND "source_intake_id" = ${input.sourceId}::uuid
        AND "scan_state" <> 'CLEAN'::source_intake_scan_state
        AND "scan_attempt_id" IS NOT DISTINCT FROM ${input.scanAttemptId}::uuid
        AND "scan_completed_at" IS NULL
    `);
    return count === 1;
  }

  private async requireMutationAuthority(
    transaction: Transaction,
    input: MutationIdentity,
  ): Promise<AccessRow> {
    const rows = await transaction.$queryRaw<AccessRow[]>(Prisma.sql`
      SELECT ARRAY_AGG(DISTINCT role."key" ORDER BY role."key")::text[] AS "roleKeys",
        project."governance_classification" AS "governanceClassification"
      FROM "projects" project
      JOIN "project_memberships" membership
        ON membership."organization_id" = project."organization_id"
       AND membership."project_id" = project."project_id"
      JOIN "people" person
        ON person."organization_id" = membership."organization_id"
       AND person."person_id" = membership."person_id" AND person."status" = 'ACTIVE'
      JOIN "role_assignments" assignment
        ON assignment."organization_id" = membership."organization_id"
       AND assignment."person_id" = membership."person_id"
       AND assignment."role_id" = membership."role_id"
      JOIN "roles" role
        ON role."organization_id" = membership."organization_id"
       AND role."role_id" = membership."role_id" AND role."active" = TRUE
      WHERE project."organization_id" = ${input.organizationId}::uuid
        AND project."project_id" = ${input.projectId}::uuid
        AND project."status" = 'ACTIVE'
        AND membership."person_id" = ${input.actorPersonId}::uuid
      GROUP BY project."governance_classification"
      HAVING BOOL_OR(role."key" = ${MUTATION_ROLE})
    `);
    const access = rows[0] ?? null;
    if (!access) {
      throw new ForgeOpsError('NOT_FOUND', 'The source-intake project was not found.');
    }
    return access;
  }

  private idempotency(
    transaction: Transaction,
    input: { organizationId: string; idempotencyKey: string },
    scope: string,
  ): Promise<IdempotencyRow | null> {
    return transaction.idempotencyRecord.findFirst({
      where: { organizationId: input.organizationId, scope, key: input.idempotencyKey },
    });
  }

  private requireFingerprint(existing: IdempotencyRow, fingerprint: string): void {
    if (existing.requestFingerprint !== fingerprint) {
      throw new ForgeOpsError(
        'IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was reused for different source-intake content.',
      );
    }
  }

  private beginIdempotency(
    transaction: Transaction,
    input:
      | { organizationId: string; idempotencyKey: string; requestFingerprint: string }
      | {
          organizationId: string;
          idempotencyKey: string;
          provisionalFingerprint: string;
        },
    scope: string,
    resultRef: string,
  ): Promise<unknown> {
    const requestFingerprint =
      'requestFingerprint' in input ? input.requestFingerprint : input.provisionalFingerprint;
    return transaction.idempotencyRecord.create({
      data: {
        id: uuidv7(),
        organizationId: input.organizationId,
        scope,
        key: input.idempotencyKey,
        requestFingerprint,
        status: 'IN_FLIGHT',
        resultRef,
      },
    });
  }

  private completeIdempotency(
    transaction: Transaction,
    input: { organizationId: string; idempotencyKey: string },
    scope: string,
    resultRef: string,
    resultState: string,
  ): Promise<unknown> {
    return transaction.idempotencyRecord.update({
      where: {
        organizationId_scope_key: {
          organizationId: input.organizationId,
          scope,
          key: input.idempotencyKey,
        },
      },
      data: { status: 'COMPLETED', resultRef, resultState, completedAt: new Date() },
    });
  }

  private async lock(
    transaction: Transaction,
    organizationId: string,
    projectId: string,
    sourceId: string,
  ): Promise<SourceRow | null> {
    const rows = await transaction.$queryRaw<SourceRow[]>(Prisma.sql`
      ${selectSource()} WHERE source."organization_id" = ${organizationId}::uuid
        AND source."project_id" = ${projectId}::uuid
        AND source."source_intake_id" = ${sourceId}::uuid FOR UPDATE
    `);
    return rows[0] ?? null;
  }

  private async findTx(
    transaction: Transaction,
    organizationId: string,
    projectId: string,
    sourceId: string,
  ): Promise<SourceRow | null> {
    const rows = await transaction.$queryRaw<SourceRow[]>(Prisma.sql`
      ${selectSource()} WHERE source."organization_id" = ${organizationId}::uuid
        AND source."project_id" = ${projectId}::uuid
        AND source."source_intake_id" = ${sourceId}::uuid LIMIT 1
    `);
    return rows[0] ?? null;
  }

  private async requiredTx(
    transaction: Transaction,
    organizationId: string,
    projectId: string,
    sourceId: string,
  ): Promise<SourceRow> {
    const row = await this.findTx(transaction, organizationId, projectId, sourceId);
    if (!row) throw new Error('The committed source intake could not be read back.');
    return row;
  }
}

function selectSource(): Prisma.Sql {
  return Prisma.sql`
    SELECT source."source_intake_id" AS "id", source."organization_id" AS "organizationId",
      source."project_id" AS "projectId", source."governance_classification" AS "governanceClassification",
      source."file_name" AS "fileName", source."extension",
      source."declared_media_type" AS "declaredMediaType", source."media_type" AS "mediaType",
      source."declared_byte_length" AS "declaredByteLength", source."client_sha256" AS "clientSha256",
      source."byte_length" AS "byteLength",
      source."page_count" AS "pageCount", source."sha256", source."status",
      source."upload_state" AS "uploadState", source."scan_state" AS "scanState",
      source."scan_engine" AS "scanEngine", source."scan_signature_version" AS "scanSignatureVersion",
      source."scan_attempt_id" AS "scanAttemptId", source."scan_completed_at" AS "scanCompletedAt",
      source."quarantine_reason" AS "quarantineReason", source."duplicate_of_id" AS "duplicateOfId",
      source."retention_policy" AS "retentionPolicy", source."retention_days" AS "retentionDays",
      source."retained_until" AS "retainedUntil", source."failure_code" AS "failureCode",
      source."failure_retryable" AS "failureRetryable", source."received_at" AS "receivedAt",
      source."created_at" AS "createdAt", source."updated_at" AS "updatedAt",
      source."created_by_person_id" AS "createdByPersonId", source."actor_session_id" AS "actorSessionId",
      source."storage_bucket" AS "bucket", source."storage_object_key" AS "objectKey",
      source."storage_object_version" AS "objectVersion", source."storage_etag" AS "storageEtag",
      source."upload_attempt_id" AS "uploadAttemptId", source."multipart_upload_id" AS "multipartUploadId"
    FROM "source_intakes" source
  `;
}

function toPublic(row: SourceRow): SourceIntakeRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    fileName: row.fileName,
    extension: row.extension,
    declaredMediaType: row.declaredMediaType,
    mediaType: row.mediaType,
    declaredByteLength: Number(row.declaredByteLength),
    byteLength: row.byteLength === null ? null : Number(row.byteLength),
    pageCount: row.pageCount === null ? null : Number(row.pageCount),
    sha256: row.sha256,
    status: row.status,
    uploadState: row.uploadState,
    scanState: row.scanState,
    quarantineReason: row.quarantineReason,
    duplicateOfId: row.duplicateOfId,
    retention:
      row.retentionPolicy === 'DAYS_AFTER_UPLOAD'
        ? { policy: 'DAYS_AFTER_UPLOAD', days: Number(row.retentionDays) }
        : { policy: 'PROJECT_LIFETIME' },
    retainedUntil: row.retainedUntil?.toISOString() ?? null,
    failure: row.failureCode ? { code: row.failureCode, retryable: row.failureRetryable } : null,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    createdByPersonId: row.createdByPersonId,
  };
}

function toInternal(row: SourceRow): InternalSourceIntake {
  return {
    ...toPublic(row),
    organizationId: row.organizationId,
    actorSessionId: row.actorSessionId,
    governanceClassification: row.governanceClassification,
    clientSha256: row.clientSha256,
    bucket: row.bucket,
    objectKey: row.objectKey,
    objectVersion: row.objectVersion,
    storageEtag: row.storageEtag,
    uploadAttemptId: row.uploadAttemptId,
    multipartUploadId: row.multipartUploadId,
    scanAttemptId: row.scanAttemptId,
  };
}

function statusForScan(scan: MalwareScanResult): SourceIntakeRecord['status'] {
  if (scan.state === 'CLEAN') return 'ACCEPTED';
  if (scan.state === 'INFECTED') return 'REJECTED';
  if (scan.state === 'UNAVAILABLE') return 'QUARANTINED';
  return 'FAILED';
}

function scanReason(scan: MalwareScanResult): string | null {
  return scan.state === 'CLEAN' ? null : scan.reason.slice(0, 500);
}

function scanFailureCode(scan: MalwareScanResult): string | null {
  if (scan.state === 'INFECTED') return 'MALWARE_DETECTED';
  if (scan.state === 'UNAVAILABLE') return 'MALWARE_SCANNER_UNAVAILABLE';
  if (scan.state === 'FAILED') return 'MALWARE_SCAN_FAILED';
  return null;
}

function isUniqueConflict(error: unknown): boolean {
  const code =
    error !== null && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : String(error);
  return code === 'P2002' || code === '23505' || /unique constraint/iu.test(code);
}
