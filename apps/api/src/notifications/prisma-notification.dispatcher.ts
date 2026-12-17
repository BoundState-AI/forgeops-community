// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  NOTIFICATION_DISPATCH_BATCH_LIMIT,
  NOTIFICATION_DISPATCH_LEASE_SECONDS,
  NOTIFICATION_DISPATCH_MAX_ATTEMPTS,
  NOTIFICATION_DISPATCH_RETRY_BASE_SECONDS,
  NotificationCommentDetailsSchema,
  NotificationConflictDetailsSchema,
  NotificationTransitionDetailsSchema,
  type NotificationKind,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';

const SOURCE_EVENT_SELECT = {
  id: true,
  organizationId: true,
  occurredAt: true,
  actorPersonId: true,
  action: true,
  objectType: true,
  objectId: true,
  summary: true,
  details: true,
} satisfies Prisma.ActivityEventSelect;

type SourceEvent = Prisma.ActivityEventGetPayload<{ select: typeof SOURCE_EVENT_SELECT }>;

type ClaimedJob = {
  id: string;
  organizationId: string;
  sourceActivityEventId: string;
  attempts: number;
};

type ProjectionSeed = {
  event: SourceEvent;
  kind: NotificationKind;
  title: string;
  body: string;
  resourceType: string;
  resourceId: string;
  audienceType: 'WORK_ITEM' | 'CONFLICT';
  audienceId: string;
  expectedConflictRecipients?: readonly string[];
};

type WorkItemAudienceRow = {
  organizationId: string;
  id: string;
  requesterPersonId: string | null;
  approverPersonId: string | null;
  accountableOwnerPersonId: string | null;
  executorPersonId: string | null;
  blockerOwnerPersonId: string | null;
};

type ConflictAudienceRow = {
  organizationId: string;
  id: string;
  executionHolderPersonId: string;
  managerPersonId: string;
};

export type DispatchBatchResult = {
  claimedJobs: number;
  deliveredNotifications: number;
  skippedEvents: number;
};

export const NOTIFICATION_DISPATCHER = Symbol('NOTIFICATION_DISPATCHER');

export interface NotificationDispatcher {
  dispatchPending(): Promise<DispatchBatchResult>;
}

/**
 * Processes the durable notification outbox. Claiming uses SKIP LOCKED so
 * several API replicas or dedicated workers can safely share the queue. The
 * notification inserts and job completion update are one transaction; a
 * crash before commit leaves the leased job retryable.
 */
@Injectable()
export class PrismaNotificationDispatcher implements NotificationDispatcher {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async dispatchPending(): Promise<DispatchBatchResult> {
    const jobs = await this.claimJobs();

    if (jobs.length === 0) {
      return { claimedJobs: 0, deliveredNotifications: 0, skippedEvents: 0 };
    }

    try {
      return await this.processJobs(jobs);
    } catch (error) {
      await this.releaseJobs(jobs, error);
      throw error;
    }
  }

  private async claimJobs(): Promise<ClaimedJob[]> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw(Prisma.sql`
        UPDATE "notification_dispatch_jobs"
           SET "state" = 'DEAD_LETTER',
               "locked_at" = NULL,
               "updated_at" = CURRENT_TIMESTAMP,
               "last_error" = COALESCE("last_error", 'Dispatch lease expired after the maximum attempts.')
         WHERE "state" = 'PROCESSING'
           AND "attempts" >= ${NOTIFICATION_DISPATCH_MAX_ATTEMPTS}
           AND "locked_at" IS NOT NULL
           AND "locked_at" < CURRENT_TIMESTAMP - (${NOTIFICATION_DISPATCH_LEASE_SECONDS} * INTERVAL '1 second')
      `);

