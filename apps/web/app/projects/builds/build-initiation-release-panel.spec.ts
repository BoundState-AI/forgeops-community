// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { BuildInitiationDraftSchema, type BuildInitiationDraft } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  type BrowserBuildCompletenessReport,
  type BrowserReleasedBuildReceipt,
} from '../../../lib/build-initiations-api-contract';
import {
  BuildReleaseAmbiguousError,
  BuildReleaseApiError,
  BuildReleaseSessionExpiredError,
  buildInitiationReleaseEndpoint,
  createBuildReleaseIdempotencyKeyStore,
  releaseBuildInitiation,
} from './build-initiation-release-panel';

const draftId = '0190f000-0000-7000-8000-000000000101';
const organizationId = '0190f000-0000-7000-8000-000000000102';
const programId = '0190f000-0000-7000-8000-000000000103';
const personId = '0190f000-0000-7000-8000-000000000104';
const now = '2026-08-30T22:30:00.000Z';
const draftDigestSha256 = 'a'.repeat(64);
const validationDigestSha256 = 'b'.repeat(64);
const expectedBinding = { organizationId, personId };

function draft(version = 8): BuildInitiationDraft {
  return BuildInitiationDraftSchema.parse({
    id: draftId,
    contractVersion: 1,
    organizationId,
    programId,
    state: 'DRAFT',
    currentStep: 'REVIEW_RELEASE',
    version,
    sections: {
      scope: {
        programId,
        projectName: 'Synthetic release project',
        projectDescription: 'Synthetic BUILD-02 release verification only.',
        customerReference: null,
        contractReference: null,
        intendedUse: null,
        criticality: 'HIGH',
      },
      product: null,
      controls: null,
      team: null,
      sources: null,
      process: null,
      quality: null,
      reviewRelease: {
        reviewNotes: 'Synthetic controlled release.',
        acknowledgedUnknownPaths: ['scope.intendedUse'],
      },
    },
    explicitUnknowns: [
      {
        path: 'scope.intendedUse',
        reason: 'Synthetic governed value pending.',
        resolutionOwnerPersonId: null,
        resolutionPlan: null,
      },
    ],
    createdByPersonId: personId,
    updatedByPersonId: personId,
    createdAt: now,
    updatedAt: now,
    releasedAt: null,
  });
}

function report(
  overrides: Partial<BrowserBuildCompletenessReport> = {},
): BrowserBuildCompletenessReport {
  return {
    contractVersion: 1,
    buildInitiationId: draftId,
    organizationId,
    programId,
    validatedVersion: 8,
    validatedByPersonId: personId,
    readyForRelease: true,
    releaseAuthorized: true,
    completedSteps: [
      'SCOPE',
      'PRODUCT',
      'CONTROLS',
      'TEAM',
      'SOURCES',
      'PROCESS',
      'QUALITY',
      'REVIEW_RELEASE',
    ],
    explicitUnknownCount: 1,
    issues: [],
    acknowledgedUnknownPaths: ['scope.intendedUse'],
    draftDigestSha256,
    validationDigestSha256,
    ...overrides,
  };
}

function receipt(
  overrides: Partial<BrowserReleasedBuildReceipt> = {},
): BrowserReleasedBuildReceipt {
  return {
    contractVersion: 1,
    buildId: '0190f000-0000-7000-8000-000000000501',
    organizationId,
    programId,
    projectId: '0190f000-0000-7000-8000-000000000502',
    buildInitiationId: draftId,
    releasedInitiationVersion: 9,
    draftDigestSha256,
    validationDigestSha256,
    releasedByPersonId: personId,
    releasedAt: '2026-08-30T23:00:00.000Z',
    bindings: {
      sourceSetId: '0190f000-0000-7000-8000-000000000503',
      tailoringEffortId: '0190f000-0000-7000-8000-000000000504',
      processAssuranceCaseId: '0190f000-0000-7000-8000-000000000505',
      workPlanId: '0190f000-0000-7000-8000-000000000506',
      travelerDraftRevisionId: '0190f000-0000-7000-8000-000000000507',
    },
    ...overrides,
  };
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  };
}

