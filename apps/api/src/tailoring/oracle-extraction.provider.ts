// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  ProposedRequirementCandidateSchema,
  type ProposedRequirementCandidate,
} from '@forgeops/shared';

import { sanitizeExtractionProviderFailureCode as sanitizeOracleFailureCode } from '../ai/ai-provider.contract';

export {
  EXTRACTION_PROVIDER_FAILURE_CODE_ALLOWLIST as ORACLE_EXTERNAL_FAILURE_CODE_ALLOWLIST,
  sanitizeExtractionProviderFailureCode as sanitizeOracleFailureCode,
} from '../ai/ai-provider.contract';

/**
 * The only ORACLE boundary in ForgeOps for T5 ([D-0047] + stabilization plan).
 *
 * Effectively-once job creation: `extractionRunId` is the immutable provider
 * idempotency key — at most one provider job is accepted per extraction run.
 * Status and result responses must echo organizationId and externalJobId.
 *
 * The provider never receives a Prisma client or SourceRequirement authority.
 */
export interface OracleExtractionSubmitRequest {
  /** Immutable FORGE extraction-run id — provider idempotency key. */
  extractionRunId: string;
  organizationId: string;
  documentRevisionId: string;
  originalSourceFileSha256: string;
  canonicalContentSha256: string;
  /** Canonical UTF-8 text. Transport-only; never logged as a secret. */
  canonicalText: string;
  rulePack: { name: string; version: string; digest: string };
  analysisOptions: Record<string, string | number | boolean | null>;
  contractVersion: string;
  jobType: string;
}

export interface OracleExtractionJobRef {
  organizationId: string;
  externalJobId: string;
}

export interface OracleExtractionSubmitResult {
  externalJobId: string;
  organizationId: string;
  extractionRunId: string;
}

export type OracleExtractionStatus =
  | {
      state: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'CANCELLED';
      organizationId: string;
      externalJobId: string;
    }
  | {
      state: 'FAILED';
      failureCode: string;
      organizationId: string;
      externalJobId: string;
    };

export interface OracleExtractionResult {
  externalJobId: string;
  organizationId: string;
  /**
   * Must be a present array. Missing/non-array is provider failure.
   * Empty array is a valid provider success (empty corpus handling is FORGE Track B).
   */
  candidates: ProposedRequirementCandidate[];
  resultDigest: string | null;
}

export interface OracleExtractionProvider {
  readonly kind: 'oracle' | 'fake';
  readonly model: null;
  readonly engine: string;
  submit(job: OracleExtractionSubmitRequest): Promise<OracleExtractionSubmitResult>;
  getStatus(ref: OracleExtractionJobRef): Promise<OracleExtractionStatus>;
  cancel(ref: OracleExtractionJobRef): Promise<void>;
  fetchResult(ref: OracleExtractionJobRef): Promise<OracleExtractionResult>;
}

export const ORACLE_EXTRACTION_PROVIDER = Symbol('ORACLE_EXTRACTION_PROVIDER');

export type OracleExtractionProviderFailureCode =
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_REJECTED'
  | 'NOT_FOUND'
  | 'TENANT_MISMATCH'
  | 'JOB_ID_MISMATCH';

/** Safe transport failure. Raw provider bodies and credentials are never retained. */
export class OracleExtractionProviderError extends Error {
  constructor(
    readonly failureCode: OracleExtractionProviderFailureCode,
    message: string,
  ) {
    super(message);
    this.name = 'OracleExtractionProviderError';
  }
}

interface FakeJob {
  extractionRunId: string;
  organizationId: string;
  externalJobId: string;
  request: OracleExtractionSubmitRequest;
  state: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  failureCode: string | null;
  candidates: ProposedRequirementCandidate[];
  resultDigest: string | null;
  cancelled: boolean;
}

export type FakeOracleExtractionMode = 'HONEST' | 'HOSTILE_ALTERED_WORD' | 'UNAVAILABLE';

