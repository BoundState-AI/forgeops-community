// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  TRACE_LIMITS,
  WorkItemTransitionRequestSchema,
  type AuthenticatedPrincipal,
  type WorkItem,
  type WorkItemTransitionRequest,
} from '@forgeops/shared';
import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { DirectoryService } from '../directory/directory.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import { actorObjectRoles, WorkService } from './work.service';
import type { EvidenceGatePort } from './evidence-gate.port';
import type { StoredWorkItem, WorkItemVersionSnapshot, WorkStore } from './work.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const workItemId = '0190f000-0000-7000-8000-0000000000a0';
const ownerPersonId = '0190f000-0000-7000-8000-000000000026';
const requesterPersonId = '0190f000-0000-7000-8000-000000000021';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: ownerPersonId,
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Pat Program',
  email: 'pat.program@synthetic.invalid',
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const functionalManager: AuthenticatedPrincipal = {
  ...principal,
  personId: '0190f000-0000-7000-8000-000000000027',
  displayName: 'Frank Functional Manager',
  email: 'frank.functional.manager@synthetic.invalid',
  roleKeys: ['FUNCTIONAL_MANAGER'],
};

function workItem(overrides: Partial<WorkItem> = {}): WorkItem {
  return {
    id: workItemId,
    organizationId,
    displayId: 'WORK-000001',
    title: 'Synthetic work item',
    description: 'Synthetic description.',
    type: 'TASK',
    state: 'DRAFT',
    requesterUrgency: 'P3',
    priority: 'P3',
    projectId: '0190f000-0000-7000-8000-000000000090',
    requesterPersonId,
    approverPersonId: null,
    accountableOwnerPersonId: ownerPersonId,
    executorPersonId: null,
    requestedDate: '2026-07-24T00:00:00.000Z',
    targetDate: '2027-01-01T00:00:00.000Z',
    nextAction: 'Proceed.',
    acceptanceCriteria: 'Done when done.',
    securityClassification: 'UNCONTROLLED',
    estimatedEffortHours: null,
    remainingEffortHours: null,
    plannedStart: null,
    plannedFinish: null,
    actualStart: null,
    actualFinish: null,
    riskLevel: null,
    confidence: null,
    costEstimate: null,
    tags: [],
    location: null,
    requiredSkills: [],
    externalReference: null,
    stateBeforeBlock: null,
    blockerDescription: null,
    blockerOwnerPersonId: null,
    dateBlocked: null,
    expectedResolutionDate: null,
    blockerImpact: null,
    escalationState: null,
    version: 1,
    createdAt: '2026-07-24T00:00:00.000Z',
    updatedAt: '2026-07-24T00:00:00.000Z',
    contributorPersonIds: [],
    reviewerPersonIds: [],
    ...overrides,
  };
}

function stored(overrides: Partial<WorkItem> = {}): StoredWorkItem {
  const item = workItem(overrides);

  return {
    workItem: item,
    contributorPersonIds: item.contributorPersonIds,
    reviewerPersonIds: item.reviewerPersonIds,
  };
}

function makeStore(overrides: Partial<WorkStore> = {}): WorkStore {
  return {
    create: vi.fn().mockResolvedValue(workItem()),
    findTransitionClaim: vi.fn().mockResolvedValue(null),
    findById: vi.fn().mockResolvedValue(stored()),
    list: vi.fn().mockResolvedValue([]),
    listByIds: vi.fn().mockResolvedValue([]),
    personalDashboard: vi.fn().mockResolvedValue({}),
    managerDashboard: vi.fn().mockResolvedValue({}),
    query: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 }),
    duplicateCandidates: vi.fn().mockResolvedValue([]),
    listPriorityConflicts: vi.fn().mockResolvedValue([]),
    findPriorityConflict: vi.fn().mockResolvedValue(null),
    resolvePriorityConflict: vi.fn().mockResolvedValue(null),
    detail: vi.fn().mockResolvedValue(null),
    update: vi.fn().mockResolvedValue(workItem()),
    applyTransition: vi.fn().mockResolvedValue({ status: 'APPLIED', workItem: workItem() }),
    addComment: vi.fn(),
    addAttachment: vi.fn(),
    transitionHistory: vi.fn().mockResolvedValue([]),
    hasCurrentCompletionClaim: vi.fn().mockResolvedValue(false),
    listDependencies: vi.fn().mockResolvedValue({ incoming: [], outgoing: [] }),
    findDependencyById: vi.fn().mockResolvedValue(null),
    createDependency: vi.fn(),
    deleteDependency: vi.fn(),
    countUnresolvedPrerequisites: vi.fn().mockResolvedValue(0),
    workItemReferenceExists: vi.fn().mockResolvedValue(false),
    getVersionSnapshots: vi.fn().mockResolvedValue([]),
    // Default to "has not worked this item"; the cases that care override it.
    hasPerformedExecutionTransition: vi.fn().mockResolvedValue(false),
    ...overrides,
  };
}

