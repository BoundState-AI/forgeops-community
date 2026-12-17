// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M1.3a: requester urgency and critical-priority authority are in place', () => {
  it('documents the workflow in the community guide', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('M1.3a');
    expect(plan).toContain('requesterUrgency');
    expect(plan).toContain('FUNCTIONAL_MANAGER');
    expect(plan).toContain('WorkPriorityConflict');
  });

  it('retains historical nulls and uses a null-safe immutability guard for future statements', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260809090000_m1_3a_priority_authority/migration.sql',
    );
    const hardeningMigration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260809100000_m1_3a_requester_urgency_truncate_guard/migration.sql',
    );

    expect(schema).toMatch(/requesterUrgency\s+PriorityClass\?/);
    expect(migration).toContain('ADD COLUMN "requester_urgency" "priority_class"');
    expect(migration).not.toMatch(/requester_urgency[^;]*(DEFAULT|NOT NULL)/i);
    expect(migration).toContain('IS DISTINCT FROM');
    expect(migration).toContain('BEFORE UPDATE OF "requester_urgency"');
    expect(hardeningMigration).toContain('BEFORE TRUNCATE ON "work_items"');
    expect(hardeningMigration).toContain("TG_OP = 'TRUNCATE'");
  });

  it('keeps requester urgency off the generic patch and restricts P0/P1 changes in the service', async () => {
    const shared = await readRepositoryFile('packages/shared/src/work.ts');
    const service = await readRepositoryFile('apps/api/src/work/work.service.ts');

    const updateSchemaStart = shared.indexOf('export const WorkItemUpdateRequestSchema');
    const updateSchemaEnd = shared.indexOf('export type WorkItemUpdateRequest', updateSchemaStart);
    expect(updateSchemaStart).toBeGreaterThanOrEqual(0);
    expect(updateSchemaEnd).toBeGreaterThan(updateSchemaStart);
    const updateSchema = shared.slice(updateSchemaStart, updateSchemaEnd);
    expect(updateSchema).not.toContain('requesterUrgency');

    const priorityGate = service.indexOf(
      "this.authorize(principal, 'work.priority.assign_critical')",
    );
    const staleVersionCheck = service.indexOf(
      'this.assertExpectedVersion(stored, request.expectedVersion)',
    );
    expect(priorityGate).toBeGreaterThanOrEqual(0);
    expect(staleVersionCheck).toBeGreaterThan(priorityGate);
  });

  it('makes Functional Manager the only policy grant for critical priority', async () => {
    const policy = await readRepositoryFile('packages/policy/src/policy.ts');

    expect(policy).toContain("'work.priority.assign_critical'");
    expect(policy).toContain("requireAnyRole: ['FUNCTIONAL_MANAGER']");
  });

  it('captures priority before/after and critical authorization in the mutation audit transaction', async () => {
    const store = await readRepositoryFile('apps/api/src/work/prisma-work.store.ts');

    const updateStart = store.indexOf('  async update(');
    expect(updateStart).toBeGreaterThanOrEqual(0);
    const updateEnd = store.indexOf('\n  async ', updateStart + 1);
    const update =
      updateEnd === -1 ? store.slice(updateStart) : store.slice(updateStart, updateEnd);
    expect(update).toContain('beforePriority');
    expect(update).toContain('criticalPriorityAuthorization');
    expect(update).toContain('this.audit.record(transaction');
    expect(update).toContain('from: beforePriority.priority');
    expect(update).toContain('to: row.priority');
  });

  it('keeps the named authority and direct-database proofs executable', async () => {
    const integration = await readRepositoryFile(
      'apps/api/test/integration/m1-3-priority-authority.spec.ts',
    );
    const migrationHarness = await readRepositoryFile('tools/test-migration.mjs');
    const browser = await readRepositoryFile('test/e2e/m1-3-priority-authority.spec.ts');

    expect(integration).toContain('ForbiddenException');
    expect(integration).toContain('$executeRaw');
    expect(integration).toContain('requesterUrgency');
    expect(integration).toContain('foreign tenant principal');
    expect(migrationHarness).toContain("['db:generate']");
    expect(browser).toContain('requesterUrgency');
    expect(browser).toContain('FUNCTIONAL_MANAGER');
  });

  it('seeds new P3 requester statements without falsifying pre-migration history', async () => {
    const seed = await readRepositoryFile('apps/api/prisma/seed.ts');
    const verify = await readRepositoryFile('apps/api/prisma/verify-seed.ts');

    expect(seed).toContain("requesterUrgency: 'P3'");
    expect(verify).toContain('item.requesterUrgency === null');
    expect(verify).toContain("details['requesterUrgency'] !== item.requesterUrgency");
    expect(verify.indexOf('const event = await prisma.activityEvent.findFirst')).toBeLessThan(
      verify.indexOf('if (item.requesterUrgency === null)'),
    );
  });
});