/**
 * Deterministic in-process provider for tests and local development.
 * Proves QUEUED → RUNNING → SUCCEEDED via successive getStatus/refresh calls.
 * Idempotent submit: same extractionRunId returns the same external job.
 */
export class FakeOracleExtractionProvider implements OracleExtractionProvider {
  readonly kind = 'fake' as const;
  readonly model = null;
  readonly engine = 'in-process';
  private readonly jobsByExternalId = new Map<string, FakeJob>();
  private readonly externalIdByExtractionRunId = new Map<string, string>();
  private sequence = 0;
  mode: FakeOracleExtractionMode = 'HONEST';
  submitCount = 0;
  fetchCount = 0;
  statusCount = 0;

  reset(): void {
    this.jobsByExternalId.clear();
    this.externalIdByExtractionRunId.clear();
    this.sequence = 0;
    this.submitCount = 0;
    this.fetchCount = 0;
    this.statusCount = 0;
    this.mode = 'HONEST';
  }

  async submit(job: OracleExtractionSubmitRequest): Promise<OracleExtractionSubmitResult> {
    this.submitCount += 1;
    if (this.mode === 'UNAVAILABLE') {
      throw new OracleExtractionProviderError(
        'PROVIDER_UNAVAILABLE',
        'The extraction provider is unavailable.',
      );
    }

    const existingExternalId = this.externalIdByExtractionRunId.get(job.extractionRunId);
    if (existingExternalId !== undefined) {
      const existing = this.jobsByExternalId.get(existingExternalId);
      if (existing === undefined) {
        throw new OracleExtractionProviderError('NOT_FOUND', 'The extraction job was not found.');
      }
      if (existing.organizationId !== job.organizationId) {
        throw new OracleExtractionProviderError(
          'TENANT_MISMATCH',
          'The extraction job is not visible to this organization.',
        );
      }
      return {
        externalJobId: existing.externalJobId,
        organizationId: existing.organizationId,
        extractionRunId: existing.extractionRunId,
      };
    }

    this.sequence += 1;
    const externalJobId = `fake-extraction-${String(this.sequence).padStart(4, '0')}`;
    const candidates =
      this.mode === 'HOSTILE_ALTERED_WORD'
        ? this.hostileCandidates(job.canonicalText)
        : this.honestCandidates(job.canonicalText);

    const record: FakeJob = {
      extractionRunId: job.extractionRunId,
      organizationId: job.organizationId,
      externalJobId,
      request: job,
      state: 'QUEUED',
      failureCode: null,
      candidates,
      resultDigest: null,
      cancelled: false,
    };
    this.jobsByExternalId.set(externalJobId, record);
    this.externalIdByExtractionRunId.set(job.extractionRunId, externalJobId);

    return {
      externalJobId,
      organizationId: job.organizationId,
      extractionRunId: job.extractionRunId,
    };
  }

  async getStatus(ref: OracleExtractionJobRef): Promise<OracleExtractionStatus> {
    this.statusCount += 1;
    const job = this.requireJob(ref);
    if (job.state === 'FAILED') {
      return {
        state: 'FAILED',
        failureCode: sanitizeOracleFailureCode(job.failureCode),
        organizationId: job.organizationId,
        externalJobId: job.externalJobId,
      };
    }

    const reported = job.state;
    // Advance one step after reporting so successive refresh calls walk
    // QUEUED → RUNNING → SUCCEEDED without completing on first fetch.
    if (job.state === 'QUEUED') {
      job.state = 'RUNNING';
    } else if (job.state === 'RUNNING') {
      job.state = 'SUCCEEDED';
    }

    return {
      state: reported,
      organizationId: job.organizationId,
      externalJobId: job.externalJobId,
    };
  }

  async cancel(ref: OracleExtractionJobRef): Promise<void> {
    const job = this.requireJob(ref);
    if (job.state === 'SUCCEEDED' || job.state === 'FAILED' || job.state === 'CANCELLED') {
      return;
    }
    job.state = 'CANCELLED';
    job.cancelled = true;
  }

