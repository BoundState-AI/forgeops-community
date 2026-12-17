// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  SOURCE_CANONICALIZATION_PAGE_LIMIT,
  type CanonicalSourceArtifactSummary,
  type ControlledDocumentRevisionSummary,
  type SourceCanonicalizationAttemptSummary,
  type SourceCanonicalizationCollection,
  type SourceCanonicalizationFailureCode,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import {
  CanonicalDocumentPersistence,
  type RevisionRow,
} from '../document-reviews/canonical-document.persistence';
import { CanonicalSourceIntakePersistence } from '../tailoring/canonical-source-intake.persistence';
import { AuditService, type AuditTransaction } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { SourceExtension, SourceMediaType } from '../source-intake/source-intake.ports';
import type { CanonicalizedSource } from './source-canonicalization.contract';

export const SOURCE_CANONICALIZATION_STORE = Symbol('SOURCE_CANONICALIZATION_STORE');

const IDEMPOTENCY_SCOPE = 'tailoring.source_canonicalization.create';
const MUTATION_ROLE = 'DOCUMENT_CONTROLLER_ADMIN';
const READ_ROLES = [
  'DOCUMENT_CONTROLLER_ADMIN',
  'ENGINEER',
  'PROGRAM_PROJECT_MANAGER',
  'QUALITY_ENGINEER',
] as const;

export type CanonicalizationQuarantineCode = SourceCanonicalizationFailureCode;

export type CanonicalizationDocumentSelection =
  | { kind: 'BIND'; documentRevisionId: string }
  | {
      kind: 'CREATE';
      documentNumber: string;
      title: string;
      revisionLabel: string;
      documentId: string;
      documentRevisionId: string;
    };

export interface AcceptedCanonicalizationSource {
  id: string;
  organizationId: string;
  projectId: string;
  extension: SourceExtension;
  mediaType: SourceMediaType;
  byteLength: number;
  pageCount: number | null;
  sha256: string;
  bucket: string;
  objectKey: string;
  objectVersion: string;
  storageEtag: string;
  canonicalDocumentRevisionId: string | null;
}

/** Browser-safe shared terminal projection. */
export type SourceCanonicalizationSummary = SourceCanonicalizationAttemptSummary;

export type TerminalCanonicalizationOutcome =
  | {
      state: 'SUCCEEDED';
      canonicalSourceArtifactId: string;
      canonical: CanonicalizedSource;
    }
  | { state: 'QUARANTINED' | 'RETRYABLE' | 'FAILED'; failureCode: CanonicalizationQuarantineCode };

export interface PersistTerminalCanonicalization {
  operationId: string;
  attemptId: string;
  organizationId: string;
  projectId: string;
  actorPersonId: string;
  createdSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
  profile: { id: string; version: string; digest: string };
  parser: { id: string; version: string } | null;
  startedAt: Date;
  completedAt: Date;
  source: AcceptedCanonicalizationSource;
  document: CanonicalizationDocumentSelection;
  outcome: TerminalCanonicalizationOutcome;
}

export type BeginCanonicalizationOperation = Omit<
  PersistTerminalCanonicalization,
  'attemptId' | 'completedAt' | 'document' | 'outcome'
>;

export interface SourceCanonicalizationStore {
  release(write: ReleaseCanonicalization): Promise<SourceCanonicalizationSummary>;
  beginOperation(
    write: BeginCanonicalizationOperation,
  ): Promise<
    | { kind: 'STARTED'; startedAt: Date }
    | { kind: 'REPLAYED'; summary: SourceCanonicalizationSummary }
  >;
  findAcceptedSource(input: {
    organizationId: string;
    projectId: string;
    sourceIntakeId: string;
    actorPersonId: string;
  }): Promise<AcceptedCanonicalizationSource | null>;
  persistTerminal(
    write: PersistTerminalCanonicalization,
  ): Promise<{ kind: 'CREATED' | 'REPLAYED'; summary: SourceCanonicalizationSummary }>;
  listTerminal(input: {
    organizationId: string;
    projectId: string;
    actorPersonId: string;
    sourceIntakeIds?: readonly string[];
  }): Promise<SourceCanonicalizationCollection | null>;
}

export interface ReleaseCanonicalization {
  organizationId: string;
  projectId: string;
  actorPersonId: string;
  createdSessionId: string;
  source: AcceptedCanonicalizationSource;
  canonicalSourceArtifactId: string;
  expectedDocumentVersion: number;
  idempotencyKey: string;
  requestFingerprint: string;
}

type SourceRow = {
  id: string;
  organizationId: string;
  projectId: string;
  extension: string;
  mediaType: string | null;
  byteLength: bigint | number | null;
  pageCount: number | null;
  sha256: string | null;
  status: string;
  uploadState: string;
  scanState: string;
  bucket: string;
  objectKey: string;
  objectVersion: string | null;
  storageEtag: string | null;
  canonicalDocumentRevisionId: string | null;
};

type SummaryRow = {
  id: string;
  projectId: string;
  sourceIntakeId: string;
  state: SourceCanonicalizationSummary['state'];
  originalSourceFileSha256: string;
  parserId: string | null;
  parserVersion: string | null;
  createdByPersonId: string;
  documentRevisionId: string | null;
  documentId: string | null;
  documentNumber: string | null;
  documentTitle: string | null;
  revisionLabel: string | null;
  revisionState: ControlledDocumentRevisionSummary['state'] | null;
  revisionVersion: number | null;
  canonicalSourceArtifactId: string | null;
  canonicalContentSha256: string | null;
  artifactParserId: string | null;
  artifactParserVersion: string | null;
  formatVersion: string | null;
  encoding: string | null;
  unicodeNormalization: string | null;
  lineEndingRule: string | null;
  ocrDisposition: CanonicalSourceArtifactSummary['ocrDisposition'] | null;
  ocrProvenance: string | null;
  accountingKind: CanonicalSourceArtifactSummary['accountingKind'] | null;
  accountingUnitCount: bigint | number | null;
  sourceMapSpanCount: bigint | number | null;
  artifactCreatedByPersonId: string | null;
  artifactCreatedAt: Date | null;
  failureCode: string | null;
  createdAt: Date;
};

