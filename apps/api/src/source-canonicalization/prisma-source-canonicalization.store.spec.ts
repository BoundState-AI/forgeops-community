// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../infrastructure/database/prisma.service', async () => {
  const { join, sqltag } = await import('@prisma/client/runtime/client');
  return {
    Prisma: { join, sql: sqltag },
    PrismaService: Symbol('PrismaService'),
  };
});

import {
  type AcceptedCanonicalizationSource,
  PrismaSourceCanonicalizationStore,
  type PersistTerminalCanonicalization,
} from './prisma-source-canonicalization.store';
import type { CanonicalizedSource } from './source-canonicalization.contract';

const organizationId = '018f4d9a-7b2c-7e31-8f43-100000000001';
const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const personId = '018f4d9a-7b2c-7e31-8f43-100000000003';
const sessionId = '018f4d9a-7b2c-7e31-8f43-100000000004';
const sourceIntakeId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const documentRevisionId = '018f4d9a-7b2c-7e31-8f43-100000000006';
const attemptId = '018f4d9a-7b2c-7e31-8f43-100000000007';
const artifactId = '018f4d9a-7b2c-7e31-8f43-100000000008';
const sourceSha256 = 'a'.repeat(64);
const profileDigest = '6f46b900c599a5cb670973cd3a777c0e5d64dd2d6a2986da1570cef9d0c3f339';

type RawSql = { strings: readonly string[]; values: readonly unknown[] };

function sqlText(query: unknown): string {
  return (query as RawSql).strings.join(' ');
}

function source(): AcceptedCanonicalizationSource {
  return {
    id: sourceIntakeId,
    organizationId,
    projectId,
    extension: 'csv',
    mediaType: 'text/csv',
    byteLength: 8,
    pageCount: null,
    sha256: sourceSha256,
    bucket: 'synthetic-source-bucket',
    objectKey: `organizations/${organizationId}/projects/${projectId}/source-intakes/${sourceIntakeId}/original`,
    objectVersion: 'synthetic-version-1',
    storageEtag: 'synthetic-etag-1',
    canonicalDocumentRevisionId: null,
  };
}

function sourceRow() {
  return {
    ...source(),
    status: 'ACCEPTED',
    uploadState: 'COMPLETED',
    scanState: 'CLEAN',
  };
}

function canonical(): CanonicalizedSource {
  const canonicalBytes = new TextEncoder().encode('a\t\nb');
  return {
    originalSourceFileSha256: sourceSha256,
    canonicalContentSha256: 'b'.repeat(64),
    canonicalText: 'a\t\nb',
    canonicalBytes,
    parserId: 'forgeops.tail02.csv',
    parserVersion: '1.0.0',
    ocrDisposition: 'NOT_APPLICABLE',
    ocrProvenance: null,
    accountingKind: 'ROW',
    accounting: [
      { ordinal: 0, label: 'row:1', state: 'TEXT', partCount: 2 },
      { ordinal: 1, label: 'row:2', state: 'TEXT', partCount: 1 },
    ],
    sourceMap: [
      {
        ordinal: 0,
        unitOrdinal: 0,
        canonicalByteStart: 0,
        canonicalByteEnd: 1,
        locator: { kind: 'CSV', row: 1, column: 1 },
      },
      {
        ordinal: 1,
        unitOrdinal: 1,
        canonicalByteStart: 3,
        canonicalByteEnd: 4,
        locator: { kind: 'CSV', row: 2, column: 1 },
      },
    ],
  };
}

function successWrite(): PersistTerminalCanonicalization {
  return {
    operationId: '018f4d9a-7b2c-7e31-8f43-100000000099',
    attemptId,
    organizationId,
    projectId,
    actorPersonId: personId,
    createdSessionId: sessionId,
    idempotencyKey: 'canonicalization-key-0001',
    requestFingerprint: 'c'.repeat(64),
    profile: {
      id: 'forgeops.tail02.canonicalization',
      version: '1.0.0',
      digest: profileDigest,
    },
    parser: { id: 'forgeops.tail02.csv', version: '1.0.0' },
    startedAt: new Date('2026-09-04T12:00:00.000Z'),
    completedAt: new Date('2026-09-04T12:00:01.000Z'),
    source: source(),
    document: { kind: 'BIND', documentRevisionId },
    outcome: {
      state: 'SUCCEEDED',
      canonicalSourceArtifactId: artifactId,
      canonical: canonical(),
    },
  };
}

