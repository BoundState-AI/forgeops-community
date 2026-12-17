// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { canonicalizeSourceText } from './canonical-source';
import { ExtractionStore } from './extraction.store';

const ORG = '0190f000-0000-7000-8000-000000000001';
const PERSON = '0190f000-0000-7000-8000-000000000021';
const SESSION = '0190f000-0000-7000-8000-000000000031';
const REVISION = '0190f000-0000-7000-8000-0000000000d6';
const ARTIFACT = '0190f000-0000-7000-8000-0000000000e1';
const RUN = '0190f000-0000-7000-8000-0000000000f1';
const ORIGINAL_SHA = 'a'.repeat(64);
const FINGERPRINT = 'b'.repeat(64);
const FIXED = new Date('2026-08-04T18:00:00.000Z');
const SOURCE = 'Materials shall meet the threshold of 10 kPa before acceptance.';

function runRow(overrides: Record<string, unknown> = {}) {
  const canonical = canonicalizeSourceText(SOURCE);
  return {
    id: RUN,
    organizationId: ORG,
    documentRevisionId: REVISION,
    canonicalSourceArtifactId: ARTIFACT,
    originalSourceFileSha256: ORIGINAL_SHA,
    canonicalContentSha256: canonical.contentSha256,
    jobFingerprint: FINGERPRINT,
    contractVersion: 'forgeops.oracle-extraction/v1',
    jobType: 'requirement_extraction',
    rulePackName: 'synthetic-rules',
    rulePackVersion: '1',
    rulePackDigest: 'c'.repeat(64),
    analysisOptions: {},
    providerKind: 'FAKE',
    externalJobId: null,
    state: 'PENDING',
    failureCode: null,
    candidateSetDigest: null,
    requestedByPersonId: PERSON,
    createdAt: FIXED,
    completedAt: null,
    ...overrides,
  };
}

function createWrite() {
  const canonical = canonicalizeSourceText(SOURCE);
  return {
    organizationId: ORG,
    actorPersonId: PERSON,
    actorSessionId: SESSION,
    documentRevisionId: REVISION,
    canonicalSourceArtifactId: ARTIFACT,
    originalSourceFileSha256: ORIGINAL_SHA,
    canonicalContentSha256: canonical.contentSha256,
    jobFingerprint: FINGERPRINT,
    contractVersion: 'forgeops.oracle-extraction/v1' as const,
    jobType: 'requirement_extraction' as const,
    rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
    analysisOptions: {},
    providerKind: 'FAKE' as const,
  };
}

