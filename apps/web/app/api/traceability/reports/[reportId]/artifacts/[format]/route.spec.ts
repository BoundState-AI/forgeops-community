// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchTraceabilityReportArtifact: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../../../../../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('../../../../../../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../../../../../../lib/forgeops-api');

  return {
    ...actual,
    fetchTraceabilityReportArtifact: mocks.fetchTraceabilityReportArtifact,
  };
});

import { ForgeOpsApiError } from '../../../../../../../lib/forgeops-api';
import { GET } from './route';

const reportId = '0190f000-0000-7000-8000-0000000000d1';

describe('traceability report artifact download proxy', () => {
  beforeEach(() => {
    mocks.fetchTraceabilityReportArtifact.mockReset();
    mocks.withSession.mockReset();
    mocks.withSession.mockImplementation((callback: (token: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
  });

  it('forwards the exact stored bytes and attachment metadata after session authorization', async () => {
    const content = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    mocks.fetchTraceabilityReportArtifact.mockResolvedValue({
      content,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      contentDisposition: 'attachment; filename="forgeops-traceability-r.xlsx"',
    });

    const response = await GET(
      new Request('http://localhost/api/traceability/reports/x/artifacts/XLSX'),
      {
        params: Promise.resolve({ reportId, format: 'XLSX' }),
      },
    );

    expect(mocks.fetchTraceabilityReportArtifact).toHaveBeenCalledWith(
      'synthetic-session',
      reportId,
      'XLSX',
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="forgeops-traceability-r.xlsx"',
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(content);
  });

  it('does not forward malformed selectors and retains safe API errors', async () => {
    const invalid = await GET(
      new Request('http://localhost/api/traceability/reports/x/artifacts/NOPE'),
      {
        params: Promise.resolve({ reportId: 'not-a-uuid', format: 'NOPE' }),
      },
    );

    expect(invalid.status).toBe(400);
    expect(mocks.fetchTraceabilityReportArtifact).not.toHaveBeenCalled();

    mocks.fetchTraceabilityReportArtifact.mockRejectedValue(
      new ForgeOpsApiError(403, 'Your role cannot export this report.', 'FORBIDDEN'),
    );
    const refusal = await GET(
      new Request('http://localhost/api/traceability/reports/x/artifacts/CSV'),
      {
        params: Promise.resolve({ reportId, format: 'CSV' }),
      },
    );

    expect(refusal.status).toBe(403);
    await expect(refusal.json()).resolves.toEqual({
      code: 'FORBIDDEN',
      message: 'Your role cannot export this report.',
    });
  });
});
