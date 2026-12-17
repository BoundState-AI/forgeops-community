// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaNotificationDispatcher } from '../../src/notifications/prisma-notification.dispatcher';
import { PrismaNotificationStore } from '../../src/notifications/prisma-notification.store';
import type { Prisma } from '../../src/infrastructure/database/prisma.service';
import { NotificationService } from '../../src/notifications/notification.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import { WorkService } from '../../src/work/work.service';

const describeM15b = process.env['DATABASE_URL'] ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const MAX_NOTIFICATION_DISPATCH_DRAIN_ATTEMPTS = 40;

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const marker = `m15b-${randomUUID().replace(/-/g, '').slice(0, 12)}`;

const engineer: AuthenticatedPrincipal = {
  organizationId,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const programManager: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
  displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
};

const functionalManager: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
  displayName: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.email,
  roleKeys: ['FUNCTIONAL_MANAGER'],
};

const technician: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId,
  displayName: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email,
  roleKeys: ['TECHNICIAN_OPERATOR'],
};

let prisma: PrismaService;
let work: WorkService;
let notifications: NotificationService;
let dispatcher: PrismaNotificationDispatcher;
let fixtureWorkItemId: string | undefined;

beforeAll(() => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  work = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
  );
  notifications = new NotificationService(new PrismaNotificationStore(prisma), policy);
  dispatcher = new PrismaNotificationDispatcher(prisma);
}, 60_000);

afterAll(async () => {
  if (fixtureWorkItemId) {
    await prisma?.notification.deleteMany({
      where: { organizationId, resourceId: fixtureWorkItemId },
    });
  }
  await prisma?.$disconnect();
}, 60_000);

async function drainNotificationQueue(
  resourceId: string,
  minimumDeliveries: number,
): Promise<void> {
  for (let attempt = 0; attempt < MAX_NOTIFICATION_DISPATCH_DRAIN_ATTEMPTS; attempt += 1) {
    const delivered = await prisma.notification.count({
      where: { organizationId, resourceId },
    });

    if (delivered >= minimumDeliveries) {
      return;
    }

    await dispatcher.dispatchPending();
  }

  const delivered = await prisma.notification.count({
    where: { organizationId, resourceId },
  });
  throw new Error(
    `Notification fixture ${resourceId} was not drained after ${String(MAX_NOTIFICATION_DISPATCH_DRAIN_ATTEMPTS)} batches (delivered ${String(delivered)} of ${String(minimumDeliveries)}).`,
  );
}