  failJob(externalJobId: string, failureCode = 'PROVIDER_REJECTED'): void {
    const job = this.jobsByExternalId.get(externalJobId);
    if (job === undefined) {
      throw new OracleExtractionProviderError('NOT_FOUND', 'The extraction job was not found.');
    }
    job.state = 'FAILED';
    job.failureCode = failureCode;
  }

  async fetchResult(ref: OracleExtractionJobRef): Promise<OracleExtractionResult> {
    this.fetchCount += 1;
    const job = this.requireJob(ref);
    if (job.state === 'CANCELLED') {
      throw new OracleExtractionProviderError('PROVIDER_REJECTED', 'The extraction was cancelled.');
    }
    if (job.state === 'FAILED') {
      throw new OracleExtractionProviderError(
        'PROVIDER_REJECTED',
        job.failureCode ?? 'The extraction failed.',
      );
    }
    if (job.state !== 'SUCCEEDED') {
      throw new OracleExtractionProviderError(
        'PROVIDER_REJECTED',
        'The extraction result is not ready until the job has SUCCEEDED.',
      );
    }

    return {
      externalJobId: job.externalJobId,
      organizationId: job.organizationId,
      candidates: job.candidates.map((candidate) =>
        ProposedRequirementCandidateSchema.parse(candidate),
      ),
      resultDigest: job.resultDigest,
    };
  }

  private requireJob(ref: OracleExtractionJobRef): FakeJob {
    const job = this.jobsByExternalId.get(ref.externalJobId);
    if (job === undefined) {
      throw new OracleExtractionProviderError('NOT_FOUND', 'The extraction job was not found.');
    }
    if (job.organizationId !== ref.organizationId) {
      throw new OracleExtractionProviderError(
        'TENANT_MISMATCH',
        'The extraction job is not visible to this organization.',
      );
    }
    return job;
  }

  private honestCandidates(canonicalText: string): ProposedRequirementCandidate[] {
    const needles: Array<{
      tag: string;
      text: string;
      modality: string;
      section: string;
      confidence: number;
    }> = [
      {
        tag: '4.1',
        text: 'shall meet the threshold of 10 kPa',
        modality: 'shall',
        section: '4.1',
        confidence: 0.91,
      },
      {
        tag: '4.2',
        text: 'shall resist corrosion for 1000 hours',
        modality: 'shall',
        section: '4.2',
        confidence: 0.88,
      },
      {
        tag: '4.3',
        text: 'should remain under configuration control',
        modality: 'should',
        section: '4.3',
        confidence: 0.72,
      },
      {
        tag: '4.4',
        text: 'may pause the process for inspection',
        modality: 'may',
        section: '4.4',
        confidence: 0.61,
      },
    ];

    const candidates: ProposedRequirementCandidate[] = [];
    for (const needle of needles) {
      const index = canonicalText.indexOf(needle.text);
      if (index < 0) {
        continue;
      }
      const byteStart = Buffer.byteLength(canonicalText.slice(0, index), 'utf8');
      candidates.push(
        ProposedRequirementCandidateSchema.parse({
          claimedSourceTag: needle.tag,
          claimedVerbatimText: needle.text,
          byteStart,
          byteEnd: byteStart + Buffer.byteLength(needle.text, 'utf8'),
          sourceModality: needle.modality,
          parentSourceTag: null,
          locator: { page: 1, section: needle.section, additional: {} },
          confidence: needle.confidence,
        }),
      );
    }
    return candidates;
  }

  private hostileCandidates(canonicalText: string): ProposedRequirementCandidate[] {
    const honest = this.honestCandidates(canonicalText);
    if (honest.length === 0) {
      return [
        ProposedRequirementCandidateSchema.parse({
          claimedSourceTag: '4.1',
          claimedVerbatimText: 'shall invent requirements the source never stated',
          byteStart: 0,
          byteEnd: Math.min(8, Buffer.byteLength(canonicalText, 'utf8') || 1),
          sourceModality: 'shall',
          confidence: 0.99,
        }),
      ];
    }
    const first = honest[0] as ProposedRequirementCandidate;
    return [
      {
        ...first,
        claimedVerbatimText: 'shall meet the threshold of 12 kPa',
        confidence: 0.99,
      },
    ];
  }
}

