// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  isLegalWorkItemTransition,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  WORK_ITEM_SPINE_RANK,
  WORK_TRANSITION_CONTRACT_VERSION,
  WorkItemStateSchema,
  type AuthenticatedPrincipal,
  type WorkItemState,
  type WorkItemTransitionRequest,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { ForgeOpsError } from '../../src/common/http/forgeops-error';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { EvidenceService } from '../../src/evidence/evidence.service';
import { PrismaEvidenceStore } from '../../src/evidence/prisma-evidence.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaRelationshipsStore } from '../../src/relationships/prisma-relationships.store';
import { RelationshipsService } from '../../src/relationships/relationships.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import { WorkService } from '../../src/work/work.service';
import { deleteWorkItemsForTest } from './work-item-test-cleanup';

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const states = WorkItemStateSchema.options;

/**
 * Distinct people per §8 so separation of duties is exercised rather than
 * assumed: the actor owns the item and carries the manager, programme and
 * quality roles, but is neither the requester nor the executor.
 */
const requesterPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const actorPersonId = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId;
const executorPersonId = SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId;
const blockerOwnerPersonId = SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId;

const actor: AuthenticatedPrincipal = {
  organizationId,
  personId: actorPersonId,
  sessionId: '0190f000-0000-7000-8000-0000000000f1',
  displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  roleKeys: ['PROGRAM_PROJECT_MANAGER', 'FUNCTIONAL_MANAGER', 'QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const requester: AuthenticatedPrincipal = {
  ...actor,
  personId: requesterPersonId,
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
};

/**
 * Verification needs an actor who did not do the work (§7.11). The fixture's
 * `actor` is the item's accountable owner, and the accountable owner is a
 * member of the execution party — so as of the M1.2 remediation it may no
 * longer verify. That is the invariant, not a fixture inconvenience: these
 * specs previously drove execute-then-verify through one principal, which is
 * exactly the separation of duties the platform exists to enforce.
 */
const reviewerPersonId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;

const reviewer: AuthenticatedPrincipal = {
  ...actor,
  personId: reviewerPersonId,
  sessionId: '0190f000-0000-7000-8000-0000000000f2',
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
};

let prisma: PrismaService;
let service: WorkService;
let evidence: EvidenceService;
const createdWorkItemIds: string[] = [];
const evidenceLinkedWorkItemIds = new Set<string>();

function key(): string {
  return `it-${randomUUID()}`;
}

/** A fully populated item, so guards fail only when they are meant to. */
async function createFixtureItem(): Promise<string> {
  const created = await service.create(requester, {
    title: 'Synthetic lifecycle fixture',
    description: 'Synthetic work item used by the M1.1 transition-matrix fixture.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
  });

  createdWorkItemIds.push(created.id);

  await prisma.workItem.update({
    where: { id: created.id },
    data: {
      accountableOwnerPersonId: actorPersonId,
      executorPersonId,
      approverPersonId: actorPersonId,
      priority: 'P3',
      targetDate: new Date('2027-01-01T00:00:00.000Z'),
      nextAction: 'Proceed with the synthetic fixture step.',
      acceptanceCriteria: 'The synthetic fixture completes.',
      version: { increment: 1 },
    },
  });

  return created.id;
}

async function addPassingEvidence(workItemId: string): Promise<void> {
  evidenceLinkedWorkItemIds.add(workItemId);
  const record = await evidence.createRecord(
    { ...actor, sessionId: null },
    {
      kind: 'TEST_RESULT',
      contentHash: 'a'.repeat(64),
      originatingSystem: 'M1.1 lifecycle integration fixture',
      dataReference: `fixture://${workItemId}`,
      linkedWorkItemId: workItemId,
    },
  );
  await evidence.verify({ ...reviewer, sessionId: null }, 'EvidenceRecord', record.id, {
    outcome: 'VERIFIED',
    rationale: 'Synthetic passing verification for a legal transition into VERIFIED.',
  });
}

/**
 * Fixture setup only: places an item directly in `state` so every one of the
 * 169 ordered pairs can be attempted. Production code never writes state
 * outside the transition contract.
 */
async function forceState(workItemId: string, state: WorkItemState, exitTarget?: WorkItemState) {
  const blocked = state === 'BLOCKED';
  const needsReviewCompletionClaim = state === 'IN_REVIEW' && exitTarget === 'VERIFIED';
  const fixtureState = state === 'COMPLETE' || needsReviewCompletionClaim ? 'IN_PROGRESS' : state;
  const stateBeforeBlock =
    blocked && exitTarget && WORK_ITEM_SPINE_RANK[exitTarget] !== undefined
      ? exitTarget
      : ('IN_PROGRESS' as WorkItemState);

  await prisma.workItem.update({
    where: { id: workItemId },
    data: {
      state: fixtureState,
      stateBeforeBlock: blocked ? stateBeforeBlock : null,
      blockerDescription: blocked ? 'Synthetic blocker description for the fixture.' : null,
      blockerOwnerPersonId: blocked ? blockerOwnerPersonId : null,
      dateBlocked: blocked ? new Date('2026-07-24T00:00:00.000Z') : null,
      expectedResolutionDate: blocked ? new Date('2026-08-24T00:00:00.000Z') : null,
      blockerImpact: blocked ? 'Synthetic impact statement for the fixture.' : null,
      escalationState: blocked ? 'NONE' : null,
      version: { increment: 1 },
    },
  });

  let row = await prisma.workItem.findUniqueOrThrow({ where: { id: workItemId } });

  if (state === 'COMPLETE' || needsReviewCompletionClaim) {
    // A v2 COMPLETE state is a persisted executor claim, not merely an enum
    // value. Drive that edge through the service so later review/verification
    // tests exercise the current contract rather than a legacy raw-state row.
    row = await service.transition(actor, workItemId, transitionRequest('COMPLETE', row.version));
  }

  if (needsReviewCompletionClaim) {
    row = await service.transition(actor, workItemId, transitionRequest('IN_REVIEW', row.version));
  }

  if (exitTarget === 'VERIFIED') {
    await addPassingEvidence(workItemId);
  }

  return row.version;
}

function transitionRequest(to: WorkItemState, expectedVersion: number): WorkItemTransitionRequest {
  return {
    to,
    expectedVersion,
    idempotencyKey: key(),
    rationale: 'Synthetic fixture rationale.',
    ...(to === 'BLOCKED'
      ? {
          blocker: {
            blockerDescription: 'Synthetic blocker description for the fixture.',
            blockerOwnerPersonId: blockerOwnerPersonId,
            expectedResolutionDate: '2026-08-24T00:00:00.000Z',
            blockerImpact: 'Synthetic impact statement for the fixture.',
            escalationState: 'NONE' as const,
          },
        }
      : {}),
    ...(to === 'CANCELLED' ? { cancellationReason: 'NO_LONGER_REQUIRED' as const } : {}),
    blockerResolutionSummary: 'Synthetic blocker resolution summary.',
  };
}

beforeAll(async () => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  evidence = new EvidenceService(
    new PrismaEvidenceStore(prisma, audit),
    policy,
    new RelationshipsService(new PrismaRelationshipsStore(prisma, audit), policy),
  );
  service = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
    evidence,
  );
}, 60_000);

