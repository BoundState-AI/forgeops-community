// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  TRACE_LIMITS,
  WORK_ITEM_DETAIL_COLLECTION_LIMIT,
  WORK_PRIORITY_CONFLICT_QUEUE_LIMIT,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaWorkStore } from './prisma-work.store';
import type { ApplyTransitionInput, CreateWorkItemInput, UpdateWorkItemInput } from './work.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const workItemId = '0190f000-0000-7000-8000-0000000000a0';
const personId = '0190f000-0000-7000-8000-000000000026';
const projectId = '0190f000-0000-7000-8000-000000000090';
const timestamp = new Date('2026-07-24T12:00:00.000Z');

function audit(): AuditService {
  return new AuditService(
    () => timestamp,
    () => '0190f000-0000-7000-8000-0000000000e9',
  );
}

/**
 * These specs cover pure row mapping and error propagation only. Every query
 * shape is proven against a real PostgreSQL instance by the integration
 * suites, so nothing here can drift away from the database.
 */
function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: workItemId,
    organizationId,
    displayId: 'WORK-000001',
    title: 'Synthetic work item',
    description: 'Synthetic description.',
    type: 'TASK',
    state: 'DRAFT',
    projectId,
    requesterPersonId: personId,
    requestedDate: timestamp,
    securityClassification: 'UNCONTROLLED',
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    parties: [],
    ...overrides,
  };
}

describe('M1.1: the work store maps rows onto the shared contract', () => {
  it('treats absent optional columns as null and absent collections as empty', async () => {
    const findMany = vi.fn().mockResolvedValue([row()]);
    const store = new PrismaWorkStore(
      { workItem: { findMany } } as unknown as PrismaService,
      audit(),
    );

    const [mapped] = await store.list(organizationId);

    expect(mapped?.priority).toBeNull();
    expect(mapped?.requesterUrgency).toBeNull();
    expect(mapped?.approverPersonId).toBeNull();
    expect(mapped?.targetDate).toBeNull();
    expect(mapped?.estimatedEffortHours).toBeNull();
    expect(mapped?.costEstimate).toBeNull();
    expect(mapped?.tags).toEqual([]);
    expect(mapped?.requiredSkills).toEqual([]);
    expect(mapped?.stateBeforeBlock).toBeNull();
    expect(mapped?.contributorPersonIds).toEqual([]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId } }));
  });

  it('maps decimal, date and party columns when they are present', async () => {
    const store = new PrismaWorkStore(
      {
        workItem: {
          findMany: vi.fn().mockResolvedValue([
            row({
              priority: 'P1',
              requesterUrgency: 'P2',
              estimatedEffortHours: { toString: () => '12.5' },
              costEstimate: { toString: () => '1000.00' },
              targetDate: timestamp,
              actualStart: timestamp,
              tags: ['synthetic'],
              requiredSkills: ['synthetic-skill'],
              parties: [
                { personId, role: 'CONTRIBUTOR' },
                { personId: '0190f000-0000-7000-8000-000000000021', role: 'REVIEWER' },
              ],
            }),
          ]),
        },
      } as unknown as PrismaService,
      audit(),
    );

    const [mapped] = await store.list(organizationId, projectId);

    expect(mapped?.priority).toBe('P1');
    expect(mapped?.requesterUrgency).toBe('P2');
    expect(mapped?.estimatedEffortHours).toBe(12.5);
    expect(mapped?.costEstimate).toBe(1000);
    expect(mapped?.targetDate).toBe(timestamp.toISOString());
    expect(mapped?.actualStart).toBe(timestamp.toISOString());
    expect(mapped?.contributorPersonIds).toEqual([personId]);
    expect(mapped?.reviewerPersonIds).toEqual(['0190f000-0000-7000-8000-000000000021']);
  });

  it('reads exact historical work IDs without the newest-list window', async () => {
    const findMany = vi.fn().mockResolvedValue([row()]);
    const store = new PrismaWorkStore(
      { workItem: { findMany } } as unknown as PrismaService,
      audit(),
    );

    await expect(store.listByIds(organizationId, projectId, [workItemId])).resolves.toEqual([
      expect.objectContaining({ id: workItemId, projectId }),
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId, projectId, id: { in: [workItemId] } },
        orderBy: [{ sequenceNumber: 'asc' }, { id: 'asc' }],
      }),
    );
  });

  it('reports a missing work item rather than throwing', async () => {
    const store = new PrismaWorkStore(
      {
        workItem: { findFirst: vi.fn().mockResolvedValue(null) },
      } as unknown as PrismaService,
      audit(),
    );

    await expect(store.findById(organizationId, workItemId)).resolves.toBeNull();
    await expect(store.detail(organizationId, workItemId)).resolves.toBeNull();
  });

  it('tenant-scopes and maps exact historical WorkItem version snapshots', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        workItemId,
        version: 3,
        displayId: 'WORK-000001',
        title: 'Historical title',
        description: 'Historical description.',
        type: 'TASK',
        state: 'IN_PROGRESS',
        accountableOwnerPersonId: personId,
        acceptanceCriteria: 'Historical criteria.',
      },
    ]);
    const store = new PrismaWorkStore(
      { workItemVersionSnapshot: { findMany } } as unknown as PrismaService,
      audit(),
    );

    await expect(
      store.getVersionSnapshots(organizationId, [
        { workItemId, version: 3 },
        { workItemId, version: 3 },
      ]),
    ).resolves.toEqual([
      {
        workItemId,
        version: 3,
        displayId: 'WORK-000001',
        title: 'Historical title',
        description: 'Historical description.',
        type: 'TASK',
        state: 'IN_PROGRESS',
        accountableOwnerPersonId: personId,
        acceptanceCriteria: 'Historical criteria.',
      },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ organizationId, workItemId, version: 3 }] },
      }),
    );
  });

  it('skips empty snapshot reads and chunks defensive direct-store batches', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const store = new PrismaWorkStore(
      { workItemVersionSnapshot: { findMany } } as unknown as PrismaService,
      audit(),
    );

    await expect(store.getVersionSnapshots(organizationId, [])).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();

    const refs = Array.from({ length: TRACE_LIMITS.MAX_BULK_ENDPOINTS + 1 }, (_, index) => ({
      workItemId: `work-${index}`,
      version: 1,
    }));
    await expect(store.getVersionSnapshots(organizationId, refs)).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[0]?.[0].where.OR).toHaveLength(TRACE_LIMITS.MAX_BULK_ENDPOINTS);
    expect(findMany.mock.calls[1]?.[0].where.OR).toHaveLength(1);
  });
});

