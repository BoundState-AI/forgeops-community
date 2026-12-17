// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import type {
  AuthenticatedPrincipal,
  Notification,
  NotificationDigest,
  NotificationPage,
} from '@forgeops/shared';

import { PolicyService } from '../policy/policy.service';
import { NotificationService } from './notification.service';
import type { NotificationStore } from './notification.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000002';
const notificationId = '0190f000-0000-7000-8000-000000000003';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId: '0190f000-0000-7000-8000-000000000004',
  displayName: 'Synthetic Engineer',
  email: 'engineer@example.com',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const notification: Notification = {
  id: notificationId,
  organizationId,
  recipientPersonId: personId,
  sourceActivityEventId: '0190f000-0000-7000-8000-000000000005',
  channel: 'IN_APP',
  kind: 'WORK_TRANSITION',
  title: 'Work item moved to triaged',
  body: 'Work item moved.',
  resourceType: 'WorkItem',
  resourceId: '0190f000-0000-7000-8000-000000000006',
  occurredAt: '2026-08-09T12:00:00.000Z',
  deliveredAt: '2026-08-09T12:00:01.000Z',
  readAt: null,
};

function page(): NotificationPage {
  return {
    items: [notification],
    total: 1,
    unreadCount: 1,
    limit: 25,
    offset: 0,
    hasMore: false,
  };
}

function digest(): NotificationDigest {
  return {
    organizationId,
    personId,
    generatedAt: '2026-08-09T12:00:00.000Z',
    windowStart: '2026-08-08T12:00:00.000Z',
    windowEnd: '2026-08-09T12:00:00.000Z',
    total: 1,
    unreadCount: 1,
    groups: [
      {
        kind: 'WORK_TRANSITION',
        label: 'Work transitions',
        count: 1,
        unreadCount: 1,
        latestOccurredAt: '2026-08-09T12:00:00.000Z',
      },
    ],
    groupsHasMore: false,
  };
}

function makeStore(overrides: Partial<NotificationStore> = {}): NotificationStore {
  return {
    list: vi.fn().mockResolvedValue(page()),
    digest: vi.fn().mockResolvedValue(digest()),
    markRead: vi.fn().mockResolvedValue(notification),
    ...overrides,
  };
}

describe('NotificationService', () => {
  it('passes tenant and person scope to inbox and digest reads', async () => {
    const store = makeStore();
    const service = new NotificationService(store, new PolicyService(() => ({ effect: 'ALLOW' })));

    await expect(service.list(principal, { limit: 25, offset: 0 })).resolves.toEqual(page());
    await expect(service.digest(principal)).resolves.toEqual(digest());
    expect(store.list).toHaveBeenCalledWith(organizationId, personId, { limit: 25, offset: 0 });
    expect(store.digest).toHaveBeenCalledWith(organizationId, personId);
  });

  it('marks only the authenticated recipient through the store boundary', async () => {
    const store = makeStore();
    const service = new NotificationService(store, new PolicyService(() => ({ effect: 'ALLOW' })));

    await expect(service.markRead(principal, notificationId)).resolves.toEqual(notification);
    expect(store.markRead).toHaveBeenCalledWith(
      organizationId,
      personId,
      notificationId,
      expect.any(Date),
    );
  });

  it('turns an unavailable or cross-tenant row into a not-found error', async () => {
    const store = makeStore({ markRead: vi.fn().mockResolvedValue(null) });
    const service = new NotificationService(store, new PolicyService(() => ({ effect: 'ALLOW' })));

    await expect(service.markRead(principal, notificationId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