type IdempotencyRow = {
  requestFingerprint: string;
  status: 'IN_FLIGHT' | 'COMPLETED';
  resultRef: string | null;
};

type IdempotencyDelegate = {
  findFirst(args: object): Promise<IdempotencyRow | null>;
  create(args: object): Promise<unknown>;
};

type Transaction = AuditTransaction & {
  $executeRaw(query: Prisma.Sql): Promise<number>;
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
  idempotencyRecord: IdempotencyDelegate;
};

type Database = {
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
  $transaction<T>(callback: (transaction: Transaction) => Promise<T>): Promise<T>;
};

@Injectable()
export class PrismaSourceCanonicalizationStore implements SourceCanonicalizationStore {
  private readonly database: Database;

  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CanonicalDocumentPersistence)
    private readonly documents: CanonicalDocumentPersistence = new CanonicalDocumentPersistence(
      audit,
    ),
    @Inject(CanonicalSourceIntakePersistence)
    private readonly artifacts: CanonicalSourceIntakePersistence = new CanonicalSourceIntakePersistence(),
  ) {
    this.database = prisma as unknown as Database;
  }

  private async authorizeTx(
    transaction: Transaction,
    write: Pick<
      BeginCanonicalizationOperation,
      'organizationId' | 'projectId' | 'actorPersonId' | 'createdSessionId'
    >,
  ): Promise<void> {
    const authorized = await transaction.$queryRaw<{ authorized: boolean }[]>(Prisma.sql`
        SELECT EXISTS (
          SELECT 1
          FROM "auth_sessions" session
          JOIN "auth_identities" identity
            ON identity."organization_id" = session."organization_id"
           AND identity."auth_identity_id" = session."auth_identity_id"
           AND identity."person_id" = session."person_id"
           AND identity."active" = TRUE
          JOIN "people" person
            ON person."organization_id" = session."organization_id"
           AND person."person_id" = session."person_id"
           AND person."status" = 'ACTIVE'
          JOIN "projects" project
            ON project."organization_id" = session."organization_id"
           AND project."project_id" = ${write.projectId}::uuid
           AND project."status" = 'ACTIVE'
          WHERE session."organization_id" = ${write.organizationId}::uuid
            AND session."person_id" = ${write.actorPersonId}::uuid
            AND session."auth_session_id" = ${write.createdSessionId}::uuid
            AND session."revoked_at" IS NULL
            AND session."expires_at" > clock_timestamp()
            AND EXISTS (${projectMembershipExists(write.actorPersonId, [MUTATION_ROLE])})
        ) AS "authorized"
      `);
    if (authorized[0]?.authorized !== true) {
      throw new ForgeOpsError('NOT_FOUND', 'The canonicalization project was not found.');
    }
  }

  async release(write: ReleaseCanonicalization): Promise<SourceCanonicalizationSummary> {
    const scope = 'tailoring.source_canonicalization.release';
    return this.database.$transaction(async (transaction) => {
      await this.lockSource(transaction, write);
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${write.organizationId}:${scope}:${write.idempotencyKey}`}, 0))::text AS "lock"`,
      );
      await this.authorizeTx(transaction, write);
      const sources = await transaction.$queryRaw<SourceRow[]>(Prisma.sql`
        ${selectSource()} WHERE source."organization_id" = ${write.organizationId}::uuid
          AND source."project_id" = ${write.projectId}::uuid AND source."source_intake_id" = ${write.source.id}::uuid FOR UPDATE
      `);
      if (!sources[0] || !sameAcceptedSource(sources[0], write.source))
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The accepted source changed before document release.',
        );
      const attempts = await transaction.$queryRaw<{ id: string; revisionId: string }[]>(Prisma.sql`
        SELECT attempt."source_canonicalization_attempt_id" AS "id", artifact."document_revision_id" AS "revisionId"
        FROM "source_canonicalization_attempts" attempt
        JOIN "canonical_source_artifacts" artifact ON artifact."organization_id" = attempt."organization_id" AND artifact."canonical_source_artifact_id" = attempt."canonical_source_artifact_id"
        WHERE attempt."organization_id" = ${write.organizationId}::uuid AND attempt."project_id" = ${write.projectId}::uuid
          AND attempt."source_intake_id" = ${write.source.id}::uuid AND attempt."state" = 'SUCCEEDED'
          AND artifact."canonical_source_artifact_id" = ${write.canonicalSourceArtifactId}::uuid
          AND artifact."document_revision_id" = ${write.source.canonicalDocumentRevisionId}::uuid
          AND artifact."original_source_file_sha256" = ${write.source.sha256}
          AND artifact."provenance_state" = 'CONTROLLED_SOURCE_INTAKE'
        LIMIT 1
      `);
      const attempt = attempts[0];
      if (!attempt)
        throw new ForgeOpsError('NOT_FOUND', 'The controlled canonical artifact is unavailable.');
      const existing = await transaction.idempotencyRecord.findFirst({
        where: { organizationId: write.organizationId, scope, key: write.idempotencyKey },
      });
      if (
        existing &&
        (existing.requestFingerprint !== write.requestFingerprint ||
          existing.resultRef !== attempt.id)
      )
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'The release key belongs to another request.',
        );
      if (existing && existing.status !== 'COMPLETED')
        throw new ForgeOpsError('VERSION_CONFLICT', 'The document release is not complete.');
      if (!existing) {
        await this.documents.releaseTx(transaction, {
          ...write,
          documentRevisionId: attempt.revisionId,
          originalSha256: write.source.sha256,
        });
        await transaction.idempotencyRecord.create({
          data: {
            id: uuidv7(),
            organizationId: write.organizationId,
            scope,
            key: write.idempotencyKey,
            requestFingerprint: write.requestFingerprint,
            status: 'COMPLETED',
            resultRef: attempt.id,
            resultState: 'RELEASED',
            completedAt: new Date(),
          },
        });
      }
      const summary = await this.findSummaryTx(
        transaction,
        write.organizationId,
        write.projectId,
        attempt.id,
      );
      if (!summary || summary.artifact?.documentRevision.state !== 'RELEASED')
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The released document projection is unavailable.',
        );
      return summary;
    });
  }

  async beginOperation(
    write: BeginCanonicalizationOperation,
  ): Promise<
    | { kind: 'STARTED'; startedAt: Date }
    | { kind: 'REPLAYED'; summary: SourceCanonicalizationSummary }
  > {
    return this.database.$transaction(async (transaction) => {
      await this.lockSource(transaction, write);
      await transaction.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${write.organizationId}:${IDEMPOTENCY_SCOPE}:${write.idempotencyKey}`}, 0))::text AS "lock"`,
      );
      await this.authorizeTx(transaction, write);
      const sources = await transaction.$queryRaw<SourceRow[]>(Prisma.sql`
        ${selectSource()} WHERE source."organization_id" = ${write.organizationId}::uuid
          AND source."project_id" = ${write.projectId}::uuid AND source."source_intake_id" = ${write.source.id}::uuid FOR UPDATE
      `);
      if (!sources[0] || !sameAcceptedSource(sources[0], write.source))
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The accepted source changed before canonicalization.',
        );
      const replayKey = await transaction.idempotencyRecord.findFirst({
        where: {
          organizationId: write.organizationId,
          scope: IDEMPOTENCY_SCOPE,
          key: write.idempotencyKey,
        },
      });
      if (replayKey) {
        if (replayKey.requestFingerprint !== write.requestFingerprint)
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This key belongs to a different canonicalization request.',
          );
        const summary = replayKey.resultRef
          ? await this.findSummaryTx(
              transaction,
              write.organizationId,
              write.projectId,
              replayKey.resultRef,
            )
          : null;
        if (!summary || replayKey.status !== 'COMPLETED')
          throw new ForgeOpsError('VERSION_CONFLICT', 'The canonicalization replay is incomplete.');
        return { kind: 'REPLAYED', summary };
      }
      const existing = await transaction.$queryRaw<
        { id: string; projectId: string; fingerprint: string }[]
      >(Prisma.sql`
        SELECT "source_canonicalization_operation_id" AS "id", "project_id" AS "projectId", "request_fingerprint" AS "fingerprint"
        FROM "source_canonicalization_operations"
        WHERE "organization_id" = ${write.organizationId}::uuid AND "idempotency_key" = ${write.idempotencyKey}
      `);
      if (existing[0]) {
        if (
          existing[0].fingerprint !== write.requestFingerprint ||
          existing[0].projectId !== write.projectId
        )
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'The idempotency key belongs to a different canonicalization request.',
          );
        const summary = await this.operationSummary(
          transaction,
          write.organizationId,
          write.projectId,
          existing[0].id,
        );
        if (!summary)
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The canonicalization replay is unavailable.',
          );
        return { kind: 'REPLAYED', summary };
      }
      const success = await transaction.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT operation."source_canonicalization_operation_id" AS "id"
        FROM "source_canonicalization_operations" operation
        JOIN "source_canonicalization_attempts" attempt ON attempt."organization_id" = operation."organization_id" AND attempt."operation_id" = operation."source_canonicalization_operation_id"
        WHERE operation."organization_id" = ${write.organizationId}::uuid AND operation."project_id" = ${write.projectId}::uuid
          AND operation."source_intake_id" = ${write.source.id}::uuid AND operation."request_fingerprint" = ${write.requestFingerprint}
          AND operation."canonicalization_profile_digest" = ${write.profile.digest}
          AND operation."parser_id" IS NOT DISTINCT FROM ${write.parser?.id ?? null}
          AND operation."parser_version" IS NOT DISTINCT FROM ${write.parser?.version ?? null}
          AND operation."source_object_version" = ${write.source.objectVersion}
          AND operation."source_storage_etag" = ${write.source.storageEtag}
          AND operation."original_source_file_sha256" = ${write.source.sha256}
          AND attempt."state" = 'SUCCEEDED' LIMIT 1
      `);
      if (success[0]) {
        const summary = await this.operationSummary(
          transaction,
          write.organizationId,
          write.projectId,
          success[0].id,
        );
        if (summary) {
          await transaction.idempotencyRecord.create({
            data: {
              id: uuidv7(),
              organizationId: write.organizationId,
              scope: IDEMPOTENCY_SCOPE,
              key: write.idempotencyKey,
              requestFingerprint: write.requestFingerprint,
              status: 'COMPLETED',
              resultRef: summary.id,
              resultState: summary.state,
              completedAt: new Date(),
            },
          });
          return { kind: 'REPLAYED', summary };
        }
      }
      const active = await transaction.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT operation."source_canonicalization_operation_id" AS "id" FROM "source_canonicalization_operations" operation
        WHERE operation."organization_id" = ${write.organizationId}::uuid AND operation."source_intake_id" = ${write.source.id}::uuid
          AND operation."expires_at" > clock_timestamp() AND NOT EXISTS (SELECT 1 FROM "source_canonicalization_attempts" attempt WHERE attempt."organization_id" = operation."organization_id" AND attempt."operation_id" = operation."source_canonicalization_operation_id")
      `);
      if (active.length)
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'Canonicalization is already pending for this source.',
        );
      const clock = await transaction.$queryRaw<{ startedAt: Date }[]>(Prisma.sql`
        SELECT date_trunc('milliseconds', clock_timestamp()) AS "startedAt"
      `);
      const startedAt = clock[0]?.startedAt;
      if (!(startedAt instanceof Date) || !Number.isFinite(startedAt.getTime())) {
        throw new Error('The database operation clock is unavailable.');
      }
      await transaction.$executeRaw(Prisma.sql`
        INSERT INTO "source_canonicalization_operations" (
          "source_canonicalization_operation_id", "organization_id", "project_id", "source_intake_id",
          "created_by_person_id", "created_session_id", "idempotency_key", "request_fingerprint",
          "source_object_version", "source_storage_etag", "source_extension", "source_media_type", "source_byte_length",
          "original_source_file_sha256", "canonicalization_profile_id", "canonicalization_profile_version", "canonicalization_profile_digest",
          "parser_id", "parser_version", "started_at", "expires_at", "created_at"
        ) VALUES (
          ${write.operationId}::uuid, ${write.organizationId}::uuid, ${write.projectId}::uuid, ${write.source.id}::uuid,
          ${write.actorPersonId}::uuid, ${write.createdSessionId}::uuid, ${write.idempotencyKey}, ${write.requestFingerprint},
          ${write.source.objectVersion}, ${write.source.storageEtag}, ${write.source.extension}, ${write.source.mediaType}, ${write.source.byteLength},
          ${write.source.sha256}, ${write.profile.id}, ${write.profile.version}, ${write.profile.digest},
          ${write.parser?.id ?? null}, ${write.parser?.version ?? null}, ${startedAt}, ${new Date(startedAt.getTime() + 6 * 60_000)}, ${startedAt}
        )
      `);
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.createdSessionId,
        action: 'tailoring.source_canonicalization.pending',
        objectType: 'SourceCanonicalizationOperation',
        objectId: write.operationId,
        summary: 'Started controlled source canonicalization.',
        details: { projectId: write.projectId, sourceIntakeId: write.source.id },
      });
      return { kind: 'STARTED', startedAt };
    });
  }

  private async lockSource(
    transaction: Transaction,
    write: Pick<BeginCanonicalizationOperation, 'organizationId' | 'source'>,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${write.organizationId}:canonical-source:${write.source.id}`}, 0))::text AS "lock"`,
    );
  }

  private async operationSummary(
    transaction: Pick<Transaction, '$queryRaw'>,
    organizationId: string,
    projectId: string,
    operationId: string,
  ): Promise<SourceCanonicalizationSummary | null> {
    const rows = await transaction.$queryRaw<
      {
        id: string;
        projectId: string;
        sourceIntakeId: string;
        originalSourceFileSha256: string;
        createdByPersonId: string;
        createdAt: Date;
        expired: boolean;
        attemptId: string | null;
      }[]
    >(Prisma.sql`
      SELECT operation."source_canonicalization_operation_id" AS "id", operation."project_id" AS "projectId", operation."source_intake_id" AS "sourceIntakeId",
        operation."original_source_file_sha256" AS "originalSourceFileSha256", operation."created_by_person_id" AS "createdByPersonId", operation."created_at" AS "createdAt",
        operation."expires_at" <= clock_timestamp() AS "expired", attempt."source_canonicalization_attempt_id" AS "attemptId"
      FROM "source_canonicalization_operations" operation
      LEFT JOIN "source_canonicalization_attempts" attempt ON attempt."organization_id" = operation."organization_id" AND attempt."operation_id" = operation."source_canonicalization_operation_id"
      WHERE operation."organization_id" = ${organizationId}::uuid AND operation."project_id" = ${projectId}::uuid AND operation."source_canonicalization_operation_id" = ${operationId}::uuid
    `);
    const row = rows[0];
    if (!row) return null;
    if (row.attemptId)
      return this.findSummaryTx(transaction, organizationId, projectId, row.attemptId);
    return {
      id: row.id,
      projectId: row.projectId,
      sourceIntakeId: row.sourceIntakeId,
      originalSourceFileSha256: row.originalSourceFileSha256,
      createdByPersonId: row.createdByPersonId,
      createdAt: row.createdAt.toISOString(),
      state: row.expired ? 'RETRYABLE' : 'PENDING',
      failureCode: row.expired ? 'CANONICALIZATION_UNAVAILABLE' : null,
      parserId: null,
      parserVersion: null,
      artifact: null,
    };
  }

  async findAcceptedSource(input: {
    organizationId: string;
    projectId: string;
    sourceIntakeId: string;
    actorPersonId: string;
  }): Promise<AcceptedCanonicalizationSource | null> {
    const rows = await this.database.$queryRaw<SourceRow[]>(Prisma.sql`
      ${selectSource()}
      WHERE source."organization_id" = ${input.organizationId}::uuid
        AND source."project_id" = ${input.projectId}::uuid
        AND source."source_intake_id" = ${input.sourceIntakeId}::uuid
        AND source."status" = 'ACCEPTED'::source_intake_status
        AND source."upload_state" = 'COMPLETED'::source_intake_upload_state
        AND source."scan_state" = 'CLEAN'::source_intake_scan_state
        AND source."media_type" IS NOT NULL
        AND source."byte_length" IS NOT NULL
        AND source."sha256" IS NOT NULL
        AND source."storage_object_version" IS NOT NULL
        AND source."storage_etag" IS NOT NULL
        AND EXISTS (
          ${projectMembershipExists(input.actorPersonId, [MUTATION_ROLE])}
        )
      LIMIT 1
    `);
    return rows[0] ? toAcceptedSource(rows[0]) : null;
  }

  async listTerminal(input: {
    organizationId: string;
    projectId: string;
    actorPersonId: string;
    sourceIntakeIds?: readonly string[];
  }): Promise<SourceCanonicalizationCollection | null> {
    const access = await this.database.$queryRaw<{ authorized: boolean }[]>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM "projects" project
        WHERE project."organization_id" = ${input.organizationId}::uuid
          AND project."project_id" = ${input.projectId}::uuid
          AND project."status" = 'ACTIVE'
          AND EXISTS (${projectMembershipExists(input.actorPersonId, READ_ROLES)})
      ) AS "authorized"
    `);
    if (access[0]?.authorized !== true) return null;

    const rows = await this.database.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT latest."id" FROM (
        SELECT DISTINCT ON (operation."source_intake_id") operation."source_canonicalization_operation_id" AS "id", operation."created_at"
        FROM "source_canonicalization_operations" operation
        WHERE operation."organization_id" = ${input.organizationId}::uuid AND operation."project_id" = ${input.projectId}::uuid
          ${input.sourceIntakeIds === undefined ? Prisma.empty : Prisma.sql`AND operation."source_intake_id" IN (${Prisma.join(input.sourceIntakeIds.map((id) => Prisma.sql`${id}::uuid`))})`}
        ORDER BY operation."source_intake_id", operation."created_at" DESC, operation."source_canonicalization_operation_id" DESC
      ) latest ORDER BY latest."created_at" DESC, latest."id" DESC LIMIT ${SOURCE_CANONICALIZATION_PAGE_LIMIT + 1}
    `);
    const summaries = await Promise.all(
      rows
        .slice(0, SOURCE_CANONICALIZATION_PAGE_LIMIT)
        .map((row) =>
          this.operationSummary(this.database, input.organizationId, input.projectId, row.id),
        ),
    );
    return {
      items: summaries.filter((row): row is SourceCanonicalizationSummary => row !== null),
      complete: rows.length <= SOURCE_CANONICALIZATION_PAGE_LIMIT,
    };
  }

  async persistTerminal(
    write: PersistTerminalCanonicalization,
  ): Promise<{ kind: 'CREATED' | 'REPLAYED'; summary: SourceCanonicalizationSummary }> {
    assertTerminalWrite(write);
    return this.database.$transaction(async (transaction) => {
      await this.lockSource(transaction, write);
      await transaction.$queryRaw(Prisma.sql`
        SELECT pg_advisory_xact_lock(
          hashtextextended(
            ${`${write.organizationId}:${IDEMPOTENCY_SCOPE}:${write.idempotencyKey}`},
            0
          )
        )::text AS "lock"
      `);

      await this.authorizeTx(transaction, write);

      const existing = await transaction.idempotencyRecord.findFirst({
        where: {
          organizationId: write.organizationId,
          scope: IDEMPOTENCY_SCOPE,
          key: write.idempotencyKey,
        },
      });
      if (existing) {
        if (existing.requestFingerprint !== write.requestFingerprint) {
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was reused for a different canonicalization request.',
          );
        }
        const summary = existing.resultRef
          ? await this.findSummaryTx(
              transaction,
              write.organizationId,
              write.projectId,
              existing.resultRef,
            )
          : null;
        if (existing.status !== 'COMPLETED' || !summary) {
          throw new ForgeOpsError('VERSION_CONFLICT', 'The canonicalization replay is incomplete.');
        }
        return { kind: 'REPLAYED', summary };
      }

      const lease = await transaction.$queryRaw<{ valid: boolean }[]>(Prisma.sql`
        SELECT EXISTS (SELECT 1 FROM "source_canonicalization_operations" operation
          WHERE operation."organization_id" = ${write.organizationId}::uuid AND operation."project_id" = ${write.projectId}::uuid
          AND operation."source_canonicalization_operation_id" = ${write.operationId}::uuid
          AND operation."source_intake_id" = ${write.source.id}::uuid AND operation."idempotency_key" = ${write.idempotencyKey}
          AND operation."request_fingerprint" = ${write.requestFingerprint} AND operation."expires_at" > clock_timestamp()) AS "valid"
      `);
      if (lease[0]?.valid !== true)
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The canonicalization operation lease expired. Retry with a new key.',
        );

      const sourceRows = await transaction.$queryRaw<SourceRow[]>(Prisma.sql`
        ${selectSource()}
        WHERE source."organization_id" = ${write.organizationId}::uuid
          AND source."project_id" = ${write.projectId}::uuid
          AND source."source_intake_id" = ${write.source.id}::uuid
        FOR UPDATE
      `);
      const source = sourceRows[0];
      if (!source) {
        throw new ForgeOpsError('NOT_FOUND', 'The source intake was not found.');
      }
      if (!sameAcceptedSource(source, write.source)) {
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The accepted source changed during canonicalization.',
        );
      }

      let revision: RevisionRow | null = null;
      let bindingCreated = false;
      let artifactId: string | null = null;
      if (write.outcome.state === 'SUCCEEDED') {
        const succeededWrite = { ...write, outcome: write.outcome };
        revision = await this.documents.resolveRevision(transaction, succeededWrite, source);
        bindingCreated = await this.bindSourceRevision(transaction, write, source, revision.id);
        artifactId = await this.artifacts.persistArtifact(transaction, succeededWrite, revision.id);
      }
      await transaction.$executeRaw(Prisma.sql`
        WITH timing AS (SELECT date_trunc('milliseconds', clock_timestamp()) AS "completedAt")
        INSERT INTO "source_canonicalization_attempts" (
          "source_canonicalization_attempt_id", "operation_id", "organization_id", "project_id",
          "source_intake_id", "document_revision_id", "state", "idempotency_key",
          "request_fingerprint", "source_object_version",
          "source_storage_etag", "source_extension", "source_media_type",
          "source_byte_length", "original_source_file_sha256", "canonicalization_profile_id",
          "canonicalization_profile_version", "canonicalization_profile_digest",
          "parser_id", "parser_version",
          "canonical_source_artifact_id", "failure_code", "created_by_person_id",
          "created_session_id", "started_at", "completed_at", "created_at"
        ) SELECT
          ${write.attemptId}::uuid, ${write.operationId}::uuid, ${write.organizationId}::uuid, ${write.projectId}::uuid,
          ${write.source.id}::uuid, ${revision?.id ?? null}::uuid,
          ${write.outcome.state}::source_canonicalization_state, ${write.idempotencyKey},
          ${write.requestFingerprint}, ${write.source.objectVersion},
          ${write.source.storageEtag}, ${write.source.extension}, ${write.source.mediaType},
          ${write.source.byteLength}, ${write.source.sha256}, ${write.profile.id},
          ${write.profile.version}, ${write.profile.digest}, ${write.parser?.id ?? null},
          ${write.parser?.version ?? null}, ${artifactId}::uuid,
          ${write.outcome.state !== 'SUCCEEDED' ? write.outcome.failureCode : null}::source_canonicalization_failure_code,
          ${write.actorPersonId}::uuid, ${write.createdSessionId}::uuid,
          ${write.startedAt}, timing."completedAt", timing."completedAt"
        FROM timing
      `);
      await transaction.idempotencyRecord.create({
        data: {
          id: uuidv7(),
          organizationId: write.organizationId,
          scope: IDEMPOTENCY_SCOPE,
          key: write.idempotencyKey,
          requestFingerprint: write.requestFingerprint,
          status: 'COMPLETED',
          resultRef: write.attemptId,
          resultState: write.outcome.state,
          completedAt: new Date(),
        },
      });
      if (bindingCreated && revision && artifactId) {
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.createdSessionId,
          action: 'tailoring.source_intake.canonical_document_bound',
          objectType: 'SourceIntake',
          objectId: write.source.id,
          summary: `Bound source intake ${write.source.id} to canonical document revision ${revision.id}.`,
          details: {
            documentRevisionId: revision.id,
            canonicalSourceArtifactId: artifactId,
          },
        });
      }
      if (artifactId && revision && write.outcome.state === 'SUCCEEDED') {
        await this.audit.record(transaction, {
          organizationId: write.organizationId,
          actorPersonId: write.actorPersonId,
          actorSessionId: write.createdSessionId,
          action: 'tailoring.canonical_source_artifacts.created_from_source_intake',
          objectType: 'CanonicalSourceArtifact',
          objectId: artifactId,
          summary: `Created canonical source artifact ${artifactId} from source intake ${write.source.id}.`,
          details: {
            projectId: write.projectId,
            sourceIntakeId: write.source.id,
            documentRevisionId: revision.id,
            originalSourceFileSha256: write.source.sha256,
            canonicalContentSha256: write.outcome.canonical.canonicalContentSha256,
            canonicalizationProfileDigest: write.profile.digest,
          },
        });
      }
      await this.audit.record(transaction, {
        organizationId: write.organizationId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.createdSessionId,
        action: `tailoring.source_canonicalization.${write.outcome.state.toLowerCase()}`,
        objectType: 'SourceCanonicalizationAttempt',
        objectId: write.attemptId,
        summary: `Recorded terminal source canonicalization ${write.outcome.state.toLowerCase()}.`,
        details: {
          projectId: write.projectId,
          sourceIntakeId: write.source.id,
          documentRevisionId: revision?.id ?? null,
          canonicalSourceArtifactId: artifactId,
          state: write.outcome.state,
          failureCode: write.outcome.state !== 'SUCCEEDED' ? write.outcome.failureCode : null,
        },
      });

      const summary = await this.findSummaryTx(
        transaction,
        write.organizationId,
        write.projectId,
        write.attemptId,
      );
      if (!summary) throw new Error('The terminal canonicalization could not be reloaded.');
      return { kind: 'CREATED', summary };
    });
  }

  private async bindSourceRevision(
    transaction: Transaction,
    write: PersistTerminalCanonicalization,
    source: SourceRow,
    documentRevisionId: string,
  ): Promise<boolean> {
    if (source.canonicalDocumentRevisionId === documentRevisionId) return false;
    const count = await transaction.$executeRaw(Prisma.sql`
      UPDATE "source_intakes"
      SET "canonical_document_revision_id" = ${documentRevisionId}::uuid, "updated_at" = NOW()
      WHERE "organization_id" = ${write.organizationId}::uuid
        AND "project_id" = ${write.projectId}::uuid
        AND "source_intake_id" = ${write.source.id}::uuid
        AND "canonical_document_revision_id" IS NULL
    `);
    if (count !== 1) {
      throw new ForgeOpsError('VERSION_CONFLICT', 'The source revision binding changed.');
    }
    return true;
  }

  private async findSummaryTx(
    transaction: Pick<Transaction, '$queryRaw'>,
    organizationId: string,
    projectId: string,
    attemptId: string,
  ): Promise<SourceCanonicalizationSummary | null> {
    const rows = await transaction.$queryRaw<SummaryRow[]>(Prisma.sql`
      ${selectSummary()}
      WHERE attempt."organization_id" = ${organizationId}::uuid
        AND attempt."project_id" = ${projectId}::uuid
        AND attempt."source_canonicalization_attempt_id" = ${attemptId}::uuid
        AND attempt."state" IN ('SUCCEEDED', 'QUARANTINED', 'RETRYABLE', 'FAILED')
      LIMIT 1
    `);
    return rows[0] ? toSummary(rows[0]) : null;
  }
}