describe('M1.1: unexpected storage failures are not swallowed', () => {
  const updateInput: UpdateWorkItemInput = {
    organizationId,
    workItemId,
    actorPersonId: personId,
    actorSessionId: null,
    expectedVersion: 1,
    changes: { title: 'Renamed' },
  };

  const transitionInput: ApplyTransitionInput = {
    organizationId,
    workItemId,
    actorPersonId: personId,
    actorSessionId: null,
    expectedVersion: 1,
    fromState: 'DRAFT',
    toState: 'SUBMITTED',
    rationale: null,
    reasonCode: null,
    blockerResolutionSummary: null,
    blocker: null,
    idempotencyKey: 'synthetic-idempotency-key-1',
    requestFingerprint: 'f'.repeat(64),
  };

  it('propagates a storage error from an edit', async () => {
    const store = new PrismaWorkStore(
      {
        $transaction: vi.fn().mockRejectedValue(new Error('connection reset')),
      } as unknown as PrismaService,
      audit(),
    );

    await expect(store.update(updateInput)).rejects.toThrow('connection reset');
  });

  it('propagates a storage error from a transition', async () => {
    const store = new PrismaWorkStore(
      {
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn().mockRejectedValue(new Error('connection reset')),
      } as unknown as PrismaService,
      audit(),
    );

    await expect(store.applyTransition(transitionInput)).rejects.toThrow('connection reset');
  });

  it('maps the linked closure-action cancellation trigger to a governed conflict', async () => {
    const triggerError = new Error('A work item linked as a closure action cannot be cancelled');
    const store = new PrismaWorkStore(
      {
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn().mockRejectedValue(triggerError),
      } as unknown as PrismaService,
      audit(),
    );

    await expect(
      store.applyTransition({ ...transitionInput, toState: 'CANCELLED' }),
    ).resolves.toEqual({ status: 'CLOSURE_ACTION_CANCELLATION_CONFLICT' });
  });

  it('resolves a concurrent claim on the same idempotency key as a replay', async () => {
    const uniqueViolation = Object.assign(new Error('unique violation'), { code: 'P2002' });
    const store = new PrismaWorkStore(
      {
        idempotencyRecord: {
          findFirst: vi
            .fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValue({ requestFingerprint: 'f'.repeat(64), resultRef: workItemId }),
        },
        workItem: { findFirst: vi.fn().mockResolvedValue(row({ state: 'SUBMITTED', version: 2 })) },
        $transaction: vi.fn().mockRejectedValue(uniqueViolation),
      } as unknown as PrismaService,
      audit(),
    );

    const outcome = await store.applyTransition(transitionInput);

    expect(outcome.status).toBe('REPLAYED');
  });

  it('reports a concurrent claim carrying a different command as a mismatch', async () => {
    const uniqueViolation = Object.assign(new Error('unique violation'), { code: 'P2002' });
    const store = new PrismaWorkStore(
      {
        idempotencyRecord: {
          findFirst: vi
            .fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValue({ requestFingerprint: 'a'.repeat(64), resultRef: workItemId }),
        },
        $transaction: vi.fn().mockRejectedValue(uniqueViolation),
      } as unknown as PrismaService,
      audit(),
    );

    await expect(store.applyTransition(transitionInput)).resolves.toEqual({
      status: 'IDEMPOTENCY_MISMATCH',
    });
  });

  it('reports version zero when the row vanished during an edit or transition', async () => {
    const transactionClient = {
      workItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const runTransaction = vi.fn(
      async (operation: (client: typeof transactionClient) => Promise<unknown>) =>
        operation(transactionClient),
    );

    const editStore = new PrismaWorkStore(
      { $transaction: runTransaction } as unknown as PrismaService,
      audit(),
    );
    await expect(editStore.update(updateInput)).resolves.toBeNull();

    const transitionStore = new PrismaWorkStore(
      {
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn(
          async (operation: (client: Record<string, unknown>) => Promise<unknown>) =>
            operation({
              idempotencyRecord: { create: vi.fn() },
              ...transactionClient,
            }),
        ),
      } as unknown as PrismaService,
      audit(),
    );

    await expect(transitionStore.applyTransition(transitionInput)).resolves.toEqual({
      status: 'VERSION_CONFLICT',
      currentVersion: 0,
    });
  });

  it('honours a caller-supplied block date and replaces only the party roles given', async () => {
    const workItemParty = {
      findMany: vi.fn().mockResolvedValue([{ personId }]),
      deleteMany: vi.fn(),
      create: vi.fn(),
    };
    const client = {
      workItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirstOrThrow: vi.fn().mockResolvedValue(row()),
        findFirst: vi.fn().mockResolvedValue(row()),
      },
      workItemParty,
      workItemTransition: { create: vi.fn() },
      activityEvent: { create: vi.fn() },
      idempotencyRecord: { create: vi.fn() },
    };
    const store = new PrismaWorkStore(
      {
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn(async (operation: (value: typeof client) => Promise<unknown>) =>
          operation(client),
        ),
      } as unknown as PrismaService,
      audit(),
    );

    await store.applyTransition({
      ...transitionInput,
      fromState: 'READY',
      toState: 'BLOCKED',
      blocker: {
        blockerDescription: 'Synthetic blocker.',
        blockerOwnerPersonId: personId,
        dateBlocked: '2026-07-20T00:00:00.000Z',
        expectedResolutionDate: '2026-08-20T00:00:00.000Z',
        blockerImpact: 'Synthetic impact.',
        escalationState: 'NONE',
      },
    });

    expect(client.workItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ dateBlocked: new Date('2026-07-20T00:00:00.000Z') }),
      }),
    );

    // Only the reviewer list is supplied, so the contributor rows are untouched.
    await store.update({ ...updateInput, reviewerPersonIds: [personId] });
    expect(workItemParty.deleteMany).toHaveBeenCalledTimes(1);
    expect(workItemParty.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ role: 'REVIEWER' }) }),
    );

    // The replacement is destructive, so the prior roster has to be read before
    // the delete or it is gone. Ordering is the whole point: reading it
    // afterwards would return the new rows and audit the change as a no-op.
    expect(workItemParty.findMany).toHaveBeenCalledTimes(1);
    expect(
      workItemParty.findMany.mock.invocationCallOrder[0],
      'the pre-image must be read before the rows it describes are deleted',
    ).toBeLessThan(workItemParty.deleteMany.mock.invocationCallOrder[0] ?? 0);
  });

  it('reports a vanished work item behind a claim as a mismatch', async () => {
    const store = new PrismaWorkStore(
      {
        idempotencyRecord: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ requestFingerprint: 'f'.repeat(64), resultRef: workItemId }),
        },
        workItem: { findFirst: vi.fn().mockResolvedValue(null) },
      } as unknown as PrismaService,
      audit(),
    );

    await expect(store.applyTransition(transitionInput)).resolves.toEqual({
      status: 'IDEMPOTENCY_MISMATCH',
    });
  });
});