function revisionRow() {
  return {
    id: documentRevisionId,
    documentId: '018f4d9a-7b2c-7e31-8f43-100000000009',
    documentNumber: 'SYN-001',
    title: 'Synthetic source',
    revisionLabel: 'A',
    state: 'DRAFT',
    contentHashAlgorithm: 'SHA-256',
    contentHashDigest: sourceSha256,
  };
}

function persistedSummaryRow(
  state: 'SUCCEEDED' | 'QUARANTINED',
  id = attemptId,
  createdAt = new Date('2026-09-04T12:00:00.000Z'),
) {
  const succeeded = state === 'SUCCEEDED';
  return {
    id,
    projectId,
    sourceIntakeId,
    state,
    originalSourceFileSha256: sourceSha256,
    parserId: succeeded ? canonical().parserId : null,
    parserVersion: succeeded ? canonical().parserVersion : null,
    createdByPersonId: personId,
    documentRevisionId: succeeded ? documentRevisionId : null,
    documentId: succeeded ? revisionRow().documentId : null,
    documentNumber: succeeded ? revisionRow().documentNumber : null,
    documentTitle: succeeded ? revisionRow().title : null,
    revisionLabel: succeeded ? revisionRow().revisionLabel : null,
    revisionState: succeeded ? revisionRow().state : null,
    revisionVersion: succeeded ? 1 : null,
    canonicalSourceArtifactId: succeeded ? artifactId : null,
    canonicalContentSha256: succeeded ? canonical().canonicalContentSha256 : null,
    artifactParserId: succeeded ? canonical().parserId : null,
    artifactParserVersion: succeeded ? canonical().parserVersion : null,
    formatVersion: succeeded ? 'forge-canonical-text/v1' : null,
    encoding: succeeded ? 'UTF-8' : null,
    unicodeNormalization: succeeded ? 'NFC' : null,
    lineEndingRule: succeeded ? 'LF' : null,
    ocrDisposition: succeeded ? 'NOT_APPLICABLE' : null,
    ocrProvenance: null,
    accountingKind: succeeded ? 'ROW' : null,
    accountingUnitCount: succeeded ? 2 : null,
    sourceMapSpanCount: succeeded ? 2 : null,
    artifactCreatedByPersonId: succeeded ? personId : null,
    artifactCreatedAt: succeeded ? createdAt : null,
    failureCode: succeeded ? null : 'CORRUPT_SOURCE',
    createdAt,
  };
}

function expectedSummary(
  state: 'SUCCEEDED' | 'QUARANTINED',
  id = attemptId,
  createdAt = '2026-09-04T12:00:00.000Z',
) {
  const succeeded = state === 'SUCCEEDED';
  return {
    id,
    projectId,
    sourceIntakeId,
    state,
    originalSourceFileSha256: sourceSha256,
    parserId: succeeded ? canonical().parserId : null,
    parserVersion: succeeded ? canonical().parserVersion : null,
    failureCode: succeeded ? null : 'CORRUPT_SOURCE',
    artifact: succeeded
      ? {
          id: artifactId,
          projectId,
          sourceIntakeId,
          documentRevision: {
            id: documentRevisionId,
            documentId: revisionRow().documentId,
            documentNumber: revisionRow().documentNumber,
            title: revisionRow().title,
            revisionLabel: revisionRow().revisionLabel,
            state: revisionRow().state,
            version: 1,
          },
          originalSourceFileSha256: sourceSha256,
          canonicalContentSha256: canonical().canonicalContentSha256,
          parserId: canonical().parserId,
          parserVersion: canonical().parserVersion,
          formatVersion: 'forge-canonical-text/v1',
          encoding: 'UTF-8',
          unicodeNormalization: 'NFC',
          lineEndingRule: 'LF',
          ocrDisposition: 'NOT_APPLICABLE',
          ocrProvenance: null,
          accountingKind: 'ROW',
          accountingUnitCount: 2,
          sourceMapSpanCount: 2,
          createdByPersonId: personId,
          createdAt,
        }
      : null,
    createdByPersonId: personId,
    createdAt,
  };
}