      const rows = await transaction.$queryRaw<
        Array<{
          id: string;
          organizationId: string;
          sourceActivityEventId: string;
          attempts: number;
        }>
      >(Prisma.sql`
        WITH candidates AS (
          SELECT "notification_dispatch_job_id"
            FROM "notification_dispatch_jobs"
           WHERE (
             (
               "state" IN ('PENDING', 'FAILED')
               AND "available_at" <= CURRENT_TIMESTAMP
               AND "attempts" < ${NOTIFICATION_DISPATCH_MAX_ATTEMPTS}
             )
             OR (
               "state" = 'PROCESSING'
               AND "locked_at" IS NOT NULL
               AND "locked_at" < CURRENT_TIMESTAMP - (${NOTIFICATION_DISPATCH_LEASE_SECONDS} * INTERVAL '1 second')
               AND "attempts" < ${NOTIFICATION_DISPATCH_MAX_ATTEMPTS}
             )
           )
           ORDER BY "available_at", "notification_dispatch_job_id"
           FOR UPDATE SKIP LOCKED
           LIMIT ${NOTIFICATION_DISPATCH_BATCH_LIMIT}
        )
        UPDATE "notification_dispatch_jobs" AS job
           SET "state" = 'PROCESSING',
               "attempts" = job."attempts" + 1,
               "locked_at" = CURRENT_TIMESTAMP,
               "last_error" = NULL,
               "updated_at" = CURRENT_TIMESTAMP
          FROM candidates
         WHERE job."notification_dispatch_job_id" = candidates."notification_dispatch_job_id"
        RETURNING
          job."notification_dispatch_job_id" AS "id",
          job."organization_id" AS "organizationId",
          job."source_activity_event_id" AS "sourceActivityEventId",
          job."attempts" AS "attempts"
      `);

      return rows;
    });
  }

  private async processJobs(jobs: readonly ClaimedJob[]): Promise<DispatchBatchResult> {
    return this.prisma.$transaction(async (transaction) => {
      const eventIds = jobs.map((job) => job.sourceActivityEventId);
      const events = await transaction.activityEvent.findMany({
        where: { id: { in: eventIds } },
        select: SOURCE_EVENT_SELECT,
      });
      const eventsByKey = new Map(
        events.map((event) => [sourceKey(event.organizationId, event.id), event]),
      );

      for (const job of jobs) {
        if (!eventsByKey.has(sourceKey(job.organizationId, job.sourceActivityEventId))) {
          throw new Error(`Notification outbox event ${job.sourceActivityEventId} is unavailable.`);
        }
      }

      const seeds: ProjectionSeed[] = [];
      let skippedEvents = 0;

      for (const job of jobs) {
        const event = eventsByKey.get(sourceKey(job.organizationId, job.sourceActivityEventId));

        if (!event) {
          throw new Error(`Notification outbox event ${job.sourceActivityEventId} is unavailable.`);
        }

        const seed = projectEvent(event);

        if (seed) {
          seeds.push(seed);
        } else {
          skippedEvents += 1;
        }
      }

      const audiences = await loadAudiences(transaction, seeds);
      const candidateRecipients = new Set<string>();
      const rows: Prisma.NotificationCreateManyInput[] = [];

      for (const seed of seeds) {
        const audience = audiences.get(audienceKey(seed.event.organizationId, seed.audienceId));

        if (!audience) {
          skippedEvents += 1;
          continue;
        }

        if (
          seed.expectedConflictRecipients &&
          !sameRecipients(seed.expectedConflictRecipients, audience)
        ) {
          skippedEvents += 1;
          continue;
        }

        const recipientIds = withoutActor(audience, seed.event.actorPersonId);

        for (const recipientPersonId of recipientIds) {
          candidateRecipients.add(`${seed.event.organizationId}:${recipientPersonId}`);
          rows.push({
            id: uuidv7(),
            organizationId: seed.event.organizationId,
            recipientPersonId,
            sourceActivityEventId: seed.event.id,
            channel: 'IN_APP',
            kind: seed.kind,
            title: seed.title,
            body: seed.body,
            resourceType: seed.resourceType,
            resourceId: seed.resourceId,
            occurredAt: seed.event.occurredAt,
          });
        }
      }

      const activeRecipients = await loadActiveRecipients(transaction, candidateRecipients);
      const activeKeys = new Set(
        activeRecipients.map((recipient) => `${recipient.organizationId}:${recipient.id}`),
      );
      const activeRows = rows.filter((row) =>
        activeKeys.has(`${row.organizationId}:${row.recipientPersonId}`),
      );

      if (activeRows.length > 0) {
        await transaction.notification.createMany({ data: activeRows, skipDuplicates: true });
      }

      const completedAt = new Date();
      await transaction.notificationDispatchJob.updateMany({
        where: leaseWhere(jobs),
        data: {
          state: 'SUCCEEDED',
          lockedAt: null,
          completedAt,
          lastError: null,
        },
      });

      return {
        claimedJobs: jobs.length,
        deliveredNotifications: activeRows.length,
        skippedEvents,
      };
    });
  }

  private async releaseJobs(jobs: readonly ClaimedJob[], error: unknown): Promise<void> {
    const message = normalizeError(error);
    const deadLetterJobs = jobs.filter((job) => job.attempts >= NOTIFICATION_DISPATCH_MAX_ATTEMPTS);
    const retryJobs = jobs.filter((job) => job.attempts < NOTIFICATION_DISPATCH_MAX_ATTEMPTS);
    const retryAttempts = Math.max(...jobs.map((job) => job.attempts), 1);
    const retryAt = new Date(
      Date.now() +
        NOTIFICATION_DISPATCH_RETRY_BASE_SECONDS *
          1000 *
          2 ** Math.min(retryAttempts - 1, NOTIFICATION_DISPATCH_MAX_ATTEMPTS - 1),
    );

    await this.prisma.$transaction(async (transaction) => {
      if (deadLetterJobs.length > 0) {
        await transaction.notificationDispatchJob.updateMany({
          where: leaseWhere(deadLetterJobs),
          data: {
            state: 'DEAD_LETTER',
            lockedAt: null,
            lastError: message,
          },
        });
      }

      if (retryJobs.length > 0) {
        await transaction.notificationDispatchJob.updateMany({
          where: leaseWhere(retryJobs),
          data: {
            state: 'FAILED',
            availableAt: retryAt,
            lockedAt: null,
            lastError: message,
          },
        });
      }
    });
  }
}

