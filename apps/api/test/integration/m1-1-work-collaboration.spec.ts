// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  WORK_TRANSITION_CONTRACT_VERSION,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { ForgeOpsError } from '../../src/common/http/forgeops-error';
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
const ownerPersonId = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId;
const contributorPersonId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const reviewerPersonId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;

const actor: AuthenticatedPrincipal = {
  organizationId,
  personId: ownerPersonId,
  sessionId: '0190f000-0000-7000-8000-0000000000f2',
  displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  roleKeys: ['PROGRAM_PROJECT_MANAGER', 'FUNCTIONAL_MANAGER', 'QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

/**
 * A second assignment authority. Separation of duties means these roles are
 * conferred by someone else, so any fixture that assigns a party needs an actor
 * distinct from the person being assigned.
 */
const assigner: AuthenticatedPrincipal = {
  ...actor,
  personId: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId,
  sessionId: '0190f000-0000-7000-8000-0000000000f8',
  displayName: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.email,
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
};

let prisma: PrismaService;
let service: WorkService;
const createdWorkItemIds: string[] = [];

async function createItem(title = 'Synthetic collaboration fixture') {
  const created = await service.create(actor, {
    title,
    description: 'Synthetic work item for the collaboration surface.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
  });

  createdWorkItemIds.push(created.id);

  return created;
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
});

afterAll(async () => {
  if (createdWorkItemIds.length > 0) {
    await deleteWorkItemsForTest(prisma, {
      id: { in: createdWorkItemIds },
      organizationId,
    });
  }

  await prisma.$disconnect();
}, 60_000);

describe('M1.1: work items carry a derived display identifier', () => {
  it('numbers items from a per-organization sequence, never from the primary key', async () => {
    const first = await createItem();
    const second = await createItem();

    expect(first.displayId).toMatch(/^WORK-\d{6}$/);
    expect(second.displayId).toMatch(/^WORK-\d{6}$/);
    expect(first.displayId).not.toBe(second.displayId);

    // Strictly increasing rather than strictly consecutive: other suites may
    // draw from the same organization sequence concurrently.
    const firstNumber = Number(first.displayId.slice('WORK-'.length));
    const secondNumber = Number(second.displayId.slice('WORK-'.length));
    expect(secondNumber).toBeGreaterThan(firstNumber);
    expect(first.id).not.toBe(first.displayId);
  });

  it('audits the creation of every work item', async () => {
    const created = await createItem();

    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: created.id,
        action: 'work.item.create',
      },
    });

    expect(event).not.toBeNull();
    expect(event?.summary).toContain(created.displayId);
  });
});

describe('M1.1: generic field edits are versioned and audited', () => {
  it('applies whitelisted fields, replaces party lists and bumps the version', async () => {
    const created = await createItem();

    // Driven by a second authority: `actor` is the item's requester and would
    // be naming themselves accountable owner, which separation of duties
    // refuses regardless of the roles they hold.
    const updated = await service.update(assigner, created.id, {
      expectedVersion: created.version,
      title: 'Synthetic renamed fixture',
      priority: 'P2',
      accountableOwnerPersonId: ownerPersonId,
      executorPersonId: contributorPersonId,
      targetDate: '2027-03-01T00:00:00.000Z',
      nextAction: 'Continue the synthetic work.',
      acceptanceCriteria: 'The synthetic work is accepted.',
      estimatedEffortHours: 12.5,
      remainingEffortHours: 4,
      tags: ['synthetic', 'fixture'],
      requiredSkills: ['synthetic-skill'],
      contributorPersonIds: [contributorPersonId],
      reviewerPersonIds: [reviewerPersonId],
    });

    expect(updated.version).toBe(created.version + 1);
    expect(updated.title).toBe('Synthetic renamed fixture');
    expect(updated.priority).toBe('P2');
    expect(updated.estimatedEffortHours).toBe(12.5);
    expect(updated.remainingEffortHours).toBe(4);
    expect(updated.tags).toEqual(['synthetic', 'fixture']);
    expect(updated.requiredSkills).toEqual(['synthetic-skill']);
    expect(updated.contributorPersonIds).toEqual([contributorPersonId]);
    expect(updated.reviewerPersonIds).toEqual([reviewerPersonId]);
    expect(updated.targetDate).toBe('2027-03-01T00:00:00.000Z');

    const replaced = await service.update(assigner, created.id, {
      expectedVersion: updated.version,
      contributorPersonIds: [],
    });
    expect(replaced.contributorPersonIds).toEqual([]);
    expect(replaced.reviewerPersonIds).toEqual([reviewerPersonId]);

    const event = await prisma.activityEvent.findFirst({
      where: { organizationId, objectId: created.id, action: 'work.item.update' },
    });
    expect(event).not.toBeNull();
  });

  it('rejects an edit that carries a stale version', async () => {
    const created = await createItem();
    await service.update(actor, created.id, {
      expectedVersion: created.version,
      title: 'Synthetic first edit',
    });

    const rejection = await service
      .update(actor, created.id, { expectedVersion: created.version, title: 'Synthetic second' })
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('VERSION_CONFLICT');
  });
});

