// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M1.5a: personal and manager dashboards are bounded read models', () => {
  it('documents the workflow in the community guide', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('M1.5a');
    expect(plan).toMatch(/personal and manager dashboard/i);
    expect(plan).toContain('drill-down');
    expect(plan).toContain('Notifications/digests');
    expect(plan).toContain('Postgres FTS');
    expect(plan).toContain('synthetic');
  });

  it('keeps dashboard routes explicitly policy-gated and organization-scoped', async () => {
    const policy = await readRepositoryFile('packages/policy/src/policy.ts');
    const controller = await readRepositoryFile('apps/api/src/work/work.controller.ts');
    const service = await readRepositoryFile('apps/api/src/work/work.service.ts');
    const store = await readRepositoryFile('apps/api/src/work/prisma-work.store.ts');

    expect(policy).toContain("'work.dashboard.personal.read'");
    expect(policy).toContain("'work.dashboard.manager.read'");
    expect(controller).toContain("@Get('dashboard/personal')");
    expect(controller).toContain("@Get('dashboard/manager')");
    expect(service).toContain("'work.dashboard.personal.read'");
    expect(service).toContain("'work.dashboard.manager.read'");
    expect(store).toContain('organizationId');
    expect(store).toContain('WORK_DASHBOARD_RECORD_LIMIT');
    expect(store).toContain('includeAllPriorityConflicts');
    expect(store).toContain("{ _count: { id: 'desc' } }");
  });

  it('exposes drill-down links in the API client, browser page, and named coverage', async () => {
    const api = await readRepositoryFile('apps/web/lib/forgeops-api.ts');
    const page = await readRepositoryFile('apps/web/app/work/dashboard/page.tsx');
    const detail = await readRepositoryFile('apps/web/app/work/[workItemId]/page.tsx');
    const integration = await readRepositoryFile(
      'apps/api/test/integration/m1-5a-dashboards.spec.ts',
    );
    const browser = await readRepositoryFile('test/e2e/m1-5a-dashboards.spec.ts');

    expect(api).toContain('fetchPersonalWorkDashboard');
    expect(api).toContain('fetchManagerWorkDashboard');
    expect(page).toContain('/work/${encodeURIComponent(record.id)}');
    expect(detail).toContain('fetchWorkItem');
    expect(page).toContain('group.hasMore');
    expect(page).toContain('workloadHasMore');
    expect(integration).toContain('personal dashboard numbers have record drill-downs');
    expect(integration).toContain('organization-scoped');
    expect(browser).toContain('dashboard-metrics');
  });
});