function projectMembershipExists(personId: string, roles: readonly string[]): Prisma.Sql {
  return Prisma.sql`
    SELECT 1
    FROM "project_memberships" membership
    JOIN "people" person
      ON person."organization_id" = membership."organization_id"
     AND person."person_id" = membership."person_id"
     AND person."status" = 'ACTIVE'
    JOIN "role_assignments" assignment
      ON assignment."organization_id" = membership."organization_id"
     AND assignment."person_id" = membership."person_id"
     AND assignment."role_id" = membership."role_id"
    JOIN "roles" role
      ON role."organization_id" = membership."organization_id"
     AND role."role_id" = membership."role_id"
     AND role."active" = TRUE
    WHERE membership."organization_id" = project."organization_id"
      AND membership."project_id" = project."project_id"
      AND membership."person_id" = ${personId}::uuid
      AND role."key" IN (${Prisma.join(roles)})
  `;
}

function selectSource(): Prisma.Sql {
  return Prisma.sql`
    SELECT source."source_intake_id" AS "id", source."organization_id" AS "organizationId",
      source."project_id" AS "projectId", source."extension", source."media_type" AS "mediaType",
      source."byte_length" AS "byteLength", source."page_count" AS "pageCount",
      source."sha256", source."status", source."upload_state" AS "uploadState",
      source."scan_state" AS "scanState", source."storage_bucket" AS "bucket",
      source."storage_object_key" AS "objectKey",
      source."storage_object_version" AS "objectVersion", source."storage_etag" AS "storageEtag",
      source."canonical_document_revision_id" AS "canonicalDocumentRevisionId"
    FROM "source_intakes" source
    JOIN "projects" project
      ON project."organization_id" = source."organization_id"
     AND project."project_id" = source."project_id"
     AND project."status" = 'ACTIVE'
  `;
}

