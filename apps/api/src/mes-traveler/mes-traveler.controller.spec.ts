// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { MesTravelerController } from './mes-traveler.controller';
import type { MesTravelerService } from './mes-traveler.service';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f0e5-0000-7000-a000-00000000e001',
  personId: '0190f0e5-0000-7000-a000-00000000e002',
  sessionId: '0190f0e5-0000-7000-a000-00000000e003',
  displayName: 'Synthetic MES3 Controller Actor',
  email: 'mes3-controller@synthetic.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

describe('MES3 traveler controller', () => {
  it('delegates every route and normalizes present or absent idempotency headers', () => {
    const service = {
      createDraft: vi.fn(),
      getRevision: vi.fn(),
      updateDraftRevision: vi.fn(),
      releaseRevision: vi.fn(),
      supersedeRevision: vi.fn(),
      instantiate: vi.fn(),
      getDefinition: vi.fn(),
      observeErp: vi.fn(),
      associateErpObservation: vi.fn(),
      recordDisposition: vi.fn(),
      getInstance: vi.fn(),
      listInstances: vi.fn(),
    };
    const controller = new MesTravelerController(service as unknown as MesTravelerService);
    const body = { synthetic: true };
    const revisionId = '0190f0e5-0000-7000-a000-00000000e004';
    const definitionId = '0190f0e5-0000-7000-a000-00000000e005';
    const instanceId = '0190f0e5-0000-7000-a000-00000000e006';

    controller.listInstances(principal);
    controller.listInstances(principal, '0190f0e5-0000-7000-a000-00000000e007');
    controller.createDraft(principal, undefined, body);
    controller.createDraft(principal, 'idem-controller-create', body);
    controller.getRevision(principal, revisionId);
    controller.updateDraftRevision(principal, revisionId, undefined, body);
    controller.updateDraftRevision(principal, revisionId, 'idem-controller-update', body);
    controller.releaseRevision(principal, revisionId, undefined, body);
    controller.releaseRevision(principal, revisionId, 'idem-controller-release', body);
    controller.supersedeRevision(principal, revisionId, undefined, body);
    controller.supersedeRevision(principal, revisionId, 'idem-controller-supersede', body);
    controller.instantiate(principal, revisionId, undefined, body);
    controller.instantiate(principal, revisionId, 'idem-controller-instantiate', body);
    controller.getDefinition(principal, definitionId);
    controller.observeErp(principal, instanceId, undefined, body);
    controller.observeErp(principal, instanceId, 'idem-controller-observe', body);
    controller.associateErpObservation(principal, instanceId, undefined, body);
    controller.associateErpObservation(principal, instanceId, 'idem-controller-associate', body);
    controller.recordDisposition(principal, instanceId, undefined, body);
    controller.recordDisposition(principal, instanceId, 'idem-controller-disposition', body);
    controller.getInstance(principal, instanceId);

    expect(service.createDraft).toHaveBeenNthCalledWith(1, principal, body, '');
    expect(service.createDraft).toHaveBeenNthCalledWith(
      2,
      principal,
      body,
      'idem-controller-create',
    );
    expect(service.getRevision).toHaveBeenCalledWith(principal, revisionId);
    expect(service.updateDraftRevision).toHaveBeenNthCalledWith(1, principal, revisionId, body, '');
    expect(service.releaseRevision).toHaveBeenCalledTimes(2);
    expect(service.supersedeRevision).toHaveBeenCalledTimes(2);
    expect(service.instantiate).toHaveBeenCalledTimes(2);
    expect(service.getDefinition).toHaveBeenCalledWith(principal, definitionId);
    expect(service.observeErp).toHaveBeenCalledTimes(2);
    expect(service.associateErpObservation).toHaveBeenCalledTimes(2);
    expect(service.recordDisposition).toHaveBeenCalledTimes(2);
    expect(service.getInstance).toHaveBeenCalledWith(principal, instanceId);
    expect(service.listInstances).toHaveBeenNthCalledWith(1, principal, undefined);
    expect(service.listInstances).toHaveBeenNthCalledWith(
      2,
      principal,
      '0190f0e5-0000-7000-a000-00000000e007',
    );
  });
});
