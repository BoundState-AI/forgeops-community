// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { WorkController } from './work.controller';
import type { WorkService } from './work.service';

const workItemId = '0190f000-0000-7000-8000-0000000000a0';
const projectId = '0190f000-0000-7000-8000-000000000090';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000026',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Pat Program',
  email: 'pat.program@synthetic.invalid',
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function makeController() {
  const service = {
    list: vi.fn().mockResolvedValue([]),
    personalDashboard: vi.fn().mockResolvedValue({}),
    managerDashboard: vi.fn().mockResolvedValue({}),
    detail: vi.fn().mockResolvedValue({}),
    listDependencies: vi.fn().mockResolvedValue({ incoming: [], outgoing: [] }),
    createDependency: vi.fn().mockResolvedValue({}),
    deleteDependency: vi.fn().mockResolvedValue({}),
    create: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
    transition: vi.fn().mockResolvedValue({}),
    addComment: vi.fn().mockResolvedValue({}),
    addAttachment: vi.fn().mockResolvedValue({}),
    query: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
    duplicateCandidates: vi.fn().mockResolvedValue([]),
  } as unknown as WorkService;

  return { service, controller: new WorkController(service) };
}

describe('work controller', () => {
  it('passes the authenticated principal and validated input to the service', async () => {
    const { service, controller } = makeController();

    await controller.list(principal, projectId);
    await controller.personalDashboard(principal);
    await controller.managerDashboard(principal);
    await controller.detail(principal, workItemId);
    await controller.listDependencies(principal, workItemId);
    await controller.createDependency(principal, workItemId, {
      predecessorWorkItemId: '0190f000-0000-7000-8000-0000000000a1',
      type: 'FINISH_TO_START',
    });
    await controller.deleteDependency(
      principal,
      workItemId,
      '0190f000-0000-7000-8000-0000000000a2',
    );
    await controller.create(principal, {
      title: 'Synthetic',
      description: 'Synthetic',
      type: 'TASK',
      projectId,
      requesterUrgency: 'P3',
    });
    await controller.update(principal, workItemId, { expectedVersion: 1, title: 'Renamed' });
    await controller.transition(principal, workItemId, {
      to: 'SUBMITTED',
      expectedVersion: 1,
      idempotencyKey: 'synthetic-idempotency-key-1',
    });
    await controller.addComment(principal, workItemId, { body: 'Synthetic comment.' });
    await controller.addAttachment(principal, workItemId, {
      kind: 'LINK',
      label: 'Synthetic',
      uri: 'https://synthetic.invalid/doc',
    });

    expect(service.list).toHaveBeenCalledWith(principal, projectId);
    expect(service.personalDashboard).toHaveBeenCalledWith(principal);
    expect(service.managerDashboard).toHaveBeenCalledWith(principal);
    expect(service.detail).toHaveBeenCalledWith(principal, workItemId);
    expect(service.listDependencies).toHaveBeenCalledWith(principal, workItemId);
    expect(service.createDependency).toHaveBeenCalledWith(
      principal,
      workItemId,
      expect.objectContaining({ type: 'FINISH_TO_START' }),
    );
    expect(service.deleteDependency).toHaveBeenCalledWith(
      principal,
      workItemId,
      '0190f000-0000-7000-8000-0000000000a2',
    );
    expect(service.create).toHaveBeenCalledWith(
      principal,
      expect.objectContaining({ projectId, requesterUrgency: 'P3' }),
    );
    expect(service.update).toHaveBeenCalledWith(
      principal,
      workItemId,
      expect.objectContaining({ title: 'Renamed' }),
    );
    expect(service.transition).toHaveBeenCalledWith(
      principal,
      workItemId,
      expect.objectContaining({ to: 'SUBMITTED' }),
    );
    expect(service.addComment).toHaveBeenCalledWith(principal, workItemId, {
      body: 'Synthetic comment.',
    });
    expect(service.addAttachment).toHaveBeenCalledWith(
      principal,
      workItemId,
      expect.objectContaining({ kind: 'LINK' }),
    );
  });

  it('accepts an absent project filter', async () => {
    const { service, controller } = makeController();

    await controller.list(principal);

    expect(service.list).toHaveBeenCalledWith(principal, undefined);
  });

  it('rejects malformed identifiers and bodies before reaching the service', () => {
    const { service, controller } = makeController();

    expect(() => controller.detail(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() => controller.listDependencies(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() => controller.list(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() => controller.create(principal, {})).toThrow(ForgeOpsError);
    expect(() => controller.update(principal, workItemId, {})).toThrow(ForgeOpsError);
    expect(() => controller.transition(principal, workItemId, { to: 'SUBMITTED' })).toThrow(
      ForgeOpsError,
    );
    expect(() =>
      controller.createDependency(principal, workItemId, {
        predecessorWorkItemId: 'not-a-uuid',
        type: 'FINISH_TO_START',
      }),
    ).toThrow(ForgeOpsError);
    expect(() => controller.deleteDependency(principal, workItemId, 'not-a-uuid')).toThrow(
      ForgeOpsError,
    );
    expect(() => controller.addComment(principal, workItemId, {})).toThrow(ForgeOpsError);
    // A link attachment without a uri fails the shared refinement.
    expect(() =>
      controller.addAttachment(principal, workItemId, { kind: 'LINK', label: 'Synthetic' }),
    ).toThrow(ForgeOpsError);
    expect(service.detail).not.toHaveBeenCalled();
  });
});

describe('M1.2: the queue and duplicate routes', () => {
  it('applies the query defaults when nothing is supplied', async () => {
    const { service, controller } = makeController();

    await controller.queue(principal, undefined);

    // An absent query string must still produce a bounded page rather than an
    // unbounded read.
    expect(service.query).toHaveBeenCalledWith(principal, { limit: 25, offset: 0 });
  });

  it('coerces the query-string forms a browser sends', async () => {
    const { service, controller } = makeController();

    await controller.queue(principal, { awaitingTriage: 'true', limit: '10', offset: '5' });

    expect(service.query).toHaveBeenCalledWith(principal, {
      awaitingTriage: true,
      limit: 10,
      offset: 5,
    });
  });

  it('rejects a query asking for more than the page cap', () => {
    const { service, controller } = makeController();

    // parseRequest throws before the promise is ever created, so this is a
    // synchronous throw rather than a rejection.
    expect(() => controller.queue(principal, { limit: '1000' })).toThrow(ForgeOpsError);
    expect(service.query).not.toHaveBeenCalled();
  });

  it('passes a duplicate lookup through with its project scope', async () => {
    const { service, controller } = makeController();

    await controller.duplicates(principal, { title: 'Recalibrate', projectId });

    expect(service.duplicateCandidates).toHaveBeenCalledWith(principal, {
      title: 'Recalibrate',
      projectId,
    });
  });

  it('rejects a duplicate lookup with no title rather than scanning everything', () => {
    const { service, controller } = makeController();

    expect(() => controller.duplicates(principal, {})).toThrow(ForgeOpsError);
    expect(() => controller.duplicates(principal, undefined)).toThrow(ForgeOpsError);
    expect(service.duplicateCandidates).not.toHaveBeenCalled();
  });
});