describe('M1.1: comments and attachments', () => {
  it('records comments, both attachment kinds, and returns them with the work item', async () => {
    const created = await createItem();

    const comment = await service.addComment(actor, created.id, {
      body: 'Synthetic comment on the fixture.',
    });
    const link = await service.addAttachment(actor, created.id, {
      kind: 'LINK',
      label: 'Synthetic reference',
      uri: 'https://synthetic.invalid/reference',
    });
    const object = await service.addAttachment(actor, created.id, {
      kind: 'OBJECT',
      label: 'Synthetic object',
      storageKey: 'synthetic/fixture.txt',
      contentHash: 'a'.repeat(64),
      contentType: 'text/plain',
      byteSize: 2048,
    });

    expect(comment.editedAt).toBeNull();
    expect(link.uri).toBe('https://synthetic.invalid/reference');
    expect(link.storageKey).toBeNull();
    expect(object.byteSize).toBe(2048);
    expect(object.contentHash).toBe('a'.repeat(64));

    await service.transition(actor, created.id, {
      to: 'SUBMITTED',
      expectedVersion: created.version,
      idempotencyKey: `it-${randomUUID()}`,
    });

    const detail = await service.detail(actor, created.id);

    expect(detail.workItem.state).toBe('SUBMITTED');
    expect(detail.comments).toHaveLength(1);
    expect(detail.comments[0]?.body).toBe('Synthetic comment on the fixture.');
    expect(detail.attachments).toHaveLength(2);
    expect(detail.transitions).toHaveLength(1);
    expect(detail.transitions[0]).toMatchObject({
      fromState: 'DRAFT',
      toState: 'SUBMITTED',
      contractVersion: WORK_TRANSITION_CONTRACT_VERSION,
      actorPersonId: ownerPersonId,
    });

    const [commentEvent, attachmentEvent] = await Promise.all([
      prisma.activityEvent.findFirst({
        where: { organizationId, action: 'work.comment.create', objectId: comment.id },
      }),
      prisma.activityEvent.findFirst({
        where: { organizationId, action: 'work.attachment.create', objectId: link.id },
      }),
    ]);
    expect(commentEvent).not.toBeNull();
    expect(attachmentEvent).not.toBeNull();
  });

  it('refuses to attach to a work item outside the caller organization', async () => {
    const rejection = await service
      .addComment(
        { ...actor, organizationId: '0190f000-0000-7000-8000-0000000000ff' },
        createdWorkItemIds[0] as string,
        { body: 'Synthetic cross-tenant comment.' },
      )
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('NOT_FOUND');
  });
});