function makeDirectory(overrides: Partial<DirectoryService> = {}): DirectoryService {
  return {
    assertPeopleInOrganization: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as DirectoryService;
}

function makePrograms(overrides: Partial<ProgramsService> = {}): ProgramsService {
  return {
    assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as ProgramsService;
}

function makeEvidenceGate(overrides: Partial<EvidenceGatePort> = {}): EvidenceGatePort {
  return {
    snapshot: vi.fn().mockResolvedValue({
      requiredEvidenceAndPassingVerification: true,
      verificationRetractable: true,
    }),
    ...overrides,
  };
}

function makeService(
  store: WorkStore,
  engine = DEFAULT_POLICY_ENGINE,
  directory: DirectoryService = makeDirectory(),
  programs: ProgramsService = makePrograms(),
  evidenceGate: EvidenceGatePort = makeEvidenceGate(),
): WorkService {
  return new WorkService(store, new PolicyService(engine), directory, programs, evidenceGate);
}

const transitionRequest = {
  to: 'SUBMITTED' as const,
  expectedVersion: 1,
  idempotencyKey: 'synthetic-idempotency-key-1',
};

describe('M1.1: the work service authorizes every operation through the policy service', () => {
  it('denies every operation when the policy service is down', async () => {
    const store = makeStore();
    const service = makeService(store, () => {
      throw new Error('policy backend unreachable');
    });

    await expect(service.list(principal)).rejects.toThrow();
    await expect(
      service.getVersionSnapshots(principal, [{ workItemId, version: 1 }]),
    ).rejects.toThrow();
    await expect(service.detail(principal, workItemId)).rejects.toThrow();
    await expect(
      service.create(principal, {
        title: 'x',
        description: 'y',
        type: 'TASK',
        projectId: '0190f000-0000-7000-8000-000000000090',
        requesterUrgency: 'P3',
      }),
    ).rejects.toThrow();
    await expect(service.transition(principal, workItemId, transitionRequest)).rejects.toThrow();
    expect(store.applyTransition).not.toHaveBeenCalled();
  });

  it('reports a missing work item as not found', async () => {
    const service = makeService(makeStore({ findById: vi.fn().mockResolvedValue(null) }));

    const error = await service
      .transition(principal, workItemId, transitionRequest)
      .catch((e) => e);
    expect(error).toBeInstanceOf(ForgeOpsError);
    expect((error as ForgeOpsError).code).toBe('NOT_FOUND');

    await expect(service.detail(principal, workItemId)).rejects.toBeInstanceOf(ForgeOpsError);
  });

  it('lists and reads through the store within organization scope', async () => {
    const detail = {
      workItem: workItem(),
      comments: [],
      attachments: [],
      transitions: [],
    };
    const store = makeStore({ detail: vi.fn().mockResolvedValue(detail) });
    const service = makeService(store);

    await expect(service.list(principal, 'project-filter')).resolves.toEqual([]);
    expect(store.list).toHaveBeenCalledWith(organizationId, 'project-filter');
    await expect(service.detail(principal, workItemId)).resolves.toEqual(detail);
  });

  it('reads exact work IDs through the bounded tenant and project port', async () => {
    const store = makeStore({ listByIds: vi.fn().mockResolvedValue([workItem()]) });
    const programs = makePrograms();
    const service = makeService(store, DEFAULT_POLICY_ENGINE, makeDirectory(), programs);
    const projectId = '0190f000-0000-7000-8000-000000000090';

    await expect(
      service.listByIds(principal, projectId, [workItemId, workItemId]),
    ).resolves.toEqual([workItem()]);
    expect(programs.assertProjectInOrganization).toHaveBeenCalledWith(organizationId, projectId);
    expect(store.listByIds).toHaveBeenCalledWith(organizationId, projectId, [workItemId]);
  });

  it('rejects more than 500 exact work IDs before tenant reads', async () => {
    const store = makeStore();
    const programs = makePrograms();
    const service = makeService(store, DEFAULT_POLICY_ENGINE, makeDirectory(), programs);

    await expect(
      service.listByIds(
        principal,
        '0190f000-0000-7000-8000-000000000090',
        Array.from({ length: 501 }, (_, index) => `work-${index}`),
      ),
    ).rejects.toMatchObject({ code: 'TRACE_LIMIT_EXCEEDED' });
    expect(programs.assertProjectInOrganization).not.toHaveBeenCalled();
    expect(store.listByIds).not.toHaveBeenCalled();
  });

  it('deduplicates and tenant-scopes historical WorkItem snapshot reads', async () => {
    const snapshot: WorkItemVersionSnapshot = {
      workItemId,
      version: 1,
      displayId: 'WORK-000001',
      title: 'Historical title',
      description: 'Historical description.',
      type: 'TASK',
      state: 'DRAFT',
      accountableOwnerPersonId: ownerPersonId,
      acceptanceCriteria: null,
    };
    const store = makeStore({ getVersionSnapshots: vi.fn().mockResolvedValue([snapshot]) });

    await expect(
      makeService(store).getVersionSnapshots(principal, [
        { workItemId, version: 1 },
        { workItemId, version: 1 },
      ]),
    ).resolves.toEqual([snapshot]);
    expect(store.getVersionSnapshots).toHaveBeenCalledWith(organizationId, [
      { workItemId, version: 1 },
    ]);
  });

  it('fails closed when storage cannot resolve every pinned WorkItem snapshot', async () => {
    const store = makeStore({ getVersionSnapshots: vi.fn().mockResolvedValue([]) });

    await expect(
      makeService(store).getVersionSnapshots(principal, [{ workItemId, version: 1 }]),
    ).rejects.toMatchObject({ code: 'WORK_ITEM_SNAPSHOT_INTEGRITY' });
  });

  it('returns an empty snapshot set without storage access', async () => {
    const store = makeStore();

    await expect(makeService(store).getVersionSnapshots(principal, [])).resolves.toEqual([]);
    expect(store.getVersionSnapshots).not.toHaveBeenCalled();
  });

  it.each([0, 1.5])(
    'rejects invalid snapshot version %s before storage access',
    async (version) => {
      const store = makeStore();

      await expect(
        makeService(store).getVersionSnapshots(principal, [{ workItemId, version }]),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
      expect(store.getVersionSnapshots).not.toHaveBeenCalled();
    },
  );

  it('rejects an oversized snapshot batch before storage access', async () => {
    const store = makeStore();
    const refs = Array.from({ length: TRACE_LIMITS.MAX_BULK_ENDPOINTS + 1 }, (_, index) => ({
      workItemId: `work-${index}`,
      version: 1,
    }));

    await expect(makeService(store).getVersionSnapshots(principal, refs)).rejects.toMatchObject({
      code: 'TRACE_LIMIT_EXCEEDED',
    });
    expect(store.getVersionSnapshots).not.toHaveBeenCalled();
  });
});

describe('M1.4: dependency commands and transition gates', () => {
  it('reads dependencies only after the successor is found in the tenant', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.listDependencies(principal, workItemId);

    expect(store.listDependencies).toHaveBeenCalledWith(organizationId, workItemId);
  });

  it('maps cycle insertion to a conflict without touching the transition contract', async () => {
    const store = makeStore({ createDependency: vi.fn().mockResolvedValue({ kind: 'CYCLE' }) });
    const service = makeService(store);

    await expect(
      service.createDependency(principal, workItemId, {
        predecessorWorkItemId: requesterPersonId,
        type: 'FINISH_TO_START',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects dependency creation by an unrelated organization member', async () => {
    const store = makeStore();
    const service = makeService(store);
    const unrelatedMember = {
      ...principal,
      personId: '0190f000-0000-7000-8000-000000000099',
      roleKeys: [],
    };

    await expect(
      service.createDependency(unrelatedMember, workItemId, {
        predecessorWorkItemId: requesterPersonId,
        type: 'FINISH_TO_START',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(store.createDependency).not.toHaveBeenCalled();
  });

  it('authorizes dependency deletion against the successor, not the route item', async () => {
    const dependencyId = '0190f000-0000-7000-8000-0000000000d0';
    const predecessorId = '0190f000-0000-7000-8000-0000000000b0';
    const dependency = {
      id: dependencyId,
      organizationId,
      predecessorWorkItemId: predecessorId,
      predecessorDisplayId: 'WORK-000002',
      predecessorTitle: 'Synthetic predecessor',
      predecessorState: 'PLANNED' as const,
      successorWorkItemId: workItemId,
      successorDisplayId: 'WORK-000001',
      successorTitle: 'Synthetic work item',
      successorState: 'PLANNED' as const,
      type: 'FINISH_TO_START' as const,
      rationale: null,
      externalReference: null,
      createdByPersonId: ownerPersonId,
      createdAt: '2026-08-18T00:00:00.000Z',
      status: 'OPEN' as const,
    };
    const store = makeStore({
      findById: vi
        .fn()
        .mockImplementation((_organizationId, id) =>
          Promise.resolve(
            id === predecessorId
              ? stored({ id: predecessorId, accountableOwnerPersonId: functionalManager.personId })
              : stored(),
          ),
        ),
      findDependencyById: vi.fn().mockResolvedValue(dependency),
      deleteDependency: vi.fn().mockResolvedValue({ kind: 'DELETED', dependency }),
    });
    const service = makeService(store);

    await expect(
      service.deleteDependency(functionalManager, predecessorId, dependencyId),
    ).resolves.toEqual(dependency);
    vi.mocked(store.deleteDependency).mockClear();

    const predecessorOwnerWithoutManagerRole = { ...functionalManager, roleKeys: [] };
    await expect(
      service.deleteDependency(predecessorOwnerWithoutManagerRole, predecessorId, dependencyId),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(store.deleteDependency).not.toHaveBeenCalled();
  });

  it('M1.4: an open predecessor prevents Ready', async () => {
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'PLANNED' })),
      countUnresolvedPrerequisites: vi.fn().mockResolvedValue(1),
    });
    const service = makeService(store);

    const error = (await service
      .transition(principal, workItemId, {
        to: 'READY',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-ready-with-open-prerequisite',
      })
      .catch((thrown) => thrown)) as ForgeOpsError;

    expect(error.code).toBe('TRANSITION_GUARD_FAILED');
    expect(error.details?.['guard']).toBe('NO_UNRESOLVED_PREREQUISITE');
    expect(store.applyTransition).not.toHaveBeenCalled();
  });

  it('M1.4: blocked work without a blocker owner is rejected by the request contract', async () => {
    expect(
      WorkItemTransitionRequestSchema.safeParse({
        to: 'BLOCKED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-block-without-owner',
        blocker: {
          blockerDescription: 'Synthetic blocker description.',
          expectedResolutionDate: '2026-09-01T00:00:00.000Z',
          blockerImpact: 'Synthetic blocker impact.',
          escalationState: 'NONE',
        },
      }).success,
    ).toBe(false);
  });

  it('M1.4: duplicate cancellation requires a same-organization reference', async () => {
    const store = makeStore({ workItemReferenceExists: vi.fn().mockResolvedValue(false) });
    const service = makeService(store);

    const error = (await service
      .transition(principal, workItemId, {
        to: 'CANCELLED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-duplicate-without-reference',
        cancellationReason: 'DUPLICATE',
        rationale: 'This is a duplicate synthetic request.',
        cancellationReferenceWorkItemId: requesterPersonId,
      })
      .catch((thrown) => thrown)) as ForgeOpsError;

    expect(error.code).toBe('TRANSITION_GUARD_FAILED');
    expect(error.details?.['guard']).toBe('CANCELLATION_REFERENCE_RECORDED');
  });
});

describe('M1.5a: dashboard reads are policy-gated and organization-scoped', () => {
  it('returns the personal dashboard through the tenant-scoped store read', async () => {
    const personal = { generatedAt: '2026-08-09T00:00:00.000Z', metrics: [] };
    const store = makeStore({ personalDashboard: vi.fn().mockResolvedValue(personal) });
    const service = makeService(store);

    await expect(service.personalDashboard(principal)).resolves.toEqual(personal);
    expect(store.personalDashboard).toHaveBeenCalledWith(organizationId, principal.personId);
  });

  it('refuses the manager dashboard to a non-manager principal', async () => {
    const store = makeStore();
    const service = makeService(store);
    const engineer = { ...principal, roleKeys: ['ENGINEER'] };

    await expect(service.managerDashboard(engineer)).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.managerDashboard).not.toHaveBeenCalled();
  });

  it('keeps organization-wide conflict visibility exclusive to Functional Managers', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.managerDashboard(principal);
    expect(store.managerDashboard).toHaveBeenCalledWith(organizationId, principal.personId, false);

    await service.managerDashboard(functionalManager);
    expect(store.managerDashboard).toHaveBeenLastCalledWith(
      organizationId,
      functionalManager.personId,
      true,
    );
  });
});

describe('M1.1: creation is constrained to the intake states', () => {
  it('accepts Draft and Submitted', async () => {
    const store = makeStore();
    const service = makeService(store);

    for (const initialState of ['DRAFT', 'SUBMITTED'] as const) {
      await service.create(principal, {
        title: 'Synthetic',
        description: 'Synthetic',
        type: 'TASK',
        projectId: '0190f000-0000-7000-8000-000000000090',
        requesterUrgency: 'P3',
        initialState,
      });
    }

    expect(store.create).toHaveBeenCalledTimes(2);
  });

  it('defaults to Draft and stamps a requested date when none is supplied', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.create(principal, {
      title: 'Synthetic',
      description: 'Synthetic',
      type: 'TASK',
      projectId: '0190f000-0000-7000-8000-000000000090',
      requesterUrgency: 'P3',
      requestedDate: '2026-01-01T00:00:00.000Z',
      targetDate: '2027-01-01T00:00:00.000Z',
      nextAction: 'Proceed.',
      acceptanceCriteria: 'Done.',
      securityClassification: 'SYNTHETIC',
    });

    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({
        initialState: 'DRAFT',
        requesterPersonId: ownerPersonId,
        securityClassification: 'SYNTHETIC',
      }),
    );
  });

  it('rejects creation directly in a post-intake state', async () => {
    const store = makeStore();
    const service = makeService(store);

    const error = await service
      .create(principal, {
        title: 'Synthetic',
        description: 'Synthetic',
        type: 'TASK',
        projectId: '0190f000-0000-7000-8000-000000000090',
        requesterUrgency: 'P3',
        initialState: 'VERIFIED',
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('TRANSITION_NOT_ALLOWED');
    expect(store.create).not.toHaveBeenCalled();
  });
});

describe('M1.1: generic record edits cannot reach lifecycle state', () => {
  it('ignores any field outside the update whitelist', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.update(principal, workItemId, {
      expectedVersion: 1,
      title: 'Renamed',
      ...({ state: 'VERIFIED', version: 99 } as unknown as Record<string, never>),
    });

    const [[call]] = vi.mocked(store.update).mock.calls as unknown as [
      [{ changes: Record<string, unknown> }],
    ];

    // `state` and `version` are the caller's attempt to reach lifecycle and
    // concurrency through a record edit; neither may appear.
    expect(call.changes).not.toHaveProperty('state');
    expect(call.changes).not.toHaveProperty('version');
    expect(call.changes['title']).toBe('Renamed');
    // M1.2: a rename derives its normalized form here, in the service. That is
    // a derived field, not a caller-supplied one, so the whitelist still holds.
    expect(call.changes['normalizedTitle']).toBe('renamed');
  });

  it('rejects an update carrying no updatable field', async () => {
    const store = makeStore();
    const service = makeService(store);

    const error = await service
      .update(principal, workItemId, {
        expectedVersion: 1,
        ...({ state: 'VERIFIED' } as unknown as Record<string, never>),
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('MISSING_REQUIRED_INPUT');
    expect(store.update).not.toHaveBeenCalled();
  });

  it('converts a target date to a Date and passes party lists through', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.update(principal, workItemId, {
      expectedVersion: 1,
      targetDate: '2027-06-01T00:00:00.000Z',
      contributorPersonIds: [requesterPersonId],
      reviewerPersonIds: [],
    });

    expect(store.update).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: { targetDate: new Date('2027-06-01T00:00:00.000Z') },
        contributorPersonIds: [requesterPersonId],
        reviewerPersonIds: [],
      }),
    );
  });

  it('surfaces a stale version as a conflict', async () => {
    const store = makeStore({ update: vi.fn().mockResolvedValue(null) });
    const service = makeService(store);

    const error = await service
      .update(principal, workItemId, { expectedVersion: 1, title: 'Renamed' })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('VERSION_CONFLICT');
  });
});