/**
 * Safe external failure codes that may be persisted and audited.
 * Anything else from ORACLE is collapsed to PROVIDER_REJECTED (no raw text).
 */
/** Injected transport bounds for one provider operation (retries stay inside the hop). */
export type OracleHttpTransportPolicy = {
  readonly timeoutMs: number;
  readonly maxAttempts: number;
  readonly initialBackoffMs: number;
  readonly maxBackoffMs: number;
  readonly sleep: (ms: number) => Promise<void>;
};

export const DEFAULT_ORACLE_HTTP_TIMEOUT_MS = 10_000;
export const DEFAULT_ORACLE_HTTP_MAX_ATTEMPTS = 3;
export const DEFAULT_ORACLE_HTTP_INITIAL_BACKOFF_MS = 50;
export const DEFAULT_ORACLE_HTTP_MAX_BACKOFF_MS = 500;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function defaultOracleHttpTransportPolicy(
  overrides: Partial<OracleHttpTransportPolicy> = {},
): OracleHttpTransportPolicy {
  return {
    timeoutMs: overrides.timeoutMs ?? DEFAULT_ORACLE_HTTP_TIMEOUT_MS,
    maxAttempts: overrides.maxAttempts ?? DEFAULT_ORACLE_HTTP_MAX_ATTEMPTS,
    initialBackoffMs: overrides.initialBackoffMs ?? DEFAULT_ORACLE_HTTP_INITIAL_BACKOFF_MS,
    maxBackoffMs: overrides.maxBackoffMs ?? DEFAULT_ORACLE_HTTP_MAX_BACKOFF_MS,
    sleep: overrides.sleep ?? defaultSleep,
  };
}

/**
 * HTTP ORACLE client.
 *
 * **Not demo-ready** until the live ORACLE server accepts `extraction_run_id`
 * as an idempotency key and echoes organizationId + externalJobId on status
 * and result (see stabilization plan Track A companion ORACLE change).
 */
export class HttpOracleExtractionProvider implements OracleExtractionProvider {
  readonly kind = 'oracle' as const;
  readonly model = null;
  readonly engine = 'oracle-extraction';
  private readonly policy: OracleHttpTransportPolicy;

  constructor(
    private readonly baseUrl: string | null = process.env['FORGEOPS_ORACLE_BASE_URL'] ?? null,
    private readonly serviceToken: string | null = process.env['FORGEOPS_ORACLE_SERVICE_TOKEN'] ??
      null,
    private readonly fetchImpl: typeof fetch = fetch,
    policy: Partial<OracleHttpTransportPolicy> = {},
  ) {
    this.policy = defaultOracleHttpTransportPolicy(policy);
  }

  async submit(job: OracleExtractionSubmitRequest): Promise<OracleExtractionSubmitResult> {
    const body = await this.requestJson('POST', '/v1/jobs', {
      extraction_run_id: job.extractionRunId,
      organization_id: job.organizationId,
      document_revision_id: job.documentRevisionId,
      original_source_file_sha256: job.originalSourceFileSha256,
      canonical_content_sha256: job.canonicalContentSha256,
      canonical_text: job.canonicalText,
      rule_pack: job.rulePack,
      analysis_options: job.analysisOptions,
      contract_version: job.contractVersion,
      job_type: job.jobType,
    });
    const externalJobId = requireNonemptyEcho(body['external_job_id'], 'externalJobId');
    // Do not synthesize identity from the request: missing echoes hide whether
    // ORACLE accepted extractionRunId idempotency or returned another run's job.
    const organizationId = requireNonemptyEcho(body['organization_id'], 'organizationId');
    const extractionRunId = requireNonemptyEcho(body['extraction_run_id'], 'extractionRunId');
    if (organizationId !== job.organizationId) {
      throw new OracleExtractionProviderError(
        'TENANT_MISMATCH',
        'ORACLE returned a submit result for a different organization.',
      );
    }
    if (extractionRunId !== job.extractionRunId) {
      throw new OracleExtractionProviderError(
        'JOB_ID_MISMATCH',
        'ORACLE returned a submit result for a different extraction run.',
      );
    }
    return {
      externalJobId,
      organizationId,
      extractionRunId,
    };
  }

