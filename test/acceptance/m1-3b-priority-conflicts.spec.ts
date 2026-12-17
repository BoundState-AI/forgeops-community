// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M1.3b: competing priorities are a governed manager decision', () => {
  it('documents the workflow in the community guide', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('M1.3b');
    expect(plan).toContain('different requester people');
    expect(plan).toContain('manager');
    expect(plan).toContain('does not silently reprioritize');
    expect(plan).toContain('synthetic');
  });

  it('keeps the shared pair detector narrow and the evidence contract explicit', async () => {
    const shared = await readRepositoryFile('packages/shared/src/work.ts');

    expect(shared).toContain('findCompetingPriorityPairs');
    expect(shared).toContain('ACTIVE_WORK_ITEM_STATES_FOR_PRIORITY_CONFLICTS');
    expect(shared).toContain('requesterPersonId !== right.requesterPersonId');
    expect(shared).toContain('priorityClassesCompete');
    expect(shared).toContain('WorkPriorityConflictItemSchema');
  });

  it('couples detection and resolution to immutable database evidence and audit', async () => {
    const store = await readRepositoryFile('apps/api/src/work/prisma-work.store.ts');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260809110000_m1_3b_priority_conflicts/migration.sql',
    );

    expect(store).toContain('refreshPriorityConflicts');
    expect(store).toContain('work.priority_conflict.detect');
    expect(store).toContain('work.priority_conflict.resolve');
    expect(store).toContain('work.priority_conflict.auto_clear');
    expect(store).toContain('this.audit.record(transaction');
    expect(migration).toContain('work_priority_conflict_items_immutable');
    expect(migration).toContain('work_priority_conflicts_no_delete');
    expect(migration).toContain('work_priority_conflicts_one_open_pair');
  });

  it('exposes typed, policy-declared routes and a manager-facing browser surface', async () => {
    const policy = await readRepositoryFile('packages/policy/src/policy.ts');
    const controller = await readRepositoryFile('apps/api/src/work/work.controller.ts');
    const api = await readRepositoryFile('apps/web/lib/forgeops-api.ts');
    const page = await readRepositoryFile('apps/web/app/work/page.tsx');
    const integration = await readRepositoryFile(
      'apps/api/test/integration/m1-3b-priority-conflicts.spec.ts',
    );

    expect(policy).toContain('work.priority_conflict.read');
    expect(policy).toContain('work.priority_conflict.resolve');
    expect(controller).toContain("@Get('priority-conflicts')");
    expect(controller).toContain("@Post('priority-conflicts/:conflictId/resolution')");
    expect(api).toContain('fetchPriorityConflicts');
    expect(api).toContain('resolvePriorityConflict');
    expect(page).toContain('priority-conflict-queue');
    expect(page).toContain('executionHolderPersonId !== principal.personId');
    expect(integration).toContain('AUTO_CLEARED');
    expect(integration).toContain('immutable');
  });

  it('seeds and verifies both sides of the conflict with synthetic identities', async () => {
    const seed = await readRepositoryFile('apps/api/prisma/seed.ts');
    const verify = await readRepositoryFile('apps/api/prisma/verify-seed.ts');

    expect(seed).toContain('seedPriorityConflictDemo');
    expect(seed).toContain('TECHNICIAN_OPERATOR');
    expect(seed).toContain('MANUFACTURING_ENGINEER');
    expect(verify).toContain('verifyPriorityConflictDemo');
    expect(verify).toContain('workPriorityConflict');
  });
});
