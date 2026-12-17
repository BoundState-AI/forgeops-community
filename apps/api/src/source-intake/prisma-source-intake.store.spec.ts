// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

const prismaSql = vi.hoisted(() => {
  type MockSql = { strings: string[]; values: unknown[] };
  function sql(strings: readonly string[], ...values: unknown[]): MockSql {
    const flattenedStrings = [strings[0] ?? ''];
    const flattenedValues: unknown[] = [];
    values.forEach((value, index) => {
      if (
        value !== null &&
        typeof value === 'object' &&
        'strings' in value &&
        'values' in value &&
        Array.isArray(value.strings) &&
        Array.isArray(value.values)
      ) {
        const nested = value as MockSql;
        flattenedStrings[flattenedStrings.length - 1] += nested.strings[0] ?? '';
        nested.values.forEach((nestedValue, nestedIndex) => {
          flattenedValues.push(nestedValue);
          flattenedStrings.push(nested.strings[nestedIndex + 1] ?? '');
        });
        flattenedStrings[flattenedStrings.length - 1] += strings[index + 1] ?? '';
      } else {
        flattenedValues.push(value);
        flattenedStrings.push(strings[index + 1] ?? '');
      }
    });
    return { strings: flattenedStrings, values: flattenedValues };
  }
  return { sql };
});

vi.mock('../infrastructure/database/prisma.service', () => ({
  Prisma: { sql: prismaSql.sql },
  PrismaService: vi.fn(),
}));

import { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaSourceIntakeStore } from './prisma-source-intake.store';

const organizationId = '018f4d9a-7b2c-7e31-8f43-100000000001';
const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const personId = '018f4d9a-7b2c-7e31-8f43-100000000003';
const sessionId = '018f4d9a-7b2c-7e31-8f43-100000000004';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const uploadAttemptId = '018f4d9a-7b2c-7e31-8f43-100000000006';
const otherSourceId = '018f4d9a-7b2c-7e31-8f43-100000000007';
const sha256 = 'a'.repeat(64);
const timestamp = new Date('2026-08-30T12:00:00.000Z');

function sourceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: sourceId,
    organizationId,
    projectId,
    governanceClassification: 'SYNTHETIC',
    fileName: 'synthetic.txt',
    extension: 'txt',
    declaredMediaType: 'text/plain',
    mediaType: null,
    declaredByteLength: 16,
    clientSha256: null,
    byteLength: null,
    pageCount: null,
    sha256: null,
    status: 'PENDING_UPLOAD',
    uploadState: 'PENDING',
    scanState: 'PENDING',
    scanEngine: null,
    scanSignatureVersion: null,
    scanAttemptId: null,
    scanCompletedAt: null,
    quarantineReason: null,
    duplicateOfId: null,
    retentionPolicy: 'PROJECT_LIFETIME',
    retentionDays: null,
    retainedUntil: null,
    failureCode: null,
    failureRetryable: false,
    receivedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    createdByPersonId: personId,
    actorSessionId: sessionId,
    bucket: 'synthetic-source-bucket',
    objectKey: `organizations/${organizationId}/projects/${projectId}/source-intakes/${sourceId}/original`,
    objectVersion: null,
    storageEtag: null,
    uploadAttemptId: null,
    multipartUploadId: null,
    roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
    ...overrides,
  };
}

function accessRow(overrides: Record<string, unknown> = {}) {
  return {
    roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
    governanceClassification: 'SYNTHETIC',
    ...overrides,
  };
}

function database() {
  const transaction = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([sourceRow()]),
    idempotencyRecord: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    activityEvent: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $queryRaw: vi.fn(),
    $transaction: vi.fn(async (operation: (value: typeof transaction) => Promise<unknown>) =>
      operation(transaction),
    ),
  };
  return { prisma, transaction };
}

