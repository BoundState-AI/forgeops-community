// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// By relative path: the root acceptance suite is outside the pnpm workspace
// packages, so it cannot resolve the `@forgeops/shared` specifier.
import {
  guardsForTransition,
  isLegalWorkItemTransition,
  WORK_ITEM_SPINE_RANK,
  type WorkItemState,
} from '../../packages/shared/src/work-lifecycle';
import { WorkItemCancellationReasonSchema } from '../../packages/shared/src/work';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M1.1: work items and the §7 lifecycle are in place', () => {
  it('models the ★ work item with its §8 distinct parties and organization scope', async () => {
    const schema = await readRepositoryFile('apps/api/prisma/schema.prisma');

    expect(schema).toMatch(/model\s+WorkItem\b/);
    expect(schema).toContain('requester_person_id');
    expect(schema).toContain('approver_person_id');
    expect(schema).toContain('accountable_owner_person_id');
    expect(schema).toContain('executor_person_id');
    expect(schema).toMatch(/model\s+WorkItemParty\b/);
    expect(schema).toMatch(/model\s+WorkItemComment\b/);
    expect(schema).toMatch(/model\s+WorkItemAttachment\b/);
  });

  it('enforces the §7.8 blocked-field contract at the storage layer', async () => {
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260724234549_m1_1_work_items_lifecycle/migration.sql',
    );

    expect(migration).toContain('work_items_blocked_fields_present');
    expect(migration).toContain('work_items_unblocked_fields_absent');
    expect(migration).toContain('blocker_owner_person_id');
    expect(migration).toContain('work_items_version_positive');
  });

  it('keeps the lifecycle matrix in the shared package as the single source of truth', async () => {
    const lifecycle = await readRepositoryFile('packages/shared/src/work-lifecycle.ts');

    expect(lifecycle).toContain('WORK_ITEM_TRANSITIONS');
    expect(lifecycle).toContain('WORK_TRANSITION_CONTRACT_VERSION');
    expect(lifecycle).toContain('isLegalWorkItemTransition');
  });

  it('decides transition legality server-side and never in the web application', async () => {
    const service = await readRepositoryFile('apps/api/src/work/work.service.ts');

    expect(service).toContain('isLegalWorkItemTransition');
    expect(service).toContain('evaluateWorkTransitionAuthorization');
    expect(service).toContain('evaluateTransitionGuards');
    expect(service).toContain('missingInputsFor');

    // The web application must not carry a transition table of its own.
    const web = await readRepositoryFile('apps/web/app/page.tsx');
    expect(web).not.toContain('WORK_ITEM_TRANSITIONS');
  });

  it('declares all six §7.13 contract elements', async () => {
    const contract = await readRepositoryFile('apps/api/src/work/work-transition.contract.ts');
    const store = await readRepositoryFile('apps/api/src/work/prisma-work.store.ts');
    const policy = await readRepositoryFile('packages/policy/src/work-transitions.ts');
    const errors = await readRepositoryFile('packages/shared/src/errors.ts');

    // 1 actor authorization, 2 required inputs, 3 invariant guards.
    expect(policy).toContain('evaluateWorkTransitionAuthorization');
    expect(contract).toContain('requiredInputsFor');
    expect(contract).toContain('WORK_TRANSITION_GUARD_PROVIDERS');
    // 4 atomic side effects, 5 idempotency and optimistic concurrency.
    expect(store).toContain('audit.record');
    expect(store).toContain('idempotencyRecord');
    expect(store).toContain('version: { increment: 1 }');
    // 6 rejection errors.
    expect(errors).toContain('TRANSITION_NOT_ALLOWED');
    expect(errors).toContain('TRANSITION_GUARD_FAILED');
    expect(errors).toContain('VERSION_CONFLICT');
  });

  it('keeps the named done-when fixtures in the suite', async () => {
    const integration = await readRepositoryFile(
      'apps/api/test/integration/m1-1-work-lifecycle.spec.ts',
    );

    expect(integration).toContain(
      "describe('M1.1: every illegal transition in a transition-matrix fixture is rejected server-side'",
    );
    expect(integration).toContain("describe('M1.1: every legal transition succeeds and audits'");
    // The fixture must be exhaustive over all 169 ordered pairs.
    expect(integration).toContain('toHaveLength(130)');
    expect(integration).toContain('toHaveLength(39)');
  });

  it('holds the D-0010 spine order: a claim, then its examination, then confirmation', () => {
    const spine: WorkItemState[] = [
      'DRAFT',
      'SUBMITTED',
      'TRIAGED',
      'APPROVED',
      'PLANNED',
      'READY',
      'IN_PROGRESS',
      'COMPLETE',
      'IN_REVIEW',
      'VERIFIED',
      'CLOSED',
    ];

    expect(spine.map((state) => WORK_ITEM_SPINE_RANK[state])).toEqual([...spine.keys()]);

    // Each consecutive pair on the spine is a legal forward edge.
    for (const [index, from] of spine.slice(0, -1).entries()) {
      const to = spine[index + 1] as WorkItemState;

      expect(isLegalWorkItemTransition(from, to), `${from} -> ${to} must be legal`).toBe(true);
    }

    // The review-skip guard belongs to the edge that skips review, and to no
    // other edge in the matrix.
    const skipGuarded = spine.flatMap((from) =>
      spine
        .filter((to) => guardsForTransition(from, to).includes('REVIEW_NOT_REQUIRED_FOR_TYPE'))
        .map((to) => `${from}->${to}`),
    );

    expect(skipGuarded).toEqual(['COMPLETE->VERIFIED']);
  });

  it('publishes exactly the cancellation reasons accepted by the schema', async () => {
    const guide = await readRepositoryFile('docs/workflows.md');
    const list = guide
      .split('<!-- cancellation-codes -->')[1]
      ?.split('<!-- /cancellation-codes -->')[0];
    expect(list).toBeDefined();
    expect(
      list
        ?.trim()
        .split(/\r?\n/)
        .map((line) => line.trim().replace(/^- /, '')),
    ).toEqual(WorkItemCancellationReasonSchema.options);
  });

  it('extends the mechanical gauntlet to the work module', async () => {
    const vitestConfig = await readRepositoryFile('vitest.config.ts');
    const stryker = await readRepositoryFile('stryker.config.mjs');
    const semgrep = await readRepositoryFile('quality/semgrep.yml');

    expect(vitestConfig).toContain('work');
    expect(vitestConfig).toContain('branches: 75');
    expect(stryker).toContain('packages/shared/src/work-lifecycle.ts');
    expect(stryker).toContain('apps/api/src/work/work.service.ts');
    expect(semgrep).toContain('forgeops-no-work-item-write-outside-work-module');
  });
});