function response(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function mockFetch(
  implementation: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>,
): typeof fetch {
  return vi.fn(implementation) as unknown as typeof fetch;
}

describe('BUILD-02 controlled release browser client', () => {
  it('submits the exact two-digest command and accepts only its bound immutable receipt', async () => {
    const { storage, values } = memoryStorage();
    const keyStore = createBuildReleaseIdempotencyKeyStore({
      storage,
      idFactory: () => '0190f000-0000-7000-8000-000000000601',
    });
    let submittedBody: unknown;
    const fetchImpl = mockFetch(async (input, init) => {
      expect(String(input)).toBe(buildInitiationReleaseEndpoint(draftId));
      expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', cache: 'no-store' });
      expect(new Headers(init?.headers).get('idempotency-key')).toBe(
        'build02-release-8-0190f000-0000-7000-8000-000000000601',
      );
      submittedBody = JSON.parse(String(init?.body));
      return response(receipt());
    });

    await expect(
      releaseBuildInitiation(draft(), report(), {
        fetchImpl,
        keyStore,
        responseBinding: expectedBinding,
      }),
    ).resolves.toEqual(receipt());
    expect(submittedBody).toEqual({
      contractVersion: 1,
      expectedVersion: 8,
      draftDigestSha256,
      validationDigestSha256,
      acknowledgedUnknownPaths: ['scope.intendedUse'],
    });
    expect(values.size).toBe(0);
  });

  it('reuses one release identity through network, retryable HTTP, and 401 ambiguity until exact replay', async () => {
    const { storage, values } = memoryStorage();
    const keyStore = createBuildReleaseIdempotencyKeyStore({ storage });
    const requests: RequestInit[] = [];
    let attempt = 0;
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      attempt += 1;
      if (attempt === 1) throw new TypeError('synthetic connection reset');
      if (attempt === 2) return response({ code: 'REQUEST_TIMEOUT' }, 408);
      if (attempt === 3) return response({ code: 'TOO_EARLY' }, 425);
      if (attempt === 4) return response({ code: 'RATE_LIMITED' }, 429);
      if (attempt === 5) return response({ code: 'SERVICE_UNAVAILABLE' }, 503);
      if (attempt === 6) return response({ code: 'UNAUTHENTICATED' }, 401);
      return response(receipt());
    });
    const release = () =>
      releaseBuildInitiation(draft(), report(), {
        fetchImpl,
        keyStore,
        responseBinding: expectedBinding,
      });

    await expect(release()).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
    await expect(release()).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
    await expect(release()).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
    await expect(release()).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
    await expect(release()).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
    await expect(release()).rejects.toBeInstanceOf(BuildReleaseSessionExpiredError);
    await expect(release()).resolves.toEqual(receipt());

    const keys = requests.map((init) => new Headers(init.headers).get('idempotency-key'));
    expect(new Set(keys).size).toBe(1);
    expect(values.size).toBe(0);
  });

  it('rotates the release identity when either report digest changes', async () => {
    const { storage, values } = memoryStorage();
    const ids = ['0190f000-0000-7000-8000-000000000611', '0190f000-0000-7000-8000-000000000612'];
    const keyStore = createBuildReleaseIdempotencyKeyStore({
      storage,
      idFactory: () => ids.shift() ?? '0190f000-0000-7000-8000-000000000699',
    });
    const requests: RequestInit[] = [];
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      throw new TypeError('synthetic connection reset');
    });

    await expect(
      releaseBuildInitiation(draft(), report(), {
        fetchImpl,
        keyStore,
        responseBinding: expectedBinding,
      }),
    ).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
    await expect(
      releaseBuildInitiation(draft(), report({ validationDigestSha256: 'c'.repeat(64) }), {
        fetchImpl,
        keyStore,
        responseBinding: expectedBinding,
      }),
    ).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);

    expect(new Headers(requests[1]?.headers).get('idempotency-key')).not.toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
    expect(values.size).toBe(1);
  });

  it('rotates the release identity when the authenticated actor changes', async () => {
    const { storage } = memoryStorage();
    const ids = ['0190f000-0000-7000-8000-000000000621', '0190f000-0000-7000-8000-000000000622'];
    const keyStore = createBuildReleaseIdempotencyKeyStore({
      storage,
      idFactory: () => ids.shift() ?? '0190f000-0000-7000-8000-000000000699',
    });
    const requests: RequestInit[] = [];
    const fetchImpl = mockFetch(async (_input, init) => {
      requests.push(init ?? {});
      throw new Error('Synthetic ambiguous transport.');
    });
    const alternatePersonId = '0190f000-0000-7000-8000-000000000099';

    await expect(
      releaseBuildInitiation(draft(), report(), {
        fetchImpl,
        keyStore,
        responseBinding: expectedBinding,
      }),
    ).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
    await expect(
      releaseBuildInitiation(draft(), report({ validatedByPersonId: alternatePersonId }), {
        fetchImpl,
        keyStore,
        responseBinding: { ...expectedBinding, personId: alternatePersonId },
      }),
    ).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);

    expect(new Headers(requests[1]?.headers).get('idempotency-key')).not.toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
  });

  it.each([403, 404, 409, 422])(
    'clears the command identity after a confirmed %s response',
    async (status) => {
      const { storage, values } = memoryStorage();
      const keyStore = createBuildReleaseIdempotencyKeyStore({ storage });
      const fetchImpl = mockFetch(async () =>
        response(
          {
            statusCode: status,
            code: status === 409 ? 'VERSION_CONFLICT' : 'CONFIRMED_RELEASE_REJECTION',
            message: 'Synthetic confirmed release rejection.',
            correlationId: null,
            details: {},
          },
          status,
        ),
      );

      await expect(
        releaseBuildInitiation(draft(), report(), {
          fetchImpl,
          keyStore,
          responseBinding: expectedBinding,
        }),
      ).rejects.toMatchObject({ name: 'BuildReleaseApiError', status });
      expect(values.size).toBe(0);
    },
  );

  it('keeps project-name conflict distinct from a stale-version conflict', async () => {
    const { storage, values } = memoryStorage();
    const keyStore = createBuildReleaseIdempotencyKeyStore({ storage });
    const fetchImpl = mockFetch(async () =>
      response(
        {
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Synthetic project name conflict.',
          correlationId: null,
          details: { rejectionCode: 'PROJECT_NAME_CONFLICT' },
        },
        409,
      ),
    );

    await expect(
      releaseBuildInitiation(draft(), report(), {
        fetchImpl,
        keyStore,
        responseBinding: expectedBinding,
      }),
    ).rejects.toMatchObject({
      name: 'BuildReleaseApiError',
      status: 409,
      code: 'PROJECT_NAME_CONFLICT',
      message: expect.stringContaining('Return to Scope'),
    });
    expect(values.size).toBe(0);
  });

  it.each([
    ['organization', { organizationId: '0190f000-0000-7000-8000-000000000999' }],
    ['program', { programId: '0190f000-0000-7000-8000-000000000999' }],
    ['actor', { releasedByPersonId: '0190f000-0000-7000-8000-000000000999' }],
    ['resource', { buildInitiationId: '0190f000-0000-7000-8000-000000000999' }],
    ['version', { releasedInitiationVersion: 10 }],
    ['draft digest', { draftDigestSha256: 'c'.repeat(64) }],
    ['validation digest', { validationDigestSha256: 'c'.repeat(64) }],
  ] as const)(
    'keeps the exact identity after a mismatched 2xx %s receipt',
    async (_case, mismatch) => {
      const { storage, values } = memoryStorage();
      const keyStore = createBuildReleaseIdempotencyKeyStore({ storage });
      const requests: RequestInit[] = [];
      const fetchImpl = mockFetch(async (_input, init) => {
        requests.push(init ?? {});
        return response(receipt(mismatch));
      });

      await expect(
        releaseBuildInitiation(draft(), report(), {
          fetchImpl,
          keyStore,
          responseBinding: expectedBinding,
        }),
      ).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
      await expect(
        releaseBuildInitiation(draft(), report(), {
          fetchImpl,
          keyStore,
          responseBinding: expectedBinding,
        }),
      ).rejects.toBeInstanceOf(BuildReleaseAmbiguousError);
      expect(new Headers(requests[1]?.headers).get('idempotency-key')).toBe(
        new Headers(requests[0]?.headers).get('idempotency-key'),
      );
      expect(values.size).toBe(1);
    },
  );

  it('fails locally when the readiness report is stale or unauthorized', async () => {
    const fetchImpl = mockFetch(async () => response(receipt()));

    await expect(
      releaseBuildInitiation(draft(), report({ validatedVersion: 7 }), {
        fetchImpl,
        responseBinding: expectedBinding,
      }),
    ).rejects.toBeInstanceOf(BuildReleaseApiError);
    await expect(
      releaseBuildInitiation(
        draft(),
        report({ readyForRelease: false, releaseAuthorized: false }),
        { fetchImpl, responseBinding: expectedBinding },
      ),
    ).rejects.toBeInstanceOf(BuildReleaseApiError);
    await expect(
      releaseBuildInitiation(draft(), report({ explicitUnknownCount: 0 }), {
        fetchImpl,
        responseBinding: expectedBinding,
      }),
    ).rejects.toBeInstanceOf(BuildReleaseApiError);
    const unacknowledged = draft();
    await expect(
      releaseBuildInitiation(
        BuildInitiationDraftSchema.parse({
          ...unacknowledged,
          sections: {
            ...unacknowledged.sections,
            reviewRelease: {
              reviewNotes: unacknowledged.sections.reviewRelease?.reviewNotes ?? null,
              acknowledgedUnknownPaths: [],
            },
          },
        }),
        report(),
        { fetchImpl, responseBinding: expectedBinding },
      ),
    ).rejects.toBeInstanceOf(BuildReleaseApiError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