afterAll(async () => {
  // Activity and evidence records are append-only by design. Retain the small
  // set of work items they reference and batch-delete the rest of the matrix.
  const removableWorkItemIds = createdWorkItemIds.filter(
    (workItemId) => !evidenceLinkedWorkItemIds.has(workItemId),
  );
  if (removableWorkItemIds.length > 0) {
    await deleteWorkItemsForTest(prisma, {
      id: { in: removableWorkItemIds },
      organizationId,
    });
  }

  await prisma.$disconnect();
}, 60_000);

describe('M1.1: every illegal transition in a transition-matrix fixture is rejected server-side', () => {
  it('rejects all 130 illegal ordered state pairs with a typed contract error', async () => {
    const illegalPairs = states.flatMap((from) =>
      states.filter((to) => !isLegalWorkItemTransition(from, to)).map((to) => ({ from, to })),
    );

    expect(illegalPairs).toHaveLength(130);

    for (const { from, to } of illegalPairs) {
      const workItemId = await createFixtureItem();
      const version = await forceState(workItemId, from);

      const rejection = await service
        .transition(actor, workItemId, transitionRequest(to, version))
        .then(
          () => null,
          (error: unknown) => error,
        );

      expect(rejection, `${from} -> ${to} must be rejected`).toBeInstanceOf(ForgeOpsError);
      expect((rejection as ForgeOpsError).code, `${from} -> ${to}`).toBe('TRANSITION_NOT_ALLOWED');

      const unchanged = await prisma.workItem.findUniqueOrThrow({ where: { id: workItemId } });
      expect(unchanged.state, `${from} -> ${to} must not change state`).toBe(from);
      expect(unchanged.version, `${from} -> ${to} must not bump version`).toBe(version);
    }
  }, 600_000);
});

