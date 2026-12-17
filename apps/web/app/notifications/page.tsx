// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import {
  NotificationQuerySchema,
  type Notification,
  type NotificationDigest,
} from '@forgeops/shared';

import { fetchNotificationDigest, fetchNotifications } from '../../lib/forgeops-api';
import { withSession } from '../../lib/session';
import { markNotificationReadAction } from './actions';

export const dynamic = 'force-dynamic';

function dateLabel(value: string): string {
  return new Date(value).toLocaleString();
}

function resourceHref(notification: Notification): string {
  if (notification.resourceType === 'WorkItem') {
    return `/work/${encodeURIComponent(notification.resourceId)}`;
  }

  if (notification.resourceType === 'WorkPriorityConflict') {
    return '/work#priority-conflicts-heading';
  }

  return '#';
}

function Digest({ digest }: { digest: NotificationDigest }) {
  return (
    <section
      aria-labelledby="notification-digest-heading"
      className="rounded-md border border-line p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold" id="notification-digest-heading">
          Last 24 hours
        </h2>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          {digest.unreadCount} unread · {digest.total} total
        </span>
      </div>
      {digest.groups.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No notifications in the digest window.</p>
      ) : (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="notification-digest-groups">
          {digest.groups.map((group) => (
            <li className="rounded-sm border border-line/70 px-3 py-2" key={group.kind}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{group.label}</span>
                <span className="font-mono text-accent">{group.count}</span>
              </div>
              <span className="mt-1 block text-xs text-muted">
                {group.unreadCount} unread · latest {dateLabel(group.latestOccurredAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {digest.groupsHasMore ? (
        <p className="mt-3 text-xs text-muted">Additional notification kinds are not shown.</p>
      ) : null}
    </section>
  );
}

function NotificationCard({ notification }: { notification: Notification }) {
  const isRead = notification.readAt !== null;

  return (
    <li
      className={`rounded-md border bg-surface p-4 ${isRead ? 'border-line/70' : 'border-accent/60'}`}
      data-testid={`notification-${notification.id}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link className="font-semibold hover:text-accent" href={resourceHref(notification)}>
            {notification.title}
          </Link>
          <p className="mt-2 text-sm text-muted">{notification.body}</p>
          <p className="mt-2 font-mono text-[0.66rem] uppercase tracking-[0.12em] text-muted">
            {dateLabel(notification.occurredAt)} · {isRead ? 'read' : 'unread'}
          </p>
        </div>
        {!isRead ? (
          <form action={markNotificationReadAction}>
            <input name="notificationId" type="hidden" value={notification.id} />
            <button
              className="min-h-10 rounded-sm border border-line px-3 text-sm hover:border-accent"
              type="submit"
            >
              Mark read
            </button>
          </form>
        ) : null}
      </div>
    </li>
  );
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = (await searchParams) ?? {};
  const rawOffset = Array.isArray(params['offset']) ? params['offset'][0] : params['offset'];
  const requestedOffset = NotificationQuerySchema.safeParse({ offset: rawOffset ?? 0 });
  const offset = requestedOffset.success ? requestedOffset.data.offset : 0;

  const { digest, page } = await withSession(async (sessionToken) => {
    const [digest, page] = await Promise.all([
      fetchNotificationDigest(sessionToken),
      fetchNotifications(sessionToken, { offset }),
    ]);

    return { digest, page };
  });

  const rangeStart = page.total === 0 ? 0 : page.offset + 1;
  const rangeEnd = page.offset + page.items.length;
  const previousOffset = Math.max(0, page.offset - page.limit);
  const nextOffset = page.offset + page.limit;
  const hasPrevious = page.offset > 0;
  const hasNext = page.hasMore;

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/work">
            Work
          </Link>
          <Link className="text-muted hover:text-accent" href="/work/dashboard">
            Dashboard
          </Link>
          <Link className="text-muted hover:text-accent" href="/search">
            Search
          </Link>
          <Link className="text-muted hover:text-accent" href="/notifications">
            Notifications
          </Link>
        </nav>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="mb-0 mt-1 text-4xl font-semibold tracking-[-0.04em]">Notifications</h1>
            <p className="mt-2 text-muted">Tenant-scoped activity routed to you.</p>
          </div>
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            {page.unreadCount} unread
          </span>
        </div>
      </header>

      <div className="mt-8 grid gap-8">
        <Digest digest={digest} />
        <section aria-labelledby="notification-inbox-heading">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-2xl font-semibold" id="notification-inbox-heading">
              Inbox
            </h2>
            <span className="font-mono text-xs text-muted">
              {page.total} notification{page.total === 1 ? '' : 's'}
            </span>
          </div>
          {page.items.length === 0 ? (
            <p className="text-muted" data-testid="notification-empty">
              Nothing has been routed to you yet.
            </p>
          ) : (
            <ul className="grid gap-3" data-testid="notification-inbox">
              {page.items.map((notification) => (
                <NotificationCard key={notification.id} notification={notification} />
              ))}
            </ul>
          )}
          {page.hasMore ? (
            <p className="mt-3 text-xs text-muted">
              More notifications are available on the next page.
            </p>
          ) : null}
          {page.total > 0 ? (
            <nav
              aria-label="Notification inbox pages"
              className="mt-4 flex flex-wrap items-center gap-3 text-sm"
            >
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                <span data-testid="notification-range">
                  {rangeStart}–{rangeEnd}
                </span>{' '}
                of {page.total}
              </span>
              {hasPrevious ? (
                <Link
                  className="rounded-md border border-line px-3 py-1 hover:border-accent"
                  data-testid="notifications-previous"
                  href={`/notifications?offset=${String(previousOffset)}`}
                >
                  Previous
                </Link>
              ) : null}
              {hasNext ? (
                <Link
                  className="rounded-md border border-line px-3 py-1 hover:border-accent"
                  data-testid="notifications-next"
                  href={`/notifications?offset=${String(nextOffset)}`}
                >
                  Next
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>
      </div>
    </main>
  );
}