function selectSummary(): Prisma.Sql {
  return Prisma.sql`
    SELECT ${selectSummaryFields()}
    FROM "source_canonicalization_attempts" attempt
    ${summaryJoins()}
  `;
}

function selectSummaryFields(): Prisma.Sql {
  return Prisma.sql`
    attempt."source_canonicalization_attempt_id" AS "id",
    attempt."project_id" AS "projectId", attempt."source_intake_id" AS "sourceIntakeId",
    attempt."state", attempt."original_source_file_sha256" AS "originalSourceFileSha256",
    attempt."parser_id" AS "parserId", attempt."parser_version" AS "parserVersion",
    attempt."created_by_person_id" AS "createdByPersonId",
    attempt."document_revision_id" AS "documentRevisionId",
    revision."document_id" AS "documentId", document."document_number" AS "documentNumber",
    document."title" AS "documentTitle", revision."revision_label" AS "revisionLabel",
    revision."state" AS "revisionState", revision."version" AS "revisionVersion",
    attempt."canonical_source_artifact_id" AS "canonicalSourceArtifactId",
    artifact."content_sha256" AS "canonicalContentSha256",
    artifact."extractor_id" AS "artifactParserId",
    artifact."extractor_version" AS "artifactParserVersion",
    artifact."format_version" AS "formatVersion", artifact."encoding",
    artifact."unicode_normalization" AS "unicodeNormalization",
    artifact."line_ending_rule" AS "lineEndingRule",
    artifact."ocr_disposition" AS "ocrDisposition",
    artifact."ocr_provenance" AS "ocrProvenance",
    artifact."accounting_kind" AS "accountingKind",
    artifact."accounting_unit_count" AS "accountingUnitCount",
    artifact."source_map_span_count" AS "sourceMapSpanCount",
    artifact."created_by_person_id" AS "artifactCreatedByPersonId",
    artifact."created_at" AS "artifactCreatedAt",
    attempt."failure_code" AS "failureCode", attempt."created_at" AS "createdAt"
  `;
}

