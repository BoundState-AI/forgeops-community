// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { RisksController } from './risks.controller';
import type { RisksService } from './risks.service';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Erin Engineer',
  email: 'erin.engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-08-16T00:00:00.000Z',
};

const validRiskRevision = {
  expectedRevisionNumber: 1,
  predecessorRevisionId: '0190f000-0000-7000-8000-000000000031',
  title: 'Synthetic risk',
  description: 'Synthetic risk description.',
  cause: 'Synthetic cause.',
  event: 'Synthetic event.',
  consequence: 'Synthetic consequence.',
  likelihood: 3,
  severity: 4,
  detectability: null,
  mitigationOwnerPersonId: '0190f000-0000-7000-8000-000000000022',
  mitigationPlan: 'Synthetic mitigation.',
  residualLikelihood: 2,
  residualSeverity: 2,
  reviewDate: '2026-08-20T10:00:00.000Z',
  state: 'MITIGATING' as const,
  rationale: 'Synthetic rationale.',
};

describe('risks controller', () => {
  it('passes a parsed project and state filter to the service', async () => {
    const service = {
      listByProject: vi.fn().mockResolvedValue([]),
    } as unknown as RisksService;
    const controller = new RisksController(service);
    const projectId = '0190f000-0000-7000-8000-000000000090';

    await expect(
      controller.listByProject(principal, { projectId, state: 'MITIGATING' }),
    ).resolves.toEqual([]);
    expect(service.listByProject).toHaveBeenCalledWith(principal, projectId, 'MITIGATING');
  });

  it('rejects an unknown risk state before calling the service', async () => {
    const service = {
      listByProject: vi.fn(),
    } as unknown as RisksService;
    const controller = new RisksController(service);

    await expect(
      controller.listByProject(principal, {
        projectId: '0190f000-0000-7000-8000-000000000090',
        state: 'UNKNOWN',
      }),
    ).rejects.toThrow('Invalid request.');
    expect(service.listByProject).not.toHaveBeenCalled();
  });

  it('rejects malformed risk route IDs before detail or revision service access', async () => {
    const service = {
      createRevision: vi.fn(),
      getDetail: vi.fn(),
    } as unknown as RisksService;
    const controller = new RisksController(service);

    await expect(controller.get(principal, 'not-a-uuid')).rejects.toThrow('Invalid request.');
    await expect(
      controller.createRevision(principal, 'not-a-uuid', validRiskRevision),
    ).rejects.toThrow('Invalid request.');
    expect(service.getDetail).not.toHaveBeenCalled();
    expect(service.createRevision).not.toHaveBeenCalled();
  });
});
