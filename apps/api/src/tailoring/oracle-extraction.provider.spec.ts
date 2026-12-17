// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  FakeOracleExtractionProvider,
  HttpOracleExtractionProvider,
  OracleExtractionProviderError,
  oracleExtractionProviderFromEnvironment,
  sanitizeOracleFailureCode,
} from './oracle-extraction.provider';

const ORG = '0190f000-0000-7000-8000-000000000001';
const ORG_B = '0190f000-0000-7000-8000-000000000099';
const SOURCE = 'Materials shall meet the threshold of 10 kPa before acceptance.';

const RUN = '0190f000-0000-7000-8000-0000000000f1';

function submitBody(organizationId = ORG, extractionRunId = RUN) {
  return {
    extractionRunId,
    organizationId,
    documentRevisionId: '0190f000-0000-7000-8000-0000000000d6',
    originalSourceFileSha256: 'a'.repeat(64),
    canonicalContentSha256: 'b'.repeat(64),
    canonicalText: SOURCE,
    rulePack: { name: 'synthetic-rules', version: '1', digest: 'c'.repeat(64) },
    analysisOptions: {},
    contractVersion: 'forgeops.oracle-extraction/v1',
    jobType: 'requirement_extraction',
  };
}

async function advanceToSucceeded(
  provider: FakeOracleExtractionProvider,
  organizationId: string,
  externalJobId: string,
): Promise<void> {
  // QUEUED → RUNNING → SUCCEEDED across successive status polls.
  await provider.getStatus({ organizationId, externalJobId });
  await provider.getStatus({ organizationId, externalJobId });
  await expect(provider.getStatus({ organizationId, externalJobId })).resolves.toMatchObject({
    state: 'SUCCEEDED',
  });
}