async function loadAudiences(
  transaction: Prisma.TransactionClient,
  seeds: readonly ProjectionSeed[],
): Promise<Map<string, readonly string[]>> {
  const workKeys = uniqueAudienceKeys(seeds, 'WORK_ITEM');
  const conflictKeys = uniqueAudienceKeys(seeds, 'CONFLICT');
  const audiences = new Map<string, readonly string[]>();

  if (workKeys.length > 0) {
    const workItems = await transaction.workItem.findMany({
      where: { OR: workKeys.map(({ organizationId, id }) => ({ organizationId, id })) },
      select: {
        organizationId: true,
        id: true,
        requesterPersonId: true,
        approverPersonId: true,
        accountableOwnerPersonId: true,
        executorPersonId: true,
        blockerOwnerPersonId: true,
      },
    });
    const parties = await transaction.workItemParty.findMany({
      where: { OR: workKeys.map(({ organizationId, id }) => ({ organizationId, workItemId: id })) },
      select: { organizationId: true, workItemId: true, personId: true },
    });
    const partiesByKey = new Map<string, string[]>();

    for (const party of parties) {
      const key = audienceKey(party.organizationId, party.workItemId);
      const current = partiesByKey.get(key) ?? [];
      current.push(party.personId);
      partiesByKey.set(key, current);
    }

    for (const workItem of workItems as WorkItemAudienceRow[]) {
      const key = audienceKey(workItem.organizationId, workItem.id);
      audiences.set(
        key,
        [
          workItem.requesterPersonId,
          workItem.approverPersonId,
          workItem.accountableOwnerPersonId,
          workItem.executorPersonId,
          workItem.blockerOwnerPersonId,
          ...(partiesByKey.get(key) ?? []),
        ].filter((personId): personId is string => personId !== null),
      );
    }
  }

  if (conflictKeys.length > 0) {
    const conflicts = await transaction.workPriorityConflict.findMany({
      where: { OR: conflictKeys.map(({ organizationId, id }) => ({ organizationId, id })) },
      select: {
        organizationId: true,
        id: true,
        executionHolderPersonId: true,
        managerPersonId: true,
      },
    });

    for (const conflict of conflicts as ConflictAudienceRow[]) {
      audiences.set(audienceKey(conflict.organizationId, conflict.id), [
        conflict.executionHolderPersonId,
        conflict.managerPersonId,
      ]);
    }
  }

  return audiences;
}

