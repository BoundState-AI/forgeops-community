// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  normalizeWorkItemTitle,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_WORK_ITEM_TITLES,
  WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT,
  WorkItemQuerySchema,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaPg } from '@prisma/adapter-pg';

import { AuditService } from '../../src/audit/audit.service';
import { ForgeOpsError } from '../../src/common/http/forgeops-error';
import { PrismaClient } from '../../src/generated/prisma/client';
import { raiseWorkItemSequence } from '../../prisma/work-item-sequence';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import { WorkService } from '../../src/work/work.service';
import { deleteWorkItemsForTest } from './work-item-test-cleanup';

const organizationId = SYNTHETIC_ORGANIZATION_ID;

const requester: AuthenticatedPrincipal = {
  organizationId,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000000f2',
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

let prisma: PrismaService;
let service: WorkService;
const createdWorkItemIds: string[] = [];

/**
 * A per-run marker in every title this spec creates. The M1.1 fixture leaks
 * rows and the seed adds its own, so nothing here may assume a clean
 * organization — assertions scope to this run's own marker instead.
 */
const marker = `zzq${randomUUID().replace(/-/g, '').slice(0, 10)}`;

async function file(title: string): Promise<string> {
  const created = await service.create(requester, {
    title,
    description: 'Synthetic M1.2 intake fixture.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
    initialState: 'SUBMITTED',
  });

  createdWorkItemIds.push(created.id);

  return created.id;
}

beforeAll(() => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  service = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
  );
}, 60_000);

afterAll(async () => {
  if (createdWorkItemIds.length > 0) {
    await deleteWorkItemsForTest(prisma, {
      id: { in: createdWorkItemIds },
      organizationId,
    });
  }

  await prisma.$disconnect();
}, 60_000);

describe('M1.2: quick entry stores what intake captured', () => {
  it('persists the normalized title and the link in one call', async () => {
    const created = await service.create(requester, {
      title: `Re-calibrate  Nozzle #3 ${marker}`,
      description: 'Synthetic M1.2 intake fixture.',
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P3',
      externalReference: 'https://synthetic.invalid/ticket/3',
    });

    createdWorkItemIds.push(created.id);

    const row = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });

    expect(row.normalizedTitle).toBe(normalizeWorkItemTitle(row.title));
    expect(row.normalizedTitle).toContain('re calibrate nozzle 3');
    // One round trip, one audit event — the link is not a second call.
    expect(row.externalReference).toBe('https://synthetic.invalid/ticket/3');
    expect(created.requesterPersonId).toBe(requester.personId);
  });
});

describe('M1.2: duplicate candidates surface near-identical titles', () => {
  it('finds a title that differs only in case, punctuation and spacing', async () => {
    await file(`Replace the feed hopper gasket ${marker}`);

    const candidates = await service.duplicateCandidates(requester, {
      title: `replace  the FEED-HOPPER gasket ${marker}`,
    });
    const mine = candidates.filter((candidate) => candidate.title.includes(marker));

    expect(mine).toHaveLength(1);
    expect(mine[0]?.similarity).toBeGreaterThan(0.6);
  });

  it('does not surface unrelated work', async () => {
    await file(`Audit the argon supply lines ${marker}`);

    const candidates = await service.duplicateCandidates(requester, {
      title: `Completely different subject ${marker}`,
    });

    expect(candidates.some((candidate) => candidate.title.includes('argon supply'))).toBe(false);
  });

  it('never returns more than the candidate limit', async () => {
    for (let index = 0; index < WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT + 2; index += 1) {
      await file(`Inspect the nozzle assembly ${marker} ${index}`);
    }

    const candidates = await service.duplicateCandidates(requester, {
      title: `Inspect the nozzle assembly ${marker}`,
    });

    expect(candidates.length).toBeLessThanOrEqual(WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT);
    // Seven sequential creations, each its own transaction with a row-locked
    // sequence increment. The default 5s is enough alone and not enough beside
    // the lifecycle matrix under coverage — this is the assertion's real cost,
    // not a slower assertion.
  }, 30_000);

  it('is organization-scoped, so another tenant is never a candidate', async () => {
    const otherOrganizationId = randomUUID();
    const foreign = await service.duplicateCandidates(
      { ...requester, organizationId: otherOrganizationId },
      { title: SYNTHETIC_WORK_ITEM_TITLES.AWAITING_TRIAGE },
    );

    expect(foreign).toEqual([]);
  });

  it('excludes cancelled and closed work, which is not a duplicate of anything live', async () => {
    const workItemId = await file(`Retire the obsolete fixture ${marker}`);

    await prisma.workItem.update({
      where: { id: workItemId },
      data: { state: 'CANCELLED', version: { increment: 1 } },
    });

    const candidates = await service.duplicateCandidates(requester, {
      title: `Retire the obsolete fixture ${marker}`,
    });

    expect(candidates.some((candidate) => candidate.id === workItemId)).toBe(false);
  });
});

