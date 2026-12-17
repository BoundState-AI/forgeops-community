// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readMetadata: vi.fn(),
  proxy: vi.fn(),
}));

vi.mock('../../../source-intake-metadata', () => ({
  readBoundedSourceIntakeMetadata: mocks.readMetadata,
}));
vi.mock('../../../source-intake-proxy', () => ({
  proxySourceIntake: mocks.proxy,
}));
vi.mock('server-only', () => ({}));

import { GET, POST } from './route';
import { canonicalizationBody } from './canonicalization-body';

const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const sourceIntakeId = '018f4d9a-7b2c-7e31-8f43-100000000005';
const documentRevisionId = '018f4d9a-7b2c-7e31-8f43-100000000006';
const otherProjectId = '018f4d9a-7b2c-7e31-8f43-100000000099';
const otherSourceIntakeId = '018f4d9a-7b2c-7e31-8f43-100000000098';
const attempt = {
  id: '018f4d9a-7b2c-7e31-8f43-100000000007',
  projectId,
  sourceIntakeId,
  state: 'QUARANTINED',
  originalSourceFileSha256: 'a'.repeat(64),
  parserId: null,
  parserVersion: null,
  failureCode: 'UNSUPPORTED_MEDIA',
  artifact: null,
  createdByPersonId: '018f4d9a-7b2c-7e31-8f43-100000000003',
  createdAt: '2026-08-31T12:05:00.000Z',
} as const;