describeM15b('M1.5b: in-app notifications are derived, bounded, and tenant-safe', () => {
  it('routes a transition and comment once, excludes the actor, and supports read state', async () => {
    const created = await work.create(engineer, {
      title: `Synthetic M1.5b ${marker}`,
      description: 'Synthetic M1.5b notification fixture.',
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P3',
      initialState: 'SUBMITTED',
    });
    fixtureWorkItemId = created.id;

    const triaged = await work.update(functionalManager, created.id, {
      expectedVersion: created.version,
      accountableOwnerPersonId: engineer.personId,
      approverPersonId: programManager.personId,
      priority: 'P3',
      acceptanceCriteria: 'The synthetic notification fixture is accepted.',
    });
    await work.transition(programManager, created.id, {
      to: 'TRIAGED',
      expectedVersion: triaged.version,
      idempotencyKey: `m15b-transition-${created.id}`,
      rationale: 'Synthetic M1.5b notification fixture triaged.',
    });
    await work.addComment(technician, created.id, { body: 'Synthetic notification comment.' });
    // The full integration suite shares one database. Drain bounded batches
    // until this fixture is delivered instead of assuming its two events are
    // among the first batch after earlier tests have queued other work.
    await drainNotificationQueue(created.id, 3);

    const first = await notifications.list(engineer, { limit: 25, offset: 0 });
    const relevant = first.items.filter((item) => item.resourceId === created.id);

    expect(relevant.map((item) => item.kind).sort()).toEqual(['WORK_COMMENT', 'WORK_TRANSITION']);
    expect(relevant.every((item) => item.organizationId === organizationId)).toBe(true);
    expect(relevant.every((item) => item.recipientPersonId === engineer.personId)).toBe(true);
    expect(relevant.every((item) => item.sourceActivityEventId)).toBe(true);

    const repeated = await notifications.list(engineer, { limit: 25, offset: 0 });
    expect(repeated.items.filter((item) => item.resourceId === created.id)).toHaveLength(2);
    expect(repeated.items.some((item) => item.recipientPersonId === programManager.personId)).toBe(
      false,
    );
    const digest = await notifications.digest(engineer);
    expect(digest.total).toBeGreaterThanOrEqual(2);
    expect(digest.groups.map((group) => group.kind)).toEqual(
      expect.arrayContaining(['WORK_COMMENT', 'WORK_TRANSITION']),
    );

    const managerInbox = await notifications.list(programManager, { limit: 25, offset: 0 });
    const managerRelevant = managerInbox.items.filter((item) => item.resourceId === created.id);
    expect(managerRelevant.map((item) => item.kind).sort()).toEqual(['WORK_COMMENT']);

    const unrelatedInbox = await notifications.list(technician, { limit: 25, offset: 0 });
    expect(unrelatedInbox.items.some((item) => item.resourceId === created.id)).toBe(false);

    const unread = relevant.find((item) => item.kind === 'WORK_COMMENT');
    if (!unread) {
      throw new Error('The comment notification fixture was not delivered.');
    }
    await notifications.markRead(engineer, unread.id);
    const unreadAfter = await notifications.list(engineer, {
      unreadOnly: true,
      limit: 25,
      offset: 0,
    });
    expect(unreadAfter.items.some((item) => item.id === unread.id)).toBe(false);
  });

  it('enqueues supported events durably, batches concurrent dispatch, and skips malformed or stale work', async () => {
    if (!fixtureWorkItemId) {
      throw new Error('The primary notification fixture must be created first.');
    }

    const concurrentComment = await prisma.activityEvent.create({
      data: {
        id: randomUUID(),
        organizationId,
        occurredAt: new Date(),
        actorPersonId: technician.personId,
        actorSessionId: randomUUID(),
        action: 'work.comment.create',
        objectType: 'WorkItemComment',
        objectId: randomUUID(),
        correlationId: `m15b-outbox-${randomUUID()}`,
        summary: 'Direct outbox concurrency fixture.',
        details: { workItemId: fixtureWorkItemId },
      },
    });
    const rolledBackEventId = randomUUID();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.activityEvent.create({
          data: {
            id: rolledBackEventId,
            organizationId,
            occurredAt: new Date(),
            actorPersonId: technician.personId,
            actorSessionId: randomUUID(),
            action: 'work.comment.create',
            objectType: 'WorkItemComment',
            objectId: randomUUID(),
            correlationId: `m15b-rollback-${randomUUID()}`,
            summary: 'Rolled-back outbox fixture.',
            details: { workItemId: fixtureWorkItemId },
          },
        });
        throw new Error('rollback notification outbox fixture');
      }),
    ).rejects.toThrow('rollback notification outbox fixture');
    expect(
      await prisma.notificationDispatchJob.findUnique({
        where: {
          organizationId_sourceActivityEventId: {
            organizationId,
            sourceActivityEventId: rolledBackEventId,
          },
        },
      }),
    ).toBeNull();

    const malformed = await prisma.activityEvent.create({
      data: {
        id: randomUUID(),
        organizationId,
        occurredAt: new Date(),
        actorPersonId: technician.personId,
        actorSessionId: randomUUID(),
        action: 'work.item.transition',
        objectType: 'WorkItem',
        objectId: fixtureWorkItemId,
        correlationId: `m15b-malformed-${randomUUID()}`,
        summary: 'Malformed transition fixture.',
        details: { toState: 42 } as Prisma.InputJsonValue,
      },
    });
    const stale = await prisma.activityEvent.create({
      data: {
        id: randomUUID(),
        organizationId,
        occurredAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
        actorPersonId: technician.personId,
        actorSessionId: randomUUID(),
        action: 'work.comment.create',
        objectType: 'WorkItemComment',
        objectId: randomUUID(),
        correlationId: `m15b-stale-${randomUUID()}`,
        summary: 'Stale event fixture.',
        details: { workItemId: fixtureWorkItemId },
      },
    });
    const unsupported = await prisma.activityEvent.create({
      data: {
        id: randomUUID(),
        organizationId,
        occurredAt: new Date(),
        actorPersonId: technician.personId,
        actorSessionId: randomUUID(),
        action: 'work.unknown.action',
        objectType: 'WorkItem',
        objectId: fixtureWorkItemId,
        correlationId: `m15b-unsupported-${randomUUID()}`,
        summary: 'Unsupported event fixture.',
        details: {},
      },
    });

    await expect(
      prisma.notificationDispatchJob.findUnique({
        where: {
          organizationId_sourceActivityEventId: {
            organizationId,
            sourceActivityEventId: concurrentComment.id,
          },
        },
      }),
    ).resolves.toMatchObject({ state: 'PENDING' });
    const readBeforeDispatch = await notifications.list(engineer, { limit: 25, offset: 0 });
    expect(
      readBeforeDispatch.items.some((item) => item.sourceActivityEventId === concurrentComment.id),
    ).toBe(false);

    const [first, second, third] = await Promise.all([
      dispatcher.dispatchPending(),
      dispatcher.dispatchPending(),
      dispatcher.dispatchPending(),
    ]);
    expect(first.claimedJobs + second.claimedJobs + third.claimedJobs).toBeGreaterThan(0);

    const deliveries = await prisma.notification.findMany({
      where: { sourceActivityEventId: concurrentComment.id },
      select: { id: true, recipientPersonId: true },
    });
    expect(deliveries.length).toBe(new Set(deliveries.map((row) => row.recipientPersonId)).size);
    expect(deliveries.map((row) => row.recipientPersonId).sort()).toEqual(
      [engineer.personId, programManager.personId].sort(),
    );

    const [malformedJob, staleJob, unsupportedJob] = await Promise.all([
      prisma.notificationDispatchJob.findUnique({
        where: {
          organizationId_sourceActivityEventId: {
            organizationId,
            sourceActivityEventId: malformed.id,
          },
        },
      }),
      prisma.notificationDispatchJob.findUnique({
        where: {
          organizationId_sourceActivityEventId: { organizationId, sourceActivityEventId: stale.id },
        },
      }),
      prisma.notificationDispatchJob.findUnique({
        where: {
          organizationId_sourceActivityEventId: {
            organizationId,
            sourceActivityEventId: unsupported.id,
          },
        },
      }),
    ]);
    expect(malformedJob?.state).toBe('SUCCEEDED');
    expect(staleJob).toBeNull();
    expect(unsupportedJob).toBeNull();

    const deadLetterEvent = await prisma.activityEvent.create({
      data: {
        id: randomUUID(),
        organizationId,
        occurredAt: new Date(),
        actorPersonId: technician.personId,
        actorSessionId: randomUUID(),
        action: 'work.item.transition',
        objectType: 'WorkItem',
        objectId: fixtureWorkItemId,
        correlationId: `m15b-dead-letter-${randomUUID()}`,
        summary: 'Dead-letter lease fixture.',
        details: { toState: 42 } as Prisma.InputJsonValue,
      },
    });
    const deadLetterJob = await prisma.notificationDispatchJob.findUniqueOrThrow({
      where: {
        organizationId_sourceActivityEventId: {
          organizationId,
          sourceActivityEventId: deadLetterEvent.id,
        },
      },
    });
    await prisma.notificationDispatchJob.update({
      where: { id: deadLetterJob.id },
      data: {
        state: 'PROCESSING',
        attempts: 8,
        lockedAt: new Date(Date.now() - 121 * 1000),
      },
    });
    await dispatcher.dispatchPending();
    await expect(
      prisma.notificationDispatchJob.findUniqueOrThrow({ where: { id: deadLetterJob.id } }),
    ).resolves.toMatchObject({ state: 'DEAD_LETTER' });

    const existing = deliveries[0];
    if (!existing) {
      throw new Error('The concurrency fixture did not produce a delivery.');
    }
    const forgedOrganization = randomUUID();
    const forgedPrincipal = { ...engineer, organizationId: forgedOrganization };
    await expect(
      notifications.list(forgedPrincipal, { limit: 25, offset: 0 }),
    ).resolves.toMatchObject({
      total: 0,
      unreadCount: 0,
      items: [],
    });
    await expect(notifications.markRead(forgedPrincipal, existing.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