describe('ExtractionStore', () => {
  let audit: { record: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    audit = { record: vi.fn().mockResolvedValue(undefined) };
  });

  it('lists only the requested organization with deterministic bounded accounting', async () => {
    const findMany = vi.fn().mockResolvedValue([runRow()]);
    const count = vi.fn().mockResolvedValue(2);
    const prisma = {
      extractionRun: { findMany, count },
      $transaction: vi.fn(async (operations: readonly Promise<unknown>[]) =>
        Promise.all(operations),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.listRuns(ORG, { limit: 1, offset: 0 })).resolves.toMatchObject({
      items: [{ id: RUN, organizationId: ORG }],
      total: 2,
      limit: 1,
      offset: 0,
      hasMore: true,
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { organizationId: ORG },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: 0,
      take: 1,
    });
    expect(count).toHaveBeenCalledWith({ where: { organizationId: ORG } });
  });

  it('returns EXISTING when the fingerprint already has a durable run', async () => {
    const row = runRow({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) });
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ allowed: true }]),
      extractionRun: { findFirst: vi.fn().mockResolvedValue(row) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.createRun(createWrite())).resolves.toMatchObject({
      kind: 'EXISTING',
      run: { id: RUN, state: 'SUCCEEDED' },
      candidates: [],
    });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(transaction.$queryRaw).toHaveBeenCalledOnce();
    expect(transaction.$queryRaw.mock.invocationCallOrder[0] ?? Infinity).toBeLessThan(
      transaction.extractionRun.findFirst.mock.invocationCallOrder[0] ?? -Infinity,
    );
  });

  it('creates a PENDING run and audits the request', async () => {
    const row = runRow();
    const create = vi.fn().mockResolvedValue(row);
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ allowed: true }]),
      extractionRun: { create, findFirst: vi.fn().mockResolvedValue(null) },
    };
    const prisma = {
      extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn() },
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.createRun(createWrite())).resolves.toMatchObject({
      kind: 'CREATED',
      run: { id: RUN, state: 'PENDING' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ action: 'tailoring.extraction_runs.requested' }),
    );
  });

  it('returns the winning run when a concurrent create hits the fingerprint unique key', async () => {
    const winner = runRow({ state: 'RUNNING', externalJobId: 'fake-1' });
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ allowed: true }]),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(winner),
      },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const prisma = {
      $transaction: vi
        .fn()
        .mockRejectedValueOnce({ code: 'P2002' })
        .mockImplementationOnce((callback: (value: typeof transaction) => unknown) =>
          callback(transaction),
        ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.createRun(createWrite())).resolves.toMatchObject({
      kind: 'EXISTING',
      run: { externalJobId: 'fake-1' },
    });
    expect(transaction.$queryRaw).toHaveBeenCalledOnce();
  });

  it.each([false, null, undefined])(
    'refuses create and replay before returning any run when locked authority is %s',
    async (allowed) => {
      const transaction = {
        $queryRaw: vi.fn().mockResolvedValue([{ allowed }]),
        extractionRun: { findFirst: vi.fn().mockResolvedValue(runRow()), create: vi.fn() },
      };
      const prisma = {
        $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
          callback(transaction),
        ),
      };
      const store = new ExtractionStore(
        prisma as unknown as PrismaService,
        audit as unknown as AuditService,
      );
      await expect(store.createRun(createWrite())).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(transaction.extractionRun.findFirst).not.toHaveBeenCalled();
      expect(transaction.extractionRun.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('rejects a fingerprint whose persisted artifact pins differ from this authorized request', async () => {
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ allowed: true }]),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(runRow({ canonicalSourceArtifactId: REVISION })),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(store.createRun(createWrite())).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rechecks revoked authority on the unique-collision winner-read transaction', async () => {
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ allowed: false }]),
      extractionRun: { findFirst: vi.fn().mockResolvedValue(runRow()) },
    };
    const prisma = {
      $transaction: vi
        .fn()
        .mockRejectedValueOnce({ code: 'P2002' })
        .mockImplementationOnce((callback: (value: typeof transaction) => unknown) =>
          callback(transaction),
        ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(store.createRun(createWrite())).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(transaction.extractionRun.findFirst).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('marks a non-terminal run RUNNING and leaves terminal rows unchanged', async () => {
    const pending = runRow();
    const prisma = {
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(pending)
          .mockResolvedValueOnce({
            ...pending,
            state: 'SUCCEEDED',
            candidateSetDigest: 'd'.repeat(64),
            completedAt: FIXED,
          }),
        update: vi.fn().mockResolvedValue({ ...pending, state: 'RUNNING', externalJobId: 'ext-1' }),
      },
      requirementCandidate: { findMany: vi.fn() },
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.markRunning(ORG, RUN, 'ext-1')).resolves.toMatchObject({
      state: 'RUNNING',
      externalJobId: 'ext-1',
    });
    await expect(store.markRunning(ORG, RUN, 'ext-2')).resolves.toMatchObject({
      state: 'SUCCEEDED',
    });
    expect(prisma.extractionRun.update).toHaveBeenCalledTimes(1);
  });

  it('admits exact spans, persists candidates, and completes the run', async () => {
    const canonical = canonicalizeSourceText(SOURCE);
    const verbatim = 'shall meet the threshold of 10 kPa';
    const byteStart = Buffer.from(canonical.content).indexOf(Buffer.from(verbatim, 'utf8'));
    const proposal = {
      claimedSourceTag: '4.1',
      claimedVerbatimText: verbatim,
      byteStart,
      byteEnd: byteStart + Buffer.byteLength(verbatim, 'utf8'),
      sourceModality: 'shall' as string | null,
      parentSourceTag: null as string | null,
      locator: { page: 1, section: '4.1', additional: {} },
      confidence: 0.5,
    };
    const pending = runRow({ state: 'RUNNING', externalJobId: 'ext-1' });
    const candidateRow = {
      id: '0190f000-0000-7000-8000-0000000000aa',
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      claimedSourceTag: proposal.claimedSourceTag,
      claimedVerbatimText: proposal.claimedVerbatimText,
      byteStart: proposal.byteStart,
      byteEnd: proposal.byteEnd,
      sourceModality: proposal.sourceModality,
      parentSourceTag: null,
      locatorPage: 1,
      locatorSection: '4.1',
      locatorAdditional: null,
      confidence: '0.5',
      candidateDigest: 'e'.repeat(64),
      createdAt: FIXED,
    };
    const completed = {
      ...pending,
      state: 'SUCCEEDED',
      candidateSetDigest: 'f'.repeat(64),
      completedAt: FIXED,
    };
    const transaction = {
      requirementCandidate: { create: vi.fn().mockResolvedValue(candidateRow) },
      extractionRun: { update: vi.fn().mockResolvedValue(completed) },
    };
    const prisma = {
      extractionRun: { findFirst: vi.fn().mockResolvedValue(pending) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    const result = await store.completeRun({
      organizationId: ORG,
      extractionRunId: RUN,
      externalJobId: 'ext-1',
      canonicalBytes: canonical.content,
      proposals: [proposal],
      actorPersonId: PERSON,
      actorSessionId: null,
    });

    expect(result.kind).toBe('COMPLETED');
    if (result.kind === 'COMPLETED') {
      expect(result.candidates).toHaveLength(1);
      expect(result.run.state).toBe('SUCCEEDED');
    }
    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ action: 'tailoring.extraction_runs.completed' }),
    );
  });

  it('fails the run on SOURCE_TEXT_MISMATCH without inserting candidates', async () => {
    const canonical = canonicalizeSourceText(SOURCE);
    const verbatim = 'shall meet the threshold of 10 kPa';
    const byteStart = Buffer.from(canonical.content).indexOf(Buffer.from(verbatim, 'utf8'));
    const pending = runRow({ state: 'RUNNING', externalJobId: 'ext-1' });
    const failed = {
      ...pending,
      state: 'FAILED',
      failureCode: 'SOURCE_TEXT_MISMATCH',
      completedAt: FIXED,
    };
    const transaction = {
      extractionRun: { update: vi.fn().mockResolvedValue(failed) },
    };
    const prisma = {
      extractionRun: {
        findFirst: vi.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce(pending),
      },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    const result = await store.completeRun({
      organizationId: ORG,
      extractionRunId: RUN,
      externalJobId: 'ext-1',
      canonicalBytes: canonical.content,
      proposals: [
        {
          claimedSourceTag: '4.1',
          claimedVerbatimText: 'shall meet the threshold of 12 kPa',
          byteStart,
          byteEnd: byteStart + Buffer.byteLength(verbatim, 'utf8'),
          sourceModality: 'shall',
          parentSourceTag: null,
          locator: { page: null, section: null, additional: {} },
          confidence: 0.99,
        },
      ],
      actorPersonId: PERSON,
      actorSessionId: null,
    });

    expect(result.kind).toBe('SOURCE_TEXT_MISMATCH');

    // If the failure write cannot load the run, surface NOT_FOUND rather than
    // inventing a terminal outcome.
    const missingOnFail = {
      extractionRun: {
        findFirst: vi.fn().mockResolvedValueOnce(pending).mockResolvedValueOnce(null),
      },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    };
    const missingStore = new ExtractionStore(
      missingOnFail as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      missingStore.completeRun({
        organizationId: ORG,
        extractionRunId: RUN,
        externalJobId: 'ext-1',
        canonicalBytes: canonicalizeSourceText(SOURCE).content,
        proposals: [
          {
            claimedSourceTag: '4.1',
            claimedVerbatimText: 'shall meet the threshold of 12 kPa',
            byteStart,
            byteEnd: byteStart + Buffer.byteLength(verbatim, 'utf8'),
            sourceModality: 'shall',
            parentSourceTag: null,
            locator: { page: null, section: null, additional: {} },
            confidence: 0.99,
          },
        ],
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
  });

  it('returns ALREADY_TERMINAL without rewriting completed results', async () => {
    const terminal = runRow({
      state: 'SUCCEEDED',
      candidateSetDigest: 'd'.repeat(64),
      completedAt: FIXED,
    });
    const prisma = {
      extractionRun: { findFirst: vi.fn().mockResolvedValue(terminal) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(
      store.completeRun({
        organizationId: ORG,
        extractionRunId: RUN,
        externalJobId: 'ext-1',
        canonicalBytes: canonicalizeSourceText(SOURCE).content,
        proposals: [],
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'ALREADY_TERMINAL' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('fails and cancels non-terminal runs, and no-ops terminal ones', async () => {
    const pending = runRow({ state: 'RUNNING', externalJobId: 'ext-1' });
    const failed = {
      ...pending,
      state: 'FAILED',
      failureCode: 'PROVIDER_UNAVAILABLE',
      completedAt: FIXED,
    };
    const cancelled = { ...pending, state: 'CANCELLED', completedAt: FIXED };
    const terminal = runRow({
      state: 'SUCCEEDED',
      candidateSetDigest: 'd'.repeat(64),
      completedAt: FIXED,
    });

    const failTransaction = {
      extractionRun: { update: vi.fn().mockResolvedValue(failed) },
    };
    const cancelTransaction = {
      extractionRun: { update: vi.fn().mockResolvedValue(cancelled) },
    };
    const prisma = {
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(pending)
          .mockResolvedValueOnce(terminal)
          .mockResolvedValueOnce(pending)
          .mockResolvedValueOnce(terminal),
        update: vi.fn(),
      },
      requirementCandidate: { findMany: vi.fn() },
      $transaction: vi
        .fn()
        .mockImplementationOnce(async (callback: (value: typeof failTransaction) => unknown) =>
          callback(failTransaction),
        )
        .mockImplementationOnce(async (callback: (value: typeof cancelTransaction) => unknown) =>
          callback(cancelTransaction),
        ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(
      store.failRun({
        organizationId: ORG,
        extractionRunId: RUN,
        failureCode: 'PROVIDER_UNAVAILABLE',
        externalJobId: 'ext-1',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ state: 'FAILED' });

    await expect(
      store.failRun({
        organizationId: ORG,
        extractionRunId: RUN,
        failureCode: 'PROVIDER_UNAVAILABLE',
        externalJobId: 'ext-1',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ state: 'SUCCEEDED' });

    await expect(store.cancelRun(ORG, RUN, PERSON, null)).resolves.toMatchObject({
      state: 'CANCELLED',
    });
    await expect(store.cancelRun(ORG, RUN, PERSON, null)).resolves.toMatchObject({
      state: 'SUCCEEDED',
    });
  });

  it('returns null for missing runs and empty candidate lists', async () => {
    const prisma = {
      extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.findRun(ORG, RUN)).resolves.toBeNull();
    await expect(store.findRunByFingerprint(ORG, FINGERPRINT)).resolves.toBeNull();

    const withMixedConfidence = {
      extractionRun: { findFirst: vi.fn() },
      requirementCandidate: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: '0190f000-0000-7000-8000-0000000000ab',
            organizationId: ORG,
            extractionRunId: RUN,
            ordinal: 0,
            claimedSourceTag: '4.1',
            claimedVerbatimText: 'text',
            byteStart: 0,
            byteEnd: 4,
            sourceModality: null,
            parentSourceTag: null,
            locatorPage: null,
            locatorSection: null,
            locatorAdditional: null,
            confidence: 0.25,
            candidateDigest: '1'.repeat(64),
            createdAt: FIXED,
          },
          {
            id: '0190f000-0000-7000-8000-0000000000ac',
            organizationId: ORG,
            extractionRunId: RUN,
            ordinal: 1,
            claimedSourceTag: '4.2',
            claimedVerbatimText: 'more',
            byteStart: 5,
            byteEnd: 9,
            sourceModality: null,
            parentSourceTag: null,
            locatorPage: null,
            locatorSection: null,
            locatorAdditional: {},
            confidence: { toNumber: () => 0.75 },
            candidateDigest: '2'.repeat(64),
            createdAt: FIXED,
          },
        ]),
      },
    };
    const mixedStore = new ExtractionStore(
      withMixedConfidence as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(mixedStore.listCandidates(ORG, RUN)).resolves.toMatchObject([
      { confidence: 0.25 },
      { confidence: 0.75 },
    ]);

    await expect(store.listCandidates(ORG, RUN)).resolves.toEqual([]);
    await expect(store.markRunning(ORG, RUN, 'ext')).resolves.toBeNull();
    await expect(
      store.completeRun({
        organizationId: ORG,
        extractionRunId: RUN,
        externalJobId: null,
        canonicalBytes: canonicalizeSourceText(SOURCE).content,
        proposals: [],
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
    await expect(
      store.failRun({
        organizationId: ORG,
        extractionRunId: RUN,
        failureCode: 'PROVIDER_UNAVAILABLE',
        externalJobId: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toBeNull();
    await expect(store.cancelRun(ORG, RUN, PERSON, null)).resolves.toBeNull();
  });

  it('rethrows non-unique create failures and unique collisions without a winner', async () => {
    const operational = new Error('database unavailable');
    const prisma = {
      extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn() },
      $transaction: vi.fn().mockRejectedValue(operational),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(store.createRun(createWrite())).rejects.toBe(operational);

    const unique = {
      extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn().mockRejectedValue({ code: 'P2002' }),
    };
    const uniqueStore = new ExtractionStore(
      unique as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(uniqueStore.createRun(createWrite())).rejects.toEqual({ code: 'P2002' });
  });

  it('records append-only ACCEPT dispositions only while SUCCEEDED', async () => {
    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const dispositionRow = {
      id: '0190f000-0000-7000-8000-0000000000bb',
      organizationId: ORG,
      requirementCandidateId: candidateId,
      kind: 'ACCEPT',
      selectedByteStart: null,
      selectedByteEnd: null,
      rederivedVerbatimText: null,
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: null,
      reason: null,
      disposedByPersonId: PERSON,
      disposedAt: FIXED,
    };
    const transaction = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(runRow({ state: 'SUCCEEDED', completedAt: FIXED })),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidateDisposition: { create: vi.fn().mockResolvedValue(dispositionRow) },
    };
    const prisma = {
      requirementCandidate: {
        findFirst: vi.fn().mockResolvedValue({
          id: candidateId,
          organizationId: ORG,
          extractionRunId: RUN,
        }),
      },
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(
      store.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'ACCEPT',
        selectedByteStart: null,
        selectedByteEnd: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        rederivedVerbatimText: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'RECORDED', disposition: { kind: 'ACCEPT' } });

    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ action: 'tailoring.extraction_dispositions.recorded' }),
    );
    expect(transaction.$executeRaw).toHaveBeenCalled();

    await expect(
      store.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'REJECT',
        selectedByteStart: null,
        selectedByteEnd: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        rederivedVerbatimText: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'REJECT_REASON_REQUIRED' });

    await expect(
      store.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'REJECT',
        selectedByteStart: null,
        selectedByteEnd: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: '   ',
        rederivedVerbatimText: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'REJECT_REASON_REQUIRED' });

    transaction.extractionRun.findFirst.mockResolvedValueOnce(
      runRow({ state: 'PROMOTED', completedAt: FIXED }),
    );
    await expect(
      store.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'ACCEPT',
        selectedByteStart: null,
        selectedByteEnd: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        rederivedVerbatimText: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'RUN_NOT_REVIEWABLE', runState: 'PROMOTED' });
  });

  it('adds HUMAN_ENTERED candidates with next ordinal on SUCCEEDED runs', async () => {
    const candidateRow = {
      id: '0190f000-0000-7000-8000-0000000000cc',
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 1,
      candidateOrigin: 'HUMAN_ENTERED',
      claimedSourceTag: 'H-1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: {},
      confidence: 0,
      candidateDigest: '9'.repeat(64),
      createdAt: FIXED,
    };
    const transaction = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(runRow({ state: 'SUCCEEDED', completedAt: FIXED })),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: {
        findMany: vi.fn().mockResolvedValue([{ ordinal: 0 }]),
        create: vi.fn().mockResolvedValue(candidateRow),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(
      store.addHumanCandidate({
        organizationId: ORG,
        extractionRunId: RUN,
        proposal: {
          claimedSourceTag: 'H-1',
          claimedVerbatimText: 'shall meet the threshold of 10 kPa',
          byteStart: 10,
          byteEnd: 44,
          sourceModality: 'shall',
          parentSourceTag: null,
          locator: { page: null, section: null, additional: {} },
          confidence: 0,
        },
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({
      kind: 'CREATED',
      candidate: { candidateOrigin: 'HUMAN_ENTERED', ordinal: 1 },
    });
    expect(transaction.requirementCandidate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ candidateOrigin: 'HUMAN_ENTERED', ordinal: 1 }),
      }),
    );
  });

  it('Track B: findEmptyAttestation and attest empty refusal paths', async () => {
    const emptyPrisma = {
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const emptyStore = new ExtractionStore(
      emptyPrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(emptyStore.findEmptyAttestation(ORG, RUN)).resolves.toBeNull();

    const row = {
      id: '0190f000-0000-7000-8000-0000000000ea',
      organizationId: ORG,
      extractionRunId: RUN,
      rationale: 'present',
      attestedByPersonId: PERSON,
      attestedSessionId: null,
      attestedAt: FIXED,
    };
    emptyPrisma.extractionEmptyAttestation.findFirst.mockResolvedValueOnce(row);
    await expect(emptyStore.findEmptyAttestation(ORG, RUN)).resolves.toMatchObject({
      id: row.id,
      rationale: 'present',
    });

    const missingRunTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const missingStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof missingRunTxn) => unknown) =>
          callback(missingRunTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      missingStore.attestEmptyRun({
        organizationId: ORG,
        extractionRunId: RUN,
        rationale: 'missing run',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'NOT_FOUND' });

    const failedTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(
          runRow({
            state: 'FAILED',
            failureCode: 'PROVIDER_REJECTED',
            completedAt: FIXED,
          }),
        ),
      },
    };
    const failedStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof failedTxn) => unknown) =>
          callback(failedTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      failedStore.attestEmptyRun({
        organizationId: ORG,
        extractionRunId: RUN,
        rationale: 'failed run',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'RUN_NOT_ATTESTABLE', runState: 'FAILED' });

    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const candidateRow = {
      id: candidateId,
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: null,
      locatorPage: 1,
      locatorSection: '4.1',
      locatorAdditional: {},
      confidence: 0.5,
      candidateDigest: 'e'.repeat(64),
      createdAt: FIXED,
    };
    const acceptDisposition = {
      id: '0190f000-0000-7000-8000-0000000000d1',
      organizationId: ORG,
      requirementCandidateId: candidateId,
      kind: 'ACCEPT',
      selectedByteStart: null,
      selectedByteEnd: null,
      rederivedVerbatimText: null,
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: null,
      reason: null,
      disposedByPersonId: PERSON,
      disposedAt: FIXED,
    };
    const notEmptyTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([candidateRow]) },
      requirementCandidateDisposition: {
        findMany: vi.fn().mockResolvedValue([acceptDisposition]),
      },
    };
    const notEmptyStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof notEmptyTxn) => unknown) =>
          callback(notEmptyTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      notEmptyStore.attestEmptyRun({
        organizationId: ORG,
        extractionRunId: RUN,
        rationale: 'has accept',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'NOT_EMPTY_CORPUS' });

    // Already attested path
    const alreadyTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(row) },
    };
    const alreadyStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof alreadyTxn) => unknown) =>
          callback(alreadyTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      alreadyStore.attestEmptyRun({
        organizationId: ORG,
        extractionRunId: RUN,
        rationale: 'again',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'ALREADY_ATTESTED', attestation: { id: row.id } });

    // Human-add after attestation
    const humanFreezeTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(row) },
      requirementCandidate: { findMany: vi.fn(), create: vi.fn() },
    };
    const humanFreezeStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof humanFreezeTxn) => unknown) =>
          callback(humanFreezeTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      humanFreezeStore.addHumanCandidate({
        organizationId: ORG,
        extractionRunId: RUN,
        proposal: {
          claimedSourceTag: 'H-1',
          claimedVerbatimText: 'shall meet the threshold of 10 kPa',
          byteStart: 10,
          byteEnd: 44,
          sourceModality: 'shall',
          parentSourceTag: null,
          locator: { page: null, section: null, additional: {} },
          confidence: 0,
        },
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'ATTESTED_TERMINAL' });
  });

  it('Track B: empty promote requires attestation; attest freezes review writes', async () => {
    const emptyTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionPromotion: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      requirementCandidateDisposition: { findMany: vi.fn().mockResolvedValue([]) },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const emptyPrisma = {
      $transaction: vi.fn(async (callback: (value: typeof emptyTxn) => unknown) =>
        callback(emptyTxn),
      ),
    };
    const emptyStore = new ExtractionStore(
      emptyPrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      emptyStore.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'EMPTY_ATTESTATION_REQUIRED' });

    const attestationRow = {
      id: '0190f000-0000-7000-8000-0000000000ea',
      organizationId: ORG,
      extractionRunId: RUN,
      rationale: 'synthetic empty',
      attestedByPersonId: PERSON,
      attestedSessionId: null,
      attestedAt: FIXED,
    };
    const attestTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionEmptyAttestation: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(attestationRow),
      },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      requirementCandidateDisposition: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const attestPrisma = {
      $transaction: vi.fn(async (callback: (value: typeof attestTxn) => unknown) =>
        callback(attestTxn),
      ),
    };
    const attestStore = new ExtractionStore(
      attestPrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      attestStore.attestEmptyRun({
        organizationId: ORG,
        extractionRunId: RUN,
        rationale: 'synthetic empty',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'ATTESTED', attestation: { id: attestationRow.id } });
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'tailoring.extraction_runs.empty_attested',
        objectType: 'ExtractionEmptyAttestation',
      }),
    );

    // Promote after attestation: zero source rows, zero links, references attestation.
    const promoteTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
        update: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'PROMOTED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionPromotion: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async ({ data }) => ({
          ...data,
          promotedAt: FIXED,
        })),
      },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([]) },
      requirementCandidateDisposition: { findMany: vi.fn().mockResolvedValue([]) },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(attestationRow) },
      requirementSet: { create: vi.fn().mockResolvedValue({}) },
      sourceRequirement: { createMany: vi.fn() },
      extractionPromotionLink: { create: vi.fn() },
    };
    const promotePrisma = {
      $transaction: vi.fn(async (callback: (value: typeof promoteTxn) => unknown) =>
        callback(promoteTxn),
      ),
    };
    const promoteStore = new ExtractionStore(
      promotePrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      promoteStore.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({
      kind: 'PROMOTED',
      importedCount: 0,
      promotion: { emptyAttestationId: attestationRow.id },
    });
    expect(promoteTxn.sourceRequirement.createMany).not.toHaveBeenCalled();
    expect(promoteTxn.extractionPromotionLink.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'tailoring.extraction_runs.promoted',
        details: expect.objectContaining({
          emptyAttestationId: attestationRow.id,
          emptyPromotion: true,
          importedCount: 0,
        }),
      }),
    );

    // Disposition after attestation is terminal.
    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const freezeTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(attestationRow) },
      requirementCandidateDisposition: { create: vi.fn() },
    };
    const freezePrisma = {
      requirementCandidate: {
        findFirst: vi.fn().mockResolvedValue({
          id: candidateId,
          organizationId: ORG,
          extractionRunId: RUN,
        }),
      },
      $transaction: vi.fn(async (callback: (value: typeof freezeTxn) => unknown) =>
        callback(freezeTxn),
      ),
    };
    const freezeStore = new ExtractionStore(
      freezePrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      freezeStore.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'ACCEPT',
        selectedByteStart: null,
        selectedByteEnd: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        rederivedVerbatimText: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'ATTESTED_TERMINAL' });
    expect(freezeTxn.requirementCandidateDisposition.create).not.toHaveBeenCalled();
  });

  it('blocks promote while unresolved and returns already-promoted when locked', async () => {
    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const candidateRow = {
      id: candidateId,
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: null,
      locatorPage: 1,
      locatorSection: '4.1',
      locatorAdditional: {},
      confidence: 0.5,
      candidateDigest: 'e'.repeat(64),
      createdAt: FIXED,
    };

    const unresolvedTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionPromotion: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([candidateRow]) },
      requirementCandidateDisposition: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const unresolvedPrisma = {
      $transaction: vi.fn(async (callback: (value: typeof unresolvedTxn) => unknown) =>
        callback(unresolvedTxn),
      ),
    };
    const unresolvedStore = new ExtractionStore(
      unresolvedPrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      unresolvedStore.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({
      kind: 'UNRESOLVED',
      unresolvedCandidateIds: [candidateId],
    });

    const promotionRow = {
      id: '0190f000-0000-7000-8000-0000000000c1',
      organizationId: ORG,
      extractionRunId: RUN,
      requirementSetId: '0190f000-0000-7000-8000-0000000000d1',
      promotionFingerprint: 'f'.repeat(64),
      emptyAttestationId: null,
      promotedByPersonId: PERSON,
      promotedAt: FIXED,
    };
    const alreadyTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'PROMOTED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionPromotion: { findFirst: vi.fn().mockResolvedValue(promotionRow) },
      requirementSet: {
        findFirst: vi.fn().mockResolvedValue({ requirementCount: 1 }),
      },
    };
    const alreadyPrisma = {
      $transaction: vi.fn(async (callback: (value: typeof alreadyTxn) => unknown) =>
        callback(alreadyTxn),
      ),
    };
    const alreadyStore = new ExtractionStore(
      alreadyPrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      alreadyStore.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({
      kind: 'ALREADY_PROMOTED',
      requirementSetId: promotionRow.requirementSetId,
      importedCount: 1,
      alreadyPromoted: true,
    });

    // Promotion row present while run state has not yet been observed as PROMOTED,
    // and the requirement set probe returns null → importedCount defaults to 0.
    alreadyTxn.extractionRun.findFirst.mockResolvedValueOnce(
      runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
    );
    alreadyTxn.requirementSet.findFirst.mockResolvedValueOnce(null);
    await expect(
      alreadyStore.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({
      kind: 'ALREADY_PROMOTED',
      importedCount: 0,
      alreadyPromoted: true,
    });
  });

  it('lists dispositions, finds promotions, and maps findRunByCandidate', async () => {
    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const candidateRow = {
      id: candidateId,
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: null,
      locatorPage: 1,
      locatorSection: '4.1',
      locatorAdditional: {},
      confidence: 0.5,
      candidateDigest: 'e'.repeat(64),
      createdAt: FIXED,
    };
    const dispositionRow = {
      id: '0190f000-0000-7000-8000-0000000000bb',
      organizationId: ORG,
      requirementCandidateId: candidateId,
      kind: 'ACCEPT',
      selectedByteStart: null,
      selectedByteEnd: null,
      rederivedVerbatimText: null,
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: null,
      reason: null,
      disposedByPersonId: PERSON,
      disposedAt: FIXED,
    };
    const promotionRow = {
      id: '0190f000-0000-7000-8000-0000000000c1',
      organizationId: ORG,
      extractionRunId: RUN,
      requirementSetId: '0190f000-0000-7000-8000-0000000000d1',
      promotionFingerprint: 'f'.repeat(64),
      emptyAttestationId: null,
      promotedByPersonId: PERSON,
      promotedAt: FIXED,
    };
    const prisma = {
      requirementCandidate: {
        findFirst: vi.fn().mockResolvedValue(candidateRow),
        findMany: vi.fn().mockResolvedValue([candidateRow]),
      },
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      requirementCandidateDisposition: {
        findMany: vi.fn().mockResolvedValue([dispositionRow]),
      },
      extractionPromotion: {
        findFirst: vi.fn().mockResolvedValueOnce(promotionRow).mockResolvedValueOnce(null),
      },
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(store.listDispositions(ORG, RUN)).resolves.toMatchObject([{ kind: 'ACCEPT' }]);

    // Locator-bearing disposition mapping (page/section/additional).
    prisma.requirementCandidateDisposition.findMany.mockResolvedValueOnce([
      {
        ...dispositionRow,
        kind: 'EDIT',
        locatorPage: 2,
        locatorSection: '4.2',
        locatorAdditional: { para: '1' },
      },
    ]);
    await expect(store.listDispositions(ORG, RUN)).resolves.toMatchObject([
      {
        kind: 'EDIT',
        locator: { page: 2, section: '4.2', additional: { para: '1' } },
      },
    ]);

    // Page-only locator with null additional normalizes to {}.
    prisma.requirementCandidateDisposition.findMany.mockResolvedValueOnce([
      {
        ...dispositionRow,
        kind: 'EDIT',
        locatorPage: 3,
        locatorSection: null,
        locatorAdditional: null,
      },
    ]);
    await expect(store.listDispositions(ORG, RUN)).resolves.toMatchObject([
      {
        kind: 'EDIT',
        locator: { page: 3, section: null, additional: {} },
      },
    ]);
    await expect(store.findPromotion(ORG, RUN)).resolves.toMatchObject({
      requirementSetId: promotionRow.requirementSetId,
    });
    await expect(store.findPromotion(ORG, RUN)).resolves.toBeNull();
    await expect(store.findRunByCandidate(ORG, candidateId)).resolves.toMatchObject({
      candidate: { id: candidateId },
      run: { id: RUN },
    });
    prisma.requirementCandidate.findFirst.mockResolvedValueOnce(null);
    await expect(store.findRunByCandidate(ORG, candidateId)).resolves.toBeNull();
    prisma.requirementCandidate.findMany.mockResolvedValueOnce([]);
    await expect(store.listDispositions(ORG, RUN)).resolves.toEqual([]);
  });

  it('refuses promote when the run is not SUCCEEDED', async () => {
    const txn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(runRow({ state: 'RUNNING' })),
      },
      extractionPromotion: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof txn) => unknown) => callback(txn)),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      store.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'RUN_NOT_READY', runState: 'RUNNING' });
  });

  it('atomically promotes resolved candidates into a requirement set with lineage', async () => {
    const parentId = '0190f000-0000-7000-8000-0000000000a0';
    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const dispositionId = '0190f000-0000-7000-8000-0000000000bb';
    const parentDispositionId = '0190f000-0000-7000-8000-0000000000b0';
    const parentRow = {
      id: parentId,
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.0',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: null,
      locatorPage: 1,
      locatorSection: '4.0',
      locatorAdditional: {},
      confidence: 0.5,
      candidateDigest: 'a'.repeat(64),
      createdAt: FIXED,
    };
    const candidateRow = {
      id: candidateId,
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 1,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: '4.0',
      locatorPage: 1,
      locatorSection: '4.1',
      locatorAdditional: {},
      confidence: 0.5,
      candidateDigest: 'e'.repeat(64),
      createdAt: FIXED,
    };
    const parentDispositionRow = {
      id: parentDispositionId,
      organizationId: ORG,
      requirementCandidateId: parentId,
      kind: 'ACCEPT',
      selectedByteStart: null,
      selectedByteEnd: null,
      rederivedVerbatimText: null,
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: null,
      reason: null,
      disposedByPersonId: PERSON,
      disposedAt: FIXED,
    };
    const dispositionRow = {
      id: dispositionId,
      organizationId: ORG,
      requirementCandidateId: candidateId,
      kind: 'ACCEPT',
      selectedByteStart: null,
      selectedByteEnd: null,
      rederivedVerbatimText: null,
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: null,
      reason: null,
      disposedByPersonId: PERSON,
      disposedAt: FIXED,
    };
    const promotedRun = runRow({
      state: 'PROMOTED',
      completedAt: FIXED,
      candidateSetDigest: 'd'.repeat(64),
    });
    const promotionRow = {
      id: '0190f000-0000-7000-8000-0000000000c1',
      organizationId: ORG,
      extractionRunId: RUN,
      requirementSetId: '0190f000-0000-7000-8000-0000000000d1',
      promotionFingerprint: 'f'.repeat(64),
      emptyAttestationId: null,
      promotedByPersonId: PERSON,
      promotedAt: FIXED,
    };
    const txn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
        update: vi.fn().mockResolvedValue(promotedRun),
      },
      extractionPromotion: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(promotionRow),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([parentRow, candidateRow]) },
      requirementCandidateDisposition: {
        findMany: vi.fn().mockResolvedValue([parentDispositionRow, dispositionRow]),
      },
      requirementSet: { create: vi.fn().mockResolvedValue({}) },
      sourceRequirement: { createMany: vi.fn().mockResolvedValue({ count: 2 }) },
      extractionPromotionLink: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof txn) => unknown) => callback(txn)),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );

    await expect(
      store.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({
      kind: 'PROMOTED',
      importedCount: 2,
      alreadyPromoted: false,
      run: { state: 'PROMOTED' },
    });
    expect(txn.requirementSet.create).toHaveBeenCalled();
    expect(txn.sourceRequirement.createMany).toHaveBeenCalled();
    expect(txn.extractionPromotionLink.create).toHaveBeenCalledTimes(2);
    expect(txn.extractionRun.update).toHaveBeenCalledWith({
      where: { id: RUN },
      data: { state: 'PROMOTED' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      txn,
      expect.objectContaining({ action: 'tailoring.extraction_runs.promoted' }),
    );
  });

  it('returns NOT_FOUND for missing candidates and non-reviewable human adds', async () => {
    const missingCandidate = {
      requirementCandidate: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(),
    };
    const missingStore = new ExtractionStore(
      missingCandidate as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      missingStore.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: '0190f000-0000-7000-8000-0000000000aa',
        kind: 'ACCEPT',
        selectedByteStart: null,
        selectedByteEnd: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        rederivedVerbatimText: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });

    const humanTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(runRow({ state: 'FAILED', completedAt: FIXED })),
      },
    };
    const humanPrisma = {
      $transaction: vi.fn(async (callback: (value: typeof humanTxn) => unknown) =>
        callback(humanTxn),
      ),
    };
    const humanStore = new ExtractionStore(
      humanPrisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      humanStore.addHumanCandidate({
        organizationId: ORG,
        extractionRunId: RUN,
        proposal: {
          claimedSourceTag: 'H-1',
          claimedVerbatimText: 'shall meet the threshold of 10 kPa',
          byteStart: 10,
          byteEnd: 44,
          sourceModality: 'shall',
          parentSourceTag: null,
          locator: { page: null, section: null, additional: {} },
          confidence: 0,
        },
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'RUN_NOT_REVIEWABLE', runState: 'FAILED' });

    humanTxn.extractionRun.findFirst.mockResolvedValueOnce(null);
    await expect(
      humanStore.addHumanCandidate({
        organizationId: ORG,
        extractionRunId: RUN,
        proposal: {
          claimedSourceTag: 'H-1',
          claimedVerbatimText: 'shall meet the threshold of 10 kPa',
          byteStart: 10,
          byteEnd: 44,
          sourceModality: 'shall',
          parentSourceTag: null,
          locator: { page: null, section: null, additional: {} },
          confidence: 0,
        },
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });
  });

  it('surfaces IMPORT_REFUSED when projected rows fail the import planner', async () => {
    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const candidateRow = {
      id: candidateId,
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: 'MISSING-PARENT',
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: {},
      confidence: 0.5,
      candidateDigest: 'e'.repeat(64),
      createdAt: FIXED,
    };
    const dispositionRow = {
      id: '0190f000-0000-7000-8000-0000000000bb',
      organizationId: ORG,
      requirementCandidateId: candidateId,
      kind: 'ACCEPT',
      selectedByteStart: null,
      selectedByteEnd: null,
      rederivedVerbatimText: null,
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: 'MISSING-PARENT',
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: null,
      reason: null,
      disposedByPersonId: PERSON,
      disposedAt: FIXED,
    };
    const txn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'SUCCEEDED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionPromotion: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: { findMany: vi.fn().mockResolvedValue([candidateRow]) },
      requirementCandidateDisposition: {
        findMany: vi.fn().mockResolvedValue([dispositionRow]),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (value: typeof txn) => unknown) => callback(txn)),
    };
    const store = new ExtractionStore(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      store.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'IMPORT_REFUSED' });
  });

  it('covers lock-path misses and the rederive helper', async () => {
    // findRunByCandidate: candidate exists but parent run vanished
    const orphanStore = new ExtractionStore(
      {
        requirementCandidate: {
          findFirst: vi.fn().mockResolvedValue({
            id: '0190f000-0000-7000-8000-0000000000aa',
            organizationId: ORG,
            extractionRunId: RUN,
          }),
          findMany: vi.fn().mockResolvedValue([]),
        },
        extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      orphanStore.findRunByCandidate(ORG, '0190f000-0000-7000-8000-0000000000aa'),
    ).resolves.toBeNull();

    const lockTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidateDisposition: { create: vi.fn() },
    };
    const lockStore = new ExtractionStore(
      {
        requirementCandidate: {
          findFirst: vi.fn().mockResolvedValue({
            id: '0190f000-0000-7000-8000-0000000000aa',
            organizationId: ORG,
            extractionRunId: RUN,
          }),
        },
        $transaction: vi.fn(async (callback: (value: typeof lockTxn) => unknown) =>
          callback(lockTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      lockStore.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: '0190f000-0000-7000-8000-0000000000aa',
        kind: 'ACCEPT',
        selectedByteStart: null,
        selectedByteEnd: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        rederivedVerbatimText: null,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });

    const missingRunTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: { findFirst: vi.fn().mockResolvedValue(null) },
      extractionPromotion: { findFirst: vi.fn() },
    };
    const missingRunStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof missingRunTxn) => unknown) =>
          callback(missingRunTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      missingRunStore.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });

    const promotedWithoutRowTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi
          .fn()
          .mockResolvedValue(
            runRow({ state: 'PROMOTED', completedAt: FIXED, candidateSetDigest: 'd'.repeat(64) }),
          ),
      },
      extractionPromotion: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const promotedWithoutRowStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof promotedWithoutRowTxn) => unknown) =>
          callback(promotedWithoutRowTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      promotedWithoutRowStore.promoteRun({
        organizationId: ORG,
        extractionRunId: RUN,
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toEqual({ kind: 'NOT_FOUND' });

    const store = new ExtractionStore(
      {} as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    const canonical = canonicalizeSourceText(SOURCE);
    const verbatim = 'shall meet the threshold of 10 kPa';
    const start = Buffer.from(canonical.content).indexOf(Buffer.from(verbatim, 'utf8'));
    expect(
      store.rederiveSpanForDisposition(
        canonical.content,
        start,
        start + Buffer.byteLength(verbatim, 'utf8'),
      ),
    ).toEqual({ kind: 'OK', rederivedVerbatimText: verbatim });
  });

  it('records locator overlays and corrected-span audit flags; human add on empty run', async () => {
    const candidateId = '0190f000-0000-7000-8000-0000000000aa';
    const dispositionRow = {
      id: '0190f000-0000-7000-8000-0000000000bb',
      organizationId: ORG,
      requirementCandidateId: candidateId,
      kind: 'EDIT',
      selectedByteStart: 10,
      selectedByteEnd: 44,
      rederivedVerbatimText: 'shall meet the threshold of 10 kPa',
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: { note: 'overlay' },
      reason: null,
      disposedByPersonId: PERSON,
      disposedAt: FIXED,
    };
    const txn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(runRow({ state: 'SUCCEEDED', completedAt: FIXED })),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidateDisposition: { create: vi.fn().mockResolvedValue(dispositionRow) },
    };
    const store = new ExtractionStore(
      {
        requirementCandidate: {
          findFirst: vi.fn().mockResolvedValue({
            id: candidateId,
            organizationId: ORG,
            extractionRunId: RUN,
          }),
        },
        $transaction: vi.fn(async (callback: (value: typeof txn) => unknown) => callback(txn)),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      store.recordDisposition({
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'EDIT',
        selectedByteStart: 10,
        selectedByteEnd: 44,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: { page: null, section: null, additional: { note: 'overlay' } },
        reason: null,
        rederivedVerbatimText: 'shall meet the threshold of 10 kPa',
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({
      kind: 'RECORDED',
      disposition: { locator: { additional: { note: 'overlay' } } },
    });
    expect(audit.record).toHaveBeenCalledWith(
      txn,
      expect.objectContaining({
        details: expect.objectContaining({ hasCorrectedSpan: true }),
      }),
    );

    const humanRow = {
      id: '0190f000-0000-7000-8000-0000000000cc',
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      candidateOrigin: 'HUMAN_ENTERED',
      claimedSourceTag: 'H-1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 10,
      byteEnd: 44,
      sourceModality: 'shall',
      parentSourceTag: null,
      locatorPage: null,
      locatorSection: null,
      locatorAdditional: {},
      confidence: 0,
      candidateDigest: '9'.repeat(64),
      createdAt: FIXED,
    };
    const humanTxn = {
      $executeRaw: vi.fn().mockResolvedValue(undefined),
      extractionRun: {
        findFirst: vi.fn().mockResolvedValue(runRow({ state: 'SUCCEEDED', completedAt: FIXED })),
      },
      extractionEmptyAttestation: { findFirst: vi.fn().mockResolvedValue(null) },
      requirementCandidate: {
        findMany: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue(humanRow),
      },
    };
    const humanStore = new ExtractionStore(
      {
        $transaction: vi.fn(async (callback: (value: typeof humanTxn) => unknown) =>
          callback(humanTxn),
        ),
      } as unknown as PrismaService,
      audit as unknown as AuditService,
    );
    await expect(
      humanStore.addHumanCandidate({
        organizationId: ORG,
        extractionRunId: RUN,
        proposal: {
          claimedSourceTag: 'H-1',
          claimedVerbatimText: 'shall meet the threshold of 10 kPa',
          byteStart: 10,
          byteEnd: 44,
          sourceModality: 'shall',
          parentSourceTag: null,
          locator: { page: null, section: null, additional: {} },
          confidence: 0,
        },
        actorPersonId: PERSON,
        actorSessionId: null,
      }),
    ).resolves.toMatchObject({ kind: 'CREATED', candidate: { ordinal: 0 } });
  });
});