describe('M1.3a: requester urgency and P0/P1 authority', () => {
  it('persists a requester P1 statement without treating it as an approved priority', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.create(principal, {
      title: 'Synthetic urgent request',
      description: 'Synthetic',
      type: 'TASK',
      projectId: '0190f000-0000-7000-8000-000000000090',
      requesterUrgency: 'P1',
    });

    expect(store.create).toHaveBeenCalledWith(expect.objectContaining({ requesterUrgency: 'P1' }));
  });

  it('refuses a non-manager P0/P1 elevation before exposing a stale version', async () => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(stored({ priority: 'P2' })) });
    const service = makeService(store);

    await expect(
      service.update(principal, workItemId, { expectedVersion: 99, priority: 'P1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(store.update).not.toHaveBeenCalled();
  });

  it.each([
    ['P1', 'P2'],
    ['P0', null],
  ] as const)('refuses a non-manager critical-priority exit from %s', async (current, next) => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(stored({ priority: current })) });
    const service = makeService(store);

    await expect(
      service.update(principal, workItemId, { expectedVersion: 1, priority: next }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(store.update).not.toHaveBeenCalled();
  });

  it('allows an ordinary priority change without a critical authorization record', async () => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(stored({ priority: 'P3' })) });
    const service = makeService(store);

    await service.update(principal, workItemId, { expectedVersion: 1, priority: 'P2' });

    const update = vi.mocked(store.update).mock.calls[0]?.[0];
    if (!update) {
      throw new Error('The service did not call the work store.');
    }

    expect(update).toMatchObject({ changes: { priority: 'P2' } });
    expect(update).not.toHaveProperty('criticalPriorityAuthorization');
  });

  it('allows a Functional Manager to make a P0/P1 change and preserves the decision facts', async () => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(stored({ priority: 'P2' })) });
    const service = makeService(store);

    await service.update(functionalManager, workItemId, { expectedVersion: 1, priority: 'P1' });

    expect(store.update).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: { priority: 'P1' },
        criticalPriorityAuthorization: {
          action: 'work.priority.assign_critical',
          roleKeysAtDecision: ['FUNCTIONAL_MANAGER'],
        },
      }),
    );
  });

  it('lets a member edit a currently critical item without altering its priority', async () => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(stored({ priority: 'P1' })) });
    const service = makeService(store);

    await service.update(principal, workItemId, { expectedVersion: 1, title: 'Clarified title' });

    expect(store.update).toHaveBeenCalledWith(
      expect.objectContaining({ changes: expect.objectContaining({ title: 'Clarified title' }) }),
    );
  });

  it('does not let a direct service caller slip requester urgency through a generic edit', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.update(principal, workItemId, {
      expectedVersion: 1,
      title: 'Clarified title',
      ...({ requesterUrgency: 'P0' } as Record<string, unknown>),
    });

    expect(store.update).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: expect.not.objectContaining({ requesterUrgency: expect.anything() }),
      }),
    );
  });
});