async function loadActiveRecipients(
  transaction: Prisma.TransactionClient,
  recipientKeys: ReadonlySet<string>,
): Promise<Array<{ organizationId: string; id: string }>> {
  if (recipientKeys.size === 0) {
    return [];
  }

  const pairs = [...recipientKeys].map((key) => {
    const separator = key.indexOf(':');
    return { organizationId: key.slice(0, separator), id: key.slice(separator + 1) };
  });

  return transaction.person.findMany({
    where: {
      status: 'ACTIVE',
      OR: pairs,
    },
    select: { organizationId: true, id: true },
  });
}

function projectEvent(event: SourceEvent): ProjectionSeed | null {
  if (event.action === 'work.item.transition') {
    const details = NotificationTransitionDetailsSchema.safeParse(event.details);

    if (event.objectType !== 'WorkItem' || !details.success) {
      return null;
    }

    return {
      event,
      kind: 'WORK_TRANSITION',
      title: `Work item moved to ${details.data.toState.replaceAll('_', ' ').toLowerCase()}`,
      body: event.summary,
      resourceType: 'WorkItem',
      resourceId: event.objectId,
      audienceType: 'WORK_ITEM',
      audienceId: event.objectId,
    };
  }

  if (event.action === 'work.comment.create') {
    const details = NotificationCommentDetailsSchema.safeParse(event.details);

    if (event.objectType !== 'WorkItemComment' || !details.success) {
      return null;
    }

    return {
      event,
      kind: 'WORK_COMMENT',
      title: 'New comment on a work item',
      body: event.summary,
      resourceType: 'WorkItem',
      resourceId: details.data.workItemId,
      audienceType: 'WORK_ITEM',
      audienceId: details.data.workItemId,
    };
  }

  if (
    event.objectType !== 'WorkPriorityConflict' ||
    ![
      'work.priority_conflict.detect',
      'work.priority_conflict.resolve',
      'work.priority_conflict.auto_clear',
    ].includes(event.action)
  ) {
    return null;
  }

  const expectedConflictRecipients =
    event.action === 'work.priority_conflict.detect'
      ? NotificationConflictDetailsSchema.safeParse(event.details)
      : null;

  if (event.action === 'work.priority_conflict.detect' && !expectedConflictRecipients?.success) {
    return null;
  }

  return {
    event,
    kind:
      event.action === 'work.priority_conflict.detect'
        ? 'PRIORITY_CONFLICT'
        : 'PRIORITY_CONFLICT_RESOLVED',
    title:
      event.action === 'work.priority_conflict.detect'
        ? 'Competing priorities need attention'
        : 'Priority conflict was resolved',
    body: event.summary,
    resourceType: 'WorkPriorityConflict',
    resourceId: event.objectId,
    audienceType: 'CONFLICT',
    audienceId: event.objectId,
    ...(expectedConflictRecipients?.success
      ? {
          expectedConflictRecipients: [
            expectedConflictRecipients.data.executionHolderPersonId,
            expectedConflictRecipients.data.managerPersonId,
          ],
        }
      : {}),
  };
}

function uniqueAudienceKeys(
  seeds: readonly ProjectionSeed[],
  type: ProjectionSeed['audienceType'],
): Array<{ organizationId: string; id: string }> {
  const values = new Map<string, { organizationId: string; id: string }>();

  for (const seed of seeds) {
    if (seed.audienceType !== type) {
      continue;
    }

    values.set(audienceKey(seed.event.organizationId, seed.audienceId), {
      organizationId: seed.event.organizationId,
      id: seed.audienceId,
    });
  }

  return [...values.values()];
}

function audienceKey(organizationId: string, id: string): string {
  return `${organizationId}:${id}`;
}

function sourceKey(organizationId: string, id: string): string {
  return audienceKey(organizationId, id);
}

function withoutActor(personIds: readonly string[], actorPersonId: string | null): string[] {
  return [...new Set(personIds)].filter((personId) => personId !== actorPersonId);
}

function sameRecipients(left: readonly string[], right: readonly string[]): boolean {
  const leftSet = new Set(left);
  const rightSet = new Set(right);

  return leftSet.size === rightSet.size && [...leftSet].every((personId) => rightSet.has(personId));
}

function normalizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 2000);
}

function leaseWhere(jobs: readonly ClaimedJob[]): Prisma.NotificationDispatchJobWhereInput {
  return {
    OR: jobs.map((job) => ({
      id: job.id,
      state: 'PROCESSING',
      attempts: job.attempts,
    })),
  };
}