function store(fixture: ReturnType<typeof database>) {
  return new PrismaSourceIntakeStore(
    fixture.prisma as unknown as PrismaService,
    new AuditService(
      () => timestamp,
      () => '018f4d9a-7b2c-7e31-8f43-100000000099',
    ),
  );
}

describe('PrismaSourceIntakeStore', () => {
  it('atomically consumes a capability only for an active identity, person, and session', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([{ active: true }]);

    await expect(
      store(fixture).consumeUploadCapability({
        organizationId,
        personId,
        sessionId,
        sourceId,
        jti: uploadAttemptId,
        requestFingerprint: sha256,
      }),
    ).resolves.toBe(true);
    const query = fixture.transaction.$queryRaw.mock.calls[0]?.[0];
    const sql = query.strings.join(' ');
    expect(sql).toContain('FROM "auth_sessions"');
    expect(sql).toContain('JOIN "auth_identities"');
    expect(sql).toContain('identity."active" = TRUE');
    expect(sql).toContain('JOIN "people"');
    expect(sql).toContain('person."status" = \'ACTIVE\'');
    expect(sql).toContain('"revoked_at" IS NULL');
    expect(sql).toContain('"expires_at" > NOW()');
    expect(query.values).toEqual([organizationId, personId, sessionId]);
    expect(fixture.transaction.idempotencyRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId,
        scope: 'tailoring.source_intake.upload_capability',
        key: uploadAttemptId,
        requestFingerprint: sha256,
        resultRef: sourceId,
        resultState: 'CONSUMED',
      }),
    });
  });

  it('does not consume a capability when its identity or session is inactive', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([{ active: false }]);

    await expect(
      store(fixture).consumeUploadCapability({
        organizationId,
        personId,
        sessionId,
        sourceId,
        jti: uploadAttemptId,
        requestFingerprint: sha256,
      }),
    ).resolves.toBe(false);
    expect(fixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();
  });

  it('rejects a capability nonce that was already consumed', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([{ active: true }]);
    fixture.transaction.idempotencyRecord.create.mockRejectedValue({ code: 'P2002' });

    await expect(
      store(fixture).consumeUploadCapability({
        organizationId,
        personId,
        sessionId,
        sourceId,
        jti: uploadAttemptId,
        requestFingerprint: sha256,
      }),
    ).resolves.toBe(false);
  });

  it('requires an active project membership role inside organization scope', async () => {
    const fixture = database();
    fixture.prisma.$queryRaw.mockResolvedValue([
      { roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'], governanceClassification: 'SYNTHETIC' },
    ]);

    await expect(
      store(fixture).projectAccess(organizationId, projectId, personId),
    ).resolves.toEqual({
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      governanceClassification: 'SYNTHETIC',
    });
    const query = fixture.prisma.$queryRaw.mock.calls[0]?.[0];
    const sql = query.strings.join(' ');
    expect(sql).toContain('JOIN "project_memberships"');
    expect(sql).toContain('JOIN "people"');
    expect(sql).toContain('person."status" = \'ACTIVE\'');
    expect(sql).toContain('JOIN "role_assignments"');
    expect(sql).toContain('JOIN "roles"');
    expect(sql).toContain('role."active" = TRUE');
    expect(query.values).toEqual([organizationId, projectId, personId]);
  });

  it('creates the stable intent, audit event, and idempotency result in one transaction', async () => {
    const fixture = database();
    const result = await store(fixture).createIntent({
      id: sourceId,
      organizationId,
      projectId,
      governanceClassification: 'SYNTHETIC',
      actorPersonId: personId,
      actorSessionId: sessionId,
      idempotencyKey: 'intent-key-0001',
      requestFingerprint: 'fingerprint-0001',
      metadata: {
        fileName: 'synthetic.txt',
        mediaType: 'text/plain',
        byteLength: 16,
        clientSha256: null,
        retention: { policy: 'PROJECT_LIFETIME' },
      },
      extension: 'txt',
      sanitizedFileName: 'synthetic.txt',
      bucket: 'synthetic-source-bucket',
      objectKey: sourceRow().objectKey,
      retainedUntil: null,
    });

    expect(result).toMatchObject({ kind: 'CREATED', source: { id: sourceId } });
    expect(fixture.prisma.$transaction).toHaveBeenCalledTimes(1);
    const advisoryLock = fixture.transaction.$queryRaw.mock.calls[0]?.[0];
    expect(advisoryLock.strings.join(' ')).toContain('pg_advisory_xact_lock');
    expect(advisoryLock.strings.join(' ')).toContain('::text AS "lock"');
    expect(fixture.transaction.$executeRaw).toHaveBeenCalledTimes(1);
    const insert = fixture.transaction.$executeRaw.mock.calls[0]?.[0];
    expect(insert.strings.join(' ')).toContain('"actor_session_id", "updated_at"');
    expect(insert.strings.join(' ')).toContain('NOW()');
    expect(fixture.transaction.idempotencyRecord.create).toHaveBeenCalledTimes(1);
    expect(fixture.transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }),
    );
    expect(fixture.transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId,
          actorPersonId: personId,
          actorSessionId: sessionId,
          action: 'tailoring.source_intake.create',
          objectId: sourceId,
        }),
      }),
    );
  });

  it('rechecks mutation authority inside the write transaction before replay or persistence', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await expect(
      store(fixture).createIntent({
        id: sourceId,
        organizationId,
        projectId,
        governanceClassification: 'SYNTHETIC',
        actorPersonId: personId,
        actorSessionId: sessionId,
        idempotencyKey: 'intent-key-0001',
        requestFingerprint: 'fingerprint-0001',
        metadata: {
          fileName: 'synthetic.txt',
          mediaType: 'text/plain',
          byteLength: 16,
          clientSha256: null,
          retention: { policy: 'PROJECT_LIFETIME' },
        },
        extension: 'txt',
        sanitizedFileName: 'synthetic.txt',
        bucket: 'synthetic-source-bucket',
        objectKey: sourceRow().objectKey,
        retainedUntil: null,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(fixture.transaction.idempotencyRecord.findFirst).not.toHaveBeenCalled();
    expect(fixture.transaction.$executeRaw).not.toHaveBeenCalled();
  });

  it('does not reuse an identical digest while its canonical object is still finalizing', async () => {
    const fixture = database();
    fixture.transaction.idempotencyRecord.findFirst.mockResolvedValue({
      key: 'content-key-0001',
      requestFingerprint: 'provisional',
      status: 'IN_FLIGHT',
      resultRef: sourceId,
      resultState: null,
    });
    fixture.transaction.$queryRaw
      .mockResolvedValueOnce([accessRow()])
      .mockResolvedValueOnce([
        sourceRow({ uploadState: 'UPLOADING', uploadAttemptId, sha256: null }),
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([sourceRow({ id: otherSourceId, uploadState: 'UPLOADING', sha256 })]);

    await expect(
      store(fixture).prepareContent({
        organizationId,
        projectId,
        sourceId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        uploadAttemptId,
        idempotencyKey: 'content-key-0001',
        finalFingerprint: 'final-fingerprint',
        mediaType: 'text/plain',
        byteLength: 16,
        pageCount: null,
        sha256,
      }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: expect.stringContaining('still finalizing'),
    });
    expect(fixture.transaction.$executeRaw).not.toHaveBeenCalled();
    const canonicalQuery = fixture.transaction.$queryRaw.mock.calls[3]?.[0];
    expect(canonicalQuery.strings.join(' ')).toContain(
      'CASE WHEN source."upload_state" = \'COMPLETED\'',
    );
    expect(canonicalQuery.strings.join(' ')).toContain('source."retained_until" >=');
  });

  it('audits canonical digest reservation before object completion in the same transaction', async () => {
    const fixture = database();
    fixture.transaction.idempotencyRecord.findFirst.mockResolvedValue({
      key: 'content-key-0002',
      requestFingerprint: 'provisional',
      status: 'IN_FLIGHT',
      resultRef: sourceId,
      resultState: null,
    });
    fixture.transaction.$queryRaw
      .mockResolvedValueOnce([accessRow()])
      .mockResolvedValueOnce([sourceRow({ uploadState: 'UPLOADING', uploadAttemptId })])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        sourceRow({
          uploadState: 'UPLOADING',
          uploadAttemptId,
          mediaType: 'text/plain',
          byteLength: 16,
          sha256,
        }),
      ]);

    await expect(
      store(fixture).prepareContent({
        organizationId,
        projectId,
        sourceId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        uploadAttemptId,
        idempotencyKey: 'content-key-0002',
        finalFingerprint: 'final-fingerprint',
        mediaType: 'text/plain',
        byteLength: 16,
        pageCount: null,
        sha256,
      }),
    ).resolves.toMatchObject({ kind: 'WRITE_OBJECT', source: { sha256 } });
    expect(fixture.transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'tailoring.source_intake.content.validated',
          objectId: sourceId,
        }),
      }),
    );
  });

  it('reuses only completed canonical object and scan lineage for a duplicate', async () => {
    const fixture = database();
    fixture.transaction.idempotencyRecord.findFirst.mockResolvedValue({
      key: 'content-key-0003',
      requestFingerprint: 'provisional',
      status: 'IN_FLIGHT',
      resultRef: sourceId,
      resultState: null,
    });
    const canonical = sourceRow({
      id: otherSourceId,
      status: 'ACCEPTED',
      uploadState: 'COMPLETED',
      scanState: 'CLEAN',
      scanEngine: 'SYNTHETIC',
      mediaType: 'text/plain',
      byteLength: 16,
      sha256,
      receivedAt: timestamp,
    });
    fixture.transaction.$queryRaw
      .mockResolvedValueOnce([accessRow()])
      .mockResolvedValueOnce([sourceRow({ uploadState: 'UPLOADING', uploadAttemptId })])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([canonical])
      .mockResolvedValueOnce([accessRow()])
      .mockResolvedValueOnce([canonical])
      .mockResolvedValueOnce([
        sourceRow({
          status: 'ACCEPTED',
          uploadState: 'COMPLETED',
          scanState: 'CLEAN',
          mediaType: 'text/plain',
          byteLength: 16,
          sha256,
          duplicateOfId: otherSourceId,
          receivedAt: timestamp,
        }),
      ]);

    const persistence = store(fixture);
    await expect(
      persistence.prepareContent({
        organizationId,
        projectId,
        sourceId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        uploadAttemptId,
        idempotencyKey: 'content-key-0003',
        finalFingerprint: 'final-fingerprint',
        mediaType: 'text/plain',
        byteLength: 16,
        pageCount: null,
        sha256,
      }),
    ).resolves.toEqual({
      kind: 'DUPLICATE_PENDING',
      canonicalId: otherSourceId,
    });
    expect(fixture.transaction.$executeRaw).not.toHaveBeenCalled();

    await expect(
      persistence.recordDuplicate({
        organizationId,
        projectId,
        sourceId,
        canonicalId: otherSourceId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        uploadAttemptId,
        idempotencyKey: 'content-key-0003',
        mediaType: 'text/plain',
        byteLength: 16,
        pageCount: null,
        sha256,
      }),
    ).resolves.toMatchObject({ duplicateOfId: otherSourceId, uploadState: 'COMPLETED' });
    expect(fixture.transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'tailoring.source_intake.content.duplicate' }),
      }),
    );
  });

  it('audits the OBJECT_COMPLETE to SCANNING transition in the mutation transaction', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([
      sourceRow({
        uploadState: 'SCANNING',
        uploadAttemptId,
        mediaType: 'text/plain',
        byteLength: 16,
        sha256,
      }),
    ]);

    await store(fixture).markScanning({
      organizationId,
      projectId,
      sourceId,
      actorPersonId: personId,
      actorSessionId: sessionId,
    });

    expect(fixture.transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'tailoring.source_intake.scan.started',
          objectId: sourceId,
        }),
      }),
    );
  });

  it('quarantines a completed object before malware scanning', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([
      sourceRow({
        status: 'QUARANTINED',
        uploadState: 'OBJECT_COMPLETE',
        uploadAttemptId,
        mediaType: 'text/plain',
        byteLength: 16,
        sha256,
        objectVersion: `local-${sha256}`,
        storageEtag: sha256,
      }),
    ]);

    await store(fixture).recordObjectComplete({
      organizationId,
      projectId,
      sourceId,
      actorPersonId: personId,
      actorSessionId: sessionId,
      uploadAttemptId,
      objectVersion: `local-${sha256}`,
      storageEtag: sha256,
    });

    const update = fixture.transaction.$executeRaw.mock.calls[0]?.[0];
    expect(update.strings.join(' ')).toContain('"status" = \'QUARANTINED\'::source_intake_status');
    expect(fixture.transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'tailoring.source_intake.object.completed',
          objectId: sourceId,
        }),
      }),
    );
  });

  it('rejects a stale scan completion without completing idempotency or audit', async () => {
    const fixture = database();
    fixture.transaction.$executeRaw.mockResolvedValue(0);
    fixture.transaction.$queryRaw.mockResolvedValue([
      sourceRow({
        status: 'ACCEPTED',
        uploadState: 'COMPLETED',
        scanState: 'CLEAN',
        mediaType: 'text/plain',
        byteLength: 16,
        sha256,
      }),
    ]);

    await expect(
      store(fixture).completeScanRetry({
        organizationId,
        projectId,
        sourceId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        idempotencyKey: 'scan-key-0001',
        scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
        scan: {
          state: 'FAILED',
          engine: 'SYNTHETIC',
          signatureVersion: '1',
          reason: 'Synthetic provider failure.',
        },
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    const update = fixture.transaction.$executeRaw.mock.calls[0]?.[0];
    expect(update.strings.join(' ')).toContain('"scan_state" <> \'CLEAN\'');
    expect(update.strings.join(' ')).toContain('"scan_attempt_id" IS NOT DISTINCT FROM');
    expect(fixture.transaction.idempotencyRecord.update).not.toHaveBeenCalled();
    expect(fixture.transaction.activityEvent.create).not.toHaveBeenCalled();
  });

  it('keeps an unavailable scanner result quarantined in the recoverable scanning state', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([
      sourceRow({
        status: 'QUARANTINED',
        uploadState: 'SCANNING',
        scanState: 'UNAVAILABLE',
        scanEngine: 'SYNTHETIC',
        mediaType: 'text/plain',
        byteLength: 16,
        sha256,
      }),
    ]);

    await store(fixture).recordScan({
      organizationId,
      projectId,
      sourceId,
      actorPersonId: personId,
      actorSessionId: sessionId,
      idempotencyKey: 'content-key-unavailable',
      scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
      scan: {
        state: 'UNAVAILABLE',
        engine: 'SYNTHETIC',
        signatureVersion: null,
        reason: 'Synthetic scanner unavailable.',
      },
    });

    const update = fixture.transaction.$executeRaw.mock.calls[0]?.[0];
    expect(update.values).toEqual(
      expect.arrayContaining(['QUARANTINED', 'SCANNING', 'UNAVAILABLE', null, false]),
    );
  });

  it('atomically rotates an interrupted scan token so only one recovery worker can claim it', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([
      sourceRow({
        status: 'QUARANTINED',
        uploadState: 'SCANNING',
        scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
        scanCompletedAt: null,
      }),
    ]);
    const before = new Date('2026-08-30T13:00:00.000Z');

    await expect(
      store(fixture).claimScanRecovery({
        organizationId,
        projectId,
        sourceId,
        expectedScanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000007',
        before,
      }),
    ).resolves.toMatchObject({ uploadState: 'SCANNING', scanAttemptId: expect.any(String) });

    const update = fixture.transaction.$executeRaw.mock.calls[0]?.[0];
    expect(update.strings.join(' ')).toContain('"scan_attempt_id" IS NOT DISTINCT FROM');
    expect(update.strings.join(' ')).toContain('"scan_completed_at" IS NULL');
    expect(update.values).toContain(before);
    expect(fixture.transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'tailoring.source_intake.scan.recovery.started',
          objectId: sourceId,
        }),
      }),
    );
  });

  it('rejects a stale recovered scan result without adopting a newer attempt token', async () => {
    const fixture = database();
    fixture.transaction.$executeRaw.mockResolvedValue(0);
    fixture.transaction.$queryRaw.mockResolvedValue([
      sourceRow({
        status: 'QUARANTINED',
        uploadState: 'SCANNING',
        scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000009',
        scanCompletedAt: null,
      }),
    ]);

    await expect(
      store(fixture).recordReconciledScan({
        organizationId,
        projectId,
        sourceId,
        scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
        scan: { state: 'CLEAN', engine: 'SYNTHETIC', signatureVersion: '1' },
      }),
    ).resolves.toBe(false);

    const update = fixture.transaction.$executeRaw.mock.calls[0]?.[0];
    expect(update.values).toContain('018f4d9a-7b2c-7e31-8f43-100000000008');
    expect(fixture.transaction.idempotencyRecord.findFirst).not.toHaveBeenCalled();
    expect(fixture.transaction.activityEvent.create).not.toHaveBeenCalled();
  });

  it('completes content and retry idempotency after an exact recovered scan', async () => {
    const fixture = database();
    fixture.transaction.$queryRaw.mockResolvedValue([
      sourceRow({
        status: 'ACCEPTED',
        uploadState: 'COMPLETED',
        scanState: 'CLEAN',
        scanAttemptId: null,
        scanCompletedAt: timestamp,
      }),
    ]);
    fixture.transaction.idempotencyRecord.findFirst
      .mockResolvedValueOnce({ key: 'content-key-recovery', status: 'IN_FLIGHT' })
      .mockResolvedValueOnce({ key: 'scan-key-recovery', status: 'IN_FLIGHT' });

    await expect(
      store(fixture).recordReconciledScan({
        organizationId,
        projectId,
        sourceId,
        scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
        scan: { state: 'CLEAN', engine: 'SYNTHETIC', signatureVersion: '1' },
      }),
    ).resolves.toBe(true);

    expect(fixture.transaction.idempotencyRecord.update).toHaveBeenCalledTimes(2);
    expect(fixture.transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_scope_key: {
            organizationId,
            scope: 'tailoring.source_intake.content',
            key: 'content-key-recovery',
          },
        },
      }),
    );
    expect(fixture.transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_scope_key: {
            organizationId,
            scope: 'tailoring.source_intake.scan_retry',
            key: 'scan-key-recovery',
          },
        },
      }),
    );
  });

  it('lists only interrupted scans and excludes completed unavailable results from recovery', async () => {
    const fixture = database();
    fixture.prisma.$queryRaw.mockResolvedValue([]);

    await store(fixture).listRecoverable(new Date('2026-08-30T13:00:00.000Z'));

    const query = fixture.prisma.$queryRaw.mock.calls[0]?.[0];
    expect(query.strings.join(' ')).toContain(
      '"upload_state" = \'SCANNING\' AND source."scan_completed_at" IS NULL',
    );
  });

  it.each([
    ['failed scan', { status: 'FAILED', uploadState: 'COMPLETED', scanState: 'FAILED' }],
    [
      'unavailable scan',
      { status: 'QUARANTINED', uploadState: 'SCANNING', scanState: 'UNAVAILABLE' },
    ],
  ])('claims a %s through the quarantined SCANNING retry state', async (_label, state) => {
    const fixture = database();
    fixture.transaction.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([accessRow()])
      .mockResolvedValueOnce([
        sourceRow({
          ...state,
          mediaType: 'text/plain',
          byteLength: 16,
          sha256,
          objectVersion: 'v1',
          storageEtag: 'complete-etag',
          scanCompletedAt: timestamp,
        }),
      ])
      .mockResolvedValueOnce([
        sourceRow({
          ...state,
          status: 'QUARANTINED',
          uploadState: 'SCANNING',
          mediaType: 'text/plain',
          byteLength: 16,
          sha256,
          objectVersion: 'v1',
          storageEtag: 'complete-etag',
          scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
          scanCompletedAt: null,
        }),
      ]);

    await expect(
      store(fixture).claimScanRetry({
        organizationId,
        projectId,
        sourceId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        idempotencyKey: 'scan-key-claim',
        requestFingerprint: 'scan-fingerprint-claim',
      }),
    ).resolves.toMatchObject({
      kind: 'STARTED',
      source: { status: 'QUARANTINED', uploadState: 'SCANNING' },
    });
    const update = fixture.transaction.$executeRaw.mock.calls[0]?.[0];
    expect(update.strings.join(' ')).toContain('"status" = \'QUARANTINED\'');
    expect(update.strings.join(' ')).toContain('"upload_state" = \'SCANNING\'');
    expect(update.strings.join(' ')).toContain('"scan_attempt_id" =');
    expect(fixture.transaction.idempotencyRecord.create).toHaveBeenCalledOnce();
    expect(fixture.transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'tailoring.source_intake.scan_retry.started' }),
      }),
    );
  });

  it.each([
    ['aborted upload', { uploadState: 'ABORTED' }],
    ['pending status', { status: 'PENDING_UPLOAD' }],
    ['pending scan', { scanState: 'PENDING' }],
    ['missing object version', { objectVersion: null }],
    ['missing storage etag', { storageEtag: null }],
    [
      'active scan attempt',
      {
        scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
        scanCompletedAt: null,
      },
    ],
    ['attached multipart upload', { multipartUploadId: 'synthetic-multipart-0001' }],
  ])('refuses scan retry for %s', async (_label, override) => {
    const fixture = database();
    fixture.transaction.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([accessRow()])
      .mockResolvedValueOnce([
        sourceRow({
          status: 'FAILED',
          uploadState: 'COMPLETED',
          scanState: 'UNAVAILABLE',
          mediaType: 'text/plain',
          byteLength: 16,
          sha256,
          objectVersion: 'v1',
          storageEtag: 'complete-etag',
          scanCompletedAt: timestamp,
          ...override,
        }),
      ]);

    await expect(
      store(fixture).claimScanRetry({
        organizationId,
        projectId,
        sourceId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        idempotencyKey: 'scan-key-0002',
        requestFingerprint: 'scan-fingerprint-0002',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(fixture.transaction.idempotencyRecord.create).not.toHaveBeenCalled();
  });

  it('completes the pending content idempotency record on reconciled failure', async () => {
    const fixture = database();
    fixture.transaction.idempotencyRecord.findFirst.mockResolvedValue({
      key: 'content-key-recovery',
      requestFingerprint: 'provisional',
      status: 'IN_FLIGHT',
      resultRef: sourceId,
      resultState: null,
    });

    await store(fixture).markReconciledFailure({
      organizationId,
      projectId,
      sourceId,
      failureCode: 'INTERRUPTED_UPLOAD',
    });

    expect(fixture.transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_scope_key: {
            organizationId,
            scope: 'tailoring.source_intake.content',
            key: 'content-key-recovery',
          },
        },
        data: expect.objectContaining({ status: 'COMPLETED', resultState: 'RECONCILED_FAILED' }),
      }),
    );
  });
});
