// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchMatrixRevisionArtifact: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../../../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('../../../../../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../../../../../lib/forgeops-api');

  return {
    ...actual,
    fetchMatrixRevisionArtifact: mocks.fetchMatrixRevisionArtifact,
  };
});

import { ForgeOpsApiError } from '../../../../../../lib/forgeops-api';
import { GET } from './route';

const matrixRevisionId = '0190f000-0000-7000-8000-0000000000c0';

describe('matrix revision artifact download proxy', () => {
  beforeEach(() => {
    mocks.fetchMatrixRevisionArtifact.mockReset();
    mocks.withSession.mockReset();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
  });

  it('forwards the exact stored bytes and attachment metadata after session authorization', async () => {
    const content = new Uint8Array([0x61, 0x2c, 0x62, 0x0a]);
    mocks.fetchMatrixRevisionArtifact.mockResolvedValue({
      content,
      contentType: 'text/csv; charset=utf-8',
      contentDisposition: 'attachment; filename="frozen.csv"',
    });

    const response = await GET(
      new Request('http://localhost/api/matrix-revisions/x/artifacts/CSV'),
      {
        params: Promise.resolve({ matrixRevisionId, format: 'CSV' }),
      },
    );

    expect(mocks.fetchMatrixRevisionArtifact).toHaveBeenCalledWith(
      'synthetic-session',
      matrixRevisionId,
      'CSV',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="frozen.csv"');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(content);
  });

  it('does not forward malformed selectors and retains safe API errors', async () => {
    const invalid = await GET(
      new Request('http://localhost/api/matrix-revisions/x/artifacts/NOPE'),
      {
        params: Promise.resolve({ matrixRevisionId: 'not-a-uuid', format: 'NOPE' }),
      },
    );

    expect(invalid.status).toBe(400);
    expect(mocks.fetchMatrixRevisionArtifact).not.toHaveBeenCalled();

    mocks.fetchMatrixRevisionArtifact.mockRejectedValue(
      new ForgeOpsApiError(403, 'Your role cannot export this report.', 'FORBIDDEN'),
    );
    const refusal = await GET(
      new Request('http://localhost/api/matrix-revisions/x/artifacts/CSV'),
      {
        params: Promise.resolve({ matrixRevisionId, format: 'CSV' }),
      },
    );

    expect(refusal.status).toBe(403);
    await expect(refusal.json()).resolves.toEqual({
      code: 'FORBIDDEN',
      message: 'Your role cannot export this report.',
    });
  });
});