function summaryJoins(): Prisma.Sql {
  return Prisma.sql`
    LEFT JOIN "canonical_source_artifacts" artifact
      ON artifact."organization_id" = attempt."organization_id"
     AND artifact."canonical_source_artifact_id" = attempt."canonical_source_artifact_id"
    LEFT JOIN "document_revisions" revision
      ON revision."organization_id" = artifact."organization_id"
     AND revision."document_revision_id" = artifact."document_revision_id"
    LEFT JOIN "documents" document
      ON document."organization_id" = revision."organization_id"
     AND document."document_id" = revision."document_id"
  `;
}

function toAcceptedSource(row: SourceRow): AcceptedCanonicalizationSource | null {
  const byteLength = row.byteLength === null ? Number.NaN : Number(row.byteLength);
  if (
    row.status !== 'ACCEPTED' ||
    row.uploadState !== 'COMPLETED' ||
    row.scanState !== 'CLEAN' ||
    !isSourceExtension(row.extension) ||
    !isSourceMediaType(row.mediaType) ||
    !Number.isSafeInteger(byteLength) ||
    byteLength <= 0 ||
    !row.sha256 ||
    !/^[a-f0-9]{64}$/u.test(row.sha256) ||
    !row.objectVersion ||
    !row.storageEtag
  ) {
    return null;
  }
  return {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    extension: row.extension,
    mediaType: row.mediaType,
    byteLength,
    pageCount: row.pageCount,
    sha256: row.sha256,
    bucket: row.bucket,
    objectKey: row.objectKey,
    objectVersion: row.objectVersion,
    storageEtag: row.storageEtag,
    canonicalDocumentRevisionId: row.canonicalDocumentRevisionId,
  };
}