describe('M1.1: transition rejections carry their contract error code', () => {
  it('rejects an illegal edge', async () => {
    const service = makeService(makeStore());

    const error = await service
      .transition(principal, workItemId, { ...transitionRequest, to: 'VERIFIED' })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('TRANSITION_NOT_ALLOWED');
  });

  it('rejects an unauthorized actor', async () => {
    const service = makeService(
      makeStore({
        findById: vi
          .fn()
          .mockResolvedValue(stored({ state: 'TRIAGED', accountableOwnerPersonId: null })),
      }),
    );

    const error = await service
      .transition({ ...principal, roleKeys: ['ENGINEER'] }, workItemId, {
        ...transitionRequest,
        to: 'APPROVED',
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('TRANSITION_NOT_AUTHORIZED');
  });

  it('rejects a transition missing a required input', async () => {
    const service = makeService(
      makeStore({ findById: vi.fn().mockResolvedValue(stored({ state: 'READY' })) }),
    );

    const error = await service
      .transition(principal, workItemId, { ...transitionRequest, to: 'BLOCKED' })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('MISSING_REQUIRED_INPUT');
  });

  it('rejects a failed guard', async () => {
    const service = makeService(
      makeStore({
        findById: vi.fn().mockResolvedValue(stored({ state: 'SUBMITTED', priority: null })),
      }),
    );

    const error = await service
      .transition(principal, workItemId, { ...transitionRequest, to: 'TRIAGED' })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('TRANSITION_GUARD_FAILED');
    expect((error as ForgeOpsError).details?.['guard']).toBe('OWNER_AND_PRIORITY_ASSIGNED');
  });

  it('maps a store version conflict and an idempotency mismatch to their codes', async () => {
    const conflict = makeService(
      makeStore({
        applyTransition: vi
          .fn()
          .mockResolvedValue({ status: 'VERSION_CONFLICT', currentVersion: 7 }),
      }),
    );
    const mismatch = makeService(
      makeStore({ applyTransition: vi.fn().mockResolvedValue({ status: 'IDEMPOTENCY_MISMATCH' }) }),
    );

    const conflictError = await conflict
      .transition(principal, workItemId, transitionRequest)
      .catch((e) => e);
    const mismatchError = await mismatch
      .transition(principal, workItemId, transitionRequest)
      .catch((e) => e);

    expect((conflictError as ForgeOpsError).code).toBe('VERSION_CONFLICT');
    expect((conflictError as ForgeOpsError).details?.['currentVersion']).toBe(7);
    expect((mismatchError as ForgeOpsError).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('refuses to cancel a work item linked as an immutable gap closure action', async () => {
    const service = makeService(
      makeStore({
        applyTransition: vi
          .fn()
          .mockResolvedValue({ status: 'CLOSURE_ACTION_CANCELLATION_CONFLICT' }),
      }),
    );

    await expect(
      service.transition(principal, workItemId, {
        to: 'CANCELLED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-linked-closure-action-cancellation',
        cancellationReason: 'INVALID',
        rationale:
          'The requested closure action should instead be completed or replaced by reassessment.',
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A work item linked as a closure action cannot be cancelled.',
    });
  });

  it('returns a replayed transition without reapplying it', async () => {
    const store = makeStore({
      findTransitionClaim: vi.fn().mockResolvedValue({
        requestFingerprint: 'placeholder',
        resultRef: workItemId,
      }),
    });
    const service = makeService(store);

    const mismatchError = await service
      .transition(principal, workItemId, transitionRequest)
      .catch((e) => e);

    // A stored fingerprint that does not match the replayed command is a reuse.
    expect((mismatchError as ForgeOpsError).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(store.applyTransition).not.toHaveBeenCalled();
  });

  it('applies and returns the transitioned item', async () => {
    const applied = workItem({ state: 'SUBMITTED', version: 2 });
    const store = makeStore({
      applyTransition: vi.fn().mockResolvedValue({ status: 'APPLIED', workItem: applied }),
    });

    await expect(
      makeService(store).transition(principal, workItemId, transitionRequest),
    ).resolves.toEqual(applied);
  });

  it('returns the replayed item when the fingerprint matches', async () => {
    const store = makeStore({
      applyTransition: vi.fn().mockResolvedValue({ status: 'REPLAYED', workItem: workItem() }),
    });

    await expect(
      makeService(store).transition(principal, workItemId, transitionRequest),
    ).resolves.toEqual(workItem());
  });
});

describe('M1.1: every rejection carries an actionable message and context', () => {
  async function reject(run: () => Promise<unknown>): Promise<ForgeOpsError> {
    const error = await run().then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(ForgeOpsError);
    return error as ForgeOpsError;
  }

  it('explains an illegal transition and names both states', async () => {
    const error = await reject(() =>
      makeService(makeStore()).transition(principal, workItemId, {
        ...transitionRequest,
        to: 'VERIFIED',
      }),
    );

    expect(error.message).toContain('DRAFT');
    expect(error.message).toContain('VERIFIED');
    expect(error.details).toMatchObject({ fromState: 'DRAFT', toState: 'VERIFIED' });
  });

  it('explains a creation outside the intake states and lists what is allowed', async () => {
    const error = await reject(() =>
      makeService(makeStore()).create(principal, {
        title: 'Synthetic',
        description: 'Synthetic',
        type: 'TASK',
        projectId: '0190f000-0000-7000-8000-000000000090',
        requesterUrgency: 'P3',
        initialState: 'VERIFIED',
      }),
    );

    expect(error.message).toMatch(/Draft or Submitted/);
    expect(error.details).toMatchObject({
      initialState: 'VERIFIED',
      allowed: ['DRAFT', 'SUBMITTED'],
    });
  });

  it('explains a stale version and reports both versions', async () => {
    const error = await reject(() =>
      makeService(makeStore({ update: vi.fn().mockResolvedValue(null) })).update(
        principal,
        workItemId,
        { expectedVersion: 1, title: 'Renamed' },
      ),
    );

    expect(error.message).toMatch(/modified by someone else/);
    expect(error.details).toMatchObject({ expectedVersion: 1, currentVersion: 1 });
  });

  it('explains a missing required input and names the missing field', async () => {
    const error = await reject(() =>
      makeService(
        makeStore({ findById: vi.fn().mockResolvedValue(stored({ state: 'READY' })) }),
      ).transition(principal, workItemId, { ...transitionRequest, to: 'BLOCKED' }),
    );

    expect(error.message.length).toBeGreaterThan(20);
    expect(error.details).toMatchObject({ missing: ['blocker'] });
  });

  it('explains a reused idempotency key and echoes the key', async () => {
    const error = await reject(() =>
      makeService(
        makeStore({
          findTransitionClaim: vi
            .fn()
            .mockResolvedValue({ requestFingerprint: 'other', resultRef: workItemId }),
        }),
      ).transition(principal, workItemId, transitionRequest),
    );

    expect(error.message).toMatch(/idempotency key/i);
    expect(error.details).toMatchObject({ idempotencyKey: transitionRequest.idempotencyKey });
  });

  it('explains an unauthorized transition and records the policy reason', async () => {
    const error = await reject(() =>
      makeService(
        makeStore({ findById: vi.fn().mockResolvedValue(stored({ state: 'TRIAGED' })) }),
      ).transition({ ...principal, roleKeys: ['ENGINEER'] }, workItemId, {
        ...transitionRequest,
        to: 'APPROVED',
      }),
    );

    expect(error.message.length).toBeGreaterThan(20);
    expect(error.details).toMatchObject({ fromState: 'TRIAGED', toState: 'APPROVED' });
    expect(String(error.details?.['reason']).length).toBeGreaterThan(0);
  });

  it('reports a missing work item and an empty edit with usable messages', async () => {
    const missing = await reject(() =>
      makeService(makeStore({ findById: vi.fn().mockResolvedValue(null) })).detail(
        principal,
        workItemId,
      ),
    );
    const empty = await reject(() =>
      makeService(makeStore()).update(principal, workItemId, { expectedVersion: 1 }),
    );

    expect(missing.message).toMatch(/work item/i);
    expect(empty.message).toMatch(/updatable field/i);
  });

  it('defaults the security classification to a non-empty marking', async () => {
    const store = makeStore();

    await makeService(store).create(principal, {
      title: 'Synthetic',
      description: 'Synthetic',
      type: 'TASK',
      projectId: '0190f000-0000-7000-8000-000000000090',
      requesterUrgency: 'P3',
    });

    const call = vi.mocked(store.create).mock.calls[0]?.[0];
    expect(call?.securityClassification).toBe('UNCONTROLLED');
  });

  it('passes the blocker resolution summary through to the transition record', async () => {
    const store = makeStore({
      findById: vi
        .fn()
        .mockResolvedValue(stored({ state: 'BLOCKED', stateBeforeBlock: 'IN_PROGRESS' })),
    });

    await makeService(store).transition(principal, workItemId, {
      ...transitionRequest,
      to: 'IN_PROGRESS',
      blockerResolutionSummary: 'The synthetic blocker cleared.',
    });

    expect(store.applyTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        blockerResolutionSummary: 'The synthetic blocker cleared.',
      }),
    );
  });
});

describe('M1.1: the idempotency fingerprint discriminates on every command field', () => {
  const claimed = (fingerprintOfFirstCall: { value?: string }) =>
    makeStore({
      findTransitionClaim: vi.fn(async () =>
        fingerprintOfFirstCall.value
          ? { requestFingerprint: fingerprintOfFirstCall.value, resultRef: workItemId }
          : null,
      ),
      applyTransition: vi.fn(async (input: { requestFingerprint: string }) => {
        fingerprintOfFirstCall.value = input.requestFingerprint;
        return { status: 'APPLIED' as const, workItem: workItem({ state: 'SUBMITTED' }) };
      }),
    });

  async function expectDistinctPresentValuesToRejectReplay(
    first: WorkItemTransitionRequest,
    replay: WorkItemTransitionRequest,
    storedItem: Partial<WorkItem> = {},
  ): Promise<void> {
    const captured: { value?: string } = {};
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored(storedItem)),
      findTransitionClaim: vi.fn(async () =>
        captured.value ? { requestFingerprint: captured.value, resultRef: workItemId } : null,
      ),
      applyTransition: vi.fn(async (input: { requestFingerprint: string }) => {
        captured.value = input.requestFingerprint;
        return { status: 'APPLIED' as const, workItem: workItem({ state: first.to }) };
      }),
    });
    const service = makeService(store);

    await service.transition(principal, workItemId, first);

    const error = await service.transition(principal, workItemId, replay).catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(store.applyTransition).toHaveBeenCalledTimes(1);
  }

  it.each([
    ['rationale', { rationale: 'A different rationale.' }],
    ['cancellationReason', { to: 'CANCELLED' as const, cancellationReason: 'INVALID' as const }],
    ['blockerResolutionSummary', { blockerResolutionSummary: 'A different resolution summary.' }],
  ])('treats a changed %s under the same key as a different command', async (_field, change) => {
    const captured: { value?: string } = {};
    const store = claimed(captured);
    const service = makeService(store);

    await service.transition(principal, workItemId, transitionRequest);
    expect(captured.value).toBeDefined();

    const error = await service
      .transition(principal, workItemId, { ...transitionRequest, ...change })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('distinguishes two present rationale values under one idempotency key', async () => {
    await expectDistinctPresentValuesToRejectReplay(
      { ...transitionRequest, rationale: 'First synthetic rationale.' },
      { ...transitionRequest, rationale: 'Second synthetic rationale.' },
    );
  });

  it('distinguishes two present cancellation reasons under one idempotency key', async () => {
    await expectDistinctPresentValuesToRejectReplay(
      {
        to: 'CANCELLED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-cancel-replay',
        rationale: 'Synthetic cancellation rationale.',
        cancellationReason: 'INVALID',
      },
      {
        to: 'CANCELLED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-cancel-replay',
        rationale: 'Synthetic cancellation rationale.',
        cancellationReason: 'DUPLICATE',
      },
    );
  });

  it('distinguishes two present blocker records under one idempotency key', async () => {
    const blocker = {
      blockerDescription: 'First synthetic blocking condition.',
      blockerOwnerPersonId: requesterPersonId,
      expectedResolutionDate: '2026-08-24T00:00:00.000Z',
      blockerImpact: 'Synthetic impact that needs a decision.',
      escalationState: 'NONE' as const,
    };

    await expectDistinctPresentValuesToRejectReplay(
      {
        to: 'BLOCKED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-blocker-replay',
        blocker,
      },
      {
        to: 'BLOCKED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-blocker-replay',
        blocker: { ...blocker, blockerDescription: 'Second synthetic blocking condition.' },
      },
      { state: 'READY' },
    );
  });

  it('distinguishes two present blocker-resolution summaries under one idempotency key', async () => {
    await expectDistinctPresentValuesToRejectReplay(
      {
        to: 'IN_PROGRESS',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-resolution-replay',
        blockerResolutionSummary: 'First synthetic resolution summary.',
      },
      {
        to: 'IN_PROGRESS',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-resolution-replay',
        blockerResolutionSummary: 'Second synthetic resolution summary.',
      },
      { state: 'BLOCKED', stateBeforeBlock: 'IN_PROGRESS' },
    );
  });

  it('replays an identical command under the same key without reapplying it', async () => {
    const captured: { value?: string } = {};
    const store = claimed(captured);
    const service = makeService(store);

    const first = await service.transition(principal, workItemId, transitionRequest);
    const replay = await service.transition(principal, workItemId, transitionRequest);

    expect(replay).toEqual(stored().workItem);
    expect(first.state).toBe('SUBMITTED');
    expect(store.applyTransition).toHaveBeenCalledTimes(1);
  });

  it('treats a key claimed against a different work item as a reuse', async () => {
    const store = makeStore({
      findTransitionClaim: vi
        .fn()
        .mockResolvedValue({ requestFingerprint: 'any', resultRef: 'another-work-item' }),
    });

    const error = await makeService(store)
      .transition(principal, workItemId, transitionRequest)
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(store.applyTransition).not.toHaveBeenCalled();
  });

  it('treats a matching fingerprint claimed for a different work item as a reuse', async () => {
    const captured: { value?: string } = {};
    const store = makeStore({
      findTransitionClaim: vi.fn(async () =>
        captured.value
          ? { requestFingerprint: captured.value, resultRef: 'another-work-item' }
          : null,
      ),
      applyTransition: vi.fn(async (input: { requestFingerprint: string }) => {
        captured.value = input.requestFingerprint;
        return { status: 'APPLIED' as const, workItem: workItem({ state: 'SUBMITTED' }) };
      }),
    });
    const service = makeService(store);

    await service.transition(principal, workItemId, transitionRequest);

    const error = await service
      .transition(principal, workItemId, transitionRequest)
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(store.applyTransition).toHaveBeenCalledTimes(1);
  });
});

describe('M1.1: party-only edits and store-reported conflicts', () => {
  it('accepts an edit that changes only the contributor list', async () => {
    const store = makeStore();

    await makeService(store).update(principal, workItemId, {
      expectedVersion: 1,
      contributorPersonIds: [requesterPersonId],
    });

    expect(store.update).toHaveBeenCalledWith(
      expect.objectContaining({ changes: {}, contributorPersonIds: [requesterPersonId] }),
    );
  });

  it('accepts an edit that changes only the reviewer list', async () => {
    const store = makeStore();

    await makeService(store).update(principal, workItemId, {
      expectedVersion: 1,
      reviewerPersonIds: [],
    });

    expect(store.update).toHaveBeenCalledWith(
      expect.objectContaining({ changes: {}, reviewerPersonIds: [] }),
    );
  });

  it('explains a transition version conflict and an idempotency mismatch from the store', async () => {
    const conflict = await makeService(
      makeStore({
        applyTransition: vi
          .fn()
          .mockResolvedValue({ status: 'VERSION_CONFLICT', currentVersion: 9 }),
      }),
    )
      .transition(principal, workItemId, transitionRequest)
      .then(
        () => {
          throw new Error('expected a rejection');
        },
        (thrown: unknown) => thrown as ForgeOpsError,
      );
    const mismatch = await makeService(
      makeStore({ applyTransition: vi.fn().mockResolvedValue({ status: 'IDEMPOTENCY_MISMATCH' }) }),
    )
      .transition(principal, workItemId, transitionRequest)
      .then(
        () => {
          throw new Error('expected a rejection');
        },
        (thrown: unknown) => thrown as ForgeOpsError,
      );

    expect(conflict.message).toMatch(/modified by someone else/);
    expect(conflict.details).toMatchObject({ currentVersion: 9 });
    expect(mismatch.message).toMatch(/idempotency key/i);
    expect(mismatch.details).toMatchObject({ idempotencyKey: transitionRequest.idempotencyKey });
  });

  it('explains a work item missing from a transition or a comment', async () => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(null) });
    const service = makeService(store);

    const onTransition = await service.transition(principal, workItemId, transitionRequest).then(
      () => {
        throw new Error('expected a rejection');
      },
      (thrown: unknown) => thrown as ForgeOpsError,
    );
    const onComment = await service.addComment(principal, workItemId, { body: 'Synthetic.' }).then(
      () => {
        throw new Error('expected a rejection');
      },
      (thrown: unknown) => thrown as ForgeOpsError,
    );

    expect(onTransition.message).toMatch(/work item is unavailable/i);
    expect(onComment.message).toMatch(/work item is unavailable/i);
  });
});

describe('M1.1: comments and attachments', () => {
  it('records a comment against an existing work item', async () => {
    const store = makeStore({ addComment: vi.fn().mockResolvedValue({ id: 'comment' }) });
    const service = makeService(store);

    await service.addComment(principal, workItemId, { body: 'Synthetic comment.' });

    expect(store.addComment).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId, workItemId, authorPersonId: ownerPersonId }),
    );
  });

  it('records link and object attachments with their optional metadata', async () => {
    const store = makeStore({ addAttachment: vi.fn().mockResolvedValue({ id: 'attachment' }) });
    const service = makeService(store);

    await service.addAttachment(principal, workItemId, {
      kind: 'LINK',
      label: 'Synthetic link',
      uri: 'https://synthetic.invalid/doc',
    });
    await service.addAttachment(principal, workItemId, {
      kind: 'OBJECT',
      label: 'Synthetic object',
      storageKey: 'synthetic/key',
      contentHash: 'a'.repeat(64),
      contentType: 'text/plain',
      byteSize: 12,
    });

    expect(store.addAttachment).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        kind: 'LINK',
        uri: 'https://synthetic.invalid/doc',
        storageKey: null,
      }),
    );
    expect(store.addAttachment).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ kind: 'OBJECT', storageKey: 'synthetic/key', byteSize: 12 }),
    );
  });
});

