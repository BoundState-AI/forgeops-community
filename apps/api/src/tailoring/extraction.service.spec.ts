// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthenticatedPrincipal } from '@forgeops/shared';
import {
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_JOB_TYPE,
  FORGE_CANONICAL_TEXT_ENCODING,
  FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
  FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
  FORGE_CANONICAL_TEXT_FORMAT,
  FORGE_CANONICAL_TEXT_LINE_ENDING,
  FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
  type CanonicalSourceArtifact,
  type ExtractionRun,
  type RequirementCandidate,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { AiProviderGateway } from '../ai/ai-provider.gateway';
import type { AiExecutionStore } from '../ai/ai-execution.store';
import type { PolicyService } from '../policy/policy.service';
import { canonicalizeSourceText, fingerprintExtractionJob } from './canonical-source';
import type { CanonicalSourceArtifactStore } from './canonical-source.store';
import { ExtractionService } from './extraction.service';
import type { ExtractionStore } from './extraction.store';
import {
  FakeOracleExtractionProvider,
  HttpOracleExtractionProvider,
  type OracleExtractionProvider,
} from './oracle-extraction.provider';
import { FakeTailoringAssistantProvider } from './tailoring-assistant.provider';

const ORG = '0190f000-0000-7000-8000-000000000001';
const ORG_B = '0190f000-0000-7000-8000-000000000099';
const PERSON = '0190f000-0000-7000-8000-000000000021';
const REVISION = '0190f000-0000-7000-8000-0000000000d6';
const ARTIFACT = '0190f000-0000-7000-8000-0000000000e1';
const RUN = '0190f000-0000-7000-8000-0000000000f1';
const ORIGINAL_SHA = 'a'.repeat(64);
const SOURCE = 'Materials shall meet the threshold of 10 kPa before acceptance.';

class NoopAiExecutionStore implements AiExecutionStore {
  constructor(private readonly providerKind: 'oracle' | 'fake') {}

  async append(input: Parameters<AiExecutionStore['append']>[0]) {
    return {
      ...input,
      id: input.id ?? '0190f000-0000-7000-8000-0000000000aa',
      occurredAt: new Date(),
    };
  }

  async getAllowedProviderKinds() {
    return [this.providerKind];
  }
}

function aiGateway(provider: OracleExtractionProvider): AiProviderGateway {
  return new AiProviderGateway(
    new NoopAiExecutionStore(provider.kind),
    new FakeTailoringAssistantProvider(),
    provider,
  );
}

function principal(
  roleKeys: AuthenticatedPrincipal['roleKeys'] = ['ENGINEER'],
  organizationId = ORG,
): AuthenticatedPrincipal {
  return {
    organizationId,
    personId: PERSON,
    sessionId: '0190f000-0000-7000-8000-000000000030',
    roleKeys,
    displayName: 'Synthetic Engineer',
    email: 'engineer@example.invalid',
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

function artifactBundle() {
  const canonical = canonicalizeSourceText(SOURCE);
  const artifact: CanonicalSourceArtifact = {
    id: ARTIFACT,
    organizationId: ORG,
    documentRevisionId: REVISION,
    originalSourceFileSha256: ORIGINAL_SHA,
    formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
    extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
    extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
    encoding: FORGE_CANONICAL_TEXT_ENCODING,
    unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
    lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
    ocrDisposition: 'NOT_APPLICABLE',
    ocrProvenance: null,
    contentSha256: canonical.contentSha256,
    createdByPersonId: PERSON,
    createdAt: '2026-08-04T18:00:00.000Z',
  };
  return { artifact, content: canonical.content, canonical };
}

function pendingRun(overrides: Partial<ExtractionRun> = {}): ExtractionRun {
  const { canonical } = artifactBundle();
  return {
    id: RUN,
    organizationId: ORG,
    documentRevisionId: REVISION,
    canonicalSourceArtifactId: ARTIFACT,
    originalSourceFileSha256: ORIGINAL_SHA,
    canonicalContentSha256: canonical.contentSha256,
    jobFingerprint: 'b'.repeat(64),
    contractVersion: EXTRACTION_CONTRACT_VERSION,
    jobType: EXTRACTION_JOB_TYPE,
    rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
    analysisOptions: {},
    providerKind: 'FAKE',
    externalJobId: null,
    state: 'PENDING',
    failureCode: null,
    candidateSetDigest: null,
    requestedByPersonId: PERSON,
    createdAt: '2026-08-04T18:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

describe('T5b: extraction service adapter contract', () => {
  let artifacts: {
    findContent: ReturnType<typeof vi.fn>;
  };
  let store: {
    createRun: ReturnType<typeof vi.fn>;
    findRun: ReturnType<typeof vi.fn>;
    findRunByFingerprint: ReturnType<typeof vi.fn>;
    findRunByCandidate: ReturnType<typeof vi.fn>;
    markRunning: ReturnType<typeof vi.fn>;
    completeRun: ReturnType<typeof vi.fn>;
    failRun: ReturnType<typeof vi.fn>;
    cancelRun: ReturnType<typeof vi.fn>;
    listCandidates: ReturnType<typeof vi.fn>;
    listRuns: ReturnType<typeof vi.fn>;
    listDispositions: ReturnType<typeof vi.fn>;
    findPromotion: ReturnType<typeof vi.fn>;
    recordDisposition: ReturnType<typeof vi.fn>;
    addHumanCandidate: ReturnType<typeof vi.fn>;
    promoteRun: ReturnType<typeof vi.fn>;
  };
  let provider: FakeOracleExtractionProvider;
  let policy: { authorize: ReturnType<typeof vi.fn> };
  let service: ExtractionService;

  beforeEach(() => {
    const bundle = artifactBundle();
    artifacts = {
      findContent: vi.fn().mockResolvedValue(bundle),
    };
    store = {
      createRun: vi.fn(),
      findRun: vi.fn(),
      findRunByFingerprint: vi.fn(),
      findRunByCandidate: vi.fn(),
      markRunning: vi
        .fn()
        .mockImplementation(async (_org, id, externalJobId) =>
          pendingRun({ id, state: 'RUNNING', externalJobId }),
        ),
      completeRun: vi.fn(),
      failRun: vi.fn(),
      cancelRun: vi.fn(),
      listCandidates: vi.fn().mockResolvedValue([]),
      listRuns: vi.fn().mockResolvedValue({
        items: [],
        total: 0,
        limit: 50,
        offset: 0,
        hasMore: false,
      }),
      listDispositions: vi.fn().mockResolvedValue([]),
      findPromotion: vi.fn().mockResolvedValue(null),
      recordDisposition: vi.fn(),
      addHumanCandidate: vi.fn(),
      promoteRun: vi.fn(),
    };
    provider = new FakeOracleExtractionProvider();
    policy = {
      authorize: vi.fn(),
    };
    service = new ExtractionService(
      artifacts as unknown as CanonicalSourceArtifactStore,
      store as unknown as ExtractionStore,
      aiGateway(provider),
      policy as unknown as PolicyService,
    );
  });

  it('authorizes before listing a bounded organization-scoped extraction history', async () => {
    await expect(service.listExtractionRuns(principal(), {})).resolves.toMatchObject({
      items: [],
      total: 0,
    });

    expect(policy.authorize).toHaveBeenCalledWith({
      principal: principal(),
      action: 'tailoring.extraction.read',
      resource: { organizationId: ORG },
    });
    expect(store.listRuns).toHaveBeenCalledWith(ORG, { limit: 50, offset: 0 });
  });

  it('rejects a malformed extraction-history query before the store is read', async () => {
    await expect(service.listExtractionRuns(principal(), { limit: 'all' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(store.listRuns).not.toHaveBeenCalled();
  });

  it('returns the original durable run for the same semantic fingerprint without invoking ORACLE', async () => {
    const existing = pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) });
    const candidates: RequirementCandidate[] = [];
    store.createRun.mockResolvedValue({ kind: 'EXISTING', run: existing, candidates });

    const result = await service.requestExtraction(principal(), {
      documentRevisionId: REVISION,
      canonicalSourceArtifactId: ARTIFACT,
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      analysisOptions: {},
    });

    expect(result.id).toBe(existing.id);
    expect(provider.submitCount).toBe(0);
    expect(store.completeRun).not.toHaveBeenCalled();
  });

  it('creates a new run identity when deliberateRerunKey changes the fingerprint', async () => {
    const created = pendingRun({ jobFingerprint: 'e'.repeat(64) });
    store.createRun.mockResolvedValue({ kind: 'CREATED', run: created });
    store.markRunning.mockResolvedValue({
      ...created,
      state: 'RUNNING',
      externalJobId: 'fake-extraction-0001',
    });

    const result = await service.requestExtraction(principal(), {
      documentRevisionId: REVISION,
      canonicalSourceArtifactId: ARTIFACT,
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      analysisOptions: {},
      deliberateRerunKey: 'second-pass',
    });

    expect(result.state).toBe('RUNNING');
    expect(result.candidates).toEqual([]);
    expect(store.completeRun).not.toHaveBeenCalled();

    const write = store.createRun.mock.calls[0]?.[0] as {
      analysisOptions: Record<string, unknown>;
      jobFingerprint: string;
    };
    expect(write.analysisOptions.deliberateRerunKey).toBe('second-pass');

    const without = fingerprintExtractionJob({
      contractVersion: EXTRACTION_CONTRACT_VERSION,
      organizationId: ORG,
      jobType: EXTRACTION_JOB_TYPE,
      documentRevisionId: REVISION,
      originalSourceFileSha256: ORIGINAL_SHA,
      canonicalContentSha256: artifactBundle().canonical.contentSha256,
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      analysisOptions: {},
    });
    expect(write.jobFingerprint).not.toBe(without);
    expect(provider.submitCount).toBe(1);
  });

  it('rejects hostile ORACLE wording only after refresh reaches SUCCEEDED admission', async () => {
    provider.mode = 'HOSTILE_ALTERED_WORD';
    const created = pendingRun();
    store.createRun.mockResolvedValue({ kind: 'CREATED', run: created });
    store.markRunning.mockResolvedValue({
      ...created,
      state: 'RUNNING',
      externalJobId: 'fake-extraction-0001',
    });
    store.completeRun.mockImplementation(async (write) => {
      const { admitProposedCandidates } = await import('./canonical-source');
      const admission = admitProposedCandidates(write.canonicalBytes, write.proposals);
      expect(admission.kind).toBe('SOURCE_TEXT_MISMATCH');
      return {
        kind: 'SOURCE_TEXT_MISMATCH' as const,
        run: {
          ...created,
          state: 'FAILED' as const,
          failureCode: 'SOURCE_TEXT_MISMATCH',
          completedAt: '2026-08-04T18:01:00.000Z',
        },
        ordinal: 0,
        detail: 'mismatch',
      };
    });

    const requested = await service.requestExtraction(principal(), {
      documentRevisionId: REVISION,
      canonicalSourceArtifactId: ARTIFACT,
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
    });
    expect(requested.state).toBe('RUNNING');

    store.findRun.mockResolvedValue({
      run: { ...created, state: 'RUNNING', externalJobId: 'fake-extraction-0001' },
      candidates: [],
    });
    // Advance FAKE: QUEUED→RUNNING→SUCCEEDED across three refreshes.
    await service.refreshExtractionRun(principal(), { extractionRunId: RUN });
    await service.refreshExtractionRun(principal(), { extractionRunId: RUN });
    const result = await service.refreshExtractionRun(principal(), { extractionRunId: RUN });
    expect(result.state).toBe('FAILED');
    expect(result.candidates).toEqual([]);
  });

  it('fails the run when ORACLE is unavailable and does not throw past the workbench', async () => {
    provider.mode = 'UNAVAILABLE';
    const created = pendingRun();
    store.createRun.mockResolvedValue({ kind: 'CREATED', run: created });
    store.failRun.mockResolvedValue({
      ...created,
      state: 'FAILED',
      failureCode: 'PROVIDER_UNAVAILABLE',
      completedAt: '2026-08-04T18:01:00.000Z',
    });

    const result = await service.requestExtraction(principal(), {
      documentRevisionId: REVISION,
      canonicalSourceArtifactId: ARTIFACT,
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
    });

    expect(result.state).toBe('FAILED');
    expect(result.failureCode).toBe('PROVIDER_UNAVAILABLE');
    expect(store.failRun).toHaveBeenCalled();
  });

  it('ignores late complete against an already terminal run without re-invoking the provider', async () => {
    for (const state of ['SUCCEEDED', 'FAILED', 'CANCELLED'] as const) {
      const terminal = pendingRun({
        state,
        candidateSetDigest: state === 'SUCCEEDED' ? 'd'.repeat(64) : null,
        failureCode: state === 'FAILED' ? 'PROVIDER_UNAVAILABLE' : null,
        externalJobId: 'fake-extraction-0001',
        completedAt: '2026-08-04T18:01:00.000Z',
      });
      store.findRun.mockResolvedValueOnce({ run: terminal, candidates: [] });
      const result = await service.completeExtractionRun(principal(), { extractionRunId: RUN });
      expect(result.state).toBe(state);
    }
    expect(provider.submitCount).toBe(0);
    expect(provider.fetchCount).toBe(0);
    expect(store.completeRun).not.toHaveBeenCalled();
  });

  it('refuses technicians and keeps org-scoped reads fail-closed at the policy boundary', async () => {
    policy.authorize.mockImplementation(() => {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'The principal is not permitted to perform this action.',
      );
    });

    await expect(
      service.requestExtraction(principal(['TECHNICIAN_OPERATOR']), {
        documentRevisionId: REVISION,
        canonicalSourceArtifactId: ARTIFACT,
        rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Service always passes the caller's organization into store/provider paths.
    policy.authorize.mockReset();
    store.findRun.mockResolvedValue(null);
    await expect(
      service.findExtractionRun(principal(['ENGINEER'], ORG_B), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(store.findRun).toHaveBeenCalledWith(ORG_B, RUN);
  });

  it('rejects a malformed extraction request body', async () => {
    await expect(
      service.requestExtraction(principal(), { documentRevisionId: 'nope' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('labels the HTTP provider as ORACLE in create-run writes', async () => {
    const httpProvider = new HttpOracleExtractionProvider(null, null);
    const httpService = new ExtractionService(
      artifacts as unknown as CanonicalSourceArtifactStore,
      store as unknown as ExtractionStore,
      aiGateway(httpProvider),
      policy as unknown as PolicyService,
    );
    store.createRun.mockResolvedValue({
      kind: 'EXISTING',
      run: pendingRun({ providerKind: 'ORACLE' }),
      candidates: [],
    });

    await httpService.requestExtraction(principal(), {
      documentRevisionId: REVISION,
      canonicalSourceArtifactId: ARTIFACT,
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
    });

    expect(store.createRun).toHaveBeenCalledWith(
      expect.objectContaining({ providerKind: 'ORACLE' }),
    );
  });

  it('finds, cancels, and completes runs through the store with tenant scope', async () => {
    const run = pendingRun({
      state: 'RUNNING',
      externalJobId: 'fake-extraction-0001',
    });
    store.findRun.mockResolvedValue({ run, candidates: [] });
    store.cancelRun.mockResolvedValue({
      ...run,
      state: 'CANCELLED',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    store.listCandidates.mockResolvedValue([]);
    store.createRun.mockResolvedValue({ kind: 'CREATED', run: pendingRun() });
    store.completeRun.mockResolvedValue({
      kind: 'COMPLETED',
      run: {
        ...pendingRun(),
        state: 'SUCCEEDED',
        externalJobId: 'fake-extraction-0002',
        candidateSetDigest: 'f'.repeat(64),
        completedAt: '2026-08-04T18:02:00.000Z',
      },
      candidates: [],
    });

    await expect(
      service.findExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ id: RUN, state: 'RUNNING' });

    await expect(
      service.cancelExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'CANCELLED' });

    // Terminal run with an external id: skip the provider cancel hop.
    const cancelSpy = vi.spyOn(provider, 'cancel');
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({
        state: 'SUCCEEDED',
        externalJobId: 'fake-extraction-0009',
        candidateSetDigest: 'd'.repeat(64),
        completedAt: '2026-08-04T18:01:00.000Z',
      }),
      candidates: [],
    });
    store.cancelRun.mockResolvedValueOnce(
      pendingRun({
        state: 'SUCCEEDED',
        externalJobId: 'fake-extraction-0009',
        candidateSetDigest: 'd'.repeat(64),
        completedAt: '2026-08-04T18:01:00.000Z',
      }),
    );
    await service.cancelExtractionRun(principal(), { extractionRunId: RUN });
    expect(cancelSpy).not.toHaveBeenCalled();
    cancelSpy.mockRestore();

    // Non-terminal with no external id: also skip the provider cancel hop.
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    store.cancelRun.mockResolvedValueOnce(
      pendingRun({
        state: 'CANCELLED',
        externalJobId: null,
        completedAt: '2026-08-04T18:01:00.000Z',
      }),
    );
    await service.cancelExtractionRun(principal(), { extractionRunId: RUN });

    store.createRun.mockResolvedValueOnce({
      kind: 'CREATED',
      run: pendingRun({ jobFingerprint: '9'.repeat(64) }),
    });
    store.markRunning.mockResolvedValueOnce({
      ...pendingRun({ jobFingerprint: '9'.repeat(64) }),
      state: 'RUNNING',
      externalJobId: 'fake-extraction-0099',
    });
    await expect(
      service.requestExtraction(principal(), {
        documentRevisionId: REVISION,
        canonicalSourceArtifactId: ARTIFACT,
        rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
        deliberateRerunKey: 'late-path',
      }),
    ).resolves.toMatchObject({ state: 'RUNNING' });

    await expect(service.findExtractionRun(principal(), {})).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(service.cancelExtractionRun(principal(), {})).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(service.refreshExtractionRun(principal(), {})).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('refreshes a RUNNING run that already has an external job id without re-submitting', async () => {
    store.findRun.mockResolvedValue({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'already-submitted' }),
      candidates: [],
    });
    const submitSpy = vi.spyOn(provider, 'submit');
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'SUCCEEDED',
      organizationId: ORG,
      externalJobId: 'already-submitted',
    });
    vi.spyOn(provider, 'fetchResult').mockResolvedValueOnce({
      externalJobId: 'already-submitted',
      organizationId: ORG,
      candidates: [],
      resultDigest: null,
    });
    store.completeRun.mockResolvedValueOnce({
      kind: 'COMPLETED',
      run: {
        ...pendingRun(),
        state: 'SUCCEEDED',
        externalJobId: 'already-submitted',
        candidateSetDigest: 'f'.repeat(64),
        completedAt: '2026-08-04T18:02:00.000Z',
      },
      candidates: [],
    });

    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'SUCCEEDED', externalJobId: 'already-submitted' });
    expect(submitSpy).not.toHaveBeenCalled();
    // Deprecated alias is identical.
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({
        state: 'SUCCEEDED',
        externalJobId: 'already-submitted',
        candidateSetDigest: 'f'.repeat(64),
        completedAt: '2026-08-04T18:02:00.000Z',
      }),
      candidates: [],
    });
    await expect(
      service.completeExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'SUCCEEDED' });
    submitSpy.mockRestore();
  });

  it('rethrows unexpected cancel errors and tenant-mismatched provider results', async () => {
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'fake-extraction-0001' }),
      candidates: [],
    });
    const boom = new Error('unexpected transport fault');
    vi.spyOn(provider, 'cancel').mockRejectedValueOnce(boom);
    await expect(service.cancelExtractionRun(principal(), { extractionRunId: RUN })).rejects.toBe(
      boom,
    );

    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: null }),
      candidates: [],
    });
    vi.spyOn(provider, 'submit').mockResolvedValueOnce({
      externalJobId: 'ext-tenant',
      organizationId: ORG_B,
      extractionRunId: RUN,
    });
    store.failRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'FAILED',
      failureCode: 'TENANT_MISMATCH',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'TENANT_MISMATCH' });
  });

  it('surfaces NOT_FOUND when cancel or refresh cannot load the run or artifact', async () => {
    store.findRun.mockResolvedValueOnce(null);
    await expect(
      service.findExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.findRun.mockResolvedValueOnce(null);
    await expect(
      service.cancelExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'fake-extraction-0001' }),
      candidates: [],
    });
    store.cancelRun.mockResolvedValueOnce(null);
    await expect(
      service.cancelExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.findRun.mockResolvedValueOnce(null);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: null }),
      candidates: [],
    });
    artifacts.findContent.mockResolvedValueOnce(null);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'already-submitted' }),
      candidates: [],
    });
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'SUCCEEDED',
      organizationId: ORG,
      externalJobId: 'already-submitted',
    });
    vi.spyOn(provider, 'fetchResult').mockResolvedValueOnce({
      externalJobId: 'already-submitted',
      organizationId: ORG,
      candidates: [],
      resultDigest: null,
    });
    store.completeRun.mockResolvedValueOnce({ kind: 'NOT_FOUND' });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: null }),
      candidates: [],
    });
    store.failRun.mockResolvedValueOnce(null);
    provider.mode = 'UNAVAILABLE';
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('rejects a missing or mismatched canonical artifact on request', async () => {
    artifacts.findContent.mockResolvedValueOnce(null);
    await expect(
      service.requestExtraction(principal(), {
        documentRevisionId: REVISION,
        canonicalSourceArtifactId: ARTIFACT,
        rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    artifacts.findContent.mockResolvedValueOnce({
      artifact: {
        ...artifactBundle().artifact,
        documentRevisionId: '0190f000-0000-7000-8000-0000000000ff',
      },
      content: artifactBundle().content,
    });
    await expect(
      service.requestExtraction(principal(), {
        documentRevisionId: REVISION,
        canonicalSourceArtifactId: ARTIFACT,
        rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('does not let confidence enter the create-run fingerprint inputs as authority', async () => {
    const created = pendingRun();
    store.createRun.mockResolvedValue({ kind: 'CREATED', run: created });
    store.markRunning.mockResolvedValue({
      ...created,
      state: 'RUNNING',
      externalJobId: 'fake-extraction-0001',
    });

    await service.requestExtraction(principal(), {
      documentRevisionId: REVISION,
      canonicalSourceArtifactId: ARTIFACT,
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      analysisOptions: { note: 'alpha' },
    });

    const write = store.createRun.mock.calls[0]?.[0] as {
      analysisOptions: Record<string, unknown>;
    };
    expect(write.analysisOptions).not.toHaveProperty('confidence');
  });

  it('covers refresh status branches, echoes, and ensureSubmitted edge paths', async () => {
    // EXISTING nonterminal without externalJobId re-submits (crash recovery).
    store.createRun.mockResolvedValueOnce({
      kind: 'EXISTING',
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    store.markRunning.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'RUNNING',
      externalJobId: 'recovered-job',
    });
    await expect(
      service.requestExtraction(principal(), {
        documentRevisionId: REVISION,
        canonicalSourceArtifactId: ARTIFACT,
        rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      }),
    ).resolves.toMatchObject({ state: 'RUNNING', externalJobId: 'recovered-job' });

    // ensureSubmitted when externalJobId already present (via refresh with null then mark).
    store.findRun.mockResolvedValue({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'job-1' }),
      candidates: [],
    });
    store.listCandidates.mockResolvedValueOnce([]);
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'QUEUED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'RUNNING', candidates: [] });

    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'RUNNING',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    store.listCandidates.mockResolvedValueOnce([]);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'RUNNING' });

    // FAILED status path
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'FAILED',
      failureCode: 'RULE_PACK',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    store.failRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'FAILED',
      failureCode: 'RULE_PACK',
      externalJobId: 'job-1',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'RULE_PACK' });

    // FAILED status but failRun returns null
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'job-1' }),
      candidates: [],
    });
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'FAILED',
      failureCode: 'X',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    store.failRun.mockResolvedValueOnce(null);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // CANCELLED status
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'job-1' }),
      candidates: [],
    });
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'CANCELLED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    store.cancelRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'CANCELLED',
      externalJobId: 'job-1',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'CANCELLED' });

    // CANCELLED but cancelRun null
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'job-1' }),
      candidates: [],
    });
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'CANCELLED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    store.cancelRun.mockResolvedValueOnce(null);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // SUCCEEDED → SOURCE_TEXT_MISMATCH and ALREADY_TERMINAL
    store.findRun.mockResolvedValue({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'job-1' }),
      candidates: [],
    });
    vi.spyOn(provider, 'getStatus').mockResolvedValue({
      state: 'SUCCEEDED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    vi.spyOn(provider, 'fetchResult').mockResolvedValue({
      externalJobId: 'job-1',
      organizationId: ORG,
      candidates: [],
      resultDigest: null,
    });
    store.completeRun.mockResolvedValueOnce({
      kind: 'SOURCE_TEXT_MISMATCH',
      run: {
        ...pendingRun(),
        state: 'FAILED',
        failureCode: 'SOURCE_TEXT_MISMATCH',
        completedAt: '2026-08-04T18:01:00.000Z',
      },
      ordinal: 0,
      detail: 'mismatch',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', candidates: [] });

    store.completeRun.mockResolvedValueOnce({
      kind: 'ALREADY_TERMINAL',
      run: {
        ...pendingRun(),
        state: 'SUCCEEDED',
        externalJobId: 'job-1',
        candidateSetDigest: 'f'.repeat(64),
        completedAt: '2026-08-04T18:02:00.000Z',
      },
      candidates: [],
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'SUCCEEDED' });

    // Status echo mismatch
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'RUNNING',
      organizationId: ORG_B,
      externalJobId: 'job-1',
    });
    store.failRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'FAILED',
      failureCode: 'TENANT_MISMATCH',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'TENANT_MISMATCH' });

    // Job id echo mismatch on status
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'RUNNING',
      organizationId: ORG,
      externalJobId: 'other-job',
    });
    store.failRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'FAILED',
      failureCode: 'JOB_ID_MISMATCH',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'JOB_ID_MISMATCH' });

    // Provider error then failRun null
    vi.spyOn(provider, 'getStatus').mockRejectedValueOnce(
      new (await import('./oracle-extraction.provider')).OracleExtractionProviderError(
        'PROVIDER_REJECTED',
        'nope',
      ),
    );
    store.failRun.mockResolvedValueOnce(null);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Unexpected non-provider error rethrows
    vi.spyOn(provider, 'getStatus').mockRejectedValueOnce(new Error('boom'));
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toThrow('boom');

    // ensureSubmitted: markRunning null
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    vi.spyOn(provider, 'submit').mockResolvedValueOnce({
      externalJobId: 'job-x',
      organizationId: ORG,
      extractionRunId: RUN,
    });
    store.markRunning.mockResolvedValueOnce(null);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // ensureSubmitted: extractionRunId mismatch
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    vi.spyOn(provider, 'submit').mockResolvedValueOnce({
      externalJobId: 'job-x',
      organizationId: ORG,
      extractionRunId: '0190f000-0000-7000-8000-0000000000ff',
    });
    store.failRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'FAILED',
      failureCode: 'JOB_ID_MISMATCH',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'JOB_ID_MISMATCH' });

    // ensureSubmitted: unexpected error rethrows
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    vi.spyOn(provider, 'submit').mockRejectedValueOnce(new Error('submit-boom'));
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toThrow('submit-boom');

    // Terminal PROMOTED short-circuit
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({
        state: 'PROMOTED',
        externalJobId: 'job-1',
        candidateSetDigest: 'f'.repeat(64),
        completedAt: '2026-08-04T18:02:00.000Z',
      }),
      candidates: [],
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'PROMOTED' });

    // ensureSubmitted returns terminal FAILED during refresh crash-recovery
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    vi.spyOn(provider, 'submit').mockRejectedValueOnce(
      new (await import('./oracle-extraction.provider')).OracleExtractionProviderError(
        'PROVIDER_UNAVAILABLE',
        'down',
      ),
    );
    store.failRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'FAILED',
      failureCode: 'PROVIDER_UNAVAILABLE',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'PROVIDER_UNAVAILABLE' });

    // ensureSubmitted returns nonterminal without externalJobId (hostile store)
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    vi.spyOn(provider, 'submit').mockResolvedValueOnce({
      externalJobId: 'job-orphan',
      organizationId: ORG,
      extractionRunId: RUN,
    });
    store.markRunning.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'RUNNING',
      externalJobId: null,
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'RUNNING', externalJobId: null, candidates: [] });

    // Crash recovery on refresh: submit succeeds with externalJobId, then one status hop.
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'PENDING', externalJobId: null }),
      candidates: [],
    });
    vi.spyOn(provider, 'submit').mockResolvedValueOnce({
      externalJobId: 'job-recovered-refresh',
      organizationId: ORG,
      extractionRunId: RUN,
    });
    store.markRunning.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'RUNNING',
      externalJobId: 'job-recovered-refresh',
    });
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'QUEUED',
      organizationId: ORG,
      externalJobId: 'job-recovered-refresh',
    });
    store.listCandidates.mockResolvedValueOnce([]);
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({
      state: 'RUNNING',
      externalJobId: 'job-recovered-refresh',
      candidates: [],
    });

    // ensureSubmitted early return when externalJobId already set (via request EXISTING running)
    store.createRun.mockResolvedValueOnce({
      kind: 'EXISTING',
      run: pendingRun({ state: 'RUNNING', externalJobId: 'already-there' }),
      candidates: [],
    });
    store.listCandidates.mockResolvedValueOnce([]);
    await expect(
      service.requestExtraction(principal(), {
        documentRevisionId: REVISION,
        canonicalSourceArtifactId: ARTIFACT,
        rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
      }),
    ).resolves.toMatchObject({ state: 'RUNNING', externalJobId: 'already-there' });

    // Non-array candidates on SUCCEEDED fetch
    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'RUNNING', externalJobId: 'job-1' }),
      candidates: [],
    });
    vi.spyOn(provider, 'getStatus').mockResolvedValueOnce({
      state: 'SUCCEEDED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    vi.spyOn(provider, 'fetchResult').mockResolvedValueOnce({
      externalJobId: 'job-1',
      organizationId: ORG,
      candidates: null as unknown as [],
      resultDigest: null,
    });
    store.failRun.mockResolvedValueOnce({
      ...pendingRun(),
      state: 'FAILED',
      failureCode: 'PROVIDER_REJECTED',
      completedAt: '2026-08-04T18:01:00.000Z',
    });
    await expect(
      service.refreshExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'PROVIDER_REJECTED' });
  });
});