describe('M1.3b: the priority-conflict queue is bounded', () => {
  it('caps the eager conflict read at the operational queue limit', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const store = new PrismaWorkStore(
      { workPriorityConflict: { findMany } } as unknown as PrismaService,
      audit(),
    );

    await store.listPriorityConflicts(organizationId, personId, true, { limit: 20, offset: 40 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 40, take: 20 }));
  });

  it('uses the operational queue limit when pagination is omitted', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const store = new PrismaWorkStore(
      { workPriorityConflict: { findMany } } as unknown as PrismaService,
      audit(),
    );

    await store.listPriorityConflicts(organizationId, personId, true, {});

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: WORK_PRIORITY_CONFLICT_QUEUE_LIMIT }),
    );
  });
});

describe('M1.3a: persistence keeps requester urgency and critical-priority provenance', () => {
  const createInput: CreateWorkItemInput = {
    organizationId,
    requesterPersonId: personId,
    actorSessionId: null,
    title: 'Urgent synthetic work',
    normalizedTitle: 'urgent synthetic work',
    externalReference: null,
    description: 'Synthetic description.',
    type: 'TASK',
    projectId,
    requesterUrgency: 'P1',
    initialState: 'DRAFT',
    requestedDate: timestamp,
    targetDate: null,
    nextAction: null,
    acceptanceCriteria: null,
    securityClassification: 'UNCONTROLLED',
  };

  it('writes the requester statement in the create row and its same-transaction audit', async () => {
    const created = row({ requesterUrgency: 'P1' });
    const transaction = {
      workItemSequence: {
        upsert: vi.fn(),
        update: vi.fn().mockResolvedValue({ nextValue: 2 }),
      },
      workItem: { create: vi.fn().mockResolvedValue(created) },
      activityEvent: { create: vi.fn() },
    };
    const runTransaction = vi.fn(
      async (operation: (client: typeof transaction) => Promise<unknown>) => operation(transaction),
    );
    const store = new PrismaWorkStore(
      { $transaction: runTransaction } as unknown as PrismaService,
      audit(),
    );

    await expect(store.create(createInput)).resolves.toMatchObject({ requesterUrgency: 'P1' });

    expect(transaction.workItem.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ requesterUrgency: 'P1' }) }),
    );
    expect(transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'work.item.create',
          details: expect.objectContaining({ requesterUrgency: 'P1' }),
        }),
      }),
    );
  });

  it('creates a linked closure action through the work boundary in the caller transaction', async () => {
    const gapId = '0190f000-0000-7000-8000-0000000000b0';
    const ownerPersonId = '0190f000-0000-7000-8000-000000000027';
    const created = row({
      title: 'Close process-assurance gap G0.APPLICATION.FUNCTION',
      description: 'Function evidence is missing.',
      type: 'INVESTIGATION',
      requesterUrgency: 'P3',
      accountableOwnerPersonId: ownerPersonId,
      nextAction: 'Resolve the gap under the TECHNICAL seat.',
      acceptanceCriteria: 'Function evidence is missing.',
      externalReference: gapId,
    });
    const transaction = {
      workItemSequence: {
        upsert: vi.fn(),
        update: vi.fn().mockResolvedValue({ nextValue: 2 }),
      },
      workItem: { create: vi.fn().mockResolvedValue(created) },
      activityEvent: { create: vi.fn() },
    };
    const store = new PrismaWorkStore({} as PrismaService, audit());

    await expect(
      store.createLinkedClosureAction(transaction as never, {
        organizationId,
        projectId,
        requesterPersonId: personId,
        actorSessionId: null,
        title: 'Close process-assurance gap G0.APPLICATION.FUNCTION',
        description: 'Function evidence is missing.',
        type: 'INVESTIGATION',
        accountableOwnerPersonId: ownerPersonId,
        nextAction: 'Resolve the gap under the TECHNICAL seat.',
        acceptanceCriteria: 'Function evidence is missing.',
        linkedObjectType: 'ProcessAssuranceGap',
        linkedObjectId: gapId,
      }),
    ).resolves.toMatchObject({
      state: 'DRAFT',
      accountableOwnerPersonId: ownerPersonId,
      externalReference: gapId,
    });

    expect(transaction.workItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          state: 'DRAFT',
          requesterUrgency: 'P3',
          accountableOwnerPersonId: ownerPersonId,
          externalReference: gapId,
        }),
      }),
    );
    expect(transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'work.item.create',
          details: expect.objectContaining({
            linkedObjectType: 'ProcessAssuranceGap',
            linkedObjectId: gapId,
          }),
        }),
      }),
    );
  });

  it('records critical authorization with the exact before/after priority in the update audit', async () => {
    const updated = row({ priority: 'P1', version: 2 });
    const transaction = {
      workItem: {
        findFirst: vi.fn().mockResolvedValue({ priority: 'P2' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirstOrThrow: vi.fn().mockResolvedValue(updated),
      },
      workItemParty: {},
      activityEvent: { create: vi.fn() },
    };
    const runTransaction = vi.fn(
      async (operation: (client: typeof transaction) => Promise<unknown>) => operation(transaction),
    );
    const store = new PrismaWorkStore(
      { $transaction: runTransaction } as unknown as PrismaService,
      audit(),
    );

    await expect(
      store.update({
        organizationId,
        workItemId,
        actorPersonId: personId,
        actorSessionId: null,
        expectedVersion: 1,
        changes: { priority: 'P1' },
        criticalPriorityAuthorization: {
          action: 'work.priority.assign_critical',
          roleKeysAtDecision: ['FUNCTIONAL_MANAGER'],
        },
      }),
    ).resolves.toMatchObject({ priority: 'P1', version: 2 });

    expect(transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'work.item.update',
          details: expect.objectContaining({
            priority: {
              from: 'P2',
              to: 'P1',
              criticalAuthorization: {
                action: 'work.priority.assign_critical',
                roleKeysAtDecision: ['FUNCTIONAL_MANAGER'],
              },
            },
          }),
        }),
      }),
    );
  });
});