function sameAcceptedSource(row: SourceRow, expected: AcceptedCanonicalizationSource): boolean {
  const actual = toAcceptedSource(row);
  return (
    actual !== null &&
    actual.id === expected.id &&
    actual.organizationId === expected.organizationId &&
    actual.projectId === expected.projectId &&
    actual.extension === expected.extension &&
    actual.mediaType === expected.mediaType &&
    actual.byteLength === expected.byteLength &&
    actual.pageCount === expected.pageCount &&
    actual.sha256 === expected.sha256 &&
    actual.bucket === expected.bucket &&
    actual.objectKey === expected.objectKey &&
    actual.objectVersion === expected.objectVersion &&
    actual.storageEtag === expected.storageEtag &&
    actual.canonicalDocumentRevisionId === expected.canonicalDocumentRevisionId
  );
}

function toSummary(row: SummaryRow): SourceCanonicalizationSummary {
  const documentRevision =
    row.documentRevisionId &&
    row.documentId &&
    row.documentNumber &&
    row.documentTitle &&
    row.revisionLabel &&
    row.revisionState &&
    row.revisionVersion !== null
      ? {
          id: row.documentRevisionId,
          documentId: row.documentId,
          documentNumber: row.documentNumber,
          title: row.documentTitle,
          revisionLabel: row.revisionLabel,
          state: row.revisionState,
          version: row.revisionVersion,
        }
      : null;
  const artifact =
    row.canonicalSourceArtifactId &&
    documentRevision &&
    row.canonicalContentSha256 &&
    row.artifactParserId &&
    row.artifactParserVersion &&
    row.formatVersion &&
    row.encoding &&
    row.unicodeNormalization &&
    row.lineEndingRule &&
    row.ocrDisposition &&
    row.accountingKind &&
    row.accountingUnitCount !== null &&
    row.sourceMapSpanCount !== null &&
    row.artifactCreatedByPersonId &&
    row.artifactCreatedAt
      ? {
          id: row.canonicalSourceArtifactId,
          projectId: row.projectId,
          sourceIntakeId: row.sourceIntakeId,
          documentRevision,
          originalSourceFileSha256: row.originalSourceFileSha256,
          canonicalContentSha256: row.canonicalContentSha256,
          parserId: row.artifactParserId,
          parserVersion: row.artifactParserVersion,
          formatVersion: row.formatVersion as CanonicalSourceArtifactSummary['formatVersion'],
          encoding: row.encoding as CanonicalSourceArtifactSummary['encoding'],
          unicodeNormalization:
            row.unicodeNormalization as CanonicalSourceArtifactSummary['unicodeNormalization'],
          lineEndingRule: row.lineEndingRule as CanonicalSourceArtifactSummary['lineEndingRule'],
          ocrDisposition: row.ocrDisposition,
          ocrProvenance: row.ocrProvenance,
          accountingKind: row.accountingKind,
          accountingUnitCount: Number(row.accountingUnitCount),
          sourceMapSpanCount: Number(row.sourceMapSpanCount),
          createdByPersonId: row.artifactCreatedByPersonId,
          createdAt: row.artifactCreatedAt.toISOString(),
        }
      : null;
  return {
    id: row.id,
    projectId: row.projectId,
    sourceIntakeId: row.sourceIntakeId,
    state: row.state,
    originalSourceFileSha256: row.originalSourceFileSha256,
    parserId: row.parserId,
    parserVersion: row.parserVersion,
    failureCode: sanitizeStoredFailureCode(row.failureCode),
    artifact,
    createdByPersonId: row.createdByPersonId,
    createdAt: row.createdAt.toISOString(),
  };
}