describe('FakeOracleExtractionProvider', () => {
  it('walks QUEUED → RUNNING → SUCCEEDED via successive status polls', async () => {
    const provider = new FakeOracleExtractionProvider();
    provider.reset();
    const submitted = await provider.submit(submitBody());
    expect(submitted).toMatchObject({
      organizationId: ORG,
      extractionRunId: RUN,
    });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: submitted.externalJobId }),
    ).resolves.toMatchObject({
      state: 'QUEUED',
      organizationId: ORG,
      externalJobId: submitted.externalJobId,
    });
    // After QUEUED report, job is RUNNING — result not ready yet.
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: submitted.externalJobId }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: submitted.externalJobId }),
    ).resolves.toMatchObject({ state: 'RUNNING' });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: submitted.externalJobId }),
    ).resolves.toMatchObject({ state: 'SUCCEEDED' });
    const result = await provider.fetchResult({
      organizationId: ORG,
      externalJobId: submitted.externalJobId,
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.claimedVerbatimText).toBe('shall meet the threshold of 10 kPa');
    await provider.cancel({ organizationId: ORG, externalJobId: submitted.externalJobId });
  });

  it('is effectively-once on extractionRunId idempotency key', async () => {
    const provider = new FakeOracleExtractionProvider();
    provider.reset();
    const first = await provider.submit(submitBody());
    const second = await provider.submit(submitBody());
    expect(second.externalJobId).toBe(first.externalJobId);
    expect(provider.submitCount).toBe(2);
  });

  it('refuses cross-tenant fetch of another organization job', async () => {
    const provider = new FakeOracleExtractionProvider();
    const submitted = await provider.submit(submitBody(ORG));
    await advanceToSucceeded(provider, ORG, submitted.externalJobId);
    await expect(
      provider.fetchResult({ organizationId: ORG_B, externalJobId: submitted.externalJobId }),
    ).rejects.toBeInstanceOf(OracleExtractionProviderError);
  });

  it('produces hostile altered wording for the span rejector suite', async () => {
    const provider = new FakeOracleExtractionProvider();
    provider.mode = 'HOSTILE_ALTERED_WORD';
    const submitted = await provider.submit(submitBody());
    await advanceToSucceeded(provider, ORG, submitted.externalJobId);
    const result = await provider.fetchResult({
      organizationId: ORG,
      externalJobId: submitted.externalJobId,
    });
    expect(result.candidates[0]?.claimedVerbatimText).toContain('12 kPa');

    const emptySource = await provider.submit({
      ...submitBody(ORG, '0190f000-0000-7000-8000-0000000000f2'),
      canonicalText: 'no shall statements here',
    });
    await advanceToSucceeded(provider, ORG, emptySource.externalJobId);
    const emptyResult = await provider.fetchResult({
      organizationId: ORG,
      externalJobId: emptySource.externalJobId,
    });
    expect(emptyResult.candidates[0]?.claimedVerbatimText).toContain('invent');

    // Empty canonical text exercises the `|| 1` fallback on hostile span end.
    const zeroLength = await provider.submit({
      ...submitBody(ORG, '0190f000-0000-7000-8000-0000000000f3'),
      canonicalText: '',
    });
    await advanceToSucceeded(provider, ORG, zeroLength.externalJobId);
    const zeroResult = await provider.fetchResult({
      organizationId: ORG,
      externalJobId: zeroLength.externalJobId,
    });
    expect(zeroResult.candidates[0]?.byteEnd).toBe(1);
  });

  it('supports status, cancel, failure, and unavailable modes', async () => {
    const provider = new FakeOracleExtractionProvider();
    const submitted = await provider.submit(submitBody());
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: submitted.externalJobId }),
    ).resolves.toMatchObject({ state: 'QUEUED' });
    await provider.cancel({ organizationId: ORG, externalJobId: submitted.externalJobId });
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: submitted.externalJobId }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });

    const failed = await provider.submit(submitBody(ORG, '0190f000-0000-7000-8000-0000000000f4'));
    provider.failJob(failed.externalJobId, 'RULE_PACK');
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: failed.externalJobId }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'RULE_PACK' });
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: failed.externalJobId }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await provider.cancel({ organizationId: ORG, externalJobId: failed.externalJobId });

    const failedDefaultCode = await provider.submit(
      submitBody(ORG, '0190f000-0000-7000-8000-0000000000f5'),
    );
    provider.failJob(failedDefaultCode.externalJobId);
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: failedDefaultCode.externalJobId }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'PROVIDER_REJECTED' });

    const failedWithoutCode = await provider.submit(
      submitBody(ORG, '0190f000-0000-7000-8000-0000000000f6'),
    );
    provider.failJob(failedWithoutCode.externalJobId);
    // Clear the code so the fallback message path is exercised.
    const internal = provider as unknown as {
      jobsByExternalId: Map<string, { failureCode: string | null; state: string }>;
    };
    const job = internal.jobsByExternalId.get(failedWithoutCode.externalJobId);
    if (job !== undefined) {
      job.failureCode = null;
    }
    await expect(
      provider.getStatus({
        organizationId: ORG,
        externalJobId: failedWithoutCode.externalJobId,
      }),
    ).resolves.toMatchObject({ state: 'FAILED', failureCode: 'PROVIDER_REJECTED' });
    await expect(
      provider.fetchResult({
        organizationId: ORG,
        externalJobId: failedWithoutCode.externalJobId,
      }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });

    expect(() => provider.failJob('missing')).toThrow(OracleExtractionProviderError);

    provider.mode = 'UNAVAILABLE';
    await expect(provider.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_UNAVAILABLE',
    });
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: 'missing' }),
    ).rejects.toMatchObject({ failureCode: 'NOT_FOUND' });
  });
});