describe('M1.1: an actor holds only the object roles the item gives them', () => {
  it('derives every §8 party role from the record', () => {
    const item = stored({
      requesterPersonId: 'p1',
      approverPersonId: 'p1',
      accountableOwnerPersonId: 'p1',
      executorPersonId: 'p1',
      contributorPersonIds: ['p1'],
      reviewerPersonIds: ['p1'],
    });

    expect(actorObjectRoles(item, 'p1')).toEqual([
      'REQUESTER',
      'APPROVER',
      'ACCOUNTABLE_OWNER',
      'EXECUTOR',
      'CONTRIBUTOR',
      'REVIEWER',
    ]);
    expect(actorObjectRoles(item, 'someone-else')).toEqual([]);
  });
});

describe('M1.1 (fix D-0014): authorization holes closed', () => {
  const foreignPersonId = '0190f000-0000-7000-8000-0000000000f1';
  const executorPersonId = '0190f000-0000-7000-8000-000000000027';
  const memberPrincipal: AuthenticatedPrincipal = {
    ...principal,
    personId: '0190f000-0000-7000-8000-000000000029',
    roleKeys: [],
  };

  // Finding M1: a transition or update validated against one version must not
  // commit against another; a version mismatch is rejected before the store.
  it('rejects a version-mismatched transition before touching the store', async () => {
    const store = makeStore();
    const service = makeService(store);

    const error = await service
      .transition(principal, workItemId, { ...transitionRequest, expectedVersion: 99 })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('VERSION_CONFLICT');
    expect(store.applyTransition).not.toHaveBeenCalled();
  });

  it('rejects a version-mismatched update before touching the store', async () => {
    const store = makeStore();
    const service = makeService(store);

    const error = await service
      .update(principal, workItemId, { expectedVersion: 99, title: 'Renamed' })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('VERSION_CONFLICT');
    expect((error as ForgeOpsError).message).toBe(
      'The work item was modified by someone else; reload before retrying.',
    );
    expect((error as ForgeOpsError).details).toEqual({ expectedVersion: 99, currentVersion: 1 });
    expect(store.update).not.toHaveBeenCalled();
  });

  // Finding C3: a work item may not be attached to another org's project.
  it('rejects creation against a project outside the caller organization', async () => {
    const store = makeStore();
    const programs = makePrograms({
      assertProjectInOrganization: vi
        .fn()
        .mockRejectedValue(
          new ForgeOpsError('NOT_FOUND', 'The referenced project is unavailable.'),
        ),
    });
    const service = makeService(store, DEFAULT_POLICY_ENGINE, makeDirectory(), programs);

    const error = await service
      .create(principal, {
        title: 'x',
        description: 'y',
        type: 'TASK',
        projectId: foreignPersonId,
        requesterUrgency: 'P3',
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('NOT_FOUND');
    expect(store.create).not.toHaveBeenCalled();
  });

  // Finding C1/M2: only an assignment authority may change §8 parties.
  it('forbids a non-authority member from reassigning parties', async () => {
    const store = makeStore();
    const service = makeService(store);

    const error = await service
      .update(memberPrincipal, workItemId, {
        expectedVersion: 1,
        reviewerPersonIds: [memberPrincipal.personId],
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('ASSIGNMENT_NOT_AUTHORIZED');
    expect((error as ForgeOpsError).message).toBe(
      'You are not authorized to change the parties assigned to this work item.',
    );
    expect((error as ForgeOpsError).details).toEqual({
      reason: 'party-assignment-not-authorized',
      slots: ['reviewerPersonIds'],
    });
    expect(store.update).not.toHaveBeenCalled();
  });

  it('lets a non-authority member edit descriptive fields', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.update(memberPrincipal, workItemId, { expectedVersion: 1, title: 'Renamed' });

    expect(store.update).toHaveBeenCalledOnce();
  });

  it('lets an assignment authority reassign parties', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.update(principal, workItemId, {
      expectedVersion: 1,
      executorPersonId,
    });

    expect(store.update).toHaveBeenCalledOnce();
  });

  it('lets an assignment authority set a distinct approver', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.update(principal, workItemId, {
      expectedVersion: 1,
      approverPersonId: '0190f000-0000-7000-8000-00000000002a',
    });

    expect(store.update).toHaveBeenCalledOnce();
  });

  it('forbids an assignment authority from granting itself a new authorizing slot', async () => {
    const store = makeStore();
    const service = makeService(store);

    const error = await service
      .update(principal, workItemId, {
        expectedVersion: 1,
        reviewerPersonIds: [principal.personId],
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('ASSIGNMENT_NOT_AUTHORIZED');
    expect((error as ForgeOpsError).message).toBe(
      'You may not assign yourself to a role that authorizes approval, verification or closure of this work item; another authority must assign it.',
    );
    expect((error as ForgeOpsError).details).toEqual({
      reason: 'party-self-assignment',
      slots: ['reviewerPersonIds'],
    });
    expect(store.update).not.toHaveBeenCalled();
  });

  // Finding C1: the self-verification vector — an authority cannot assign the
  // executor into the reviewer set, so no one can be both on the same item.
  it('rejects assigning the executor as a reviewer (§8 distinct parties)', async () => {
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ executorPersonId })),
    });
    const service = makeService(store);

    const error = await service
      .update(principal, workItemId, { expectedVersion: 1, reviewerPersonIds: [executorPersonId] })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('PARTY_CONFLICT');
    expect((error as ForgeOpsError).message).toBe(
      'The executor of a work item may not also be one of its reviewers.',
    );
    expect((error as ForgeOpsError).details).toEqual({
      conflicts: ['The executor of a work item may not also be one of its reviewers.'],
    });
    expect(store.update).not.toHaveBeenCalled();
  });

  // Finding M3: person references must belong to the caller's organization.
  it('rejects assigning a person from another organization', async () => {
    const store = makeStore();
    const directory = makeDirectory({
      assertPeopleInOrganization: vi
        .fn()
        .mockRejectedValue(
          new ForgeOpsError('NOT_FOUND', 'One or more referenced people are unavailable.'),
        ),
    });
    const service = makeService(store, DEFAULT_POLICY_ENGINE, directory);

    const error = await service
      .update(principal, workItemId, { expectedVersion: 1, executorPersonId: foreignPersonId })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('NOT_FOUND');
    expect(store.update).not.toHaveBeenCalled();
  });

  it('rejects a block whose blocker owner is from another organization', async () => {
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'IN_PROGRESS' })),
    });
    const directory = makeDirectory({
      assertPeopleInOrganization: vi
        .fn()
        .mockRejectedValue(
          new ForgeOpsError('NOT_FOUND', 'One or more referenced people are unavailable.'),
        ),
    });
    const service = makeService(store, DEFAULT_POLICY_ENGINE, directory);

    const error = await service
      .transition(principal, workItemId, {
        to: 'BLOCKED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-blocked',
        blocker: {
          blockerDescription: 'A synthetic blocker.',
          blockerOwnerPersonId: foreignPersonId,
          expectedResolutionDate: '2026-08-24T00:00:00.000Z',
          blockerImpact: 'A synthetic impact.',
          escalationState: 'NONE',
        },
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('NOT_FOUND');
    expect(directory.assertPeopleInOrganization).toHaveBeenCalledWith(organizationId, [
      foreignPersonId,
    ]);
    expect(store.applyTransition).not.toHaveBeenCalled();
  });
});

