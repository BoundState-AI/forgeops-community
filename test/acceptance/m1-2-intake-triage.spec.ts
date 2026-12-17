// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { normalizeWorkItemTitle } from '../../packages/shared/src/work';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M1.2: intake and triage are in place', () => {
  it('documents the workflow in the community guide', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    // The three quick-entry fields with no natural home are mapped in writing,
    // because a mapping invented in code is a decision nobody can find later.
    expect(plan).toContain('outcome');
    expect(plan).toContain('externalReference');
    expect(plan).toMatch(/requester/i);
  });

  it('keeps duplicate detection advisory rather than a gate on creation', async () => {
    const service = await readRepositoryFile('apps/api/src/work/work.service.ts');

    // create() must not consult duplicate candidates: §7 has no "rejected as
    // duplicate" state, and cancelling as DUPLICATE is a recorded decision
    // with an authority behind it.
    const createBody = /async create\(([\s\S]*?)\n  }/.exec(service)?.[1] ?? '';

    expect(createBody).not.toContain('duplicateCandidates');
    expect(createBody).not.toContain('similarity');
  });

  it('bounds the queue read, which the M1.1 list never was', async () => {
    const store = await readRepositoryFile('apps/api/src/work/prisma-work.store.ts');
    const shared = await readRepositoryFile('packages/shared/src/work.ts');

    expect(store).toContain('take: query.limit');
    expect(store).toContain('skip: query.offset');
    expect(shared).toContain('WORK_ITEM_TRIAGE_PAGE_SIZE');
  });

  it('scopes every M1.2 read by organization, including the raw similarity query', async () => {
    const store = await readRepositoryFile('apps/api/src/work/prisma-work.store.ts');
    const duplicateQuery = /duplicateCandidates\(([\s\S]*?)\n  }/.exec(store)?.[1] ?? '';

    expect(duplicateQuery).toContain('organization_id = ');
    // Raw SQL over a user-supplied string must be parameterised, never
    // interpolated: $queryRaw's tagged form is what makes that true.
    expect(duplicateQuery).toContain('$queryRaw');
    expect(duplicateQuery).not.toMatch(/\$queryRawUnsafe/);
  });

  it('adds no new policy action — reading the queue is reading work items', async () => {
    const policy = await readRepositoryFile('packages/policy/src/policy.ts');
    const controller = await readRepositoryFile('apps/api/src/work/work.controller.ts');

    expect(policy).not.toContain('work.item.triage');
    expect(policy).not.toContain('work.item.duplicate');
    // Both new routes still declare an action; an undeclared route fails closed.
    const routes = controller.match(/@RequireAction\('[^']+'\)/g) ?? [];

    expect(routes.length).toBeGreaterThanOrEqual(9);
  });

  it('normalizes titles identically in the application and in the migration backfill', async () => {
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260726230000_m1_2_intake_triage/migration.sql',
    );

    expect(migration).toContain('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    expect(migration).toContain('gin_trgm_ops');
    // The backfill is the one place the normalization rule is expressed twice.
    // Both lower-case, both reduce non-alphanumerics to a single space, and
    // both trim — asserted here so the pair cannot drift apart silently.
    expect(migration).toContain('lower("title")');
    expect(migration).toContain("'[^[:alnum:]]+'");
    expect(migration).toContain('btrim');

    const sample = 'Re-calibrate  Nozzle #3';

    expect(normalizeWorkItemTitle(sample)).toBe('re calibrate nozzle 3');
  });

  it('seeds work the queue and the duplicate surface can actually render', async () => {
    const seed = await readRepositoryFile('apps/api/prisma/seed.ts');
    const verify = await readRepositoryFile('apps/api/prisma/verify-seed.ts');

    // D-0030: seeded rows are created through the work service, so they carry
    // the same contract and the same audit trail as anything a person files.
    // Asserting on the direct-write helpers would let a silent regression back.
    expect(seed).toContain('new WorkService(');
    expect(seed).toContain('service.create(');
    expect(seed).toContain('service.transition(');
    expect(seed).not.toContain('prisma.workItem.upsert');
    expect(seed).toContain('normalizeWorkItemTitle');
    // A seed the verifier does not check is a seed that can silently vanish.
    expect(verify).toContain('verifyWorkItems');
    expect(verify).toContain('WORK_ITEM_DUPLICATE_SIMILARITY_THRESHOLD');
    // And a seed whose rows carry no audit trail would prove the opposite of
    // what routing it through the service is for.
    expect(verify).toContain('work.item.create');
  });

  it('keeps the timed done-when executable', async () => {
    const e2e = await readRepositoryFile('test/e2e/m1-2-intake-triage.spec.ts');

    expect(e2e).toContain('60_000');
    // The clock must exclude login and navigation: those are not entry.
    expect(e2e).toContain('quick-entry-title');
    expect(e2e).toContain('quick-entry-created');
  });
});