describe('M1.2: the triage queue shows what triage has not finished', () => {
  it('holds an item until it is triaged, not until its fields are filled', async () => {
    const bare = await file(`Queue fixture missing everything ${marker}`);
    const ready = await file(`Queue fixture ready to move ${marker}`);

    // Owner and priority recorded, but the item has not been moved. It still
    // needs triage, and the triage surface is the only thing that can move it
    // — so dropping it from the queue here would strand it.
    await prisma.workItem.update({
      where: { id: ready },
      data: {
        accountableOwnerPersonId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
        priority: 'P3',
        version: { increment: 1 },
      },
    });

    // The queue is bounded and ordered oldest-first, so the two items just
    // filed are on the last page, not the first. Reading page one would make
    // this assertion depend on how much untriaged work the database already
    // holds — which is the same trap the paging control exists to fix.
    const first = await service.query(requester, { awaitingTriage: true, limit: 100, offset: 0 });
    const lastPageOffset = Math.max(0, Math.floor((first.total - 1) / first.limit) * first.limit);
    const last =
      lastPageOffset === 0
        ? first
        : await service.query(requester, {
            awaitingTriage: true,
            limit: 100,
            offset: lastPageOffset,
          });
    const ids = last.items.map((item) => item.id);

    expect(ids).toContain(bare);
    expect(ids, 'a saved-but-unmoved item must stay reachable').toContain(ready);
  });

  it('counts the whole queue while returning only one bounded page', async () => {
    const page = await service.query(requester, { awaitingTriage: true, limit: 1, offset: 0 });

    expect(page.items).toHaveLength(1);
    expect(page.limit).toBe(1);
    // The total describes the queue, not the page — a queue that cannot report
    // its depth cannot show a backlog.
    expect(page.total).toBeGreaterThan(1);
  });

  it('pages without repeating an item', async () => {
    const first = await service.query(requester, { awaitingTriage: true, limit: 2, offset: 0 });
    const second = await service.query(requester, { awaitingTriage: true, limit: 2, offset: 2 });
    const overlap = first.items.filter((item) =>
      second.items.some((other) => other.id === item.id),
    );

    expect(overlap).toEqual([]);
  });

  it('orders oldest request first, so the oldest cannot starve', async () => {
    const page = await service.query(requester, { awaitingTriage: true, limit: 100, offset: 0 });
    const dates = page.items.map((item) => Date.parse(item.requestedDate));

    expect([...dates].sort((a, b) => a - b)).toEqual(dates);
  });

  it('is organization-scoped', async () => {
    const foreign = await service.query(
      { ...requester, organizationId: randomUUID() },
      { awaitingTriage: true, limit: 100, offset: 0 },
    );

    expect(foreign.items).toEqual([]);
    expect(foreign.total).toBe(0);
  });
});