describe('M1.2: intake and triage', () => {
  it('normalizes the title on create so duplicate search never depends on typing', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.create(principal, {
      title: 'Re-calibrate  Nozzle #3',
      description: 'Synthetic',
      type: 'TASK',
      projectId: '0190f000-0000-7000-8000-000000000090',
      requesterUrgency: 'P3',
    });

    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({ normalizedTitle: 're calibrate nozzle 3' }),
    );
  });

  it('carries the quick-entry link through to storage', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.create(principal, {
      title: 'Synthetic',
      description: 'Synthetic',
      type: 'TASK',
      projectId: '0190f000-0000-7000-8000-000000000090',
      requesterUrgency: 'P3',
      externalReference: 'https://synthetic.invalid/ticket/7',
    });

    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({ externalReference: 'https://synthetic.invalid/ticket/7' }),
    );
  });

  it('defaults the link to null rather than leaving it undefined', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.create(principal, {
      title: 'Synthetic',
      description: 'Synthetic',
      type: 'TASK',
      projectId: '0190f000-0000-7000-8000-000000000090',
      requesterUrgency: 'P3',
    });

    expect(store.create).toHaveBeenCalledWith(expect.objectContaining({ externalReference: null }));
  });

  it('authorizes the queue read and passes the query through', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.query(principal, { awaitingTriage: true, limit: 25, offset: 0 });

    expect(store.query).toHaveBeenCalledWith(organizationId, {
      awaitingTriage: true,
      limit: 25,
      offset: 0,
    });
  });

  it('denies the queue read when the policy service is down', async () => {
    const store = makeStore();
    const service = makeService(store, () => {
      throw new Error('policy backend unreachable');
    });

    await expect(service.query(principal, { limit: 25, offset: 0 })).rejects.toThrow();
    expect(store.query).not.toHaveBeenCalled();
  });

  it('searches duplicates on the normalized title, scoped to the organization', async () => {
    const store = makeStore();
    const service = makeService(store);

    await service.duplicateCandidates(principal, { title: 'Re-calibrate  Nozzle #3' });

    expect(store.duplicateCandidates).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId, normalizedTitle: 're calibrate nozzle 3' }),
    );
  });

  it('returns nothing for a title that normalizes away, without querying', async () => {
    const store = makeStore();
    const service = makeService(store);

    // '---' would otherwise become an empty pattern matching everything weakly.
    await expect(service.duplicateCandidates(principal, { title: '---' })).resolves.toEqual([]);
    expect(store.duplicateCandidates).not.toHaveBeenCalled();
  });

  it('denies duplicate search when the policy service is down', async () => {
    const store = makeStore();
    const service = makeService(store, () => {
      throw new Error('policy backend unreachable');
    });

    await expect(service.duplicateCandidates(principal, { title: 'x' })).rejects.toThrow();
    expect(store.duplicateCandidates).not.toHaveBeenCalled();
  });
});

