// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { BuildInitiationDraftSchema } from '@forgeops/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));

import {
  BuildInitiationStartApiError,
  BuildInitiationStartForm,
  BuildInitiationStartTransportError,
  buildInitiationCreateCanonicalRequestDigest,
  buildInitiationFormRequest,
  createBuildInitiationCreateIdempotencyKeyStore,
  createBuildInitiationDraft,
} from './build-initiation-start-form';

const programId = '0190f000-0000-7000-8000-000000000080';
const draftId = '0190f000-0000-7000-8000-000000000180';
const personId = '0190f000-0000-7000-8000-000000000026';
const organizationId = '0190f000-0000-7000-8000-000000000001';
const responseBinding = { organizationId, personId };

function draft() {
  return BuildInitiationDraftSchema.parse({
    id: draftId,
    contractVersion: 1,
    organizationId,
    programId,
    state: 'DRAFT',
    currentStep: 'SCOPE',
    version: 1,
    sections: {
      scope: {
        programId,
        projectName: 'Synthetic build',
        projectDescription: null,
        customerReference: null,
        contractReference: null,
        intendedUse: null,
        criticality: null,
      },
      product: null,
      controls: null,
      team: null,
      sources: null,
      process: null,
      quality: null,
      reviewRelease: null,
    },
    explicitUnknowns: [],
    createdByPersonId: personId,
    updatedByPersonId: personId,
    createdAt: '2026-08-30T22:00:00.000Z',
    updatedAt: '2026-08-30T22:00:00.000Z',
    releasedAt: null,
  });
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
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('BUILD-02 start form', () => {
  it('renders active program scope and states that creation is draft-only', () => {
    const html = renderToStaticMarkup(
      createElement(BuildInitiationStartForm, {
        programs: [{ id: programId, name: 'Synthetic program' }],
        initialIdempotencyKey: 'build02-create-0001',
        principalOrganizationId: organizationId,
        principalPersonId: personId,
      }),
    );
    expect(html).toContain('Start resumable draft');
    expect(html).toContain('Synthetic program');
    expect(html).toContain('do not release a build');
    expect(html).not.toContain('Release build');
  });

  it('constructs a strict scope while preserving unknown values as null', () => {
    const form = new FormData();
    form.set('programId', programId);
    form.set('projectName', ' Synthetic build ');
    form.set('projectDescription', '');
    form.set('customerReference', '');
    form.set('contractReference', 'SYN-C-01');
    form.set('intendedUse', '');
    form.set('criticality', '');

    expect(buildInitiationFormRequest(form)).toEqual({
      scope: {
        programId,
        projectName: 'Synthetic build',
        projectDescription: null,
        customerReference: null,
        contractReference: 'SYN-C-01',
        intendedUse: null,
        criticality: null,
      },
      explicitUnknowns: [],
    });
  });

  it('posts strict JSON with the exact idempotency header and parses the draft contract', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(draft()), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    ) as unknown as typeof fetch;
    const request = { scope: draft().sections.scope, explicitUnknowns: [] };

    await expect(
      createBuildInitiationDraft(request, 'build02-create-0001', {
        fetchImpl,
        responseBinding,
      }),
    ).resolves.toEqual(draft());
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/build-initiations',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'build02-create-0001',
        },
      }),
    );
  });

  it('uses a canonical WebCrypto digest over the parsed create request', async () => {
    const clean = { scope: draft().sections.scope, explicitUnknowns: [] };
    const padded = {
      scope: { ...draft().sections.scope, projectName: '  Synthetic build  ' },
      explicitUnknowns: [],
    };

    await expect(buildInitiationCreateCanonicalRequestDigest(padded)).resolves.toBe(
      await buildInitiationCreateCanonicalRequestDigest(clean),
    );
  });

  it.each([401, 503])(
    'recovers the exact create key from session storage after status %s and reload',
    async (status) => {
      const { storage, values } = memoryStorage();
      const request = { scope: draft().sections.scope, explicitUnknowns: [] };
      const requests: RequestInit[] = [];
      let attempt = 0;
      const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        requests.push(init ?? {});
        attempt += 1;
        if (attempt === 1) {
          return status === 401
            ? response(
                {
                  statusCode: 401,
                  code: 'UNAUTHENTICATED',
                  message: 'Session expired.',
                  correlationId: null,
                },
                401,
              )
            : response({ message: 'Synthetic upstream timeout.' }, 503);
        }
        return response(draft(), 201);
      }) as unknown as typeof fetch;
      const firstStore = createBuildInitiationCreateIdempotencyKeyStore({ storage });

      await expect(
        createBuildInitiationDraft(request, 'build02-create-original', {
          fetchImpl,
          keyStore: firstStore,
          responseBinding,
        }),
      ).rejects.toBeInstanceOf(
        status === 401 ? BuildInitiationStartApiError : BuildInitiationStartTransportError,
      );
      expect(values.size).toBe(1);
      expect([...values.keys()][0]).toMatch(/[a-f0-9]{64}$/u);
      expect([...values.values()]).toEqual(['build02-create-original']);
      expect(JSON.stringify([...values])).not.toContain('Synthetic build');

      const reopenedStore = createBuildInitiationCreateIdempotencyKeyStore({ storage });
      await expect(
        createBuildInitiationDraft(request, 'build02-create-new-page', {
          fetchImpl,
          keyStore: reopenedStore,
          responseBinding,
        }),
      ).resolves.toEqual(draft());

      expect(new Headers(requests[1]?.headers).get('idempotency-key')).toBe(
        new Headers(requests[0]?.headers).get('idempotency-key'),
      );
      expect(values.size).toBe(0);
    },
  );

  it('retains the create key when a schema-valid success does not match the request', async () => {
    const { storage } = memoryStorage();
    const requests: RequestInit[] = [];
    let attempt = 0;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(init ?? {});
      attempt += 1;
      return response(attempt === 1 ? { ...draft(), currentStep: 'PRODUCT' } : draft(), 201);
    }) as unknown as typeof fetch;
    const request = { scope: draft().sections.scope, explicitUnknowns: [] };

    await expect(
      createBuildInitiationDraft(request, 'build02-create-bound', {
        fetchImpl,
        keyStore: createBuildInitiationCreateIdempotencyKeyStore({ storage }),
        responseBinding,
      }),
    ).rejects.toBeInstanceOf(BuildInitiationStartTransportError);
    await expect(
      createBuildInitiationDraft(request, 'build02-create-reloaded', {
        fetchImpl,
        keyStore: createBuildInitiationCreateIdempotencyKeyStore({ storage }),
        responseBinding,
      }),
    ).resolves.toEqual(draft());

    expect(new Headers(requests[1]?.headers).get('idempotency-key')).toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
  });

  it.each([
    ['another organization', { organizationId: '0190f000-0000-7000-8000-000000000301' }],
    ['another creator', { createdByPersonId: '0190f000-0000-7000-8000-000000000302' }],
    ['another updater', { updatedByPersonId: '0190f000-0000-7000-8000-000000000303' }],
  ] as const)('rejects a schema-valid create confirmation bound to %s', async (_case, mismatch) => {
    const { storage, values } = memoryStorage();
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(response({ ...draft(), ...mismatch }, 201)) as unknown as typeof fetch;

    await expect(
      createBuildInitiationDraft(
        { scope: draft().sections.scope, explicitUnknowns: [] },
        'build02-create-principal-bound',
        {
          fetchImpl,
          keyStore: createBuildInitiationCreateIdempotencyKeyStore({ storage }),
          responseBinding,
        },
      ),
    ).rejects.toBeInstanceOf(BuildInitiationStartTransportError);
    expect(values.size).toBe(1);
  });

  it('binds ambiguous create keys to canonical request content and recovers a reverted request', async () => {
    const { storage } = memoryStorage();
    const requests: RequestInit[] = [];
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(init ?? {});
      throw new TypeError('Synthetic connection reset.');
    }) as unknown as typeof fetch;
    const keyStore = createBuildInitiationCreateIdempotencyKeyStore({
      storage,
      idFactory: () => '0190f000-0000-7000-8000-000000000298',
    });
    const original = { scope: draft().sections.scope, explicitUnknowns: [] };
    const changed = {
      scope: { ...draft().sections.scope, projectName: 'Changed synthetic build' },
      explicitUnknowns: [],
    };

    await expect(
      createBuildInitiationDraft(original, 'build02-create-original', {
        fetchImpl,
        keyStore,
        responseBinding,
      }),
    ).rejects.toBeInstanceOf(BuildInitiationStartTransportError);
    await expect(
      createBuildInitiationDraft(changed, 'build02-create-original', {
        fetchImpl,
        keyStore,
        responseBinding,
      }),
    ).rejects.toBeInstanceOf(BuildInitiationStartTransportError);
    await expect(
      createBuildInitiationDraft(original, 'build02-create-original', {
        fetchImpl,
        keyStore,
        responseBinding,
      }),
    ).rejects.toBeInstanceOf(BuildInitiationStartTransportError);

    const firstKey = new Headers(requests[0]?.headers).get('idempotency-key');
    expect(new Headers(requests[1]?.headers).get('idempotency-key')).not.toBe(firstKey);
    expect(new Headers(requests[2]?.headers).get('idempotency-key')).toBe(firstKey);
  });

  it('clears and rotates the create key after a confirmed non-retriable rejection', async () => {
    const { storage } = memoryStorage();
    const requests: RequestInit[] = [];
    let attempt = 0;
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(init ?? {});
      attempt += 1;
      return attempt === 1
        ? response(
            {
              statusCode: 409,
              code: 'IDEMPOTENCY_KEY_REUSED',
              message: 'The key belongs to another request.',
              correlationId: null,
            },
            409,
          )
        : response(draft(), 201);
    }) as unknown as typeof fetch;
    const keyStore = createBuildInitiationCreateIdempotencyKeyStore({
      storage,
      idFactory: () => '0190f000-0000-7000-8000-000000000299',
    });
    const request = { scope: draft().sections.scope, explicitUnknowns: [] };

    await expect(
      createBuildInitiationDraft(request, 'build02-create-confirmed', {
        fetchImpl,
        keyStore,
        responseBinding,
      }),
    ).rejects.toBeInstanceOf(BuildInitiationStartApiError);
    await expect(
      createBuildInitiationDraft(request, 'build02-create-confirmed', {
        fetchImpl,
        keyStore,
        responseBinding,
      }),
    ).resolves.toEqual(draft());

    expect(new Headers(requests[1]?.headers).get('idempotency-key')).not.toBe(
      new Headers(requests[0]?.headers).get('idempotency-key'),
    );
  });

  it('retains a confirmed upstream typed error instead of treating it as transport ambiguity', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 409,
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: 'That request key belongs to another command.',
          correlationId: 'corr-start',
        }),
        { status: 409 },
      ),
    ) as unknown as typeof fetch;

    await expect(
      createBuildInitiationDraft(
        { scope: draft().sections.scope, explicitUnknowns: [] },
        'build02-create-0001',
        { fetchImpl, responseBinding },
      ),
    ).rejects.toEqual(
      expect.objectContaining<Partial<BuildInitiationStartApiError>>({
        status: 409,
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'That request key belongs to another command.',
      }),
    );
  });

  it('treats an invalid success confirmation as ambiguous and requires exact retry', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response('{"id":', {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    ) as unknown as typeof fetch;

    await expect(
      createBuildInitiationDraft(
        { scope: draft().sections.scope, explicitUnknowns: [] },
        'build02-create-0001',
        { fetchImpl, responseBinding },
      ),
    ).rejects.toEqual(
      expect.objectContaining<Partial<BuildInitiationStartTransportError>>({
        message: expect.stringContaining('Retry the unchanged form'),
      }),
    );
  });
});