describe('M1.2 (adversarial review of PR #11): the four findings stay fixed', () => {
  it('answers duplicate search from the trigram index, not a sequential scan', async () => {
    // The first version used `similarity(a, b) >= x`, a scalar call the planner
    // cannot answer from a gin_trgm_ops index — so the index existed and did
    // nothing. Asserting the plan is the only way that regression stays fixed.
    await prisma.$queryRaw`SELECT set_limit(${0.4}::real)`;

    const plan = await prisma.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(
      `EXPLAIN SELECT work_item_id FROM work_items WHERE normalized_title % 'synthetic fixture recheck demo widget'`,
    );

    // On a small table PostgreSQL may still choose a sequential scan; what
    // must hold is that the operator is *usable* by the index at all.
    const forced = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SET LOCAL enable_seqscan = off`;

      return tx.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(
        `EXPLAIN SELECT work_item_id FROM work_items WHERE normalized_title % 'synthetic fixture recheck demo widget'`,
      );
    });

    expect(plan.length).toBeGreaterThan(0);
    expect(forced.map((line) => line['QUERY PLAN']).join('\n')).toContain(
      'work_items_normalized_title_trgm_idx',
    );
  });

  it('keeps the normalized title in step with a rename', async () => {
    const workItemId = await file(`Original title before rename ${marker}`);
    const before = await prisma.workItem.findUniqueOrThrow({ where: { id: workItemId } });

    await service.update(requester, workItemId, {
      expectedVersion: before.version,
      title: `Renamed title after the edit ${marker}`,
    });

    const after = await prisma.workItem.findUniqueOrThrow({ where: { id: workItemId } });

    expect(after.normalizedTitle).toBe(normalizeWorkItemTitle(after.title));
    // Findable under the new name...
    const byNew = await service.duplicateCandidates(requester, {
      title: `Renamed title after the edit ${marker}`,
    });
    expect(byNew.some((candidate) => candidate.id === workItemId)).toBe(true);

    // ...and the stored form no longer carries the words it no longer has.
    // (Searching by the old title would still match here, because both titles
    // share this run's marker token — which is the point of the marker, not a
    // property of the rename.)
    expect(after.normalizedTitle).not.toContain('original');
    expect(after.normalizedTitle).toContain('renamed');
    expect(before.normalizedTitle).toContain('original');
  });

  it('drops terminal work out of the triage queue', async () => {
    const cancelled = await file(`Cancelled and never triaged ${marker}`);

    // Filed with no owner and no priority, so it matches the queue predicate
    // on every count except being triageable at all.
    await prisma.workItem.update({
      where: { id: cancelled },
      data: { state: 'CANCELLED', version: { increment: 1 } },
    });

    const page = await service.query(requester, { awaitingTriage: true, limit: 100, offset: 0 });

    expect(page.items.map((item) => item.id)).not.toContain(cancelled);
  });

  it('reads awaitingTriage=false as false, not as truthy text', async () => {
    const unfiltered = WorkItemQuerySchema.parse({ awaitingTriage: 'false' });
    const filtered = WorkItemQuerySchema.parse({ awaitingTriage: 'true' });

    expect(unfiltered.awaitingTriage).toBe(false);
    expect(filtered.awaitingTriage).toBe(true);

    // And the unfiltered queue really is wider than the filtered one.
    const all = await service.query(requester, { ...unfiltered, limit: 100, offset: 0 });
    const awaiting = await service.query(requester, { ...filtered, limit: 100, offset: 0 });

    expect(all.total).toBeGreaterThanOrEqual(awaiting.total);
  });
});

describe('M1.2: the similarity threshold does not leak onto a pooled connection', () => {
  // Deliberately NOT the application threshold. If the store went back to
  // session-scoped set_limit(), it would overwrite this with 0.4 and the
  // assertion below would fail — which is the whole point of a sentinel. An
  // earlier test in this file also calls set_limit(0.4), so a test that
  // compared "before" against "after" would have passed against the bug.
  const SENTINEL = 0.77;

  it('leaves the connection it ran on exactly as it found it', async () => {
    const connectionString = process.env['DATABASE_URL'];

    if (!connectionString) {
      throw new Error('DATABASE_URL is required for this test.');
    }

    // max: 1 pins every statement below to one PostgreSQL session. Without
    // that, the probe and the query under test are separate pool checkouts and
    // may land on different sessions, so the observation would be meaningless.
    const pinned = new PrismaClient({
      adapter: new PrismaPg({ connectionString, max: 1 }),
    });

    try {
      const store = new PrismaWorkStore(
        pinned as unknown as PrismaService,
        new AuditService(
          () => new Date(),
          () => randomUUID(),
        ),
      );

      await pinned.$queryRaw`SELECT set_limit(${SENTINEL}::real)`;

      await store.duplicateCandidates({
        organizationId,
        normalizedTitle: normalizeWorkItemTitle(SYNTHETIC_WORK_ITEM_TITLES.AWAITING_TRIAGE),
        projectId: undefined,
        threshold: 0.4,
        limit: 5,
      });

      const [after] = await pinned.$queryRaw<Array<{ limit: number }>>`
        SELECT show_limit() AS limit
      `;

      expect(Number(after?.limit)).toBe(SENTINEL);
    } finally {
      await pinned.$disconnect();
    }
  });

  it('still applies its own threshold inside the query that set it', async () => {
    await file(`Threshold scoping fixture ${marker}`);

    const hit = await service.duplicateCandidates(requester, {
      title: `Threshold scoping fixture ${marker}`,
    });
    const miss = await service.duplicateCandidates(requester, {
      title: `Nothing like that other thing at all ${marker.slice(0, 4)}`,
    });

    expect(hit.some((candidate) => candidate.title.includes('Threshold scoping'))).toBe(true);
    expect(miss.some((candidate) => candidate.title.includes('Threshold scoping'))).toBe(false);
  });
});

describe('M1.2 (Codex review): the seed is safe to re-run', () => {
  it('raises a counter behind its floor, and never lowers one already ahead', async () => {
    // Driving the logic directly against an isolated organization, for two
    // reasons. Inspecting the shared counter after a normal seed proves
    // nothing — ordinary creates have already pushed it up, so the original
    // `update: {}` would look correct. And asserting on the shared counter at
    // all is racy: the M1.1 lifecycle suite creates roughly 170 items
    // concurrently, which moved it between the read and the assertion.
    const isolatedOrganizationId = randomUUID();

    await prisma.organization.create({
      data: {
        id: isolatedOrganizationId,
        legalName: 'Synthetic Sequence Fixture Organization',
        displayName: 'Synthetic Sequence Fixture',
        timezone: 'UTC',
        dataRetentionPolicy: {},
        securityConfiguration: {},
      },
    });

    try {
      await prisma.workItemSequence.create({
        data: { organizationId: isolatedOrganizationId, nextValue: 1 },
      });

      const read = async (): Promise<number> => {
        const row = await prisma.workItemSequence.findUniqueOrThrow({
          where: { organizationId: isolatedOrganizationId },
        });

        return row.nextValue;
      };

      await raiseWorkItemSequence(prisma, isolatedOrganizationId, 4);

      expect(await read(), 'a counter behind its floor must be raised').toBe(4);

      await raiseWorkItemSequence(prisma, isolatedOrganizationId, 2);

      // Never backwards: re-seeding a busy database would otherwise hand out
      // identifiers that already exist.
      expect(await read(), 'a counter ahead of its floor must not move').toBe(4);
    } finally {
      await prisma.workItemSequence.deleteMany({
        where: { organizationId: isolatedOrganizationId },
      });
      await prisma.organization.deleteMany({ where: { id: isolatedOrganizationId } });
    }
  });

  it('creates a work item without colliding with the seeded display ids', async () => {
    const created = await service.create(requester, {
      title: `Sequence collision probe ${marker}`,
      description: 'Synthetic M1.2 fixture.',
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P3',
    });

    createdWorkItemIds.push(created.id);

    expect(created.displayId).toMatch(/^WORK-\d{6,}$/);
  });
});

describe('M1.2: no item can leave triage without owner + priority', () => {
  /**
   * The slice's second done-when, as an executable assertion that cites the
   * plan. The rule itself is M1.1's transition contract; what M1.2 owes is
   * proof that the queue's own path through it cannot get around it — the
   * triage surface calls exactly these service methods.
   */
  const manager: AuthenticatedPrincipal = {
    ...requester,
    personId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    sessionId: '0190f000-0000-7000-8000-0000000000f7',
    displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  };

  /**
   * Separation of duties: the owner is conferred by someone else, never by the
   * person taking the role. Triage in the interface works the same way — the
   * person triaging assigns an owner, and if they want it themselves, another
   * authority assigns it.
   */
  const assigner: AuthenticatedPrincipal = {
    ...manager,
    personId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    sessionId: '0190f000-0000-7000-8000-0000000000f9',
    displayName: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.email,
  };

  /** `file()` already creates in Submitted, which is where triage begins. */
  async function submitted(title: string) {
    const id = await file(title);
    const detail = await service.detail(manager, id);

    expect(detail.workItem.state).toBe('SUBMITTED');

    return { id, version: detail.workItem.version };
  }

  it('refuses the move when the owner is missing', async () => {
    const { id, version } = await submitted(`Triage without owner ${marker}`);

    const priced = await service.update(manager, id, { expectedVersion: version, priority: 'P3' });

    const rejection = await service
      .transition(manager, id, {
        to: 'TRIAGED',
        expectedVersion: priced.version,
        idempotencyKey: `it-${randomUUID()}`,
        rationale: 'Synthetic triage attempt.',
      })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('TRANSITION_GUARD_FAILED');
    expect((rejection as ForgeOpsError).details?.['guard']).toBe('OWNER_AND_PRIORITY_ASSIGNED');
  });

  it('refuses the move when the priority is missing', async () => {
    const { id, version } = await submitted(`Triage without priority ${marker}`);

    const owned = await service.update(assigner, id, {
      expectedVersion: version,
      accountableOwnerPersonId: manager.personId,
    });

    const rejection = await service
      .transition(manager, id, {
        to: 'TRIAGED',
        expectedVersion: owned.version,
        idempotencyKey: `it-${randomUUID()}`,
        rationale: 'Synthetic triage attempt.',
      })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('TRANSITION_GUARD_FAILED');
    expect((rejection as ForgeOpsError).details?.['guard']).toBe('OWNER_AND_PRIORITY_ASSIGNED');
  });

  it('allows the move once both are established, and drops the item from the queue', async () => {
    const { id, version } = await submitted(`Triage with both ${marker}`);

    const established = await service.update(assigner, id, {
      expectedVersion: version,
      accountableOwnerPersonId: manager.personId,
      priority: 'P2',
      acceptanceCriteria: 'The synthetic triage assertion completes.',
    });

    const triaged = await service.transition(manager, id, {
      to: 'TRIAGED',
      expectedVersion: established.version,
      idempotencyKey: `it-${randomUUID()}`,
      rationale: 'Synthetic triage.',
    });

    expect(triaged.state).toBe('TRIAGED');

    // The queue is "still missing something triage must establish", so a
    // triaged item must no longer appear in it.
    const queue = await service.query(manager, WorkItemQuerySchema.parse({ awaitingTriage: true }));

    expect(queue.items.some((entry) => entry.id === id)).toBe(false);
  });
});

describe('M1.2 remediation: triage fields survive past triage', () => {
  const manager: AuthenticatedPrincipal = {
    ...requester,
    personId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
    sessionId: '0190f000-0000-7000-8000-0000000000fa',
    displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  };

  const assigner: AuthenticatedPrincipal = {
    ...manager,
    personId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
    sessionId: '0190f000-0000-7000-8000-0000000000fb',
    displayName: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.email,
  };

  async function triaged(title: string) {
    const id = await file(title);
    const detail = await service.detail(manager, id);
    const established = await service.update(assigner, id, {
      expectedVersion: detail.workItem.version,
      accountableOwnerPersonId: manager.personId,
      priority: 'P3',
    });
    const moved = await service.transition(manager, id, {
      to: 'TRIAGED',
      expectedVersion: established.version,
      idempotencyKey: `it-${randomUUID()}`,
      rationale: 'Synthetic triage for the survival assertion.',
    });

    return { id, version: moved.version };
  }

  it('refuses to clear the owner of an item that has left triage', async () => {
    // The transition contract checks owner and priority on the edge and never
    // again. Clearing one afterwards left the item in no queue at all — the
    // triage queue holds only work before Triaged — and no surface could repair
    // it.
    const { id, version } = await triaged(`Survival owner ${marker}`);

    const rejection = await service
      .update(assigner, id, { expectedVersion: version, accountableOwnerPersonId: null })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('MISSING_REQUIRED_INPUT');
  });

  it('refuses to clear the priority of an item that has left triage', async () => {
    const { id, version } = await triaged(`Survival priority ${marker}`);

    const rejection = await service
      .update(assigner, id, { expectedVersion: version, priority: null })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('MISSING_REQUIRED_INPUT');
  });

  it('still allows reassignment, which is changing the slot rather than emptying it', async () => {
    const { id, version } = await triaged(`Survival reassign ${marker}`);

    const reassigned = await service.update(assigner, id, {
      expectedVersion: version,
      accountableOwnerPersonId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
      // This M1.2 assertion is about retaining a populated triage slot, not
      // critical-priority authority. P0/P1 changes are deliberately exercised
      // by the M1.3a Functional-Manager integration coverage instead.
      priority: 'P2',
    });

    expect(reassigned.accountableOwnerPersonId).toBe(
      SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
    );
    expect(reassigned.priority).toBe('P2');
  });

  it('leaves work before triage free to have neither, which is why it is queued', async () => {
    const id = await file(`Survival pre-triage ${marker}`);
    const detail = await service.detail(manager, id);

    const updated = await service.update(assigner, id, {
      expectedVersion: detail.workItem.version,
      accountableOwnerPersonId: null,
      priority: null,
    });

    expect(updated.accountableOwnerPersonId).toBeNull();
    expect(updated.priority).toBeNull();
  });
});
