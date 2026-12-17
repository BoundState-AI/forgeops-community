// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../infrastructure/database/prisma.service', () => ({
  Prisma: { join: vi.fn(), sql: vi.fn() },
  PrismaService: Symbol('PrismaService'),
}));

import type { PolicyService } from '../policy/policy.service';
import type { SourceObjectStore } from '../source-intake/source-intake.ports';
import type {
  AcceptedCanonicalizationSource,
  SourceCanonicalizationStore,
  SourceCanonicalizationSummary,
} from './prisma-source-canonicalization.store';
import {
  SourceCanonicalizationError,
  type CanonicalizedSource,
} from './source-canonicalization.contract';
import type { SourceCanonicalizationParserRegistry } from './source-canonicalization.registry';
import {
  SourceCanonicalizationService,
  SOURCE_CANONICALIZATION_READ_TIMEOUT_MS,
} from './source-canonicalization.service';

const organizationId = '018f4d9a-7b2c-7e31-8f43-100000000001';
const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const personId = '018f4d9a-7b2c-7e31-8f43-100000000003';
const sessionId = '018f4d9a-7b2c-7e31-8f43-100000000004';
const sourceIntakeId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const documentRevisionId = '018f4d9a-7b2c-7e31-8f43-100000000006';
const bytes = new TextEncoder().encode('Synthetic requirement shall be traceable.');
const sourceSha256 = createHash('sha256').update(bytes).digest('hex');
const principal = {
  organizationId,
  personId,
  sessionId,
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
} as AuthenticatedPrincipal;

function source(): AcceptedCanonicalizationSource {
  return {
    id: sourceIntakeId,
    organizationId,
    projectId,
    extension: 'txt',
    mediaType: 'text/plain',
    byteLength: bytes.byteLength,
    pageCount: null,
    sha256: sourceSha256,
    bucket: 'synthetic-source-bucket',
    objectKey: `organizations/${organizationId}/projects/${projectId}/source-intakes/${sourceIntakeId}/original`,
    objectVersion: 'synthetic-object-version-1',
    storageEtag: 'synthetic-etag-1',
    canonicalDocumentRevisionId: null,
  };
}

function canonical(): CanonicalizedSource {
  return {
    originalSourceFileSha256: sourceSha256,
    canonicalContentSha256: sourceSha256,
    canonicalText: new TextDecoder().decode(bytes),
    canonicalBytes: bytes,
    parserId: 'forgeops.tail02.text',
    parserVersion: '1.0.0',
    ocrDisposition: 'NOT_APPLICABLE',
    ocrProvenance: null,
    accountingKind: 'LINE',
    accounting: [{ ordinal: 0, label: 'line:1', state: 'TEXT', partCount: 1 }],
    sourceMap: [
      {
        ordinal: 0,
        unitOrdinal: 0,
        canonicalByteStart: 0,
        canonicalByteEnd: bytes.byteLength,
        locator: { kind: 'TEXT', line: 1 },
      },
    ],
  };
}

function summary(state: 'SUCCEEDED' | 'QUARANTINED'): SourceCanonicalizationSummary {
  const documentRevision = {
    id: documentRevisionId,
    documentId: '018f4d9a-7b2c-7e31-8f43-100000000009',
    documentNumber: 'SYN-001',
    title: 'Synthetic source',
    revisionLabel: 'A',
    state: 'DRAFT' as const,
    version: 1,
  };
  return {
    id: '018f4d9a-7b2c-7e31-8f43-100000000007',
    projectId,
    sourceIntakeId,
    state,
    originalSourceFileSha256: sourceSha256,
    parserId: state === 'SUCCEEDED' ? 'forgeops.tail02.text' : null,
    parserVersion: state === 'SUCCEEDED' ? '1.0.0' : null,
    failureCode: state === 'QUARANTINED' ? 'CORRUPT_SOURCE' : null,
    artifact:
      state === 'SUCCEEDED'
        ? {
            id: '018f4d9a-7b2c-7e31-8f43-100000000008',
            projectId,
            sourceIntakeId,
            documentRevision,
            originalSourceFileSha256: sourceSha256,
            canonicalContentSha256: sourceSha256,
            parserId: 'forgeops.tail02.text',
            parserVersion: '1.0.0',
            formatVersion: 'forge-canonical-text/v1',
            encoding: 'UTF-8',
            unicodeNormalization: 'NFC',
            lineEndingRule: 'LF',
            ocrDisposition: 'NOT_APPLICABLE',
            ocrProvenance: null,
            accountingKind: 'LINE',
            accountingUnitCount: 1,
            sourceMapSpanCount: 1,
            createdByPersonId: personId,
            createdAt: '2026-09-04T12:00:00.000Z',
          }
        : null,
    createdByPersonId: personId,
    createdAt: '2026-09-04T12:00:00.000Z',
  };
}