describe('T5c: candidate review and promotion service', () => {
  let artifacts: { findContent: ReturnType<typeof vi.fn> };
  let store: {
    findRun: ReturnType<typeof vi.fn>;
    findRunByCandidate: ReturnType<typeof vi.fn>;
    listDispositions: ReturnType<typeof vi.fn>;
    findPromotion: ReturnType<typeof vi.fn>;
    recordDisposition: ReturnType<typeof vi.fn>;
    addHumanCandidate: ReturnType<typeof vi.fn>;
    promoteRun: ReturnType<typeof vi.fn>;
    findEmptyAttestation: ReturnType<typeof vi.fn>;
    attestEmptyRun: ReturnType<typeof vi.fn>;
  };
  let policy: { authorize: ReturnType<typeof vi.fn> };
  let service: ExtractionService;

  const candidateId = '0190f000-0000-7000-8000-0000000000aa';

  function candidate(overrides: Partial<RequirementCandidate> = {}): RequirementCandidate {
    const canonical = canonicalizeSourceText(SOURCE);
    const verbatim = 'shall meet the threshold of 10 kPa';
    const byteStart = Buffer.from(canonical.content).indexOf(Buffer.from(verbatim, 'utf8'));
    return {
      id: candidateId,
      organizationId: ORG,
      extractionRunId: RUN,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED',
      claimedSourceTag: '4.1',
      claimedVerbatimText: verbatim,
      byteStart,
      byteEnd: byteStart + Buffer.byteLength(verbatim, 'utf8'),
      sourceModality: 'shall',
      parentSourceTag: null,
      locator: { page: 1, section: '4.1', additional: {} },
      confidence: 0.5,
      candidateDigest: 'e'.repeat(64),
      createdAt: '2026-08-04T18:00:00.000Z',
      ...overrides,
    };
  }

  beforeEach(() => {
    artifacts = {
      findContent: vi.fn().mockResolvedValue(artifactBundle()),
    };
    store = {
      findRun: vi.fn(),
      findRunByCandidate: vi.fn(),
      listDispositions: vi.fn().mockResolvedValue([]),
      findPromotion: vi.fn().mockResolvedValue(null),
      recordDisposition: vi.fn(),
      addHumanCandidate: vi.fn(),
      promoteRun: vi.fn(),
      findEmptyAttestation: vi.fn().mockResolvedValue(null),
      attestEmptyRun: vi.fn(),
    };
    policy = { authorize: vi.fn() };
    service = new ExtractionService(
      artifacts as unknown as CanonicalSourceArtifactStore,
      store as unknown as ExtractionStore,
      aiGateway(new FakeOracleExtractionProvider()),
      policy as unknown as PolicyService,
    );
  });

  it('authorizes disposition separately from promote', async () => {
    const run = pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) });
    store.findRun.mockResolvedValue({ run, candidates: [candidate()] });
    store.recordDisposition.mockResolvedValue({
      kind: 'RECORDED',
      disposition: {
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
        locator: null,
        reason: null,
        disposedByPersonId: PERSON,
        disposedAt: '2026-08-05T12:00:00.000Z',
      },
    });

    await service.recordDisposition(
      principal(),
      { requirementCandidateId: candidateId },
      { kind: 'ACCEPT' },
    );
    expect(policy.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'tailoring.extraction.disposition' }),
    );

    store.promoteRun.mockResolvedValue({
      kind: 'UNRESOLVED',
      unresolvedCandidateIds: [candidateId],
    });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(policy.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'tailoring.extraction.promote' }),
    );
  });

  it('refuses REJECT without a reason and refuses incomplete promote', async () => {
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        { kind: 'REJECT', reason: null },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    store.promoteRun.mockResolvedValue({
      kind: 'UNRESOLVED',
      unresolvedCandidateIds: [candidateId],
    });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Promotion is blocked while any candidate is unresolved.',
    });
  });

  it('re-derives corrected span text and never accepts client wording', async () => {
    const run = pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) });
    const cand = candidate();
    store.findRunByCandidate.mockResolvedValue({ run, candidate: cand });
    store.recordDisposition.mockResolvedValue({
      kind: 'RECORDED',
      disposition: {
        id: '0190f000-0000-7000-8000-0000000000bb',
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'EDIT',
        selectedByteStart: cand.byteStart,
        selectedByteEnd: cand.byteEnd,
        rederivedVerbatimText: cand.claimedVerbatimText,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        disposedByPersonId: PERSON,
        disposedAt: '2026-08-05T12:00:00.000Z',
      },
    });

    await service.recordDisposition(
      principal(),
      { requirementCandidateId: candidateId },
      {
        kind: 'EDIT',
        selectedByteStart: cand.byteStart,
        selectedByteEnd: cand.byteEnd,
      },
    );

    const write = store.recordDisposition.mock.calls[0]?.[0] as {
      rederivedVerbatimText: string;
      selectedByteStart: number;
    };
    expect(write.rederivedVerbatimText).toBe(cand.claimedVerbatimText);
    expect(write.selectedByteStart).toBe(cand.byteStart);
  });

  it('adds span-bound HUMAN_ENTERED candidates only on SUCCEEDED runs', async () => {
    const run = pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) });
    const cand = candidate({ candidateOrigin: 'HUMAN_ENTERED' });
    store.findRun.mockResolvedValue({ run, candidates: [] });
    store.addHumanCandidate.mockResolvedValue({ kind: 'CREATED', candidate: cand });

    const created = await service.addHumanCandidate(
      principal(),
      { extractionRunId: RUN },
      {
        claimedSourceTag: 'H-1',
        byteStart: cand.byteStart,
        byteEnd: cand.byteEnd,
      },
    );
    expect(created.candidateOrigin).toBe('HUMAN_ENTERED');
    expect(store.addHumanCandidate).toHaveBeenCalled();

    store.findRun.mockResolvedValue({
      run: pendingRun({ state: 'PROMOTED', candidateSetDigest: 'd'.repeat(64) }),
      candidates: [],
    });
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: RUN },
        { byteStart: cand.byteStart, byteEnd: cand.byteEnd },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('returns review with unresolved ids and ignores confidence for readiness', async () => {
    const run = pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) });
    const high = candidate({ id: '0190f000-0000-7000-8000-0000000000a1', confidence: 0.99 });
    const low = candidate({ id: '0190f000-0000-7000-8000-0000000000a2', confidence: 0.01 });
    store.findRun.mockResolvedValue({ run, candidates: [high, low] });
    store.listDispositions.mockResolvedValue([
      {
        id: '0190f000-0000-7000-8000-0000000000b1',
        organizationId: ORG,
        requirementCandidateId: high.id,
        kind: 'ACCEPT',
        selectedByteStart: null,
        selectedByteEnd: null,
        rederivedVerbatimText: null,
        sourceTag: null,
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        disposedByPersonId: PERSON,
        disposedAt: '2026-08-05T12:00:00.000Z',
      },
    ]);

    const review = await service.getReview(principal(), { extractionRunId: RUN });
    expect(review.unresolvedCandidateIds).toEqual([low.id]);
    expect(review.items.every((item) => typeof item.candidate.confidence === 'number')).toBe(true);
    expect(policy.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'tailoring.extraction.read' }),
    );
  });

  it('returns the same promotion result on already-promoted idempotent path', async () => {
    const promotion = {
      id: '0190f000-0000-7000-8000-0000000000c1',
      organizationId: ORG,
      extractionRunId: RUN,
      requirementSetId: '0190f000-0000-7000-8000-0000000000d1',
      promotionFingerprint: 'f'.repeat(64),
      emptyAttestationId: null,
      promotedByPersonId: PERSON,
      promotedAt: '2026-08-05T13:00:00.000Z',
    };
    store.promoteRun.mockResolvedValue({
      kind: 'ALREADY_PROMOTED',
      run: pendingRun({ state: 'PROMOTED', candidateSetDigest: 'd'.repeat(64) }),
      promotion,
      requirementSetId: promotion.requirementSetId,
      importedCount: 2,
      alreadyPromoted: true,
    });

    const result = await service.promoteExtractionRun(principal(), { extractionRunId: RUN });
    expect(result.alreadyPromoted).toBe(true);
    expect(result.requirementSetId).toBe(promotion.requirementSetId);
  });

  it('freezes a canonical artifact through the extraction request authority', async () => {
    const freeze = vi.fn().mockResolvedValue({
      kind: 'FROZEN',
      artifact: artifactBundle().artifact,
    });
    const freezeService = new ExtractionService(
      { findContent: artifacts.findContent, freeze } as unknown as CanonicalSourceArtifactStore,
      store as unknown as ExtractionStore,
      aiGateway(new FakeOracleExtractionProvider()),
      policy as unknown as PolicyService,
    );

    const artifact = await freezeService.freezeCanonicalSource(principal(), {
      documentRevisionId: REVISION,
      originalSourceFileSha256: ORIGINAL_SHA,
      sourceText: SOURCE,
      ocrDisposition: 'NOT_APPLICABLE',
      ocrProvenance: null,
    });
    expect(artifact.id).toBe(ARTIFACT);
    expect(policy.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'tailoring.canonical_source.freeze' }),
    );

    await expect(
      freezeService.freezeCanonicalSource(principal(), { documentRevisionId: 'not-a-uuid' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    freeze.mockResolvedValueOnce({ kind: 'NOT_FOUND' });
    await expect(
      freezeService.freezeCanonicalSource(principal(), {
        documentRevisionId: REVISION,
        originalSourceFileSha256: ORIGINAL_SHA,
        sourceText: SOURCE,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    freeze.mockResolvedValueOnce({ kind: 'SOURCE_MISMATCH' });
    await expect(
      freezeService.freezeCanonicalSource(principal(), {
        documentRevisionId: REVISION,
        originalSourceFileSha256: ORIGINAL_SHA,
        sourceText: SOURCE,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('maps promote store refusals to typed service errors', async () => {
    store.promoteRun.mockResolvedValueOnce({ kind: 'NOT_FOUND' });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.promoteRun.mockResolvedValueOnce({ kind: 'RUN_NOT_READY', runState: 'RUNNING' });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    store.promoteRun.mockResolvedValueOnce({ kind: 'EMPTY_ATTESTATION_REQUIRED' });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    store.promoteRun.mockResolvedValueOnce({
      kind: 'IMPORT_REFUSED',
      problems: [{ problem: 'DUPLICATE_SOURCE_TAG' }],
    });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: RUN }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    store.promoteRun.mockResolvedValueOnce({
      kind: 'PROMOTED',
      run: pendingRun({ state: 'PROMOTED', candidateSetDigest: 'd'.repeat(64) }),
      promotion: {
        id: '0190f000-0000-7000-8000-0000000000c1',
        organizationId: ORG,
        extractionRunId: RUN,
        requirementSetId: '0190f000-0000-7000-8000-0000000000d1',
        promotionFingerprint: 'f'.repeat(64),
        emptyAttestationId: null,
        promotedByPersonId: PERSON,
        promotedAt: '2026-08-05T13:00:00.000Z',
      },
      requirementSetId: '0190f000-0000-7000-8000-0000000000d1',
      importedCount: 1,
      alreadyPromoted: false,
    });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: RUN }),
    ).resolves.toMatchObject({ alreadyPromoted: false, importedCount: 1 });
  });

  it('authorizes empty attestation separately and maps store results', async () => {
    const attestation = {
      id: '0190f000-0000-7000-8000-0000000000ea',
      organizationId: ORG,
      extractionRunId: RUN,
      rationale: 'synthetic empty corpus',
      attestedByPersonId: PERSON,
      attestedSessionId: null,
      attestedAt: '2026-08-06T12:00:00.000Z',
    };
    store.attestEmptyRun.mockResolvedValueOnce({ kind: 'ATTESTED', attestation });
    await expect(
      service.attestEmptyExtractionRun(
        principal(),
        { extractionRunId: RUN },
        { rationale: 'synthetic empty corpus' },
      ),
    ).resolves.toMatchObject({ id: attestation.id });
    expect(policy.authorize).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'tailoring.extraction.attest_empty' }),
    );

    store.attestEmptyRun.mockResolvedValueOnce({ kind: 'ALREADY_ATTESTED', attestation });
    await expect(
      service.attestEmptyExtractionRun(
        principal(),
        { extractionRunId: RUN },
        { rationale: 'again' },
      ),
    ).resolves.toMatchObject({ id: attestation.id });

    store.attestEmptyRun.mockResolvedValueOnce({ kind: 'NOT_FOUND' });
    await expect(
      service.attestEmptyExtractionRun(principal(), { extractionRunId: RUN }, { rationale: 'x' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    store.attestEmptyRun.mockResolvedValueOnce({
      kind: 'RUN_NOT_ATTESTABLE',
      runState: 'FAILED',
    });
    await expect(
      service.attestEmptyExtractionRun(principal(), { extractionRunId: RUN }, { rationale: 'x' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    store.attestEmptyRun.mockResolvedValueOnce({ kind: 'NOT_EMPTY_CORPUS' });
    await expect(
      service.attestEmptyExtractionRun(principal(), { extractionRunId: RUN }, { rationale: 'x' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      service.attestEmptyExtractionRun(principal(), { extractionRunId: RUN }, {}),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses disposition and human-add after terminal empty attestation', async () => {
    store.recordDisposition.mockResolvedValueOnce({ kind: 'ATTESTED_TERMINAL' });
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        { kind: 'ACCEPT' },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    store.findRun.mockResolvedValueOnce({
      run: pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) }),
      candidates: [],
    });
    store.addHumanCandidate.mockResolvedValueOnce({ kind: 'ATTESTED_TERMINAL' });
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: RUN },
        { byteStart: 10, byteEnd: 44 },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('refuses malformed disposition paths and empty metadata edits', async () => {
    await expect(
      service.recordDisposition(principal(), { requirementCandidateId: 'bad' }, { kind: 'ACCEPT' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        { kind: 'EDIT' },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    store.recordDisposition.mockResolvedValueOnce({
      kind: 'RECORDED',
      disposition: {
        id: '0190f000-0000-7000-8000-0000000000bb',
        organizationId: ORG,
        requirementCandidateId: candidateId,
        kind: 'EDIT',
        selectedByteStart: null,
        selectedByteEnd: null,
        rederivedVerbatimText: null,
        sourceTag: 'T-EDIT',
        sourceModality: null,
        parentSourceTag: null,
        locator: null,
        reason: null,
        disposedByPersonId: PERSON,
        disposedAt: '2026-08-05T12:00:00.000Z',
      },
    });
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        { kind: 'EDIT', sourceTag: 'T-EDIT' },
      ),
    ).resolves.toMatchObject({ kind: 'EDIT', sourceTag: 'T-EDIT' });

    store.findRunByCandidate.mockResolvedValue(null);
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        {
          kind: 'EDIT',
          selectedByteStart: 0,
          selectedByteEnd: 4,
        },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('maps disposition store errors and corrected-span failures', async () => {
    const run = pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) });
    const cand = candidate();
    store.findRunByCandidate.mockResolvedValue({ run, candidate: cand });
    artifacts.findContent.mockResolvedValueOnce(null);
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        {
          kind: 'EDIT',
          selectedByteStart: cand.byteStart,
          selectedByteEnd: cand.byteEnd,
        },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    artifacts.findContent.mockResolvedValue(artifactBundle());
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        {
          kind: 'EDIT',
          selectedByteStart: 0,
          selectedByteEnd: 50_000,
        },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    store.recordDisposition.mockResolvedValueOnce({ kind: 'NOT_FOUND' });
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        { kind: 'ACCEPT' },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.recordDisposition.mockResolvedValueOnce({
      kind: 'RUN_NOT_REVIEWABLE',
      runState: 'PROMOTED',
    });
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        { kind: 'ACCEPT' },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    store.recordDisposition.mockResolvedValueOnce({ kind: 'REJECT_REASON_REQUIRED' });
    await expect(
      service.recordDisposition(
        principal(),
        { requirementCandidateId: candidateId },
        { kind: 'ACCEPT' },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('maps human-candidate store and span failures', async () => {
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: 'bad' },
        { byteStart: 0, byteEnd: 10 },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    store.findRun.mockResolvedValue(null);
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: RUN },
        { byteStart: 0, byteEnd: 10 },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.findRun.mockResolvedValue({
      run: pendingRun({ state: 'SUCCEEDED', candidateSetDigest: 'd'.repeat(64) }),
      candidates: [],
    });
    artifacts.findContent.mockResolvedValueOnce(null);
    const cand = candidate();
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: RUN },
        { byteStart: cand.byteStart, byteEnd: cand.byteEnd },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    artifacts.findContent.mockResolvedValue(artifactBundle());
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: RUN },
        { byteStart: 0, byteEnd: 50_000 },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    store.addHumanCandidate.mockResolvedValueOnce({ kind: 'NOT_FOUND' });
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: RUN },
        { byteStart: cand.byteStart, byteEnd: cand.byteEnd },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    store.addHumanCandidate.mockResolvedValueOnce({
      kind: 'RUN_NOT_REVIEWABLE',
      runState: 'PROMOTED',
    });
    await expect(
      service.addHumanCandidate(
        principal(),
        { extractionRunId: RUN },
        { byteStart: cand.byteStart, byteEnd: cand.byteEnd },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('refuses malformed review and promote selectors', async () => {
    await expect(service.getReview(principal(), { extractionRunId: 'x' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    store.findRun.mockResolvedValue(null);
    await expect(service.getReview(principal(), { extractionRunId: RUN })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      service.promoteExtractionRun(principal(), { extractionRunId: 'x' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