describe('M1.1: every legal transition succeeds and audits', () => {
  it('applies all 39 legal ordered state pairs and writes an ActivityEvent in the same transaction', async () => {
    const legalPairs = states.flatMap((from) =>
      states.filter((to) => isLegalWorkItemTransition(from, to)).map((to) => ({ from, to })),
    );

    expect(legalPairs).toHaveLength(39);

    for (const { from, to } of legalPairs) {
      const workItemId = await createFixtureItem();
      const version = await forceState(workItemId, from, to);

      // §7.11: the owner may not verify, so the two edges into Verified are
      // driven by an independent reviewer. Every other edge keeps the owner.
      const mover = to === 'VERIFIED' ? reviewer : actor;
      const updated = await service.transition(mover, workItemId, transitionRequest(to, version));

      expect(updated.state, `${from} -> ${to}`).toBe(to);
      expect(updated.version, `${from} -> ${to} bumps the concurrency version`).toBe(version + 1);

      const [event, record] = await Promise.all([
        prisma.activityEvent.findFirst({
          where: {
            organizationId,
            objectType: 'WorkItem',
            objectId: workItemId,
            action: 'work.item.transition',
          },
        }),
        prisma.workItemTransition.findFirst({
          where: { organizationId, workItemId, fromState: from, toState: to },
        }),
      ]);

      expect(event, `${from} -> ${to} must write an activity event`).not.toBeNull();
      expect(record, `${from} -> ${to} must write a transition record`).not.toBeNull();
      // Against the constant, not a literal: §7.13 requires the record to name
      // the version that authorised it, so a legitimate D-0018 bump must keep
      // this passing rather than force the assertion to be rewritten.
      expect(record?.contractVersion).toBe(WORK_TRANSITION_CONTRACT_VERSION);
      expect(record?.workItemVersion).toBe(version + 1);
    }
  }, 600_000);
});

describe('M1.1: the transition contract cannot be bypassed', () => {
  it('offers no generic edit path to the state column', async () => {
    const workItemId = await createFixtureItem();
    await forceState(workItemId, 'DRAFT');
    const current = await prisma.workItem.findUniqueOrThrow({ where: { id: workItemId } });

    const rejection = await service
      .update(actor, workItemId, {
        expectedVersion: current.version,
        // A generic record edit that tries to smuggle a state change is not
        // representable: the update schema has no state field.
        ...({ state: 'VERIFIED' } as unknown as Record<string, never>),
      })
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('MISSING_REQUIRED_INPUT');

    const unchanged = await prisma.workItem.findUniqueOrThrow({ where: { id: workItemId } });
    expect(unchanged.state).toBe('DRAFT');
  });

  it('rejects a work item created directly in a post-intake state', async () => {
    for (const state of states.filter((candidate) => !['DRAFT', 'SUBMITTED'].includes(candidate))) {
      const rejection = await service
        .create(requester, {
          title: 'Synthetic intake bypass attempt',
          description: 'Synthetic attempt to create a work item past intake.',
          type: 'TASK',
          projectId: SYNTHETIC_PROJECT_ID,
          initialState: state,
        })
        .then(
          () => null,
          (error: unknown) => error,
        );

      expect(rejection, `creation directly in ${state}`).toBeInstanceOf(ForgeOpsError);
      expect((rejection as ForgeOpsError).code).toBe('TRANSITION_NOT_ALLOWED');
    }
  }, 120_000);

  it('refuses a transition attempted by an actor without the authorised role', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'TRIAGED');

    // The requester may not approve their own request (§8 separation of
    // requester from approver).
    await prisma.workItem.update({
      where: { id: workItemId },
      data: { approverPersonId: requesterPersonId },
    });

    const rejection = await service
      .transition(requester, workItemId, transitionRequest('APPROVED', version))
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('TRANSITION_NOT_AUTHORIZED');
  });
});

