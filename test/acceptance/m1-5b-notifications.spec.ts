// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M1.5b: in-app notifications and digest are bounded derived reads', () => {
  it('records the source-event and durable outbox contract', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('M1.5b');
    expect(plan).toMatch(/in-app notification inbox/i);
    expect(plan).toContain('durable dispatch job');
    expect(plan).toContain('SKIP LOCKED');
    expect(plan).toContain('read-only');
    expect(plan).toContain('idempotent');
    expect(plan).toContain('External email/Teams delivery');
  });

  it('keeps notification routes policy-gated and tenant-scoped', async () => {
    const policy = await readRepositoryFile('packages/policy/src/policy.ts');
    const controller = await readRepositoryFile(
      'apps/api/src/notifications/notification.controller.ts',
    );
    const service = await readRepositoryFile('apps/api/src/notifications/notification.service.ts');
    const store = await readRepositoryFile(
      'apps/api/src/notifications/prisma-notification.store.ts',
    );
    const dispatcher = await readRepositoryFile(
      'apps/api/src/notifications/prisma-notification.dispatcher.ts',
    );
    const worker = await readRepositoryFile(
      'apps/api/src/notifications/notification-dispatch.worker.ts',
    );
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260810090000_m1_5b_notifications/migration.sql',
    );
    const outboxMigration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260810100000_m1_5b_notification_outbox/migration.sql',
    );

    expect(policy).toContain("'notifications.read'");
    expect(policy).toContain("'notifications.read_state.update'");
    expect(controller).toContain("@Controller('notifications')");
    expect(controller).toContain("@Get('digest')");
    expect(controller).toContain("@Post(':notificationId/read')");
    expect(service).toContain('principal.organizationId');
    expect(service).toContain('principal.personId');
    expect(store).toContain('organizationId');
    expect(dispatcher).toContain('SKIP LOCKED');
    expect(dispatcher).toContain('skipDuplicates: true');
    expect(worker).toContain('FORGEOPS_NOTIFICATIONS_WORKER_ENABLED');
    expect(migration).toContain('notifications_source_activity_event_tenant_fkey');
    expect(migration).toContain('notifications_recipient_tenant_fkey');
    expect(outboxMigration).toContain('activity_events_notification_dispatch_enqueue');
    expect(outboxMigration).toContain(
      'notification_dispatch_jobs_source_activity_event_tenant_fkey',
    );
  });

  it('exposes the inbox and read action through API, browser, and named coverage', async () => {
    const api = await readRepositoryFile('apps/web/lib/forgeops-api.ts');
    const page = await readRepositoryFile('apps/web/app/notifications/page.tsx');
    const action = await readRepositoryFile('apps/web/app/notifications/actions.ts');
    const integration = await readRepositoryFile(
      'apps/api/test/integration/m1-5b-notifications.spec.ts',
    );
    const browser = await readRepositoryFile('test/e2e/m1-5b-notifications.spec.ts');

    expect(api).toContain('fetchNotifications');
    expect(api).toContain('fetchNotificationDigest');
    expect(api).toContain('markNotificationRead');
    expect(page).toContain('NotificationQuerySchema');
    expect(page).toContain('notification-inbox');
    expect(page).toContain('notification-digest-groups');
    expect(page).toContain('notifications-previous');
    expect(page).toContain('notifications-next');
    expect(action).toContain('markNotificationRead');
    expect(integration).toContain('routes a transition and comment once');
    expect(browser).toContain('notification-inbox');
  });
});