describe('M1.1 (D-0014 mutation follow-up): the survivors that mattered', () => {
  const foreignPersonId = '0190f000-0000-7000-8000-0000000000f9';

  // Surviving mutants sat on the loop that collects contributor and reviewer
  // ids for organization validation. Dropping it would let cross-tenant people
  // into those lists unchecked — the exact hole the M3 finding closed — while
  // every existing test still passed, because they only exercised the scalar
  // person fields.
  it('organization-validates people in the contributor and reviewer lists, not just the scalar fields', async () => {
    for (const field of ['contributorPersonIds', 'reviewerPersonIds'] as const) {
      const store = makeStore();
      const directory = makeDirectory();
      const service = makeService(store, DEFAULT_POLICY_ENGINE, directory);

      await service.update(principal, workItemId, {
        expectedVersion: 1,
        [field]: [foreignPersonId],
      });

      expect(
        vi.mocked(directory.assertPeopleInOrganization).mock.calls[0]?.[1],
        `${field} must reach the organization check`,
      ).toContain(foreignPersonId);
    }
  });

  it('collects every referenced person in one check rather than a subset', async () => {
    const store = makeStore();
    const directory = makeDirectory();
    const service = makeService(store, DEFAULT_POLICY_ENGINE, directory);
    const approver = '0190f000-0000-7000-8000-0000000000f5';
    const owner = '0190f000-0000-7000-8000-0000000000f6';
    const executor = '0190f000-0000-7000-8000-0000000000f7';
    const contributor = '0190f000-0000-7000-8000-0000000000f8';

    await service.update(principal, workItemId, {
      expectedVersion: 1,
      approverPersonId: approver,
      accountableOwnerPersonId: owner,
      executorPersonId: executor,
      contributorPersonIds: [contributor],
      reviewerPersonIds: [foreignPersonId],
    });

    const checked = vi.mocked(directory.assertPeopleInOrganization).mock.calls[0]?.[1] ?? [];

    expect(checked).toEqual([approver, owner, executor, contributor, foreignPersonId]);
  });

  // A mutant on `to === 'BLOCKED' && request.blocker` survived. If the guard
  // widened, the blocker-owner check would run on transitions that carry no
  // blocker; if it narrowed, a block could name a person from another
  // organization. Both directions are asserted.
  it('validates the blocker owner only when a transition actually blocks', async () => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(stored({ state: 'DRAFT' })) });
    const directory = makeDirectory();
    const service = makeService(store, DEFAULT_POLICY_ENGINE, directory);

    await service.transition(principal, workItemId, {
      to: 'SUBMITTED',
      expectedVersion: 1,
      idempotencyKey: 'synthetic-idempotency-key-nonblock',
    });

    // A non-blocking transition carries no blocker, so nothing is checked.
    expect(directory.assertPeopleInOrganization).not.toHaveBeenCalled();
  });

  it('does not treat an out-of-contract blocker payload as a block transition', async () => {
    const store = makeStore({ findById: vi.fn().mockResolvedValue(stored({ state: 'DRAFT' })) });
    const directory = makeDirectory();
    const service = makeService(store, DEFAULT_POLICY_ENGINE, directory);

    await service.transition(principal, workItemId, {
      to: 'SUBMITTED',
      expectedVersion: 1,
      idempotencyKey: 'synthetic-idempotency-key-nonblock-payload',
      blocker: {
        blockerDescription: 'Synthetic payload that is not a block transition.',
        blockerOwnerPersonId: foreignPersonId,
        expectedResolutionDate: '2026-08-24T00:00:00.000Z',
        blockerImpact: 'Synthetic impact carried only to test the service boundary.',
        escalationState: 'NONE',
      },
    } as unknown as WorkItemTransitionRequest);

    expect(directory.assertPeopleInOrganization).not.toHaveBeenCalled();
    expect(store.applyTransition).toHaveBeenCalledOnce();
  });
});