describe('M1.1: optimistic concurrency and idempotency', () => {
  it('rejects a stale version rather than overwriting a newer one', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'DRAFT');

    await service.transition(actor, workItemId, transitionRequest('SUBMITTED', version));

    const rejection = await service
      .transition(actor, workItemId, transitionRequest('TRIAGED', version))
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('VERSION_CONFLICT');
  });

  it('replays a repeated idempotency key without applying the command twice', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'DRAFT');
    const request = transitionRequest('SUBMITTED', version);

    const first = await service.transition(actor, workItemId, request);
    const replay = await service.transition(actor, workItemId, request);

    expect(first.version).toBe(version + 1);
    expect(replay.version).toBe(first.version);

    const transitionCount = await prisma.workItemTransition.count({
      where: { organizationId, workItemId },
    });
    expect(transitionCount).toBe(1);
  });

  it('rejects a reused idempotency key carrying a different command', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'DRAFT');
    const request = transitionRequest('SUBMITTED', version);

    await service.transition(actor, workItemId, request);

    const rejection = await service
      .transition(actor, workItemId, {
        ...request,
        expectedVersion: version + 1,
        to: 'CANCELLED',
        cancellationReason: 'NO_LONGER_REQUIRED',
      })
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('lets only one of two concurrent transitions win', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'DRAFT');

    const outcomes = await Promise.allSettled([
      service.transition(actor, workItemId, transitionRequest('SUBMITTED', version)),
      service.transition(actor, workItemId, transitionRequest('CANCELLED', version)),
    ]);

    const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);

    const transitionCount = await prisma.workItemTransition.count({
      where: { organizationId, workItemId },
    });
    expect(transitionCount).toBe(1);
  });
});

