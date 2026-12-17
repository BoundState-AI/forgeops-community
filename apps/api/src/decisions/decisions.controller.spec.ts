// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { DecisionsController } from './decisions.controller';
import type { DecisionsService } from './decisions.service';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Erin Engineer',
  email: 'erin.engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-07-24T13:00:00.000Z',
};

const validDecisionRevision = {
  expectedRevisionNumber: 1,
  predecessorRevisionId: '0190f000-0000-7000-8000-000000000031',
  question: 'Route choice?',
  context: null,
  constraints: null,
  selectedOption: 'A',
  rationale: 'Rationale',
  evidenceSummary: null,
  dissentOrUncertainty: null,
  decisionOwnerPersonId: '0190f000-0000-7000-8000-000000000022',
  decisionAuthorityPersonId: '0190f000-0000-7000-8000-000000000023',
  decisionDate: '2026-08-15T10:00:00.000Z',
  reconsiderationTrigger: null,
  reviewDate: null,
  alternatives: [{ label: 'A', description: null, selected: true }],
  consultedPersonIds: [],
};

describe('decisions controller', () => {
  it('passes the whole authenticated principal and parsed body to the service on create', async () => {
    const service = {
      create: vi.fn().mockResolvedValue({ decision: { id: 'd1' } }),
      createRevision: vi.fn(),
      listByProject: vi.fn(),
      getDetail: vi.fn(),
    } as unknown as DecisionsService;
    const controller = new DecisionsController(service);

    const body = {
      projectId: '0190f000-0000-7000-8000-000000000090',
      question: 'Route choice?',
      context: null,
      constraints: null,
      selectedOption: 'A',
      rationale: 'Rationale',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: '0190f000-0000-7000-8000-000000000022',
      decisionAuthorityPersonId: '0190f000-0000-7000-8000-000000000023',
      decisionDate: '2026-08-15T10:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'A', description: null, selected: true }],
      consultedPersonIds: [],
    };

    await expect(controller.create(principal, body)).resolves.toEqual({ decision: { id: 'd1' } });
    expect(service.create).toHaveBeenCalledWith(
      principal,
      expect.objectContaining({ projectId: body.projectId }),
    );
  });

  it('requires projectId on list', async () => {
    const service = {
      create: vi.fn(),
      createRevision: vi.fn(),
      listByProject: vi.fn().mockResolvedValue([]),
      getDetail: vi.fn(),
    } as unknown as DecisionsService;
    const controller = new DecisionsController(service);

    await expect(controller.listByProject(principal, {})).rejects.toThrow('Invalid request.');
    expect(service.listByProject).not.toHaveBeenCalled();
  });

  it('rejects malformed decision route IDs before detail or revision service access', async () => {
    const service = {
      createRevision: vi.fn(),
      getDetail: vi.fn(),
    } as unknown as DecisionsService;
    const controller = new DecisionsController(service);

    await expect(controller.get(principal, 'not-a-uuid')).rejects.toThrow('Invalid request.');
    await expect(
      controller.createRevision(principal, 'not-a-uuid', validDecisionRevision),
    ).rejects.toThrow('Invalid request.');
    expect(service.getDetail).not.toHaveBeenCalled();
    expect(service.createRevision).not.toHaveBeenCalled();
  });
});