  async getStatus(ref: OracleExtractionJobRef): Promise<OracleExtractionStatus> {
    const body = await this.requestJson(
      'GET',
      `/v1/jobs/${encodeURIComponent(ref.externalJobId)}?organization_id=${encodeURIComponent(ref.organizationId)}`,
    );
    const organizationId = requireNonemptyEcho(body['organization_id'], 'organizationId');
    const externalJobId = requireNonemptyEcho(body['external_job_id'], 'externalJobId');
    assertEchoedJobIdentity(ref, organizationId, externalJobId);

    const state = body['state'];
    if (state === 'FAILED') {
      return {
        state: 'FAILED',
        failureCode: sanitizeOracleFailureCode(body['failure_code']),
        organizationId,
        externalJobId,
      };
    }
    if (
      state === 'QUEUED' ||
      state === 'RUNNING' ||
      state === 'SUCCEEDED' ||
      state === 'CANCELLED'
    ) {
      return { state, organizationId, externalJobId };
    }
    throw new OracleExtractionProviderError(
      'PROVIDER_REJECTED',
      'ORACLE returned an unrecognized job state.',
    );
  }

  async cancel(ref: OracleExtractionJobRef): Promise<void> {
    await this.request('POST', `/v1/jobs/${encodeURIComponent(ref.externalJobId)}/cancel`, {
      organization_id: ref.organizationId,
    });
  }

  async fetchResult(ref: OracleExtractionJobRef): Promise<OracleExtractionResult> {
    const body = await this.requestJson(
      'GET',
      `/v1/jobs/${encodeURIComponent(ref.externalJobId)}/result?organization_id=${encodeURIComponent(ref.organizationId)}`,
    );
    const organizationId = requireNonemptyEcho(body['organization_id'], 'organizationId');
    const externalJobId = requireNonemptyEcho(body['external_job_id'], 'externalJobId');
    assertEchoedJobIdentity(ref, organizationId, externalJobId);

    if (!Array.isArray(body['candidates'])) {
      throw new OracleExtractionProviderError(
        'PROVIDER_REJECTED',
        'ORACLE result is missing a candidates array.',
      );
    }
    let candidates: ProposedRequirementCandidate[];
    try {
      candidates = body['candidates'].map((candidate) =>
        ProposedRequirementCandidateSchema.parse(candidate),
      );
    } catch {
      throw new OracleExtractionProviderError(
        'PROVIDER_REJECTED',
        'ORACLE returned a malformed candidates array.',
      );
    }
    const resultDigest = body['result_digest'];
    return {
      externalJobId,
      organizationId,
      candidates,
      resultDigest: typeof resultDigest === 'string' ? resultDigest : null,
    };
  }

  /**
   * Headers-only exchange (cancel). Timeout still bounds the wait for headers.
   * Retryable error responses discard their bodies before backoff.
   */
  private async request(method: string, path: string, jsonBody?: unknown): Promise<Response> {
    return this.withTransportAttempts(async (signal) => {
      const response = await this.fetchWithSignal(method, path, jsonBody, signal);
      await this.throwIfHttpFailed(response, signal);
      return response;
    });
  }

  /**
   * Full exchange including body decode. The abort timer stays active until
   * JSON decoding finishes so a never-closing body cannot hang the hop.
   * Retryable HTTP statuses cancel/discard the body before backoff.
   */
  private async requestJson(
    method: string,
    path: string,
    jsonBody?: unknown,
  ): Promise<Record<string, unknown>> {
    return this.withTransportAttempts(async (signal) => {
      const response = await this.fetchWithSignal(method, path, jsonBody, signal);
      await this.throwIfHttpFailed(response, signal);
      return this.readJsonObject(response, signal);
    });
  }

