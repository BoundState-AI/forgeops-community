// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  cookies: vi.fn(),
}));

vi.mock('next/headers', () => ({ cookies: mocks.cookies }));
vi.mock('../../../lib/build-initiations-api', () => ({
  buildInitiationsApiRequest: mocks.apiRequest,
}));

import {
  MAX_BUILD_INITIATION_JSON_BYTES,
  proxyBuildInitiation,
  proxyBuildInitiationRelease,
} from './build-initiations-proxy';

const url = 'https://forgeops.invalid/api/build-initiations';
const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000026';
const programId = '0190f000-0000-7000-8000-000000000080';
const draftId = '0190f000-0000-7000-8000-000000000180';
const draftDigestSha256 = 'a'.repeat(64);
const validationDigestSha256 = 'b'.repeat(64);

function releaseBody() {
  return {
    contractVersion: 1,
    expectedVersion: 8,
    draftDigestSha256,
    validationDigestSha256,
    acknowledgedUnknownPaths: [],
  };
}

function principal() {
  return {
    organizationId,
    personId,
    sessionId: '0190f000-0000-7000-8000-000000000027',
    email: 'synthetic.manager@example.invalid',
    displayName: 'Synthetic Manager',
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
    expiresAt: '2026-08-31T22:00:00.000Z',
  };
}

function receipt(overrides: Readonly<Record<string, unknown>> = {}) {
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

function request(body: string, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      origin: 'https://forgeops.invalid',
      'content-type': 'application/json',
      ...headers,
    },
    body,
  });
}