describe('M1.1 mutation follow-up: transition and update guards stay load-bearing', () => {
  it('rejects clearing a required triage field after triage', async () => {
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'TRIAGED' })),
    });
    const service = makeService(store);

    const error = await service
      .update(principal, workItemId, { expectedVersion: 1, accountableOwnerPersonId: null })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('MISSING_REQUIRED_INPUT');
    expect((error as ForgeOpsError).message).toBe(
      'A work item past triage must keep an accountable owner and a priority; reassign it rather than clearing it.',
    );
    expect((error as ForgeOpsError).details).toEqual({ state: 'TRIAGED' });
    expect(store.update).not.toHaveBeenCalled();
  });

  it('allows a descriptive edit after triage without clearing required fields', async () => {
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'TRIAGED' })),
    });

    await makeService(store).update(principal, workItemId, {
      expectedVersion: 1,
      title: 'Renamed after triage',
    });

    expect(store.update).toHaveBeenCalledOnce();
  });

  it('does not query execution history for a transition that cannot consume it', async () => {
    const store = makeStore({ hasPerformedExecutionTransition: vi.fn().mockResolvedValue(true) });

    await makeService(store).transition(principal, workItemId, transitionRequest);

    expect(store.hasPerformedExecutionTransition).not.toHaveBeenCalled();
    expect(store.applyTransition).toHaveBeenCalledOnce();
  });

  it('allows an independent reviewer whose execution history is clear', async () => {
    const reviewerPersonId = '0190f000-0000-7000-8000-00000000002b';
    const reviewer: AuthenticatedPrincipal = {
      ...principal,
      personId: reviewerPersonId,
      roleKeys: [],
    };
    const store = makeStore({
      findById: vi
        .fn()
        .mockResolvedValue(stored({ state: 'COMPLETE', reviewerPersonIds: [reviewerPersonId] })),
      hasPerformedExecutionTransition: vi.fn().mockResolvedValue(false),
    });

    await expect(
      makeService(store).transition(reviewer, workItemId, {
        to: 'VERIFIED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-independent-reviewer',
      }),
    ).resolves.toEqual(workItem());

    expect(store.hasPerformedExecutionTransition).toHaveBeenCalledWith(
      organizationId,
      workItemId,
      reviewerPersonId,
    );
  });

  it('rejects a reviewer who previously performed execution work', async () => {
    const reviewerPersonId = '0190f000-0000-7000-8000-00000000002c';
    const reviewer: AuthenticatedPrincipal = {
      ...principal,
      personId: reviewerPersonId,
      roleKeys: [],
    };
    const store = makeStore({
      findById: vi
        .fn()
        .mockResolvedValue(stored({ state: 'COMPLETE', reviewerPersonIds: [reviewerPersonId] })),
      hasPerformedExecutionTransition: vi.fn().mockResolvedValue(true),
    });

    const error = await makeService(store)
      .transition(reviewer, workItemId, {
        to: 'VERIFIED',
        expectedVersion: 1,
        idempotencyKey: 'synthetic-idempotency-key-executed-reviewer',
      })
      .catch((e) => e);

    expect((error as ForgeOpsError).code).toBe('TRANSITION_NOT_AUTHORIZED');
    expect((error as ForgeOpsError).details).toMatchObject({
      reason: 'separation-of-duties-prior-execution',
    });
    expect(store.applyTransition).not.toHaveBeenCalled();
  });
});

describe('M2.4: verification evidence reference versions', () => {
  const qualityEngineer: AuthenticatedPrincipal = {
    ...functionalManager,
    roleKeys: ['QUALITY_ENGINEER'],
  };
  const verificationTransition = {
    id: '0190f000-0000-7000-8000-0000000000b1',
    organizationId,
    workItemId,
    fromState: 'IN_REVIEW' as const,
    toState: 'VERIFIED' as const,
    actorPersonId: functionalManager.personId,
    contractVersion: '1',
    rationale: null,
    reasonCode: null,
    cancellationReferenceWorkItemId: null,
    blockerResolutionSummary: null,
    stateBeforeBlock: null,
    correlationId: 'm2-4-verification',
    workItemVersion: 8,
    occurredAt: '2026-08-15T00:00:00.000Z',
  };

  it('uses the authorizing pre-verification version for immediate retraction checks', async () => {
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'VERIFIED', version: 8 })),
      transitionHistory: vi.fn().mockResolvedValue([verificationTransition]),
    });
    const evidenceGate = makeEvidenceGate({
      snapshot: vi.fn().mockResolvedValue({
        requiredEvidenceAndPassingVerification: true,
        verificationRetractable: false,
      }),
    });
    const service = makeService(
      store,
      DEFAULT_POLICY_ENGINE,
      makeDirectory(),
      makePrograms(),
      evidenceGate,
    );

    const error = (await service
      .transition(qualityEngineer, workItemId, {
        to: 'IN_REVIEW',
        expectedVersion: 8,
        idempotencyKey: 'm2-4-immediate-retraction',
        rationale: 'Recheck verification.',
      })
      .catch((caught) => caught)) as ForgeOpsError;

    expect(error.code).toBe('TRANSITION_GUARD_FAILED');
    expect(evidenceGate.snapshot).toHaveBeenCalledWith(organizationId, workItemId, 7);
    expect(store.applyTransition).not.toHaveBeenCalled();
  });

  it('uses the live version after later edits so a stale pin permits retraction', async () => {
    const transitioned = workItem({ state: 'IN_REVIEW', version: 10 });
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'VERIFIED', version: 9 })),
      transitionHistory: vi.fn().mockResolvedValue([verificationTransition]),
      applyTransition: vi.fn().mockResolvedValue({ status: 'APPLIED', workItem: transitioned }),
    });
    const evidenceGate = makeEvidenceGate({
      snapshot: vi.fn().mockResolvedValue({
        requiredEvidenceAndPassingVerification: false,
        verificationRetractable: true,
      }),
    });
    const service = makeService(
      store,
      DEFAULT_POLICY_ENGINE,
      makeDirectory(),
      makePrograms(),
      evidenceGate,
    );

    await expect(
      service.transition(qualityEngineer, workItemId, {
        to: 'IN_REVIEW',
        expectedVersion: 9,
        idempotencyKey: 'm2-4-drifted-retraction',
        rationale: 'Evidence pin is stale.',
      }),
    ).resolves.toEqual(transitioned);
    expect(evidenceGate.snapshot).toHaveBeenCalledWith(organizationId, workItemId, 9);
    expect(store.applyTransition).toHaveBeenCalledOnce();
  });
});

describe('work transition contract compatibility', () => {
  const qualityEngineer: AuthenticatedPrincipal = {
    ...functionalManager,
    roleKeys: ['QUALITY_ENGINEER'],
  };
  const completionTransition = {
    id: '0190f000-0000-7000-8000-0000000000b2',
    organizationId,
    workItemId,
    fromState: 'IN_PROGRESS' as const,
    toState: 'COMPLETE' as const,
    actorPersonId: principal.personId,
    contractVersion: 'v2',
    rationale: null,
    reasonCode: null,
    cancellationReferenceWorkItemId: null,
    blockerResolutionSummary: null,
    stateBeforeBlock: null,
    correlationId: 'contract-compatibility',
    workItemVersion: 7,
    occurredAt: '2026-08-18T00:00:00.000Z',
  };

  it('blocks verification of a v1 review that has no v2 completion claim', async () => {
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'IN_REVIEW', version: 8 })),
      transitionHistory: vi
        .fn()
        .mockResolvedValue([{ ...completionTransition, contractVersion: 'v1' }]),
      hasCurrentCompletionClaim: vi.fn().mockResolvedValue(false),
    });

    await expect(
      makeService(store).transition(qualityEngineer, workItemId, {
        to: 'VERIFIED',
        expectedVersion: 8,
        idempotencyKey: 'legacy-review-verification',
      }),
    ).rejects.toMatchObject({
      code: 'TRANSITION_NOT_ALLOWED',
      details: { requiredContractVersion: 'v2' },
    });
    expect(store.applyTransition).not.toHaveBeenCalled();
  });

  it('allows verification after a completion claim under the current contract', async () => {
    const transitioned = workItem({ state: 'VERIFIED', version: 9 });
    const store = makeStore({
      findById: vi.fn().mockResolvedValue(stored({ state: 'IN_REVIEW', version: 8 })),
      transitionHistory: vi.fn().mockResolvedValue([completionTransition]),
      hasCurrentCompletionClaim: vi.fn().mockResolvedValue(true),
      applyTransition: vi.fn().mockResolvedValue({ status: 'APPLIED', workItem: transitioned }),
    });

    await expect(
      makeService(store).transition(qualityEngineer, workItemId, {
        to: 'VERIFIED',
        expectedVersion: 8,
        idempotencyKey: 'current-review-verification',
      }),
    ).resolves.toEqual(transitioned);
  });
});
