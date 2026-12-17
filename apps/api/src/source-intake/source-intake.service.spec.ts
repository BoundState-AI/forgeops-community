// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PolicyService } from '../policy/policy.service';
import type { SourceIntakeAdmission } from './source-intake-admission';
import type {
  InternalSourceIntake,
  SourceIntakeRecord,
  SourceIntakeStore,
  SourceMalwareScanner,
  SourceObjectStore,
} from './source-intake.ports';
import { SourceIntakeService } from './source-intake.service';

const organizationId = '018f4d9a-7b2c-7e31-8f43-100000000001';
const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const personId = '018f4d9a-7b2c-7e31-8f43-100000000003';
const sessionId = '018f4d9a-7b2c-7e31-8f43-100000000004';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const principal = {
  organizationId,
  personId,
  sessionId,
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
} as AuthenticatedPrincipal;

function pending(): InternalSourceIntake {
  return {
    id: sourceId,
    organizationId,
    projectId,
    governanceClassification: 'SYNTHETIC',
    actorSessionId: sessionId,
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
    uploadState: 'UPLOADING',
    scanState: 'PENDING',
    quarantineReason: null,
    duplicateOfId: null,
    retention: { policy: 'PROJECT_LIFETIME' },
    retainedUntil: null,
    failure: null,
    receivedAt: null,
    createdAt: '2026-08-30T12:00:00.000Z',
    createdByPersonId: personId,
    bucket: 'synthetic-source-bucket',
    objectKey: `organizations/${organizationId}/projects/${projectId}/source-intakes/${sourceId}/original`,
    objectVersion: null,
    storageEtag: null,
    uploadAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000006',
    multipartUploadId: null,
    scanAttemptId: null,
  };
}

