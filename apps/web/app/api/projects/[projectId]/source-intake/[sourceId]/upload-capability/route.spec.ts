// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readMetadata: vi.fn(),
  proxy: vi.fn(),
}));

vi.mock('../../../../source-intake-metadata', () => ({
  readBoundedSourceIntakeMetadata: mocks.readMetadata,
}));
vi.mock('../../../../source-intake-proxy', () => ({
  proxySourceIntake: mocks.proxy,
}));
vi.mock('server-only', () => ({}));

import { POST, readSourceUploadCapability } from './route';

const projectId = '018f4d9a-7b2c-7e31-8f43-100000000002';
const sourceId = '018f4d9a-7b2c-7e31-8f43-100000000005';

describe('source upload capability proxy route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('SOURCE_INTAKE_PUBLIC_API_ORIGIN', 'https://source-api.forgeops.invalid');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('forwards only bounded digest metadata and the preserved content idempotency key', async () => {
    const body = JSON.stringify({ contentDigestSha256: 'a'.repeat(64) });
    const capability = {
      uploadUrl: `https://source-api.forgeops.invalid/api/v1/source-intake-uploads/${sourceId}/content`,
      capability: 'fo1.synthetic_payload.synthetic_signature',
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    };
    const response = Response.json(capability);
    mocks.readMetadata.mockResolvedValue(body);
    mocks.proxy.mockResolvedValue(response);
    const request = new Request(
      `https://web.forgeops.invalid/api/projects/${projectId}/source-intake/${sourceId}/upload-capability`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'content-key-0001' },
        body,
      },
    );

    const result = await POST(request, { params: Promise.resolve({ projectId, sourceId }) });
    expect(result.status).toBe(200);
    await expect(result.json()).resolves.toEqual(capability);
    expect(mocks.readMetadata).toHaveBeenCalledWith(request);
    expect(mocks.proxy).toHaveBeenCalledWith(
      request,
      `/projects/${projectId}/source-intakes/${sourceId}/upload-capability`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'content-key-0001' },
        body,
      },
    );
  });

  it('rejects a capability that could send the selected file to another origin', () => {
    const now = Date.parse('2026-08-30T12:00:00.000Z');
    const capability = {
      uploadUrl: `https://attacker.invalid/api/v1/source-intake-uploads/${sourceId}/content`,
      capability: 'fo1.synthetic_payload.synthetic_signature',
      expiresAt: '2026-08-30T12:05:00.000Z',
    };

    expect(() =>
      readSourceUploadCapability(capability, sourceId, 'https://source-api.forgeops.invalid', now),
    ).toThrow('invalid capability');
    expect(() =>
      readSourceUploadCapability(
        {
          ...capability,
          uploadUrl: capability.uploadUrl.replace('attacker', 'source-api'),
          expiresAt: '2026-08-30T13:00:00.000Z',
        },
        sourceId,
        'https://source-api.forgeops.invalid',
        now,
      ),
    ).toThrow('invalid capability');
  });

  it('returns an oversized-metadata response without reaching the authenticated proxy', async () => {
    const rejection = Response.json({ code: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
    mocks.readMetadata.mockResolvedValue(rejection);

    await expect(
      POST(new Request('https://web.forgeops.invalid/api/upload', { method: 'POST' }), {
        params: Promise.resolve({ projectId, sourceId }),
      }),
    ).resolves.toBe(rejection);
    expect(mocks.proxy).not.toHaveBeenCalled();
  });
});