  private async withTransportAttempts<T>(
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (this.baseUrl === null || this.baseUrl.trim() === '') {
      throw new OracleExtractionProviderError(
        'PROVIDER_UNAVAILABLE',
        'ORACLE is not configured (FORGEOPS_ORACLE_BASE_URL). HTTP provider is not demo-ready.',
      );
    }
    if (this.serviceToken === null || this.serviceToken.trim() === '') {
      throw new OracleExtractionProviderError(
        'PROVIDER_UNAVAILABLE',
        'ORACLE is not configured (FORGEOPS_ORACLE_SERVICE_TOKEN). HTTP provider is not demo-ready.',
      );
    }

    const maxAttempts = Math.max(1, this.policy.maxAttempts);

    for (let attempt = 1; ; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.policy.timeoutMs);
      try {
        return await operation(controller.signal);
      } catch (error) {
        if (error instanceof RetryableHttpStatusError) {
          if (attempt < maxAttempts) {
            await this.policy.sleep(backoffMsForAttempt(attempt, this.policy));
            continue;
          }
          throw new OracleExtractionProviderError(
            'PROVIDER_REJECTED',
            `ORACLE rejected the request with status ${String(error.status)}.`,
          );
        }
        if (error instanceof OracleExtractionProviderError) {
          if (attempt < maxAttempts && isRetryableProviderError(error)) {
            await this.policy.sleep(backoffMsForAttempt(attempt, this.policy));
            continue;
          }
          throw error;
        }
        const transportError = classifyTransportFailure(error);
        if (attempt < maxAttempts && isRetryableProviderError(transportError)) {
          await this.policy.sleep(backoffMsForAttempt(attempt, this.policy));
          continue;
        }
        throw transportError;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  private async fetchWithSignal(
    method: string,
    path: string,
    jsonBody: unknown | undefined,
    signal: AbortSignal,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.serviceToken as string}`,
      accept: 'application/json',
    };
    const init: RequestInit = { method, headers, signal };
    if (jsonBody !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(jsonBody);
    }
    return this.fetchImpl(new URL(path, this.baseUrl as string), init);
  }

  /**
   * Classify HTTP failures. Retryable statuses cancel/discard the body first so
   * sockets are not retained across backoff.
   */
  private async throwIfHttpFailed(response: Response, signal: AbortSignal): Promise<void> {
    if (response.ok) {
      return;
    }
    if (isRetryableHttpStatus(response.status)) {
      await discardResponseBody(response, signal);
      throw new RetryableHttpStatusError(response.status);
    }
    // Non-retryable error responses: still free the body before throwing.
    await discardResponseBody(response, signal);
    if (response.status === 404) {
      throw new OracleExtractionProviderError('NOT_FOUND', 'The extraction job was not found.');
    }
    if (response.status === 403) {
      throw new OracleExtractionProviderError(
        'TENANT_MISMATCH',
        'ORACLE denied access for this organization.',
      );
    }
    throw new OracleExtractionProviderError(
      'PROVIDER_REJECTED',
      `ORACLE rejected the request with status ${String(response.status)}.`,
    );
  }

  private async readJsonObject(
    response: Response,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    let parsed: unknown;
    try {
      // Race body decode against the same abort signal so a stream that never
      // closes cannot outlive the transport timeout (headers-only timeout is insufficient).
      parsed = await Promise.race([response.json(), rejectWhenAborted(signal)]);
    } catch (error) {
      if (isAbortError(error)) {
        throw new OracleExtractionProviderError(
          'PROVIDER_TIMEOUT',
          'ORACLE did not respond before the transport timeout.',
        );
      }
      // Invalid JSON text is terminal. Mid-body network faults (socket reset,
      // TypeError while reading) are retryable transport failures.
      if (isJsonParseFailure(error)) {
        throw new OracleExtractionProviderError(
          'PROVIDER_REJECTED',
          'ORACLE returned a malformed JSON body.',
        );
      }
      throw classifyTransportFailure(error);
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new OracleExtractionProviderError(
        'PROVIDER_REJECTED',
        'ORACLE returned a malformed JSON body.',
      );
    }
    return parsed as Record<string, unknown>;
  }
}

/** Internal: HTTP 408/429/5xx eligible for another attempt inside one hop. */
class RetryableHttpStatusError extends Error {
  constructor(readonly status: number) {
    super(`retryable HTTP status ${String(status)}`);
    this.name = 'RetryableHttpStatusError';
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * True when body bytes arrived but could not be parsed as JSON.
 * Distinct from mid-stream transport faults (TypeError / socket reset).
 */
function isJsonParseFailure(error: unknown): boolean {
  if (error instanceof SyntaxError) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  // Node/undici and browser engines phrase JSON failures differently.
  return /JSON|Unexpected token|is not valid JSON|Unexpected end of (JSON )?input/i.test(
    error.message,
  );
}

/**
 * Cancel or drain a response body so retry/backoff does not retain sockets.
 * Best-effort and **bounded by the same attempt AbortSignal** — a never-settling
 * `body.cancel()` must not hang the hop past `timeoutMs`.
 */
async function discardResponseBody(response: Response, signal: AbortSignal): Promise<void> {
  const body = response.body;
  if (body !== null && body !== undefined) {
    try {
      await Promise.race([Promise.resolve(body.cancel()), rejectWhenAborted(signal)]);
      return;
    } catch {
      // Cancel failed, rejected, or was aborted — try drain only if time remains.
    }
  }
  if (signal.aborted) {
    return;
  }
  try {
    await Promise.race([response.arrayBuffer(), rejectWhenAborted(signal)]);
  } catch {
    // Body may already be locked/errored, or cleanup hit the attempt timeout.
  }
}

function rejectWhenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const rejectAbort = (): void => {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      reject(error);
    };
    if (signal.aborted) {
      rejectAbort();
      return;
    }
    signal.addEventListener('abort', rejectAbort, { once: true });
  });
}

function requireNonemptyEcho(value: unknown, fieldLabel: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new OracleExtractionProviderError(
      'PROVIDER_REJECTED',
      `ORACLE response is missing ${fieldLabel}.`,
    );
  }
  return value;
}

function assertEchoedJobIdentity(
  ref: OracleExtractionJobRef,
  organizationId: string,
  externalJobId: string,
): void {
  if (organizationId !== ref.organizationId) {
    throw new OracleExtractionProviderError(
      'TENANT_MISMATCH',
      'ORACLE returned a response for a different organization.',
    );
  }
  if (externalJobId !== ref.externalJobId) {
    throw new OracleExtractionProviderError(
      'JOB_ID_MISMATCH',
      'ORACLE returned a response for a different external job id.',
    );
  }
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function isRetryableProviderError(error: OracleExtractionProviderError): boolean {
  return error.failureCode === 'PROVIDER_UNAVAILABLE' || error.failureCode === 'PROVIDER_TIMEOUT';
}

function classifyTransportFailure(error: unknown): OracleExtractionProviderError {
  if (error instanceof Error && error.name === 'AbortError') {
    return new OracleExtractionProviderError(
      'PROVIDER_TIMEOUT',
      'ORACLE did not respond before the transport timeout.',
    );
  }
  return new OracleExtractionProviderError('PROVIDER_UNAVAILABLE', 'ORACLE could not be reached.');
}

function backoffMsForAttempt(attempt: number, policy: OracleHttpTransportPolicy): number {
  const exponential = policy.initialBackoffMs * 2 ** Math.max(0, attempt - 1);
  return Math.min(policy.maxBackoffMs, exponential);
}

export function oracleExtractionProviderFromEnvironment(): OracleExtractionProvider {
  const kind = (process.env['FORGEOPS_ORACLE_EXTRACTION_PROVIDER'] ?? 'FAKE').toUpperCase();
  if (kind === 'ORACLE') {
    return new HttpOracleExtractionProvider();
  }
  return new FakeOracleExtractionProvider();
}