describe('M1.1: reads are organization-scoped', () => {
  it('lists work items for the organization and filters by project', async () => {
    const created = await createItem('Synthetic listing fixture');

    const all = await service.list(actor);
    const byProject = await service.list(actor, SYNTHETIC_PROJECT_ID);
    const byOtherProject = await service.list(actor, '0190f000-0000-7000-8000-0000000000fe');

    expect(all.some((item) => item.id === created.id)).toBe(true);
    expect(byProject.some((item) => item.id === created.id)).toBe(true);
    expect(byOtherProject).toEqual([]);
  });

  it('returns nothing for a foreign organization', async () => {
    const foreign: AuthenticatedPrincipal = {
      ...actor,
      organizationId: '0190f000-0000-7000-8000-0000000000ff',
    };

    await expect(service.list(foreign)).resolves.toEqual([]);
    await expect(service.detail(foreign, createdWorkItemIds[0] as string)).rejects.toBeInstanceOf(
      ForgeOpsError,
    );
  });
});

describe('M1.2 remediation: an assignment authority may not name itself into an authorizing slot', () => {
  /**
   * A manager who is an assignment authority but is *not* a quality engineer.
   * The suite's `actor` carries QUALITY_ENGINEER, so a reviewer self-assignment
   * grants them nothing and is correctly permitted — which makes them the wrong
   * principal for this case, not the rule wrong.
   */
  const manager: AuthenticatedPrincipal = {
    ...actor,
    personId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
    sessionId: '0190f000-0000-7000-8000-0000000000f4',
    displayName: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.displayName,
    email: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.email,
    roleKeys: ['FUNCTIONAL_MANAGER'],
  };

  it('refuses a self-assignment that would grant verification authority', async () => {
    const created = await createItem('Synthetic self-assignment fixture');

    // The manager is an assignment authority, so the old check passed them.
    // What they lack is QUALITY_ENGINEER — so writing themselves into the
    // reviewer slot would hand them the authority to verify this item.
    const rejection = await service
      .update(manager, created.id, {
        expectedVersion: created.version,
        reviewerPersonIds: [manager.personId],
      })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('ASSIGNMENT_NOT_AUTHORIZED');
    expect((rejection as ForgeOpsError).details?.['reason']).toBe('party-self-assignment');
    expect((rejection as ForgeOpsError).details?.['slots']).toEqual(['reviewerPersonIds']);
    expect((rejection as ForgeOpsError).message).toMatch(/another authority must assign it/i);
  });

  it('still lets the same authority assign the reviewer role to somebody else', async () => {
    const created = await createItem('Synthetic delegated-assignment fixture');

    const updated = await service.update(actor, created.id, {
      expectedVersion: created.version,
      reviewerPersonIds: [reviewerPersonId],
    });

    expect(updated.reviewerPersonIds).toEqual([reviewerPersonId]);
  });

  it('refuses a self-assignment even where the directory role already grants that authority', async () => {
    // This was once permitted, on the argument that a programme/project manager
    // taking ownership "gains nothing" because the role already carries
    // closure. Transition authorization accepts an object role OR a directory
    // role independently, and only the directory role is revocable — so the
    // self-assignment converts revocable authority into durable authority that
    // the person granted to themselves.
    const created = await createItem('Synthetic ownership fixture');

    const rejection = await service
      .update(actor, created.id, {
        expectedVersion: created.version,
        accountableOwnerPersonId: ownerPersonId,
      })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).details?.['reason']).toBe('party-self-assignment');
  });

  it('lets a second authority confer ownership, which is what separation of duties means', async () => {
    // Someone must always confer these roles on someone else. That is the cost
    // of the rule, and it is also the rule's entire content.
    const created = await createItem('Synthetic conferred-ownership fixture');

    const updated = await service.update(assigner, created.id, {
      expectedVersion: created.version,
      accountableOwnerPersonId: ownerPersonId,
    });

    expect(updated.accountableOwnerPersonId).toBe(ownerPersonId);
  });

  it('refuses the same ownership self-assignment by a manager, who would gain closure', async () => {
    // FUNCTIONAL_MANAGER already holds the owner-or-manager edges, so this
    // looks like the bookkeeping above — but the owner slot also carries CLOSE,
    // which the role does not have. The distinction is the whole rule.
    const created = await createItem('Synthetic manager-ownership fixture');

    const rejection = await service
      .update(manager, created.id, {
        expectedVersion: created.version,
        accountableOwnerPersonId: manager.personId,
      })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).details?.['reason']).toBe('party-self-assignment');
    expect((rejection as ForgeOpsError).details?.['slots']).toEqual(['accountableOwnerPersonId']);
  });

  it('records the party roster change in the audit event, with its pre-image', async () => {
    const created = await createItem('Synthetic party-audit fixture');

    const updated = await service.update(actor, created.id, {
      expectedVersion: created.version,
      reviewerPersonIds: [reviewerPersonId],
    });

    // A party-only edit writes no scalar column, so deriving the audited field
    // list from the column changes alone reported an empty change set for the
    // one edit that hands out verification authority.
    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: created.id,
        action: 'work.item.update',
      },
      orderBy: { occurredAt: 'desc' },
    });

    const details = event?.details as Record<string, unknown> | null;

    expect(details?.['fields']).toEqual(['reviewerPersonIds']);

    const parties = details?.['parties'] as Record<string, { from: string[]; to: string[] }>;
    expect(parties?.['reviewerPersonIds']).toEqual({ from: [], to: [reviewerPersonId] });

    // And the second edit records what it displaced, not just what it set.
    await service.update(actor, created.id, {
      expectedVersion: updated.version,
      reviewerPersonIds: [contributorPersonId],
    });

    const second = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: created.id,
        action: 'work.item.update',
      },
      orderBy: { occurredAt: 'desc' },
    });

    const secondParties = (second?.details as Record<string, unknown>)['parties'] as Record<
      string,
      { from: string[]; to: string[] }
    >;
    expect(secondParties['reviewerPersonIds']).toEqual({
      from: [reviewerPersonId],
      to: [contributorPersonId],
    });
  });
});