function sanitizeStoredFailureCode(value: string | null): CanonicalizationQuarantineCode | null {
  if (value === null) return null;
  return QUARANTINE_CODES.has(value as CanonicalizationQuarantineCode)
    ? (value as CanonicalizationQuarantineCode)
    : 'CANONICALIZATION_UNAVAILABLE';
}

const QUARANTINE_CODES = new Set<CanonicalizationQuarantineCode>([
  'SOURCE_DIGEST_MISMATCH',
  'SOURCE_SIZE_MISMATCH',
  'UNSUPPORTED_MEDIA',
  'INVALID_UTF8',
  'CORRUPT_SOURCE',
  'ENCRYPTED_SOURCE',
  'AMBIGUOUS_SOURCE',
  'LIMIT_EXCEEDED',
  'OCR_REQUIRED',
  'OCR_UNAVAILABLE',
  'OCR_UNCERTAIN',
  'INCOMPLETE_ACCOUNTING',
  'EMPTY_SOURCE',
  'SOURCE_OBJECT_MISMATCH',
  'SOURCE_OBJECT_UNAVAILABLE',
  'CANONICALIZATION_UNAVAILABLE',
  'ENGINE_FAILURE',
]);

function assertTerminalWrite(write: PersistTerminalCanonicalization): void {
  if (
    !/^[a-f0-9]{64}$/u.test(write.profile.digest) ||
    write.profile.id.trim().length === 0 ||
    write.profile.version.trim().length === 0 ||
    !Number.isFinite(write.startedAt.getTime()) ||
    !Number.isFinite(write.completedAt.getTime()) ||
    ((write.parser?.id ?? null) === null) !== ((write.parser?.version ?? null) === null)
  ) {
    throw new Error('The terminal canonicalization envelope is invalid.');
  }
  if (
    write.outcome.state === 'SUCCEEDED' &&
    (write.parser === null ||
      write.parser.id !== write.outcome.canonical.parserId ||
      write.parser.version !== write.outcome.canonical.parserVersion)
  ) {
    throw new Error('The terminal canonicalization parser identity is inconsistent.');
  }
}

function isSourceExtension(value: string): value is SourceExtension {
  return ['pdf', 'docx', 'txt', 'md', 'csv', 'json'].includes(value);
}

function isSourceMediaType(value: string | null): value is SourceMediaType {
  return (
    value !== null &&
    [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
      'text/markdown',
      'text/csv',
      'application/json',
    ].includes(value)
  );
}