describe('PrismaSourceCanonicalizationStore', () => {
  it.each(['start', 'active', 'changed', 'unauthorized', 'key-reused', 'pending-replay', 'audit'])(
    'handles %s at the durable pending boundary before parser work',
    async (mode) => {
      const write = successWrite();
      const transaction = {
        $queryRaw: vi.fn(async (query: RawSql) => {
          const sql = sqlText(query);
          if (sql.includes('date_trunc')) return [{ startedAt: write.startedAt }];
          if (sql.includes('pg_advisory_xact_lock')) return [];
          if (sql.includes('FROM "auth_sessions"'))
            return [{ authorized: mode !== 'unauthorized' }];
          if (sql.includes('FROM "source_intakes"'))
            return [
              {
                ...sourceRow(),
                ...(mode === 'changed' ? { objectVersion: 'changed-version' } : {}),
              },
            ];
          if (sql.includes('AS "fingerprint"'))
            return ['key-reused', 'pending-replay'].includes(mode)
              ? [
                  {
                    id: write.operationId,
                    projectId,
                    fingerprint: mode === 'key-reused' ? 'different' : write.requestFingerprint,
                  },
                ]
              : [];
          if (sql.includes('AS "expired"'))
            return [
              {
                id: write.operationId,
                projectId,
                sourceIntakeId,
                originalSourceFileSha256: sourceSha256,
                createdByPersonId: personId,
                createdAt: write.startedAt,
                expired: false,
                attemptId: null,
              },
            ];
          if (sql.includes('NOT EXISTS')) return mode === 'active' ? [{ id: attemptId }] : [];
          if (sql.includes('AND attempt."state" = \'SUCCEEDED\'')) return [];
          throw new Error(sql);
        }),
        $executeRaw: vi.fn().mockResolvedValue(1),
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
        activityEvent: { create: vi.fn() },
      };
      const audit = {
        record:
          mode === 'audit'
            ? vi.fn().mockRejectedValue(new Error('audit unavailable'))
            : vi.fn().mockResolvedValue(undefined),
      };
      const store = new PrismaSourceCanonicalizationStore(
        {
          $transaction: async (fn: (tx: typeof transaction) => unknown) => fn(transaction),
        } as unknown as PrismaService,
        audit as unknown as AuditService,
      );
      if (mode === 'start') {
        await expect(store.beginOperation(write)).resolves.toEqual({
          kind: 'STARTED',
          startedAt: write.startedAt,
        });
        const values = (transaction.$executeRaw.mock.calls[0]?.[0] as RawSql).values;
        expect(values).toContainEqual(write.startedAt);
        expect(values).toContainEqual(new Date(write.startedAt.getTime() + 360_000));
        expect(
          transaction.$queryRaw.mock.calls.some((call) =>
            sqlText(call[0]).includes('role."active" = TRUE'),
          ),
        ).toBe(true);
        expect(audit.record).toHaveBeenCalledWith(
          transaction,
          expect.objectContaining({
            action: 'tailoring.source_canonicalization.pending',
            objectId: write.operationId,
          }),
        );
      } else if (mode === 'pending-replay') {
        await expect(store.beginOperation(write)).resolves.toMatchObject({
          kind: 'REPLAYED',
          summary: { state: 'PENDING', artifact: null },
        });
        expect(transaction.$executeRaw).not.toHaveBeenCalled();
      } else {
        await expect(store.beginOperation(write)).rejects.toBeDefined();
        if (mode !== 'audit') expect(transaction.$executeRaw).not.toHaveBeenCalled();
      }
    },
  );

  it('reads only an accepted, clean, completed source through project membership', async () => {
    const query = vi.fn().mockResolvedValue([sourceRow()]);
    const store = new PrismaSourceCanonicalizationStore(
      { $queryRaw: query } as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );

    await expect(
      store.findAcceptedSource({
        organizationId,
        projectId,
        sourceIntakeId,
        actorPersonId: personId,
      }),
    ).resolves.toEqual(source());
    const raw = query.mock.calls[0]?.[0] as RawSql;
    expect(sqlText(raw)).toContain('source."status" = \'ACCEPTED\'');
    expect(sqlText(raw)).toContain('source."scan_state" = \'CLEAN\'');
    expect(sqlText(raw)).toContain('role."key" IN');
    expect(raw.values).toContain(personId);
  });

  it('reloads pending operations and derives retryability after a crashed worker lease expires', async () => {
    const pending = {
      id: attemptId,
      projectId,
      sourceIntakeId,
      originalSourceFileSha256: sourceSha256,
      createdByPersonId: personId,
      createdAt: new Date('2026-09-04T12:00:00Z'),
      expired: false,
      attemptId: null,
    };
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ authorized: true }])
      .mockResolvedValueOnce([{ id: attemptId }])
      .mockResolvedValueOnce([pending]);
    const store = new PrismaSourceCanonicalizationStore(
      { $queryRaw: query } as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );
    await expect(
      store.listTerminal({ organizationId, projectId, actorPersonId: personId }),
    ).resolves.toMatchObject({
      items: [{ state: 'PENDING', failureCode: null, artifact: null }],
      complete: true,
    });
    query
      .mockResolvedValueOnce([{ authorized: true }])
      .mockResolvedValueOnce([{ id: attemptId }])
      .mockResolvedValueOnce([{ ...pending, expired: true }]);
    await expect(
      store.listTerminal({ organizationId, projectId, actorPersonId: personId }),
    ).resolves.toMatchObject({
      items: [{ state: 'RETRYABLE', failureCode: 'CANONICALIZATION_UNAVAILABLE', artifact: null }],
    });
  });

  it('locks the org-global key and atomically writes success, children, idempotency, and audit', async () => {
    const execute = vi
      .fn()
      .mockImplementation(async (query: RawSql) =>
        sqlText(query).includes('UPDATE "source_intakes"') ? 1 : 1,
      );
    const idempotencyRecord = {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue(undefined),
    };
    const transaction = {
      $queryRaw: vi.fn().mockImplementation(async (query: RawSql) => {
        const sql = sqlText(query);
        if (sql.includes('pg_advisory_xact_lock')) return [{ lock: '1' }];
        if (sql.includes('FROM "auth_sessions"')) return [{ authorized: true }];
        if (sql.includes('AS "valid"')) return [{ valid: true }];
        if (sql.includes('FROM "source_intakes"') && sql.includes('FOR UPDATE')) {
          return [sourceRow()];
        }
        if (sql.includes('FROM "document_revisions"')) return [revisionRow()];
        if (sql.includes('FROM "canonical_source_artifacts"')) return [];
        if (sql.includes('FROM "source_canonicalization_attempts"')) {
          return [persistedSummaryRow('SUCCEEDED')];
        }
        throw new Error(`Unexpected SQL: ${sql}`);
      }),
      $executeRaw: execute,
      idempotencyRecord,
      activityEvent: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const store = new PrismaSourceCanonicalizationStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.persistTerminal(successWrite())).resolves.toMatchObject({
      kind: 'CREATED',
      summary: expectedSummary('SUCCEEDED'),
    });

    const queries = transaction.$queryRaw.mock.calls.map((call) => call[0] as RawSql);
    const lock = queries.find((query) =>
      query.values.includes(
        `${organizationId}:tailoring.source_canonicalization.create:canonicalization-key-0001`,
      ),
    );
    expect(lock?.values).toContain(
      `${organizationId}:tailoring.source_canonicalization.create:canonicalization-key-0001`,
    );
    const statements = execute.mock.calls.map((call) => call[0] as RawSql);
    expect(statements.map(sqlText)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('UPDATE "source_intakes"'),
        expect.stringContaining('INSERT INTO "canonical_source_artifacts"'),
        expect.stringContaining('INSERT INTO "canonical_source_accounting_units"'),
        expect.stringContaining('INSERT INTO "canonical_source_map_spans"'),
        expect.stringContaining('INSERT INTO "source_canonicalization_attempts"'),
      ]),
    );
    const artifact = statements.find((query) =>
      sqlText(query).includes('INSERT INTO "canonical_source_artifacts"'),
    );
    expect(sqlText(artifact)).toContain('"canonicalization_profile_digest"');
    expect(sqlText(artifact)).toContain('"accounting_unit_count"');
    expect(sqlText(artifact)).toContain('"source_map_span_count"');
    expect(sqlText(artifact)).toContain(
      "'CONTROLLED_SOURCE_INTAKE'::canonical_source_provenance_state",
    );
    expect(sqlText(artifact)).toContain('txid_current()');
    const units = statements.find((query) =>
      sqlText(query).includes('INSERT INTO "canonical_source_accounting_units"'),
    );
    expect(sqlText(units)).toContain('"mapped_part_count"');
    expect(sqlText(units)).toContain('unit."kind"::canonical_source_accounting_kind');
    expect(sqlText(units)).toContain('unit."state"::canonical_source_unit_state');
    const unitPayload = units?.values.find(
      (value): value is string => typeof value === 'string' && value.startsWith('[{'),
    );
    expect(JSON.parse(unitPayload ?? '[]')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ordinal: 0, partCount: 2, mappedPartCount: 1 }),
      ]),
    );
    const spans = statements.find((query) =>
      sqlText(query).includes('INSERT INTO "canonical_source_map_spans"'),
    );
    expect(sqlText(spans)).toContain('span."locatorKind"::canonical_source_locator_kind');
    const attempt = statements.find((query) =>
      sqlText(query).includes('INSERT INTO "source_canonicalization_attempts"'),
    );
    expect(sqlText(attempt)).toContain('"idempotency_key"');
    expect(sqlText(attempt)).toContain('"request_fingerprint"');
    expect(idempotencyRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId,
        key: 'canonicalization-key-0001',
        status: 'COMPLETED',
        resultRef: attemptId,
      }),
    });
    expect(audit.record.mock.calls).toEqual([
      [
        transaction,
        expect.objectContaining({
          action: 'tailoring.source_intake.canonical_document_bound',
          objectType: 'SourceIntake',
          objectId: sourceIntakeId,
          details: {
            documentRevisionId,
            canonicalSourceArtifactId: artifactId,
          },
        }),
      ],
      [
        transaction,
        expect.objectContaining({
          action: 'tailoring.canonical_source_artifacts.created_from_source_intake',
          objectType: 'CanonicalSourceArtifact',
          objectId: artifactId,
          details: {
            projectId,
            sourceIntakeId,
            documentRevisionId,
            originalSourceFileSha256: sourceSha256,
            canonicalContentSha256: canonical().canonicalContentSha256,
            canonicalizationProfileDigest: profileDigest,
          },
        }),
      ],
      [
        transaction,
        expect.objectContaining({
          action: 'tailoring.source_canonicalization.succeeded',
          objectType: 'SourceCanonicalizationAttempt',
          objectId: attemptId,
          details: {
            projectId,
            sourceIntakeId,
            documentRevisionId,
            canonicalSourceArtifactId: artifactId,
            state: 'SUCCEEDED',
            failureCode: null,
          },
        }),
      ],
    ]);
  });

  it('locks the controlled document number before looking up an absent create target', async () => {
    const transaction = {
      $queryRaw: vi.fn().mockImplementation(async (query: RawSql) => {
        const sql = sqlText(query);
        if (sql.includes('pg_advisory_xact_lock')) return [{ lock: '1' }];
        if (sql.includes('FROM "auth_sessions"')) return [{ authorized: true }];
        if (sql.includes('AS "valid"')) return [{ valid: true }];
        if (sql.includes('FROM "source_intakes"') && sql.includes('FOR UPDATE')) {
          return [sourceRow()];
        }
        if (sql.includes('FROM "documents"')) return [];
        if (sql.includes('INSERT INTO "documents"')) {
          return [
            {
              id: revisionRow().documentId,
              documentNumber: revisionRow().documentNumber,
              title: revisionRow().title,
            },
          ];
        }
        if (sql.includes('FROM "document_revisions"')) return [];
        if (sql.includes('INSERT INTO "document_revisions"')) return [revisionRow()];
        if (sql.includes('FROM "canonical_source_artifacts"')) return [];
        if (sql.includes('FROM "source_canonicalization_attempts"')) {
          return [persistedSummaryRow('SUCCEEDED')];
        }
        throw new Error(`Unexpected SQL: ${sql}`);
      }),
      $executeRaw: vi
        .fn()
        .mockImplementation(async (query: RawSql) =>
          sqlText(query).includes('UPDATE "source_intakes"') ? 1 : 1,
        ),
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(undefined),
      },
      activityEvent: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new PrismaSourceCanonicalizationStore(
      prisma as unknown as PrismaService,
      { record: vi.fn().mockResolvedValue(undefined) } as unknown as AuditService,
    );
    const write: PersistTerminalCanonicalization = {
      ...successWrite(),
      document: {
        kind: 'CREATE',
        documentId: revisionRow().documentId,
        documentRevisionId,
        documentNumber: revisionRow().documentNumber,
        title: revisionRow().title,
        revisionLabel: revisionRow().revisionLabel,
      },
    };

    await expect(store.persistTerminal(write)).resolves.toMatchObject({ kind: 'CREATED' });

    const queries = transaction.$queryRaw.mock.calls.map((call) => call[0] as RawSql);
    const documentLockIndex = queries.findIndex(
      (query) =>
        sqlText(query).includes('pg_advisory_xact_lock') &&
        query.values.includes(
          `${organizationId}:controlled-document-number:${revisionRow().documentNumber}`,
        ),
    );
    const documentLookupIndex = queries.findIndex((query) =>
      sqlText(query).includes('FROM "documents"'),
    );
    expect(documentLockIndex).toBeGreaterThanOrEqual(0);
    expect(documentLookupIndex).toBeGreaterThan(documentLockIndex);
  });

  it('replays a successful same-source/profile/request derivation before creating a new pending operation', async () => {
    const transaction = {
      $queryRaw: vi.fn(async (query: RawSql) => {
        const sql = sqlText(query);
        if (sql.includes('pg_advisory_xact_lock')) return [];
        if (sql.includes('FROM "auth_sessions"')) return [{ authorized: true }];
        if (sql.includes('FROM "source_intakes"')) return [sourceRow()];
        if (sql.includes('AS "fingerprint"')) return [];
        if (sql.includes('AND attempt."state" = \'SUCCEEDED\'')) return [{ id: attemptId }];
        if (sql.includes('AS "expired"')) return [{ attemptId }];
        if (sql.includes('FROM "source_canonicalization_attempts" attempt'))
          return [persistedSummaryRow('SUCCEEDED')];
        throw new Error(sql);
      }),
      $executeRaw: vi.fn(),
      idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
      activityEvent: { create: vi.fn() },
    };
    const audit = { record: vi.fn() };
    const store = new PrismaSourceCanonicalizationStore(
      {
        $transaction: async (fn: (tx: typeof transaction) => unknown) => fn(transaction),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(store.beginOperation(successWrite())).resolves.toEqual({
      kind: 'REPLAYED',
      summary: expectedSummary('SUCCEEDED'),
    });
    expect(transaction.$executeRaw).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ resultRef: attemptId, status: 'COMPLETED' }),
    });
  });

  it.each(['stale', 'expired', 'audit'])(
    'rejects %s completion without a misleading success',
    async (failure) => {
      const transaction = {
        $queryRaw: vi.fn(async (query: RawSql) => {
          const sql = sqlText(query);
          if (sql.includes('pg_advisory_xact_lock')) return [];
          if (sql.includes('FROM "auth_sessions"')) return [{ authorized: true }];
          if (sql.includes('AS "valid"')) return [{ valid: failure !== 'expired' }];
          if (sql.includes('FROM "source_intakes"'))
            return [
              { ...sourceRow(), ...(failure === 'stale' ? { objectVersion: 'changed' } : {}) },
            ];
          return [];
        }),
        $executeRaw: vi.fn(),
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
        activityEvent: { create: vi.fn() },
      };
      const audit = { record: vi.fn().mockRejectedValue(new Error('audit unavailable')) };
      const store = new PrismaSourceCanonicalizationStore(
        {
          $transaction: async (fn: (tx: typeof transaction) => unknown) => fn(transaction),
        } as unknown as PrismaService,
        audit as unknown as AuditService,
      );
      const write = {
        ...successWrite(),
        outcome: { state: 'QUARANTINED' as const, failureCode: 'CORRUPT_SOURCE' as const },
      };
      await expect(store.persistTerminal(write)).rejects.toMatchObject(
        failure === 'audit' ? { message: 'audit unavailable' } : { code: 'VERSION_CONFLICT' },
      );
      if (failure !== 'audit') expect(transaction.$executeRaw).not.toHaveBeenCalled();
    },
  );

  it('replays a completed org-global key before relocking or rewriting the source', async () => {
    const summaryRow = persistedSummaryRow('QUARANTINED');
    const transaction = {
      $queryRaw: vi.fn().mockImplementation(async (query: RawSql) => {
        const sql = sqlText(query);
        if (sql.includes('pg_advisory_xact_lock')) return [{ lock: '1' }];
        if (sql.includes('FROM "auth_sessions"')) return [{ authorized: true }];
        if (sql.includes('AS "valid"')) return [{ valid: true }];
        if (sql.includes('FROM "source_canonicalization_attempts"')) return [summaryRow];
        throw new Error(`Unexpected SQL: ${sql}`);
      }),
      $executeRaw: vi.fn(),
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue({
          requestFingerprint: 'c'.repeat(64),
          status: 'COMPLETED',
          resultRef: attemptId,
        }),
        create: vi.fn(),
      },
      activityEvent: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new PrismaSourceCanonicalizationStore(
      prisma as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );
    const write: PersistTerminalCanonicalization = {
      ...successWrite(),
      outcome: { state: 'QUARANTINED', failureCode: 'CORRUPT_SOURCE' },
    };

    await expect(store.persistTerminal(write)).resolves.toEqual({
      kind: 'REPLAYED',
      summary: expectedSummary('QUARANTINED'),
    });
    expect(transaction.$executeRaw).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.create).not.toHaveBeenCalled();
  });
});