describe('audit remediation: a scalar authorizing slot records who gained it', () => {
  it('captures the before and after of an approver change, not only its name', async () => {
    // Naming the field is not recording the change. An auditor could see
    // `approverPersonId` move without seeing who it moved from or to — on the
    // field that confers approval authority.
    const created = await createItem('Synthetic authorizing-slot audit fixture');

    const first = await service.update(assigner, created.id, {
      expectedVersion: created.version,
      approverPersonId: reviewerPersonId,
    });

    const second = await service.update(assigner, created.id, {
      expectedVersion: first.version,
      approverPersonId: contributorPersonId,
    });

    expect(second.approverPersonId).toBe(contributorPersonId);

    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: created.id,
        action: 'work.item.update',
      },
      orderBy: { occurredAt: 'desc' },
    });

    const details = event?.details as Record<string, unknown> | null;
    const slots = details?.['authorizingSlots'] as
      Record<string, { from: string | null; to: string | null }> | undefined;

    expect(slots, 'an authorizing-slot change must record its before and after').toBeDefined();
    expect(slots?.['approverPersonId']).toEqual({
      from: reviewerPersonId,
      to: contributorPersonId,
    });
  });

  it('records the first assignment as coming from nobody', async () => {
    const created = await createItem('Synthetic first-approver audit fixture');

    await service.update(assigner, created.id, {
      expectedVersion: created.version,
      accountableOwnerPersonId: ownerPersonId,
    });

    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: created.id,
        action: 'work.item.update',
      },
      orderBy: { occurredAt: 'desc' },
    });

    const slots = (event?.details as Record<string, unknown>)['authorizingSlots'] as Record<
      string,
      { from: string | null; to: string | null }
    >;

    expect(slots['accountableOwnerPersonId']).toEqual({ from: null, to: ownerPersonId });
  });
});