describe('M1.2: the queue query builds only the filters it was given', () => {
  function storeWith() {
    const findMany = vi.fn().mockResolvedValue([row()]);
    const count = vi.fn().mockResolvedValue(1);
    const prisma = { workItem: { findMany, count } } as unknown as PrismaService;

    return { store: new PrismaWorkStore(prisma, audit()), findMany, count };
  }

  it('filters by organization alone when no optional filter is supplied', async () => {
    const { store, findMany } = storeWith();

    await store.query(organizationId, { limit: 25, offset: 0 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId } }));
  });

  it('adds each optional filter only when present', async () => {
    const { store, findMany } = storeWith();

    await store.query(organizationId, {
      projectId,
      state: 'SUBMITTED',
      awaitingTriage: true,
      limit: 10,
      offset: 20,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId,
          projectId,
          // Awaiting triage is a lifecycle fact — everything before Triaged —
          // and an explicit state filter is the caller's word, so it wins.
          state: 'SUBMITTED',
        },
        take: 10,
        skip: 20,
      }),
    );
  });

  it('omits the awaiting-triage filter when it is explicitly false', async () => {
    const { store, findMany } = storeWith();

    await store.query(organizationId, { awaitingTriage: false, limit: 25, offset: 0 });

    const [[call]] = findMany.mock.calls as [[{ where: Record<string, unknown> }]];

    expect(call.where).not.toHaveProperty('OR');
  });

  it('reports the queue depth alongside the page', async () => {
    const { store, count } = storeWith();
    count.mockResolvedValue(42);

    const page = await store.query(organizationId, { limit: 25, offset: 0 });

    expect(page).toMatchObject({ total: 42, limit: 25, offset: 0 });
    expect(page.items).toHaveLength(1);
  });
});

