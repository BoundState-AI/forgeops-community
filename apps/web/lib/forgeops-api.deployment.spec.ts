// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { fetchApiDeployment } from './forgeops-api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FC-00: authenticated API deployment revision', () => {
  it('uses the authenticated endpoint and parses its strict contract', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            service: 'forgeops-api',
            deployment: { commitId: '7080a3e34add5d3fefa4c442000952e81c142c95' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchApiDeployment('session-token', 50)).resolves.toMatchObject({
      deployment: { commitId: '7080a3e34add5d3fefa4c442000952e81c142c95' },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/health/deployment'),
      expect.objectContaining({
        headers: expect.objectContaining({ cookie: 'forgeops_session=session-token' }),
      }),
    );
  });

  it('aborts a stalled diagnostic lookup instead of blocking the cockpit shell', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
              once: true,
            });
          }),
      ),
    );

    await expect(fetchApiDeployment('session-token', 5)).rejects.toBeDefined();
  });
});