describe('SourceCanonicalizationService', () => {
  const store = {
    findAcceptedSource: vi.fn(),
    beginOperation: vi.fn(),
    release: vi.fn(),
    persistTerminal: vi.fn(),
    listTerminal: vi.fn(),
  };
  const objects = {
    head: vi.fn(),
    openRead: vi.fn(),
  };
  const parsers = {
    profile: {
      id: 'forgeops.tail02.canonicalization',
      version: '1.0.0',
      digest: '6f46b900c599a5cb670973cd3a777c0e5d64dd2d6a2986da1570cef9d0c3f339',
    },
    parserFor: vi.fn(),
    canonicalize: vi.fn(),
  };
  const policy = { authorize: vi.fn() };

  function service(): SourceCanonicalizationService {
    return new SourceCanonicalizationService(
      store as unknown as SourceCanonicalizationStore,
      objects as unknown as SourceObjectStore,
      parsers as unknown as SourceCanonicalizationParserRegistry,
      policy as unknown as PolicyService,
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    store.beginOperation.mockResolvedValue({
      kind: 'STARTED',
      startedAt: new Date('2026-09-04T12:00:00Z'),
    });
    store.findAcceptedSource.mockResolvedValue(source());
    store.persistTerminal.mockImplementation(async (write) => ({
      kind: 'CREATED',
      summary: summary(write.outcome.state),
    }));
    store.listTerminal.mockResolvedValue({ items: [], complete: true });
    objects.head.mockResolvedValue({
      exists: true,
      byteLength: bytes.byteLength,
      etag: 'synthetic-etag-1',
      objectVersion: 'synthetic-object-version-1',
    });
    objects.openRead.mockResolvedValue(chunks(bytes.subarray(0, 9), bytes.subarray(9)));
    parsers.parserFor.mockReturnValue({ id: 'forgeops.tail02.text', version: '1.0.0' });
    parsers.canonicalize.mockResolvedValue(canonical());
  });

  it('releases only an exact artifact/version command and derives source authority on the server', async () => {
    const result = summary('SUCCEEDED');
    const artifact = result.artifact;
    if (!artifact) throw new Error('The synthetic successful result requires an artifact.');
    artifact.documentRevision.state = 'RELEASED';
    store.release.mockResolvedValue(result);
    const request = { canonicalSourceArtifactId: artifact.id, expectedDocumentVersion: 1 };
    await expect(
      service().release(principal, projectId, sourceIntakeId, request, 'release-key-0001'),
    ).resolves.toMatchObject({
      attempt: { artifact: { documentRevision: { state: 'RELEASED' } } },
    });
    expect(store.release).toHaveBeenCalledWith(
      expect.objectContaining({
        ...request,
        source: source(),
        actorPersonId: personId,
        createdSessionId: sessionId,
      }),
    );
    await expect(
      service().release(
        principal,
        projectId,
        sourceIntakeId,
        { ...request, approved: true },
        'release-key-0002',
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(store.release).toHaveBeenCalledOnce();
  });

  it.each(['head', 'open', 'read'] as const)(
    'cancels a hanging %s phase and never persists a late success',
    async (phase) => {
      vi.useFakeTimers();
      try {
        store.persistTerminal.mockImplementation(async () => ({
          kind: 'CREATED',
          summary: {
            ...summary('QUARANTINED'),
            state: 'RETRYABLE',
            failureCode: 'SOURCE_OBJECT_UNAVAILABLE',
          },
        }));
        let observedSignal: AbortSignal | undefined;
        let finishHead: (value: Awaited<ReturnType<SourceObjectStore['head']>>) => void = () =>
          undefined;
        let finishOpen: (value: AsyncIterable<Uint8Array>) => void = () => undefined;
        let finishRead: (value: IteratorResult<Uint8Array>) => void = () => undefined;
        const close = vi.fn(async () => ({ done: true as const, value: undefined }));
        const hanging = {
          [Symbol.asyncIterator]: () => ({
            next: () =>
              new Promise<IteratorResult<Uint8Array>>((resolve) => {
                finishRead = resolve;
              }),
            return: close,
          }),
        };
        const head = {
          exists: true,
          byteLength: bytes.byteLength,
          etag: source().storageEtag,
          objectVersion: source().objectVersion,
        };
        objects.head.mockImplementation(async (input: Parameters<SourceObjectStore['head']>[0]) => {
          observedSignal = input.signal;
          return phase === 'head'
            ? new Promise((resolve) => {
                finishHead = resolve;
              })
            : head;
        });
        objects.openRead.mockImplementation(async () =>
          phase === 'open'
            ? new Promise((resolve) => {
                finishOpen = resolve;
              })
            : hanging,
        );
        const pending = service().create(
          principal,
          projectId,
          { sourceIntakeId, documentRevisionId },
          'deadline-key-0001',
        );
        const result = expect(pending).resolves.toMatchObject({ outcome: 'RETRYABLE' });
        await vi.advanceTimersByTimeAsync(SOURCE_CANONICALIZATION_READ_TIMEOUT_MS + 1);
        await result;
        expect(observedSignal?.aborted).toBe(true);
        expect(store.persistTerminal).toHaveBeenCalledWith(
          expect.objectContaining({
            outcome: { state: 'RETRYABLE', failureCode: 'SOURCE_OBJECT_UNAVAILABLE' },
          }),
        );
        if (phase === 'read') expect(close).toHaveBeenCalledOnce();
        finishHead(head);
        const lateBody = Readable.from([bytes]);
        finishOpen(lateBody);
        finishRead({ done: false, value: bytes });
        await vi.runAllTimersAsync();
        if (phase === 'open') expect(lateBody.destroyed).toBe(true);
        else lateBody.destroy();
        if (phase === 'head') expect(objects.openRead).not.toHaveBeenCalled();
        expect(parsers.canonicalize).not.toHaveBeenCalled();
        expect(store.persistTerminal).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('rejects mixed, missing, or authority-bearing request bodies before object access', async () => {
    const invalid = [
      { sourceIntakeId },
      {
        sourceIntakeId,
        documentRevisionId,
        document: { documentNumber: 'SYN-001', title: 'Synthetic', revisionLabel: 'A' },
      },
      { sourceIntakeId, documentRevisionId, sourceText: 'caller-controlled' },
      { sourceIntakeId, documentRevisionId, sha256: sourceSha256 },
      { sourceIntakeId, documentRevisionId, storageObjectVersion: 'caller-version' },
      { sourceIntakeId, documentRevisionId, idempotencyKey: 'body-key-is-forbidden' },
    ];

    for (const body of invalid) {
      await expect(
        service().create(principal, projectId, body, 'canonicalization-key-0001'),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    }
    expect(store.findAcceptedSource).not.toHaveBeenCalled();
    expect(objects.head).not.toHaveBeenCalled();
  });

  it('uses only server-derived object authority, verifies the streamed digest, then persists', async () => {
    const databaseStartedAt = new Date('2026-09-04T11:57:00.123Z');
    store.beginOperation.mockResolvedValue({ kind: 'STARTED', startedAt: databaseStartedAt });
    const order: string[] = [];
    store.findAcceptedSource.mockImplementation(async () => {
      order.push('source');
      return source();
    });
    objects.head.mockImplementation(async () => {
      order.push('head');
      return {
        exists: true,
        byteLength: bytes.byteLength,
        etag: 'synthetic-etag-1',
        objectVersion: 'synthetic-object-version-1',
      };
    });
    objects.openRead.mockImplementation(async () => {
      order.push('read');
      return chunks(bytes);
    });
    parsers.canonicalize.mockImplementation(async () => {
      order.push('parse');
      return canonical();
    });
    store.persistTerminal.mockImplementation(async () => {
      order.push('persist');
      return { kind: 'CREATED', summary: summary('SUCCEEDED') };
    });

    const result = await service().create(
      principal,
      projectId,
      { sourceIntakeId, documentRevisionId },
      'canonicalization-key-0001',
    );

    expect(order).toEqual(['source', 'head', 'read', 'parse', 'persist']);
    expect(objects.head).toHaveBeenCalledWith({
      bucket: 'synthetic-source-bucket',
      objectKey: source().objectKey,
      objectVersion: 'synthetic-object-version-1',
      signal: expect.any(AbortSignal),
    });
    expect(parsers.canonicalize).toHaveBeenCalledWith(
      expect.objectContaining({
        bytes,
        expectedByteLength: bytes.byteLength,
        expectedSha256: sourceSha256,
      }),
    );
    expect(store.persistTerminal).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: 'canonicalization-key-0001',
        document: { kind: 'BIND', documentRevisionId },
        startedAt: databaseStartedAt,
        parser: { id: 'forgeops.tail02.text', version: '1.0.0' },
        outcome: expect.objectContaining({ state: 'SUCCEEDED' }),
      }),
    );
    expect(result).toEqual({ outcome: 'SUCCEEDED', attempt: summary('SUCCEEDED') });
    expect(JSON.stringify(result)).not.toMatch(
      /bucket|objectKey|objectVersion|storageEtag|session|fingerprint|canonicalText|"sourceMap"|"accounting"/u,
    );
  });

  it('records a typed pre-binding quarantine for exact-head or streamed-digest mismatch', async () => {
    objects.head.mockResolvedValueOnce({
      exists: true,
      byteLength: bytes.byteLength,
      etag: 'changed-etag',
      objectVersion: 'synthetic-object-version-1',
    });

    await service().create(
      principal,
      projectId,
      {
        sourceIntakeId,
        document: { documentNumber: 'SYN-001', title: 'Synthetic', revisionLabel: 'A' },
      },
      'canonicalization-key-0001',
    );
    expect(store.persistTerminal).toHaveBeenLastCalledWith(
      expect.objectContaining({
        parser: null,
        outcome: { state: 'QUARANTINED', failureCode: 'SOURCE_OBJECT_MISMATCH' },
      }),
    );
    expect(objects.openRead).not.toHaveBeenCalled();
    expect(parsers.canonicalize).not.toHaveBeenCalled();

    vi.clearAllMocks();
    store.findAcceptedSource.mockResolvedValue(source());
    store.persistTerminal.mockResolvedValue({ kind: 'CREATED', summary: summary('QUARANTINED') });
    objects.head.mockResolvedValue({
      exists: true,
      byteLength: bytes.byteLength,
      etag: 'synthetic-etag-1',
      objectVersion: 'synthetic-object-version-1',
    });
    objects.openRead.mockResolvedValue(chunks(new Uint8Array(bytes.byteLength).fill(1)));
    parsers.parserFor.mockReturnValue({ id: 'forgeops.tail02.text', version: '1.0.0' });

    await service().create(
      principal,
      projectId,
      { sourceIntakeId, documentRevisionId },
      'canonicalization-key-0002',
    );
    expect(store.persistTerminal).toHaveBeenLastCalledWith(
      expect.objectContaining({
        parser: null,
        outcome: { state: 'QUARANTINED', failureCode: 'SOURCE_DIGEST_MISMATCH' },
      }),
    );
  });

  it('passes a validated source filter to the authorized store and rejects invalid queries', async () => {
    await service().list(principal, projectId, { sourceIntakeIds: sourceIntakeId });
    expect(store.listTerminal).toHaveBeenCalledWith({
      organizationId,
      projectId,
      actorPersonId: principal.personId,
      sourceIntakeIds: [sourceIntakeId],
    });
    store.listTerminal.mockClear();
    await expect(
      service().list(principal, projectId, { sourceIntakeIds: 'invalid' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(store.listTerminal).not.toHaveBeenCalled();
  });

  it('retains only allowlisted parser failures and lists terminal safe summaries', async () => {
    parsers.canonicalize.mockRejectedValue(
      new SourceCanonicalizationError('ENCRYPTED_SOURCE', 'provider details are private'),
    );
    store.listTerminal.mockResolvedValue({ items: [summary('QUARANTINED')], complete: true });

    await service().create(
      principal,
      projectId,
      { sourceIntakeId, documentRevisionId },
      'canonicalization-key-0001',
    );
    expect(store.persistTerminal).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcome: { state: 'QUARANTINED', failureCode: 'ENCRYPTED_SOURCE' },
      }),
    );
    await expect(service().list(principal, projectId)).resolves.toEqual({
      items: [summary('QUARANTINED')],
      complete: true,
    });
    expect(policy.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'tailoring.source_intake.read' }),
    );
  });
  it('replays persisted pending or terminal state without reading storage or running a parser', async () => {
    store.beginOperation.mockResolvedValue({
      kind: 'REPLAYED',
      summary: { ...summary('QUARANTINED'), state: 'PENDING', failureCode: null },
    });
    await expect(
      service().create(
        principal,
        projectId,
        { sourceIntakeId, documentRevisionId },
        'canonicalization-key-0001',
      ),
    ).resolves.toMatchObject({ outcome: 'REPLAYED', attempt: { state: 'PENDING' } });
    expect(objects.head).not.toHaveBeenCalled();
    expect(parsers.canonicalize).not.toHaveBeenCalled();
    expect(store.persistTerminal).not.toHaveBeenCalled();
  });

  it.each([
    ['storage', 'RETRYABLE', 'SOURCE_OBJECT_UNAVAILABLE'],
    ['engine', 'FAILED', 'ENGINE_FAILURE'],
  ] as const)('persists the explicit %s failure class', async (kind, state, failureCode) => {
    if (kind === 'storage') objects.head.mockRejectedValue(new Error('private bucket details'));
    else parsers.canonicalize.mockRejectedValue(new Error('private engine details'));
    store.persistTerminal.mockImplementation(async () => ({
      kind: 'CREATED',
      summary: { ...summary('QUARANTINED'), state, failureCode },
    }));
    const result = await service().create(
      principal,
      projectId,
      { sourceIntakeId, documentRevisionId },
      'canonicalization-key-0001',
    );
    expect(result.attempt).toMatchObject({ state, failureCode, artifact: null });
    expect(store.persistTerminal).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: { state, failureCode } }),
    );
    expect(JSON.stringify(result)).not.toContain('private');
  });
});

async function* chunks(...values: Uint8Array[]): AsyncIterable<Uint8Array> {
  for (const value of values) yield value;
}