describe('SourceIntakeService', () => {
  const store = {
    projectAccess: vi.fn(),
    createIntent: vi.fn(),
    beginContent: vi.fn(),
    attachMultipart: vi.fn(),
    prepareContent: vi.fn(),
    recordDuplicate: vi.fn(),
    recordObjectComplete: vi.fn(),
    markScanning: vi.fn(),
    recordScan: vi.fn(),
    failContent: vi.fn(),
    list: vi.fn(),
    find: vi.fn(),
    recordScanRetry: vi.fn(),
    claimScanRetry: vi.fn(),
    completeScanRetry: vi.fn(),
    recordReconciledScan: vi.fn(),
    claimScanRecovery: vi.fn(),
    listRecoverable: vi.fn(),
    markReconciledFailure: vi.fn(),
  };
  const objects = {
    begin: vi.fn(),
    writePart: vi.fn(),
    complete: vi.fn(),
    abort: vi.fn(),
    head: vi.fn(),
    openRead: vi.fn(),
    delete: vi.fn(),
    reapStaleMultipart: vi.fn(),
  };
  const scanner = { scan: vi.fn() };
  const admission = { isAvailable: vi.fn(() => true), assertAvailable: vi.fn() };
  const policy = { authorize: vi.fn() };

  function service(): SourceIntakeService {
    return new SourceIntakeService(
      store as unknown as SourceIntakeStore,
      objects as unknown as SourceObjectStore,
      scanner as unknown as SourceMalwareScanner,
      'synthetic-source-bucket',
      admission as SourceIntakeAdmission,
      policy as unknown as PolicyService,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    admission.isAvailable.mockReturnValue(true);
    admission.assertAvailable.mockReset();
    store.projectAccess.mockResolvedValue({
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      governanceClassification: 'SYNTHETIC',
    });
    objects.begin.mockResolvedValue({ multipartUploadId: 'synthetic-multipart-0001' });
    objects.writePart.mockImplementation(async ({ partNumber }: { partNumber: number }) => ({
      partNumber,
      etag: `etag-${partNumber}`,
    }));
    objects.complete.mockResolvedValue({ objectVersion: 'v1', etag: 'complete-etag' });
    objects.abort.mockResolvedValue(undefined);
    objects.head.mockResolvedValue({
      exists: true,
      byteLength: 16,
      etag: 'complete-etag',
      objectVersion: 'v1',
    });
    scanner.scan.mockResolvedValue({ state: 'CLEAN', engine: 'SYNTHETIC', signatureVersion: '1' });
    store.recordReconciledScan.mockResolvedValue(true);
  });

  it('returns controlled unavailability before an intent or object write when admission is off', async () => {
    admission.assertAvailable.mockImplementationOnce(() => {
      throw Object.assign(new Error('Controlled source intake is unavailable.'), {
        code: 'SERVICE_UNAVAILABLE',
        statusCode: 503,
      });
    });

    await expect(
      service().createIntent(
        principal,
        projectId,
        {
          fileName: 'synthetic.txt',
          mediaType: 'text/plain',
          byteLength: 16,
          clientSha256: null,
          retention: { policy: 'PROJECT_LIFETIME' },
        },
        'intent-key-disabled',
      ),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
    expect(policy.authorize).not.toHaveBeenCalled();
    expect(store.projectAccess).not.toHaveBeenCalled();
    expect(store.createIntent).not.toHaveBeenCalled();
    expect(objects.begin).not.toHaveBeenCalled();
  });

  it('returns controlled unavailability before content intent or object writes', async () => {
    admission.assertAvailable.mockImplementationOnce(() => {
      throw Object.assign(new Error('Controlled source intake is unavailable.'), {
        code: 'SERVICE_UNAVAILABLE',
        statusCode: 503,
      });
    });

    await expect(
      service().uploadContent(
        principal,
        projectId,
        sourceId,
        'content-key-disabled',
        16,
        null,
        (async function* () {
          yield Buffer.from('synthetic source');
        })(),
      ),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 });
    expect(store.beginContent).not.toHaveBeenCalled();
    expect(objects.begin).not.toHaveBeenCalled();
    expect(objects.writePart).not.toHaveBeenCalled();
  });

  it('returns controlled unavailability before retry or reconciliation writes', async () => {
    const unavailable = Object.assign(new Error('Controlled source intake is unavailable.'), {
      code: 'SERVICE_UNAVAILABLE',
      statusCode: 503,
    });
    admission.assertAvailable
      .mockImplementationOnce(() => {
        throw unavailable;
      })
      .mockImplementationOnce(() => {
        throw unavailable;
      });

    await expect(
      service().retryScan(principal, projectId, sourceId, 'scan-key-disabled'),
    ).rejects.toBe(unavailable);
    await expect(service().reconcileInterruptedUploads(new Date())).rejects.toBe(unavailable);
    expect(store.claimScanRetry).not.toHaveBeenCalled();
    expect(store.listRecoverable).not.toHaveBeenCalled();
    expect(scanner.scan).not.toHaveBeenCalled();
    expect(objects.head).not.toHaveBeenCalled();
  });

  it('returns controlled unavailability before source metadata reads', async () => {
    const unavailable = Object.assign(new Error('Controlled source intake is unavailable.'), {
      code: 'SERVICE_UNAVAILABLE',
      statusCode: 503,
    });
    admission.assertAvailable
      .mockImplementationOnce(() => {
        throw unavailable;
      })
      .mockImplementationOnce(() => {
        throw unavailable;
      })
      .mockImplementationOnce(() => {
        throw unavailable;
      });

    await expect(service().list(principal, projectId)).rejects.toBe(unavailable);
    await expect(service().detail(principal, projectId, sourceId)).rejects.toBe(unavailable);
    await expect(service().reapStaleMultipart(new Date())).rejects.toBe(unavailable);
    expect(policy.authorize).not.toHaveBeenCalled();
    expect(store.projectAccess).not.toHaveBeenCalled();
    expect(store.list).not.toHaveBeenCalled();
    expect(store.find).not.toHaveBeenCalled();
    expect(objects.reapStaleMultipart).not.toHaveBeenCalled();
  });

  it('returns tenant-safe not found before an object operation for a non-member', async () => {
    store.projectAccess.mockResolvedValue(null);
    await expect(
      service().createIntent(
        principal,
        projectId,
        {
          fileName: 'synthetic.txt',
          mediaType: 'text/plain',
          byteLength: 16,
          clientSha256: null,
          retention: { policy: 'PROJECT_LIFETIME' },
        },
        'intent-key-0001',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(store.createIntent).not.toHaveBeenCalled();
    expect(objects.begin).not.toHaveBeenCalled();
  });

  it('removes storage, tenant, attempt, and session authority from the detail projection', async () => {
    store.find.mockResolvedValue(pending());

    const result = await service().detail(principal, projectId, sourceId);

    expect(result).toMatchObject({ id: sourceId, projectId, fileName: 'synthetic.txt' });
    expect(result).not.toHaveProperty('organizationId');
    expect(result).not.toHaveProperty('actorSessionId');
    expect(result).not.toHaveProperty('bucket');
    expect(result).not.toHaveProperty('objectKey');
    expect(result).not.toHaveProperty('objectVersion');
    expect(result).not.toHaveProperty('uploadAttemptId');
    expect(result).not.toHaveProperty('multipartUploadId');
    expect(result).not.toHaveProperty('governanceClassification');
  });

  it('streams content through prepare, object completion, scan, and final response', async () => {
    const source = pending();
    const bytes = Buffer.from('synthetic source');
    const inspected = {
      ...source,
      mediaType: 'text/plain' as const,
      byteLength: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
    store.beginContent.mockResolvedValue({ kind: 'STARTED', source });
    store.prepareContent.mockResolvedValue({ kind: 'WRITE_OBJECT', source: inspected });
    store.recordObjectComplete.mockResolvedValue({
      ...inspected,
      uploadState: 'OBJECT_COMPLETE',
      objectVersion: 'v1',
      storageEtag: 'complete-etag',
    });
    store.markScanning.mockResolvedValue({
      ...inspected,
      uploadState: 'SCANNING',
      objectVersion: 'v1',
      storageEtag: 'complete-etag',
      scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
    });
    const accepted: SourceIntakeRecord = {
      ...inspected,
      status: 'ACCEPTED',
      uploadState: 'COMPLETED',
      scanState: 'CLEAN',
      receivedAt: '2026-08-30T12:01:00.000Z',
    };
    store.recordScan.mockResolvedValue(accepted);

    const result = await service().uploadContent(
      principal,
      projectId,
      sourceId,
      'content-key-0001',
      bytes.byteLength,
      null,
      (async function* () {
        yield bytes.subarray(0, 4);
        yield bytes.subarray(4);
      })(),
    );

    expect(result).toEqual({ outcome: 'STORED', source: accepted });
    expect(store.attachMultipart).toHaveBeenCalledTimes(1);
    expect(objects.writePart).toHaveBeenCalledTimes(1);
    expect(objects.complete).toHaveBeenCalledTimes(1);
    expect(store.recordObjectComplete).toHaveBeenCalledTimes(1);
    expect(store.markScanning).toHaveBeenCalledTimes(1);
    expect(scanner.scan).toHaveBeenCalledTimes(1);
    expect(store.recordScan).toHaveBeenCalledTimes(1);
  });

  it('aborts the invisible multipart upload when persistence finds a duplicate', async () => {
    const source = pending();
    const duplicate = {
      ...source,
      status: 'ACCEPTED' as const,
      uploadState: 'COMPLETED' as const,
      duplicateOfId: sourceId,
    };
    store.beginContent.mockResolvedValue({ kind: 'STARTED', source });
    store.prepareContent.mockResolvedValue({ kind: 'DUPLICATE_PENDING', canonicalId: sourceId });
    store.recordDuplicate.mockResolvedValue(duplicate);

    const result = await service().uploadContent(
      principal,
      projectId,
      sourceId,
      'content-key-0002',
      16,
      null,
      (async function* () {
        yield Buffer.from('synthetic source');
      })(),
    );

    expect(result.outcome).toBe('DUPLICATE');
    expect(objects.abort).toHaveBeenCalledTimes(1);
    expect(objects.complete).not.toHaveBeenCalled();
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  it('rejects a semantic Content-Length mismatch with 422 before object creation', async () => {
    const source = pending();
    store.beginContent.mockResolvedValue({ kind: 'STARTED', source });
    store.failContent.mockResolvedValue({ ...source, status: 'FAILED', uploadState: 'ABORTED' });

    await expect(
      service().uploadContent(
        principal,
        projectId,
        sourceId,
        'content-key-0003',
        15,
        null,
        (async function* () {
          yield Buffer.from('synthetic source');
        })(),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION', statusCode: 422 });
    expect(objects.begin).not.toHaveBeenCalled();
    expect(store.failContent).toHaveBeenCalledWith(
      expect.objectContaining({ failureCode: 'SOURCE_VALIDATION', retryable: false }),
    );
  });

  it('rejects a client digest mismatch after streaming and aborts before object completion', async () => {
    const source = pending();
    store.beginContent.mockResolvedValue({ kind: 'STARTED', source });
    store.failContent.mockResolvedValue({ ...source, status: 'FAILED', uploadState: 'ABORTED' });

    await expect(
      service().uploadContent(
        principal,
        projectId,
        sourceId,
        'content-key-0004',
        16,
        '0'.repeat(64),
        (async function* () {
          yield Buffer.from('synthetic source');
        })(),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION', statusCode: 422 });
    expect(objects.abort).toHaveBeenCalledTimes(1);
    expect(objects.complete).not.toHaveBeenCalled();
    expect(store.prepareContent).not.toHaveBeenCalled();
  });

  it('verifies an exact replay without creating or completing a second object version', async () => {
    const bytes = Buffer.from('synthetic source');
    const source = {
      ...pending(),
      uploadState: 'COMPLETED' as const,
      mediaType: 'text/plain' as const,
      byteLength: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
    const replay: SourceIntakeRecord = {
      ...source,
      status: 'ACCEPTED',
      scanState: 'CLEAN',
    };
    store.beginContent.mockResolvedValue({
      kind: 'VERIFY_REPLAY',
      source,
      completedFingerprint: 'stored-final-fingerprint',
    });
    store.prepareContent.mockResolvedValue({ kind: 'REPLAYED', source: replay });

    await expect(
      service().uploadContent(
        principal,
        projectId,
        sourceId,
        'content-key-0005',
        bytes.byteLength,
        source.sha256,
        (async function* () {
          yield bytes;
        })(),
      ),
    ).resolves.toEqual({ outcome: 'REPLAYED', source: replay });
    expect(objects.begin).not.toHaveBeenCalled();
    expect(objects.writePart).not.toHaveBeenCalled();
    expect(objects.complete).not.toHaveBeenCalled();
    expect(objects.abort).not.toHaveBeenCalled();
  });

  it('replays a claimed scan retry before invoking the scanner again', async () => {
    const replay: SourceIntakeRecord = {
      ...pending(),
      status: 'ACCEPTED',
      uploadState: 'COMPLETED',
      scanState: 'CLEAN',
      mediaType: 'text/plain',
      byteLength: 16,
      sha256: 'a'.repeat(64),
    };
    store.claimScanRetry.mockResolvedValue({ kind: 'REPLAYED', source: replay });

    await expect(
      service().retryScan(principal, projectId, sourceId, 'scan-key-0001'),
    ).resolves.toBe(replay);
    expect(scanner.scan).not.toHaveBeenCalled();
    expect(store.completeScanRetry).not.toHaveBeenCalled();
  });

  it('runtime-validates scanner output and replaces provider diagnostics with a controlled reason', async () => {
    const source = {
      ...pending(),
      status: 'QUARANTINED' as const,
      uploadState: 'COMPLETED' as const,
      scanState: 'UNAVAILABLE' as const,
      mediaType: 'text/plain' as const,
      byteLength: 16,
      sha256: 'a'.repeat(64),
      objectVersion: 'v1',
      storageEtag: 'complete-etag',
      scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
    };
    store.claimScanRetry.mockResolvedValue({ kind: 'STARTED', source });
    scanner.scan.mockResolvedValue({
      state: 'INFECTED',
      engine: 'SYNTHETIC',
      signatureVersion: '1',
      reason: 'provider host and private diagnostic detail',
    });
    store.completeScanRetry.mockResolvedValue({
      ...source,
      status: 'REJECTED',
      scanState: 'INFECTED',
      quarantineReason: 'Malware signature detected.',
    });

    await service().retryScan(principal, projectId, sourceId, 'scan-key-0002');

    expect(store.claimScanRetry).toHaveBeenCalledOnce();
    expect(scanner.scan).toHaveBeenCalledOnce();
    expect(store.completeScanRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        scan: expect.objectContaining({
          state: 'INFECTED',
          reason: 'Malware signature detected.',
        }),
      }),
    );
  });

  it('fails a scan retry closed when the exact stored object lineage is missing', async () => {
    const source = {
      ...pending(),
      status: 'FAILED' as const,
      uploadState: 'COMPLETED' as const,
      scanState: 'UNAVAILABLE' as const,
      mediaType: 'text/plain' as const,
      byteLength: 16,
      sha256: 'a'.repeat(64),
      objectVersion: 'v1',
      storageEtag: 'complete-etag',
      scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
    };
    store.claimScanRetry.mockResolvedValue({ kind: 'STARTED', source });
    objects.head.mockResolvedValue({
      exists: false,
      byteLength: null,
      etag: null,
      objectVersion: null,
    });
    store.completeScanRetry.mockResolvedValue({ ...source, scanState: 'FAILED' });

    await service().retryScan(principal, projectId, sourceId, 'scan-key-0003');

    expect(scanner.scan).not.toHaveBeenCalled();
    expect(store.completeScanRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        scan: expect.objectContaining({
          state: 'FAILED',
          reason: 'Stored object lineage did not match intake metadata.',
        }),
      }),
    );
  });

  it('rotates the exact interrupted scan token before recovery and completes only that claim', async () => {
    const before = new Date('2026-08-30T13:00:00.000Z');
    const interrupted = {
      ...pending(),
      status: 'QUARANTINED' as const,
      uploadState: 'SCANNING' as const,
      scanState: 'PENDING' as const,
      mediaType: 'text/plain' as const,
      byteLength: 16,
      sha256: 'a'.repeat(64),
      objectVersion: 'v1',
      storageEtag: 'complete-etag',
      scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
    };
    const claimed = {
      ...interrupted,
      scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000009',
    };
    store.listRecoverable.mockResolvedValue([interrupted]);
    store.claimScanRecovery.mockResolvedValue(claimed);

    await expect(service().reconcileInterruptedUploads(before)).resolves.toBe(1);

    expect(store.claimScanRecovery).toHaveBeenCalledWith({
      organizationId,
      projectId,
      sourceId,
      expectedScanAttemptId: interrupted.scanAttemptId,
      before,
    });
    expect(scanner.scan).toHaveBeenCalledWith(
      expect.objectContaining({
        objectKey: claimed.objectKey,
        objectVersion: claimed.objectVersion,
        sha256: claimed.sha256,
      }),
    );
    expect(store.recordReconciledScan).toHaveBeenCalledWith(
      expect.objectContaining({ scanAttemptId: claimed.scanAttemptId }),
    );
  });

  it('skips a recovery scan when another worker already rotated the attempt token', async () => {
    const interrupted = {
      ...pending(),
      status: 'QUARANTINED' as const,
      uploadState: 'SCANNING' as const,
      scanState: 'PENDING' as const,
      scanAttemptId: '018f4d9a-7b2c-7e31-8f43-100000000008',
    };
    store.listRecoverable.mockResolvedValue([interrupted]);
    store.claimScanRecovery.mockResolvedValue(null);

    await expect(service().reconcileInterruptedUploads(new Date())).resolves.toBe(0);
    expect(scanner.scan).not.toHaveBeenCalled();
    expect(store.recordReconciledScan).not.toHaveBeenCalled();
  });

  it('keeps a failed multipart abort recoverable instead of overwriting duplicate state', async () => {
    const source = pending();
    store.beginContent.mockResolvedValue({ kind: 'STARTED', source });
    store.prepareContent.mockResolvedValue({
      kind: 'DUPLICATE_PENDING',
      canonicalId: '018f4d9a-7b2c-7e31-8f43-100000000099',
    });
    objects.abort.mockRejectedValue(new Error('synthetic abort outage'));

    await expect(
      service().uploadContent(
        principal,
        projectId,
        sourceId,
        'content-key-0006',
        16,
        null,
        (async function* () {
          yield Buffer.from('synthetic source');
        })(),
      ),
    ).rejects.toThrow(/abort outage/u);
    expect(store.recordDuplicate).not.toHaveBeenCalled();
    expect(store.failContent).not.toHaveBeenCalled();
  });
});
