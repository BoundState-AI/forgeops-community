// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);

      if (entry.isDirectory()) {
        // Machine-generated output (the Prisma client) necessarily contains
        // update/delete delegates for every model; the invariant governs
        // hand-written code paths, and Semgrep covers usage.
        return entry.name === 'generated' ? [] : sourceFiles(path);
      }

      if (extname(entry.name) === '.ts' && !entry.name.endsWith('.spec.ts')) {
        return [path];
      }

      return [];
    }),
  );

  return files.flat();
}

describe('M0 foundation: the six invariants remain enforced', () => {
  it('exposes no later-slice business endpoint before its milestone', async () => {
    const files = await sourceFiles(join(repositoryRoot, 'apps/api/src'));
    // Separators normalized: `relative()` yields backslashes on Windows, so
    // these comparisons failed there and the suite was routinely excluded on
    // developer machines — which is how a real violation of the guard below
    // survived three commits. A gauntlet that only runs in CI is a gauntlet
    // discovered late.
    const controllers = files
      .map((path) => relative(repositoryRoot, path).split(sep).join('/'))
      .filter((path) => path.endsWith('.controller.ts'));

    expect(controllers).toContain('apps/api/src/health/health.controller.ts');
    expect(controllers).toContain('apps/api/src/identity/auth.controller.ts');
    expect(controllers).toContain('apps/api/src/directory/directory.controller.ts');
    // Work, documents, requirements, evidence, relationships, and baselines
    // have now landed through M2.4. Later AI/runtime slices remain forbidden.
    expect(controllers).not.toEqual(
      expect.arrayContaining([
        expect.stringMatching(/\/(ai-executions|recommendations|automations)\//),
      ]),
    );
  });

  it('contains no update, upsert, or delete path for append-only records', async () => {
    const files = await sourceFiles(join(repositoryRoot, 'apps/api/src'));
    const contents = await Promise.all(files.map((path) => readFile(path, 'utf8')));
    const combined = contents.join('\n');

    expect(combined).not.toMatch(
      /\.(activityEvent|aiExecutionRecord|approvalEvent)\.(update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\s*\(/i,
    );
    expect(combined).not.toMatch(/\[["'](activityEvent|aIExecutionRecord|aiExecutionRecord)["']\]/);
  });

  it('fails closed through the central policy service on every authenticated route', async () => {
    const policyModule = await readFile(
      join(repositoryRoot, 'apps/api/src/policy/policy.module.ts'),
      'utf8',
    );
    const policyGuard = await readFile(
      join(repositoryRoot, 'apps/api/src/policy/policy.guard.ts'),
      'utf8',
    );
    const files = await sourceFiles(join(repositoryRoot, 'apps/api/src'));
    const controllers = await Promise.all(
      files.filter((path) => path.endsWith('.controller.ts')).map((path) => readFile(path, 'utf8')),
    );

    expect(policyModule).toContain('APP_GUARD');
    expect(policyModule).toContain('PolicyGuard');
    expect(policyGuard).toContain('ForbiddenException');

    for (const controller of controllers) {
      expect(
        controller.includes('@RequireAction(') || controller.includes('@PublicRoute()'),
        'every controller declares policy actions or explicit public routes',
      ).toBe(true);
    }
  });

  it('contains no model belonging to a slice that has not started', async () => {
    const schema = await readFile(join(repositoryRoot, 'apps/api/prisma/schema.prisma'), 'utf8');

    // M3.1 adds the platform AI ledger (AIExecutionRecord). Later runtime models
    // (AutomationRun, Recommendation) remain forbidden.
    expect(schema).not.toMatch(/model\s+(AutomationRun|Recommendation)\b/);
    expect(schema).toMatch(/model\s+AiExecutionRecord\b/);
  });

  it('maps an organization identifier on every current Prisma model', async () => {
    const schema = await readFile(join(repositoryRoot, 'apps/api/prisma/schema.prisma'), 'utf8');
    const modelBodies = [...schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)];

    expect(modelBodies.length).toBeGreaterThan(0);

    for (const [, modelName, body] of modelBodies) {
      expect(
        body?.includes('@map("organization_id")') || body?.includes('organizationId'),
        `${modelName} must be organization-scoped`,
      ).toBe(true);
    }
  });

  it('decides lifecycle transitions server-side and never in the user interface', async () => {
    // Invariant 6 in its M1.1 form: the transition matrix and every guard live
    // in the shared package and the API; the web application must not carry a
    // transition table, so it can never decide legality.
    const webFiles = await sourceFiles(join(repositoryRoot, 'apps/web'));
    const webContents = await Promise.all(webFiles.map((path) => readFile(path, 'utf8')));

    expect(webContents.join('\n')).not.toMatch(
      /WORK_ITEM_TRANSITIONS|isLegalWorkItemTransition|evaluateTransitionGuards|allowedTransitions/,
    );

    const service = await readFile(
      join(repositoryRoot, 'apps/api/src/work/work.service.ts'),
      'utf8',
    );
    expect(service).toContain('isLegalWorkItemTransition');
  });
});
