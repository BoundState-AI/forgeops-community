// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  NOTIFICATION_PAGE_LIMIT,
  NotificationDigestSchema,
  NotificationQuerySchema,
} from './notifications';

describe('notification contracts', () => {
  it('defaults a bounded inbox query and parses false without truthiness coercion', () => {
    expect(NotificationQuerySchema.parse({ unreadOnly: 'false' })).toEqual({
      unreadOnly: false,
      limit: NOTIFICATION_PAGE_LIMIT,
      offset: 0,
    });
  });

  it('rejects an inbox page above the contract bound', () => {
    expect(() => NotificationQuerySchema.parse({ limit: NOTIFICATION_PAGE_LIMIT + 1 })).toThrow();
  });

  it('keeps digest groups typed and bounded', () => {
    const digest = NotificationDigestSchema.parse({
      organizationId: '0190f000-0000-7000-8000-000000000001',
      personId: '0190f000-0000-7000-8000-000000000002',
      generatedAt: '2026-08-09T12:00:00.000Z',
      windowStart: '2026-08-08T12:00:00.000Z',
      windowEnd: '2026-08-09T12:00:00.000Z',
      total: 2,
      unreadCount: 1,
      groups: [
        {
          kind: 'WORK_TRANSITION',
          label: 'Work transitions',
          count: 2,
          unreadCount: 1,
          latestOccurredAt: '2026-08-09T11:00:00.000Z',
        },
      ],
      groupsHasMore: false,
    });

    expect(digest.groups[0]?.kind).toBe('WORK_TRANSITION');
  });
});