describe('M1.1: §7.8 blocked work identifies its blocker and blocker owner', () => {
  it('refuses to block without the required blocker details', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'READY');

    const rejection = await service
      .transition(actor, workItemId, {
        to: 'BLOCKED',
        expectedVersion: version,
        idempotencyKey: key(),
        rationale: 'Synthetic fixture rationale.',
      })
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('MISSING_REQUIRED_INPUT');
  });

  it('records the pre-block state and restores only to it or earlier', async () => {
    const workItemId = await createFixtureItem();
    const readyVersion = await forceState(workItemId, 'IN_PROGRESS');

    const blocked = await service.transition(
      actor,
      workItemId,
      transitionRequest('BLOCKED', readyVersion),
    );

    expect(blocked.stateBeforeBlock).toBe('IN_PROGRESS');
    expect(blocked.blockerOwnerPersonId).toBe(blockerOwnerPersonId);

    // IN_REVIEW ranks above IN_PROGRESS: leaving a block may not advance work.
    const rejection = await service
      .transition(actor, workItemId, transitionRequest('IN_REVIEW', blocked.version))
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('TRANSITION_GUARD_FAILED');

    const restored = await service.transition(
      actor,
      workItemId,
      transitionRequest('IN_PROGRESS', blocked.version),
    );

    expect(restored.state).toBe('IN_PROGRESS');
    expect(restored.stateBeforeBlock).toBeNull();
    expect(restored.blockerOwnerPersonId).toBeNull();

    // The resolution the contract demanded is retained as history, not discarded.
    const unblockRecord = await prisma.workItemTransition.findFirst({
      where: { organizationId, workItemId, fromState: 'BLOCKED', toState: 'IN_PROGRESS' },
    });
    expect(unblockRecord?.blockerResolutionSummary).toBe('Synthetic blocker resolution summary.');
  });

  it('cannot store a blocked row without its §7.8 fields even by direct database edit', async () => {
    const workItemId = await createFixtureItem();
    await forceState(workItemId, 'READY');

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE work_items SET state = 'BLOCKED' WHERE work_item_id = '${workItemId}'`,
      ),
    ).rejects.toThrow(/work_items_blocked_fields_present/);
  });
});

describe('M1.1: guards owned by later slices are declared, not silently absent', () => {
  it('passes deferred guards while enforcing the guards this slice owns', async () => {
    const workItemId = await createFixtureItem();
    await forceState(workItemId, 'COMPLETE');

    // ENGINEERING_CHANGE requires review, so verifying straight out of
    // Complete — the edge that skips In review — must fail.
    const engineeringChange = await prisma.workItem.update({
      where: { id: workItemId },
      data: { type: 'ENGINEERING_CHANGE', version: { increment: 1 } },
    });

    // Driven by the independent reviewer: authorization is evaluated before the
    // guards, so using the owner here would fail on separation of duties and
    // never reach the guard this case is about.
    const rejection = await service
      .transition(reviewer, workItemId, transitionRequest('VERIFIED', engineeringChange.version))
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('TRANSITION_GUARD_FAILED');
    expect((rejection as ForgeOpsError).details?.['guard']).toBe('REVIEW_NOT_REQUIRED_FOR_TYPE');

    // That type is not barred from Verified, only from skipping review: the
    // reviewed route stays open to it, with the deferred evidence guard
    // registered on it and answering NOT_APPLICABLE until M2.4 implements it.
    const reviewing = await service.transition(
      actor,
      workItemId,
      transitionRequest('IN_REVIEW', engineeringChange.version),
    );
    expect(reviewing.state).toBe('IN_REVIEW');
    await addPassingEvidence(workItemId);

    const verified = await service.transition(
      reviewer,
      workItemId,
      transitionRequest('VERIFIED', reviewing.version),
    );
    expect(verified.state).toBe('VERIFIED');
  });

  it('lets a type that does not require review verify without one', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'COMPLETE');
    await addPassingEvidence(workItemId);

    const verified = await service.transition(
      reviewer,
      workItemId,
      transitionRequest('VERIFIED', version),
    );

    expect(verified.state).toBe('VERIFIED');
  });

  it('M1.2 remediation: refuses to let the accountable owner verify the work they own', async () => {
    // The owner is an execution party, so this is self-verification even though
    // the owner never held the role literally named "executor". Before the
    // remediation this specification passed with `actor` in place of
    // `reviewer` above — the suite was exercising the hole.
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'COMPLETE');

    const rejection = await service
      .transition(actor, workItemId, transitionRequest('VERIFIED', version))
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('TRANSITION_NOT_AUTHORIZED');
    expect((rejection as ForgeOpsError).details?.['reason']).toBe('separation-of-duties');
  });

  it('M1.2 remediation: refuses a verifier who earlier moved the work themselves', async () => {
    // The role-shedding vector. The executor takes a real execution transition,
    // is then given the reviewer role and stripped of the executor one, and
    // still may not verify — because the transition history says what they did.
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'READY');

    const executor: AuthenticatedPrincipal = {
      ...actor,
      personId: executorPersonId,
      sessionId: '0190f000-0000-7000-8000-0000000000f3',
      displayName: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.displayName,
      email: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email,
      roleKeys: ['TECHNICIAN_OPERATOR'],
    };

    const started = await service.transition(
      executor,
      workItemId,
      transitionRequest('IN_PROGRESS', version),
    );
    const completed = await service.transition(
      executor,
      workItemId,
      transitionRequest('COMPLETE', started.version),
    );

    // Shed the executor role and take the reviewer one, in one legal edit by an
    // assignment authority. The current row now shows an innocent reviewer.
    await service.update(actor, workItemId, {
      expectedVersion: completed.version,
      executorPersonId: null,
      reviewerPersonIds: [executorPersonId],
    });

    const stored = await service.detail(actor, workItemId);
    const rejection = await service
      .transition(executor, workItemId, transitionRequest('VERIFIED', stored.workItem.version))
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('TRANSITION_NOT_AUTHORIZED');
    expect((rejection as ForgeOpsError).details?.['reason']).toBe(
      'separation-of-duties-prior-execution',
    );
  });
});

describe('M1.2 remediation: the blocker record survives its own resolution', () => {
  it('preserves the cleared §7.8 payload in the audit event that clears it', async () => {
    const workItemId = await createFixtureItem();
    const version = await forceState(workItemId, 'READY');

    const blocked = await service.transition(
      actor,
      workItemId,
      transitionRequest('BLOCKED', version),
    );
    expect(blocked.blockerOwnerPersonId).toBe(blockerOwnerPersonId);

    const unblocked = await service.transition(
      actor,
      workItemId,
      transitionRequest('READY', blocked.version),
    );

    // The columns are nulled, which is correct — the item is no longer blocked.
    expect(unblocked.blockerDescription).toBeNull();
    expect(unblocked.blockerOwnerPersonId).toBeNull();

    // But the record of the impediment must not vanish with it.
    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: workItemId,
        action: 'work.item.transition',
      },
      orderBy: { occurredAt: 'desc' },
    });

    const details = event?.details as Record<string, unknown> | null;
    const cleared = details?.['clearedBlocker'] as Record<string, unknown> | undefined;

    expect(cleared, 'leaving Blocked must record what was cleared').toBeDefined();
    expect(cleared?.['blockerOwnerPersonId']).toBe(blockerOwnerPersonId);
    expect(cleared?.['blockerDescription']).toBe('Synthetic blocker description for the fixture.');
    expect(cleared?.['blockerImpact']).toBe('Synthetic impact statement for the fixture.');
    expect(cleared?.['expectedResolutionDate']).toBe('2026-08-24T00:00:00.000Z');
  });
});
