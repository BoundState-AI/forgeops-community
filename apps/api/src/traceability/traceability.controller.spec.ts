// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { TraceabilityController } from './traceability.controller';
import type { TraceabilityService } from './traceability.service';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const requirementSetId = '0190f000-0000-7000-8000-000000000003';
const requirementId = '0190f000-0000-7000-8000-000000000004';
const reportId = '0190f000-0000-7000-8000-000000000005';
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: '0190f000-0000-7000-8000-000000000006',
  sessionId: '0190f000-0000-7000-8000-000000000007',
  displayName: 'Synthetic Quality Engineer',
  email: 'quality@synthetic.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2026-08-16T00:00:00.000Z',
};

function setup() {
  const service = {
    getRequirementTrace: vi.fn().mockResolvedValue({}),
    listGaps: vi.fn().mockResolvedValue({}),
    captureReport: vi.fn().mockResolvedValue({}),
    listReports: vi.fn().mockResolvedValue([]),
    getReport: vi.fn().mockResolvedValue({}),
    getArtifact: vi.fn().mockResolvedValue({
      artifact: { id: 'artifact' },
      bytes: new Uint8Array([1, 2, 3]),
    }),
  } as unknown as TraceabilityService;
  return { controller: new TraceabilityController(service), service };
}

describe('traceability controller', () => {
  it('strictly parses one requirement trace query before calling the service', async () => {
    const { controller, service } = setup();

    await expect(
      controller.getTrace(principal, {
        projectId,
        requirementSetId,
        sourceRequirementId: requirementId,
        unexpected: 'not allowed',
      }),
    ).rejects.toThrow('Invalid request.');
    expect(service.getRequirementTrace).not.toHaveBeenCalled();
  });

  it('returns a safe authenticated CSV attachment with fixed metadata', async () => {
    const { controller, service } = setup();

    const stream = await controller.downloadArtifact(principal, reportId, 'csv');

    expect(service.getArtifact).toHaveBeenCalledWith(principal, reportId, 'CSV');
    expect(stream.getHeaders()).toEqual({
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="forgeops-traceability-${reportId}.csv"`,
      length: 3,
    });
  });

  it('rejects malformed report IDs and artifact formats before reading bytes', async () => {
    const { controller, service } = setup();

    await expect(controller.downloadArtifact(principal, 'not-a-uuid', 'csv')).rejects.toThrow(
      'Invalid request.',
    );
    await expect(controller.downloadArtifact(principal, reportId, 'pdf')).rejects.toThrow(
      'Invalid request.',
    );
    expect(service.getArtifact).not.toHaveBeenCalled();
  });
});