describe('source canonicalization collection proxy route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.proxy.mockResolvedValue(Response.json({ items: [], complete: true }));
  });

  it('uses one authenticated no-store collection read rather than per-source requests', async () => {
    const request = new Request(
      `https://web.forgeops.invalid/api/projects/${projectId}/source-intake/canonicalizations`,
    );

    await expect(GET(request, { params: Promise.resolve({ projectId }) })).resolves.toBeInstanceOf(
      Response,
    );
    expect(mocks.proxy).toHaveBeenCalledOnce();
    expect(mocks.proxy).toHaveBeenCalledWith(
      request,
      `/projects/${projectId}/source-intakes/canonicalizations`,
      { method: 'GET', cache: 'no-store' },
    );
  });

  it('forwards a validated source filter and rejects incomplete or unrelated summaries', async () => {
    const request = new Request(
      `https://web.forgeops.invalid/api/projects/${projectId}/source-intake/canonicalizations?sourceIntakeIds=${sourceIntakeId.toUpperCase()}`,
    );
    mocks.proxy.mockResolvedValueOnce(Response.json({ items: [attempt], complete: true }));
    expect((await GET(request, { params: Promise.resolve({ projectId }) })).status).toBe(200);
    expect(mocks.proxy).toHaveBeenLastCalledWith(
      request,
      `/projects/${projectId}/source-intakes/canonicalizations?sourceIntakeIds=${sourceIntakeId}`,
      { method: 'GET', cache: 'no-store' },
    );
    for (const value of [
      { items: [attempt], complete: false },
      { items: [{ ...attempt, sourceIntakeId: otherSourceIntakeId }], complete: true },
    ]) {
      mocks.proxy.mockResolvedValueOnce(Response.json(value));
      expect((await GET(request, { params: Promise.resolve({ projectId }) })).status).toBe(502);
    }
  });

  it.each([
    'sourceIntakeIds=invalid',
    `sourceIntakeIds=${sourceIntakeId}&sourceIntakeIds=${otherSourceIntakeId}`,
    `sourceIntakeIds=${sourceIntakeId}&organizationId=${projectId}`,
  ])('rejects an invalid source filter before proxying: %s', async (query) => {
    const request = new Request(`https://web.forgeops.invalid/canonicalizations?${query}`);
    expect((await GET(request, { params: Promise.resolve({ projectId }) })).status).toBe(400);
    expect(mocks.proxy).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: 'bind an existing controlled revision',
      input: { sourceIntakeId, documentRevisionId },
      forwarded: { sourceIntakeId, documentRevisionId },
    },
    {
      label: 'create a controlled revision from server-owned source bytes',
      input: {
        sourceIntakeId,
        document: {
          documentNumber: '  SYN-T02-001  ',
          title: '  Synthetic canonical source  ',
          revisionLabel: '  A  ',
        },
      },
      forwarded: {
        sourceIntakeId,
        document: {
          documentNumber: 'SYN-T02-001',
          title: 'Synthetic canonical source',
          revisionLabel: 'A',
        },
      },
    },
  ])('$label', async ({ input, forwarded }) => {
    const raw = JSON.stringify(input);
    mocks.readMetadata.mockResolvedValue(raw);
    const request = new Request(
      `https://web.forgeops.invalid/api/projects/${projectId}/source-intake/canonicalizations`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'tail02-write-0001' },
        body: raw,
      },
    );
    mocks.proxy.mockResolvedValueOnce(Response.json({ outcome: 'QUARANTINED', attempt }));

    await POST(request, { params: Promise.resolve({ projectId }) });

    expect(mocks.proxy).toHaveBeenCalledWith(
      request,
      `/projects/${projectId}/source-intakes/canonicalizations`,
      {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'tail02-write-0001',
        },
        body: JSON.stringify(forwarded),
      },
    );
  });

  it.each([
    ['neither document choice', { sourceIntakeId }],
    ['both document choices', { sourceIntakeId, documentRevisionId, document: {} }],
    ['source bytes', { sourceIntakeId, documentRevisionId, sourceText: 'untrusted' }],
    ['source digest', { sourceIntakeId, documentRevisionId, sha256: 'a'.repeat(64) }],
    ['parser authority', { sourceIntakeId, documentRevisionId, parserVersion: 'attacker' }],
    ['storage authority', { sourceIntakeId, documentRevisionId, storageObjectKey: 'private' }],
    ['OCR authority', { sourceIntakeId, documentRevisionId, ocrDisposition: 'OCR_APPLIED' }],
  ])('rejects %s before proxying', async (_label, input) => {
    const result = canonicalizationBody(JSON.stringify(input));

    expect(result).toBeInstanceOf(Response);
    const rejection = result as Response;
    expect(rejection.status).toBe(400);
    await expect(rejection.json()).resolves.toMatchObject({ code: 'BAD_REQUEST' });
    expect(mocks.proxy).not.toHaveBeenCalled();
  });

  it('rejects a missing idempotency key without consuming or proxying the body', async () => {
    const request = new Request('https://web.forgeops.invalid/api/canonicalizations', {
      method: 'POST',
      body: JSON.stringify({ sourceIntakeId, documentRevisionId }),
    });

    const response = await POST(request, { params: Promise.resolve({ projectId }) });

    expect(response.status).toBe(400);
    expect(mocks.readMetadata).not.toHaveBeenCalled();
    expect(mocks.proxy).not.toHaveBeenCalled();
  });

  it('passes through bounded-reader rejection without reaching the authenticated proxy', async () => {
    const rejection = Response.json({ code: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
    mocks.readMetadata.mockResolvedValue(rejection);

    await expect(
      POST(
        new Request('https://web.forgeops.invalid/api/canonicalizations', {
          method: 'POST',
          headers: { 'idempotency-key': 'tail02-write-0001' },
        }),
        { params: Promise.resolve({ projectId }) },
      ),
    ).resolves.toBe(rejection);
    expect(mocks.proxy).not.toHaveBeenCalled();
  });

  it('rejects and replaces an unsafe successful collection response before it reaches the browser', async () => {
    mocks.proxy.mockResolvedValueOnce(
      Response.json({ items: [], complete: true, canonicalBytes: 'private' }),
    );
    const response = await GET(
      new Request(
        `https://web.forgeops.invalid/api/projects/${projectId}/source-intake/canonicalizations`,
      ),
      { params: Promise.resolve({ projectId }) },
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      code: 'UPSTREAM_CONTRACT_ERROR',
      message: 'The canonicalization service returned an invalid bounded response.',
    });
  });

  it('rejects an unsafe successful mutation response before it reaches the browser', async () => {
    mocks.readMetadata.mockResolvedValue(JSON.stringify({ sourceIntakeId, documentRevisionId }));
    mocks.proxy.mockResolvedValueOnce(
      Response.json({
        outcome: 'QUARANTINED',
        attempt: { ...attempt, storageObjectKey: 'private/object' },
      }),
    );
    const response = await POST(
      new Request('https://web.forgeops.invalid/api/canonicalizations', {
        method: 'POST',
        headers: { 'idempotency-key': 'tail02-write-0001' },
      }),
      { params: Promise.resolve({ projectId }) },
    );

    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain('private/object');
  });

  it('rejects a valid-shaped collection from a different project', async () => {
    mocks.proxy.mockResolvedValueOnce(
      Response.json({ items: [{ ...attempt, projectId: otherProjectId }], complete: true }),
    );
    const response = await GET(
      new Request(
        `https://web.forgeops.invalid/api/projects/${projectId}/source-intake/canonicalizations`,
      ),
      { params: Promise.resolve({ projectId }) },
    );

    expect(response.status).toBe(502);
  });

  it('rejects a valid-shaped mutation response for a different source intake', async () => {
    mocks.readMetadata.mockResolvedValue(JSON.stringify({ sourceIntakeId, documentRevisionId }));
    mocks.proxy.mockResolvedValueOnce(
      Response.json({
        outcome: 'QUARANTINED',
        attempt: { ...attempt, sourceIntakeId: otherSourceIntakeId },
      }),
    );
    const response = await POST(
      new Request('https://web.forgeops.invalid/api/canonicalizations', {
        method: 'POST',
        headers: { 'idempotency-key': 'tail02-write-0001' },
      }),
      { params: Promise.resolve({ projectId }) },
    );

    expect(response.status).toBe(502);
  });

  it.each([
    [401, 'UNAUTHORIZED'],
    [403, 'FORBIDDEN'],
  ])(
    'sanitizes upstream authorization error %i while preserving its status',
    async (status, code) => {
      mocks.proxy.mockResolvedValueOnce(
        Response.json(
          {
            code,
            message: 'Your role cannot read canonicalization status.',
            details: { canonicalBytes: 'private' },
          },
          { status },
        ),
      );
      const response = await GET(
        new Request(
          `https://web.forgeops.invalid/api/projects/${projectId}/source-intake/canonicalizations`,
        ),
        { params: Promise.resolve({ projectId }) },
      );

      expect(response.status).toBe(status);
      await expect(response.json()).resolves.toEqual({
        code,
        message: 'Your role cannot read canonicalization status.',
      });
    },
  );
});
