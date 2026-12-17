// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  NOTIFICATION_DIGEST_GROUP_LIMIT,
  NOTIFICATION_DIGEST_WINDOW_HOURS,
  NOTIFICATION_KIND_LABELS,
  NotificationDigestSchema,
  NotificationKindSchema,
  NotificationPageSchema,
  NotificationSchema,
  type Notification,
  type NotificationDigest,
  type NotificationPage,
  type NotificationQuery,
} from '@forgeops/shared';

import { PrismaService } from '../infrastructure/database/prisma.service';
import type { Prisma } from '../infrastructure/database/prisma.service';
import type { NotificationStore } from './notification.store';

@Injectable()
export class PrismaNotificationStore implements NotificationStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(
    organizationId: string,
    personId: string,
    query: NotificationQuery,
  ): Promise<NotificationPage> {
    const where: Prisma.NotificationWhereInput = {
      organizationId,
      recipientPersonId: personId,
      ...(query.unreadOnly ? { readAt: null } : {}),
    };
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: query.offset,
        take: query.limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { organizationId, recipientPersonId: personId, readAt: null },
      }),
    ]);

    return NotificationPageSchema.parse({
      items: rows.map(mapNotification),
      total,
      unreadCount,
      limit: query.limit,
      offset: query.offset,
      hasMore: query.offset + rows.length < total,
    });
  }

  async digest(
    organizationId: string,
    personId: string,
    now = new Date(),
  ): Promise<NotificationDigest> {
    const windowStart = new Date(now.getTime() - NOTIFICATION_DIGEST_WINDOW_HOURS * 60 * 60 * 1000);
    const windowWhere: Prisma.NotificationWhereInput = {
      organizationId,
      recipientPersonId: personId,
      occurredAt: { gte: windowStart, lte: now },
    };
    const [total, unreadCount, grouped, unreadGrouped] = await Promise.all([
      this.prisma.notification.count({ where: windowWhere }),
      this.prisma.notification.count({ where: { ...windowWhere, readAt: null } }),
      this.prisma.notification.groupBy({
        by: ['kind'],
        where: windowWhere,
        _count: { _all: true },
        _max: { occurredAt: true },
      }),
      this.prisma.notification.groupBy({
        by: ['kind'],
        where: { ...windowWhere, readAt: null },
        _count: { _all: true },
      }),
    ]);

    const unreadByKind = new Map(unreadGrouped.map((group) => [group.kind, group._count._all]));
    const groups = grouped
      .map((group) => ({
        kind: NotificationKindSchema.parse(group.kind),
        label: NOTIFICATION_KIND_LABELS[NotificationKindSchema.parse(group.kind)],
        count: group._count._all,
        unreadCount: unreadByKind.get(group.kind) ?? 0,
        latestOccurredAt: group._max.occurredAt?.toISOString() ?? now.toISOString(),
      }))
      .sort((left, right) => {
        const countOrder = right.count - left.count;
        return countOrder === 0 ? left.kind.localeCompare(right.kind) : countOrder;
      });

    return NotificationDigestSchema.parse({
      organizationId,
      personId,
      generatedAt: now.toISOString(),
      windowStart: windowStart.toISOString(),
      windowEnd: now.toISOString(),
      total,
      unreadCount,
      groups: groups.slice(0, NOTIFICATION_DIGEST_GROUP_LIMIT),
      groupsHasMore: groups.length > NOTIFICATION_DIGEST_GROUP_LIMIT,
    });
  }

  async markRead(
    organizationId: string,
    personId: string,
    notificationId: string,
    readAt: Date,
  ): Promise<Notification | null> {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, organizationId, recipientPersonId: personId },
    });

    if (!existing) {
      return null;
    }

    if (!existing.readAt) {
      await this.prisma.notification.updateMany({
        where: {
          id: notificationId,
          organizationId,
          recipientPersonId: personId,
          readAt: null,
        },
        data: { readAt },
      });
    }

    const updated = await this.prisma.notification.findFirst({
      where: { id: notificationId, organizationId, recipientPersonId: personId },
    });

    return updated ? mapNotification(updated) : null;
  }
}

function mapNotification(row: {
  id: string;
  organizationId: string;
  recipientPersonId: string;
  sourceActivityEventId: string;
  channel: 'IN_APP';
  kind: string;
  title: string;
  body: string;
  resourceType: string;
  resourceId: string;
  occurredAt: Date;
  deliveredAt: Date;
  readAt: Date | null;
}): Notification {
  return NotificationSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    recipientPersonId: row.recipientPersonId,
    sourceActivityEventId: row.sourceActivityEventId,
    channel: row.channel,
    kind: row.kind,
    title: row.title,
    body: row.body,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    occurredAt: row.occurredAt.toISOString(),
    deliveredAt: row.deliveredAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
  });
}