describe('BUILD-02 authenticated browser proxy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookies.mockResolvedValue({
      get: (name: string) => (name === 'forgeops_session' ? { value: 'synthetic-session' } : null),
    });
  });

  it('forwards bounded JSON, the exact idempotency key, and typed upstream errors', async () => {
    const body = JSON.stringify({ expectedVersion: 3 });
    const upstreamError = {
      statusCode: 409,
      code: 'VERSION_CONFLICT',
      message: 'The draft is stale.',
      correlationId: 'corr-build02',
      details: { currentVersion: 4 },
    };
    mocks.apiRequest.mockResolvedValue(
      new Response(JSON.stringify(upstreamError), {
        status: 409,
        headers: {
          'content-type': 'application/json',
          'x-correlation-id': 'corr-build02',
        },
      }),
    );

    const response = await proxyBuildInitiation(
      request(body, { 'idempotency-key': 'build02-update-0001' }),
      '/build-initiations/draft/steps/SCOPE',
      { method: 'PUT', jsonBody: true, forwardIdempotency: true },
    );

    expect(mocks.apiRequest).toHaveBeenCalledWith(
      '/build-initiations/draft/steps/SCOPE',
      'synthetic-session',
      {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'build02-update-0001',
        },
        body,
      },
    );
    expect(response.status).toBe(409);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-correlation-id')).toBe('corr-build02');
    await expect(response.json()).resolves.toEqual(upstreamError);
  });

  it('fails closed before body parsing for missing/cross-origin mutations and missing sessions', async () => {
    const missingOrigin = await proxyBuildInitiation(
      new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
      '/build-initiations',
      { method: 'POST', jsonBody: true },
    );
    expect(missingOrigin.status).toBe(403);

    const crossOrigin = await proxyBuildInitiation(
      request('{}', { origin: 'https://evil.invalid' }),
      '/build-initiations',
      { method: 'POST', jsonBody: true },
    );
    expect(crossOrigin.status).toBe(403);

    mocks.cookies.mockResolvedValue({ get: () => undefined });
    const noSession = await proxyBuildInitiation(request('{}'), '/build-initiations', {
      method: 'POST',
      jsonBody: true,
    });
    expect(noSession.status).toBe(401);
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });

  it('admits session-authenticated GET without Origin but rejects an asserted foreign Origin', async () => {
    mocks.apiRequest.mockResolvedValue(new Response('{"drafts":[]}'));
    const sameOrigin = await proxyBuildInitiation(new Request(url), '/build-initiations', {
      method: 'GET',
    });
    expect(sameOrigin.status).toBe(200);

    const foreign = await proxyBuildInitiation(
      new Request(url, { headers: { origin: 'https://evil.invalid' } }),
      '/build-initiations',
      { method: 'GET' },
    );
    expect(foreign.status).toBe(403);
  });

  it('rejects declared, streamed, non-JSON, and malformed bodies before upstream forwarding', async () => {
    const declared = await proxyBuildInitiation(
      request('{}', { 'content-length': String(MAX_BUILD_INITIATION_JSON_BYTES + 1) }),
      '/build-initiations',
      { method: 'POST', jsonBody: true },
    );
    expect(declared.status).toBe(413);

    const streamed = await proxyBuildInitiation(
      request(`"${'a'.repeat(MAX_BUILD_INITIATION_JSON_BYTES)}"`),
      '/build-initiations',
      { method: 'POST', jsonBody: true },
    );
    expect(streamed.status).toBe(413);

    const wrongType = await proxyBuildInitiation(
      request('{}', { 'content-type': 'text/plain' }),
      '/build-initiations',
      { method: 'POST', jsonBody: true },
    );
    expect(wrongType.status).toBe(415);

    const malformed = await proxyBuildInitiation(request('{'), '/build-initiations', {
      method: 'POST',
      jsonBody: true,
    });
    expect(malformed.status).toBe(400);
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });

  it('admits exactly 1 MiB, rejects invalid UTF-8, and maps upstream failure to 503', async () => {
    mocks.apiRequest.mockResolvedValue(new Response('{}'));
    const exactBody = `"${'a'.repeat(MAX_BUILD_INITIATION_JSON_BYTES - 2)}"`;
    const exact = await proxyBuildInitiation(request(exactBody), '/build-initiations', {
      method: 'POST',
      jsonBody: true,
    });
    expect(exact.status).toBe(200);

    const invalidUtf8 = await proxyBuildInitiation(
      new Request(url, {
        method: 'POST',
        headers: {
          origin: 'https://forgeops.invalid',
          'content-type': 'application/json',
        },
        body: new Uint8Array([0xff]),
      }),
      '/build-initiations',
      { method: 'POST', jsonBody: true },
    );
    expect(invalidUtf8.status).toBe(400);

    mocks.apiRequest.mockRejectedValue(new Error('Synthetic upstream outage.'));
    const unavailable = await proxyBuildInitiation(request('{}'), '/build-initiations', {
      method: 'POST',
      jsonBody: true,
    });
    expect(unavailable.status).toBe(503);
    await expect(unavailable.json()).resolves.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });

  it('binds a successful release receipt to the session, command, and exact two digests', async () => {
    mocks.apiRequest
      .mockResolvedValueOnce(Response.json(principal()))
      .mockResolvedValueOnce(Response.json(receipt()));
    const body = JSON.stringify(releaseBody());
    const response = await proxyBuildInitiationRelease(
      request(body, { 'idempotency-key': 'build02-release-0001' }),
      draftId,
    );

    expect(mocks.apiRequest).toHaveBeenNthCalledWith(1, '/auth/me', 'synthetic-session', {
      method: 'GET',
    });
    expect(mocks.apiRequest).toHaveBeenNthCalledWith(
      2,
      `/build-initiations/${draftId}/release`,
      'synthetic-session',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'build02-release-0001',
        },
        body,
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual(receipt());
  });

  it('canonicalizes an uppercase release selector before forwarding and receipt comparison', async () => {
    const canonicalId = '0190fabc-0000-7000-8000-000000000180';
    mocks.apiRequest
      .mockResolvedValueOnce(Response.json(principal()))
      .mockResolvedValueOnce(Response.json(receipt({ buildInitiationId: canonicalId })));
    const body = JSON.stringify(releaseBody());

    const response = await proxyBuildInitiationRelease(
      request(body, { 'idempotency-key': 'build02-release-uppercase' }),
      canonicalId.toUpperCase(),
    );

    expect(mocks.apiRequest).toHaveBeenNthCalledWith(
      2,
      `/build-initiations/${canonicalId}/release`,
      'synthetic-session',
      expect.objectContaining({ body }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(receipt({ buildInitiationId: canonicalId }));
  });

  it.each([
    ['organization', { organizationId: '0190f000-0000-7000-8000-000000000099' }],
    ['actor', { releasedByPersonId: '0190f000-0000-7000-8000-000000000099' }],
    ['resource', { buildInitiationId: '0190f000-0000-7000-8000-000000000099' }],
    ['version', { releasedInitiationVersion: 10 }],
    ['draft digest', { draftDigestSha256: 'c'.repeat(64) }],
    ['validation digest', { validationDigestSha256: 'c'.repeat(64) }],
  ] as const)(
    'rejects a schema-valid release receipt with a mismatched %s',
    async (_case, mismatch) => {
      mocks.apiRequest
        .mockResolvedValueOnce(Response.json(principal()))
        .mockResolvedValueOnce(Response.json(receipt(mismatch)));

      const response = await proxyBuildInitiationRelease(
        request(JSON.stringify(releaseBody()), { 'idempotency-key': 'build02-release-0002' }),
        draftId,
      );

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ code: 'UPSTREAM_CONTRACT_MISMATCH' });
    },
  );

  it('rejects malformed release commands before principal or mutation access', async () => {
    const malformedCommand = await proxyBuildInitiationRelease(
      request(JSON.stringify({ expectedVersion: 8 }), {
        'idempotency-key': 'build02-release-0003',
      }),
      draftId,
    );
    expect(malformedCommand.status).toBe(400);

    const missingIdentity = await proxyBuildInitiationRelease(
      request(JSON.stringify(releaseBody())),
      draftId,
    );
    expect(missingIdentity.status).toBe(400);
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });
});