describe('M1.2 remediation: bounded reads keep the newest, and history is an existence query', () => {
  function detailStore(comments: unknown[]) {
    const commentFind = vi.fn().mockResolvedValue(comments);
    const transitionFind = vi.fn().mockResolvedValue([]);
    const prisma = {
      workItem: { findFirst: vi.fn().mockResolvedValue(row()) },
      workItemParty: { findMany: vi.fn().mockResolvedValue([]) },
      workItemComment: { findMany: commentFind },
      workItemAttachment: { findMany: vi.fn().mockResolvedValue([]) },
      workItemTransition: { findMany: transitionFind, findFirst: vi.fn() },
    } as unknown as PrismaService;

    return { store: new PrismaWorkStore(prisma, audit()), commentFind, transitionFind, prisma };
  }

  function comment(): Record<string, unknown> {
    return {
      id: '0190f000-0000-7000-8000-0000000000c0',
      organizationId,
      workItemId,
      authorPersonId: personId,
      body: 'Synthetic comment.',
      createdAt: timestamp,
      updatedAt: timestamp,
      editedAt: null,
    };
  }

  it('takes the most recent window of comments and returns it oldest-first', async () => {
    // Capping ascending would have meant a new comment could never appear once
    // an item passed the limit — an unbounded read traded for an invisible one.
    const older = { ...comment(), id: '0190f000-0000-7000-8000-0000000000c1' };
    const newer = { ...comment(), id: '0190f000-0000-7000-8000-0000000000c2' };
    const { store, commentFind, transitionFind } = detailStore([newer, older]);

    const detail = await store.detail(organizationId, workItemId);

    expect(commentFind).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { createdAt: 'desc' },
        take: WORK_ITEM_DETAIL_COLLECTION_LIMIT,
      }),
    );
    expect(transitionFind).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { occurredAt: 'desc' } }),
    );
    // Queried newest-first, presented oldest-first.
    expect(detail?.comments.map((entry) => entry.id)).toEqual([older.id, newer.id]);
  });

  it('answers the execution-history question with one bounded existence query', async () => {
    // Not findMany: a long-lived item that has cycled through Blocked many
    // times must not load that person's whole history to answer a boolean.
    const findFirst = vi.fn().mockResolvedValue({ id: 'x' });
    // Given a usable return, so a scan-based implementation would produce the
    // *right answer* and still be caught. The assertion is about the mechanism,
    // not the boolean.
    const findMany = vi.fn().mockResolvedValue([{ fromState: 'READY', toState: 'IN_PROGRESS' }]);
    const store = new PrismaWorkStore(
      { workItemTransition: { findFirst, findMany } } as unknown as PrismaService,
      audit(),
    );

    await expect(
      store.hasPerformedExecutionTransition(organizationId, workItemId, personId),
    ).resolves.toBe(true);

    expect(findMany).not.toHaveBeenCalled();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId,
          workItemId,
          actorPersonId: personId,
          OR: expect.arrayContaining([{ fromState: 'READY', toState: 'IN_PROGRESS' }]),
        }),
        select: { id: true },
      }),
    );

    findFirst.mockResolvedValue(null);
    await expect(
      store.hasPerformedExecutionTransition(organizationId, workItemId, personId),
    ).resolves.toBe(false);
  });
});