describe('HttpOracleExtractionProvider', () => {
  it('fails closed when ORACLE is not configured', async () => {
    const provider = new HttpOracleExtractionProvider(null, null);
    await expect(provider.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_UNAVAILABLE',
    });
    await expect(
      new HttpOracleExtractionProvider('https://oracle.example.invalid', null).submit(submitBody()),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_UNAVAILABLE' });
  });

  it('does not put the service token into thrown error messages', async () => {
    const provider = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid',
      'super-secret-token',
      (async () => {
        throw new Error('network down');
      }) as typeof fetch,
    );

    await expect(provider.submit(submitBody())).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(OracleExtractionProviderError);
      expect(String(error)).not.toContain('super-secret-token');
      return true;
    });
  });

  it('maps HTTP responses into classified provider outcomes', async () => {
    const responses = [
      new Response(
        JSON.stringify({
          external_job_id: 'job-1',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200 },
      ),
      new Response(JSON.stringify({}), { status: 200 }),
      new Response(
        JSON.stringify({
          state: 'QUEUED',
          organization_id: ORG,
          external_job_id: 'job-1',
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          state: 'SUCCEEDED',
          organization_id: ORG,
          external_job_id: 'job-1',
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          state: 'CANCELLED',
          organization_id: ORG,
          external_job_id: 'job-1',
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          state: 'FAILED',
          failure_code: 'RULE_PACK',
          organization_id: ORG,
          external_job_id: 'job-1',
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          state: 'FAILED',
          organization_id: ORG,
          external_job_id: 'job-1',
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          state: 'WEIRD',
          organization_id: ORG,
          external_job_id: 'job-1',
        }),
        { status: 200 },
      ),
      new Response(JSON.stringify({}), { status: 200 }),
      new Response(JSON.stringify({}), { status: 404 }),
      new Response(JSON.stringify({}), { status: 403 }),
      new Response(JSON.stringify({}), { status: 500 }),
      new Response(
        JSON.stringify({
          organization_id: ORG,
          external_job_id: 'job-1',
          candidates: 'not-an-array',
          result_digest: null,
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          external_job_id: 'job-1',
          organization_id: ORG,
          candidates: [
            {
              claimedSourceTag: '4.1',
              claimedVerbatimText: 'shall meet the threshold of 10 kPa',
              byteStart: 10,
              byteEnd: 44,
              sourceModality: 'shall',
              parentSourceTag: null,
              locator: { page: 1, section: '4.1', additional: {} },
              confidence: 0.5,
            },
          ],
          result_digest: 'd'.repeat(64),
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          organization_id: ORG_B,
          external_job_id: 'job-1',
          candidates: [],
        }),
        { status: 200 },
      ),
    ];
    let index = 0;
    const fetchImpl = (async () => {
      const response = responses[index];
      index += 1;
      if (response === undefined) {
        throw new Error('unexpected fetch');
      }
      return response;
    }) as typeof fetch;
    const provider = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      fetchImpl,
      // Ordered response fixtures: one attempt so retries do not consume later bodies.
      { maxAttempts: 1, sleep: async () => undefined },
    );

    await expect(provider.submit(submitBody())).resolves.toEqual({
      externalJobId: 'job-1',
      organizationId: ORG,
      extractionRunId: RUN,
    });
    await expect(provider.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toEqual({
      state: 'QUEUED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toEqual({
      state: 'SUCCEEDED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toEqual({
      state: 'CANCELLED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toEqual({
      state: 'FAILED',
      failureCode: 'RULE_PACK',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toEqual({
      state: 'FAILED',
      failureCode: 'PROVIDER_REJECTED',
      organizationId: ORG,
      externalJobId: 'job-1',
    });
    await expect(
      provider.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      provider.cancel({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toBeUndefined();
    await expect(
      provider.cancel({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({
      failureCode: 'NOT_FOUND',
    });
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({
      failureCode: 'TENANT_MISMATCH',
    });
    await expect(provider.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toMatchObject({
      externalJobId: 'job-1',
      resultDigest: 'd'.repeat(64),
      candidates: [expect.objectContaining({ claimedSourceTag: '4.1' })],
    });
    await expect(
      provider.fetchResult({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({
      failureCode: 'TENANT_MISMATCH',
    });
  });

  it('selects FAKE or ORACLE from the environment', async () => {
    const previous = process.env['FORGEOPS_ORACLE_EXTRACTION_PROVIDER'];
    try {
      process.env['FORGEOPS_ORACLE_EXTRACTION_PROVIDER'] = 'FAKE';
      expect(oracleExtractionProviderFromEnvironment()).toBeInstanceOf(
        FakeOracleExtractionProvider,
      );
      process.env['FORGEOPS_ORACLE_EXTRACTION_PROVIDER'] = 'ORACLE';
      expect(oracleExtractionProviderFromEnvironment()).toBeInstanceOf(
        HttpOracleExtractionProvider,
      );
      delete process.env['FORGEOPS_ORACLE_EXTRACTION_PROVIDER'];
      expect(oracleExtractionProviderFromEnvironment()).toBeInstanceOf(
        FakeOracleExtractionProvider,
      );
    } finally {
      if (previous === undefined) {
        delete process.env['FORGEOPS_ORACLE_EXTRACTION_PROVIDER'];
      } else {
        process.env['FORGEOPS_ORACLE_EXTRACTION_PROVIDER'] = previous;
      }
    }
  });

  it('covers idempotency tenant mismatch and HTTP echo/malformed edges', async () => {
    const provider = new FakeOracleExtractionProvider();
    provider.reset();
    const first = await provider.submit(submitBody(ORG, RUN));
    // Corrupt map so re-submit finds missing job row.
    const internal = provider as unknown as {
      jobsByExternalId: Map<string, unknown>;
      externalIdByExtractionRunId: Map<string, string>;
    };
    internal.jobsByExternalId.delete(first.externalJobId);
    await expect(provider.submit(submitBody(ORG, RUN))).rejects.toMatchObject({
      failureCode: 'NOT_FOUND',
    });

    provider.reset();
    const owned = await provider.submit(submitBody(ORG, RUN));
    // Re-key under same extraction run but force tenant mismatch on lookup path
    // by submitting as ORG_B against a key already owned by ORG.
    internal.externalIdByExtractionRunId.set(RUN, owned.externalJobId);
    // Restore job under ORG for the map
    const job = {
      extractionRunId: RUN,
      organizationId: ORG,
      externalJobId: owned.externalJobId,
      request: submitBody(ORG, RUN),
      state: 'QUEUED' as const,
      failureCode: null,
      candidates: [],
      resultDigest: null,
      cancelled: false,
    };
    internal.jobsByExternalId.set(owned.externalJobId, job);
    await expect(provider.submit(submitBody(ORG_B, RUN))).rejects.toMatchObject({
      failureCode: 'TENANT_MISMATCH',
    });

    // HTTP: submit org mismatch and extractionRunId mismatch; missing result ids; job id echo
    const responses = [
      new Response(
        JSON.stringify({
          external_job_id: 'job-1',
          organization_id: ORG_B,
          extraction_run_id: RUN,
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          external_job_id: 'job-1',
          organization_id: ORG,
          extraction_run_id: '0190f000-0000-7000-8000-0000000000ff',
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          state: 'RUNNING',
          organization_id: ORG,
          external_job_id: 'wrong-job',
        }),
        { status: 200 },
      ),
      new Response(JSON.stringify({ candidates: [] }), { status: 200 }),
      new Response(
        JSON.stringify({
          organization_id: ORG,
          external_job_id: 'job-1',
          candidates: [{ claimedVerbatimText: 123 }],
        }),
        { status: 200 },
      ),
    ];
    let index = 0;
    const fetchImpl = (async () => {
      const response = responses[index];
      index += 1;
      if (response === undefined) {
        throw new Error('unexpected fetch');
      }
      return response;
    }) as typeof fetch;
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      fetchImpl,
      { maxAttempts: 1, sleep: async () => undefined },
    );
    await expect(http.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'TENANT_MISMATCH',
    });
    await expect(http.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'JOB_ID_MISMATCH',
    });
    await expect(
      http.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({ failureCode: 'JOB_ID_MISMATCH' });
    await expect(
      http.fetchResult({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http.fetchResult({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });

    // Submit and status reject missing identity echoes (no request-context fallback).
    const missingEchoes = [
      new Response(JSON.stringify({ external_job_id: 'job-2' }), { status: 200 }),
      new Response(
        JSON.stringify({
          external_job_id: 'job-2',
          organization_id: ORG,
          // extraction_run_id omitted
        }),
        { status: 200 },
      ),
      // status: missing organization_id
      new Response(
        JSON.stringify({ state: 'FAILED', failure_code: 'x', external_job_id: 'job-2' }),
        { status: 200 },
      ),
      // status: missing external_job_id
      new Response(JSON.stringify({ state: 'FAILED', failure_code: 'x', organization_id: ORG }), {
        status: 200,
      }),
      // status: both missing
      new Response(JSON.stringify({ state: 'FAILED', failure_code: 'x' }), { status: 200 }),
      // status: empty-string echoes
      new Response(
        JSON.stringify({
          state: 'RUNNING',
          organization_id: '   ',
          external_job_id: 'job-2',
        }),
        { status: 200 },
      ),
      // result: missing organization_id
      new Response(JSON.stringify({ external_job_id: 'job-2', candidates: [] }), { status: 200 }),
      // result: missing external_job_id
      new Response(JSON.stringify({ organization_id: ORG, candidates: [] }), { status: 200 }),
      // untrusted / overlong failure codes collapse to PROVIDER_REJECTED
      new Response(
        JSON.stringify({
          state: 'FAILED',
          failure_code: 'x'.repeat(200),
          organization_id: ORG,
          external_job_id: 'job-2',
        }),
        { status: 200 },
      ),
      new Response(
        JSON.stringify({
          state: 'FAILED',
          failure_code: 'DROP TABLE extraction_run;',
          organization_id: ORG,
          external_job_id: 'job-2',
        }),
        { status: 200 },
      ),
      // result_digest non-string coerces to null when identity is present
      new Response(
        JSON.stringify({
          organization_id: ORG,
          external_job_id: 'job-2',
          candidates: [],
          result_digest: 12,
        }),
        { status: 200 },
      ),
    ];
    let i = 0;
    const fetch2 = (async () => {
      const response = missingEchoes[i];
      i += 1;
      if (response === undefined) {
        throw new Error('unexpected fetch');
      }
      return response;
    }) as typeof fetch;
    const http2 = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      fetch2,
      { maxAttempts: 1, sleep: async () => undefined },
    );
    await expect(http2.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(http2.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      http2.getStatus({ organizationId: ORG, externalJobId: 'job-2' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http2.getStatus({ organizationId: ORG, externalJobId: 'job-2' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http2.getStatus({ organizationId: ORG, externalJobId: 'job-2' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http2.getStatus({ organizationId: ORG, externalJobId: 'job-2' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http2.fetchResult({ organizationId: ORG, externalJobId: 'job-2' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http2.fetchResult({ organizationId: ORG, externalJobId: 'job-2' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http2.getStatus({ organizationId: ORG, externalJobId: 'job-2' }),
    ).resolves.toMatchObject({
      state: 'FAILED',
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      http2.getStatus({ organizationId: ORG, externalJobId: 'job-2' }),
    ).resolves.toMatchObject({
      state: 'FAILED',
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      http2.fetchResult({ organizationId: ORG, externalJobId: 'job-2' }),
    ).resolves.toMatchObject({
      candidates: [],
      resultDigest: null,
    });
  });

  it('retries retryable transport failures then succeeds; does not retry ordinary 4xx', async () => {
    let networkAttempts = 0;
    const networkThenOk = (async () => {
      networkAttempts += 1;
      if (networkAttempts < 3) {
        throw new Error('ECONNRESET');
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-retry',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const recovering = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      networkThenOk,
      { maxAttempts: 3, initialBackoffMs: 1, maxBackoffMs: 1, sleep: async () => undefined },
    );
    await expect(recovering.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-retry',
    });
    expect(networkAttempts).toBe(3);

    let serverErrorAttempts = 0;
    const always500 = (async () => {
      serverErrorAttempts += 1;
      return new Response(JSON.stringify({}), { status: 500 });
    }) as typeof fetch;
    const exhausted = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      always500,
      { maxAttempts: 3, initialBackoffMs: 1, maxBackoffMs: 1, sleep: async () => undefined },
    );
    await expect(exhausted.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    expect(serverErrorAttempts).toBe(3);

    let badRequestAttempts = 0;
    const always400 = (async () => {
      badRequestAttempts += 1;
      return new Response(JSON.stringify({}), { status: 400 });
    }) as typeof fetch;
    const nonRetryable = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      always400,
      { maxAttempts: 3, sleep: async () => undefined },
    );
    await expect(nonRetryable.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    expect(badRequestAttempts).toBe(1);

    const aborting = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      (async () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }) as typeof fetch,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(aborting.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_TIMEOUT',
    });
  });

  it('classifies malformed JSON as PROVIDER_REJECTED on submit, status, and result', async () => {
    const bodies = ['not-json{', 'not-json{', 'not-json{', '[]', 'null'];
    let index = 0;
    const fetchImpl = (async () => {
      const body = bodies[index] ?? '';
      index += 1;
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      fetchImpl,
      { maxAttempts: 1, sleep: async () => undefined },
    );
    await expect(http.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(
      http.getStatus({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(
      http.fetchResult({ organizationId: ORG, externalJobId: 'job-1' }),
    ).rejects.toMatchObject({ failureCode: 'PROVIDER_REJECTED' });
    await expect(http.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
    await expect(http.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_REJECTED',
    });
  });

  it('sanitizes untrusted failure codes before they can enter durable records', () => {
    expect(sanitizeOracleFailureCode('RULE_PACK')).toBe('RULE_PACK');
    expect(sanitizeOracleFailureCode('PROVIDER_REJECTED')).toBe('PROVIDER_REJECTED');
    expect(sanitizeOracleFailureCode('x'.repeat(200))).toBe('PROVIDER_REJECTED');
    expect(sanitizeOracleFailureCode('DROP TABLE')).toBe('PROVIDER_REJECTED');
    expect(sanitizeOracleFailureCode(null)).toBe('PROVIDER_REJECTED');
    expect(sanitizeOracleFailureCode(12)).toBe('PROVIDER_REJECTED');
  });

  it('applies default transport sleep between retryable attempts', async () => {
    let attempts = 0;
    const fetchImpl = (async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('ECONNRESET');
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-default-policy',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    // Omit sleep so defaultSleep (setTimeout) is used with a 1ms backoff.
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      fetchImpl,
      { maxAttempts: 2, initialBackoffMs: 1, maxBackoffMs: 1 },
    );
    await expect(http.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-default-policy',
    });
    expect(attempts).toBe(2);
  });

  it('aborts a hung fetch via the transport timeout', async () => {
    const hangingFetch = ((_url: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        // RequestInit.signal is AbortSignal | null | undefined
        const signal = init?.signal;
        if (signal == null) {
          return;
        }
        const onAbort = (): void => {
          const error = new Error('The operation was aborted');
          error.name = 'AbortError';
          reject(error);
        };
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      })) as typeof fetch;
    const hanging = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      hangingFetch,
      { timeoutMs: 20, maxAttempts: 1, sleep: async () => undefined },
    );
    await expect(hanging.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_TIMEOUT',
    });
  });

  it('times out when headers arrive but the response body stream never closes', async () => {
    // Headers OK; body never enqueues/closes — abort must stay active through
    // response.json() so submit() cannot hang past the configured timeout.
    const neverClosingBody = new ReadableStream<Uint8Array>({
      start() {
        // Deliberately leave the stream open.
      },
    });
    const headersThenHang = (async () =>
      new Response(neverClosingBody, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      headersThenHang,
      { timeoutMs: 20, maxAttempts: 1, sleep: async () => undefined },
    );

    const started = Date.now();
    await expect(http.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_TIMEOUT',
    });
    // Repro was still pending at 100ms with a 20ms timeout.
    expect(Date.now() - started).toBeLessThan(100);

    // Same hang with a second attempt: timeout is retryable transport.
    let hangAttempts = 0;
    const hangTwice = (async () => {
      hangAttempts += 1;
      return new Response(
        new ReadableStream<Uint8Array>({
          start() {
            /* never close */
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const retryingHang = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      hangTwice,
      { timeoutMs: 15, maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(retryingHang.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_TIMEOUT',
    });
    expect(hangAttempts).toBe(2);
  });

  it('times out body decode when the abort signal is already fired after late headers', async () => {
    const lateHeaders = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return new Response(
        JSON.stringify({
          external_job_id: 'job-late',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      lateHeaders,
      { timeoutMs: 5, maxAttempts: 1, sleep: async () => undefined },
    );
    await expect(http.submit(submitBody())).rejects.toMatchObject({
      failureCode: 'PROVIDER_TIMEOUT',
    });
  });

  it('retries cancel on retryable HTTP status through throwIfHttpFailed', async () => {
    let attempts = 0;
    const fetchImpl = (async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(JSON.stringify({}), { status: 500 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      fetchImpl,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(
      http.cancel({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });

  it('retries mid-body transport failure then succeeds (not PROVIDER_REJECTED)', async () => {
    let attempts = 0;
    const bodyResetThenOk = (async () => {
      attempts += 1;
      if (attempts === 1) {
        const failingBody = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.error(new TypeError('socket reset while reading body'));
          },
        });
        return new Response(failingBody, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-after-body-reset',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      bodyResetThenOk,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(http.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-after-body-reset',
    });
    expect(attempts).toBe(2);
  });

  it('drains bodies when cancel throws or body is null; non-Error body faults stay transport', async () => {
    let nullBodyAttempts = 0;
    const nullBody500 = (async () => {
      nullBodyAttempts += 1;
      if (nullBodyAttempts === 1) {
        return new Response(null, { status: 500 });
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-null-body',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const nullBodyHttp = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      nullBody500,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(nullBodyHttp.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-null-body',
    });

    let cancelThrowAttempts = 0;
    const cancelThrows = (async () => {
      cancelThrowAttempts += 1;
      if (cancelThrowAttempts === 1) {
        const hostile = new ReadableStream<Uint8Array>({
          start() {
            /* open */
          },
          cancel() {
            throw new Error('cancel failed');
          },
        });
        return new Response(hostile, { status: 503 });
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-after-hostile-cancel',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const hostileCancelHttp = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      cancelThrows,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(hostileCancelHttp.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-after-hostile-cancel',
    });

    // Body stream rejects with a non-Error reason → not treated as JSON parse failure.
    let nonErrorAttempts = 0;
    const nonErrorBody = (async () => {
      nonErrorAttempts += 1;
      if (nonErrorAttempts === 1) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.error('plain-string-socket-fault');
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-after-non-error',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const nonErrorHttp = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      nonErrorBody,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(nonErrorHttp.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-after-non-error',
    });
    expect(nonErrorAttempts).toBe(2);
  });

  it('bounds never-settling body.cancel with the attempt timeout and still retries', async () => {
    // A 500 with cancel() that never resolves must not leave submit() pending past timeoutMs.
    let attempts = 0;
    const hungCancelThenOk = (async () => {
      attempts += 1;
      if (attempts === 1) {
        const neverSettlingCancel = new ReadableStream<Uint8Array>({
          start() {
            /* open */
          },
          cancel() {
            return new Promise(() => {
              /* never settles */
            });
          },
        });
        return new Response(neverSettlingCancel, { status: 500 });
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-after-hung-cancel',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const http = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      hungCancelThenOk,
      { timeoutMs: 20, maxAttempts: 2, sleep: async () => undefined },
    );
    const started = Date.now();
    await expect(http.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-after-hung-cancel',
    });
    expect(attempts).toBe(2);
    // Repro: still pending after 100ms with timeoutMs 20 when cancel hung unbounded.
    expect(Date.now() - started).toBeLessThan(100);
  });

  it('cancels retryable response bodies before backoff on submit and cancel routes', async () => {
    let submitAttempts = 0;
    let submitBodyCancelled = false;
    const submitFetch = (async () => {
      submitAttempts += 1;
      if (submitAttempts === 1) {
        const tracked = new ReadableStream<Uint8Array>({
          start() {
            /* held open until cancel */
          },
          cancel() {
            submitBodyCancelled = true;
          },
        });
        return new Response(tracked, { status: 500 });
      }
      return new Response(
        JSON.stringify({
          external_job_id: 'job-after-cancel',
          organization_id: ORG,
          extraction_run_id: RUN,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const submitHttp = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      submitFetch,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(submitHttp.submit(submitBody())).resolves.toMatchObject({
      externalJobId: 'job-after-cancel',
    });
    expect(submitAttempts).toBe(2);
    expect(submitBodyCancelled).toBe(true);

    let cancelAttempts = 0;
    let cancelBodyCancelled = false;
    const cancelFetch = (async () => {
      cancelAttempts += 1;
      if (cancelAttempts === 1) {
        const tracked = new ReadableStream<Uint8Array>({
          start() {
            /* held open until cancel */
          },
          cancel() {
            cancelBodyCancelled = true;
          },
        });
        return new Response(tracked, { status: 500 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;
    const cancelHttp = new HttpOracleExtractionProvider(
      'https://oracle.example.invalid/',
      'token',
      cancelFetch,
      { maxAttempts: 2, sleep: async () => undefined },
    );
    await expect(
      cancelHttp.cancel({ organizationId: ORG, externalJobId: 'job-1' }),
    ).resolves.toBeUndefined();
    expect(cancelAttempts).toBe(2);
    expect(cancelBodyCancelled).toBe(true);
  });
});
