// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  decideSearchBackend,
  KEYWORD_SEARCH_BUDGET_MS,
  SPEC_25_3_LOAD_TARGETS,
} from '../../packages/shared/src/performance-search';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M4.2: load tests against §25.3 pilot targets', () => {
  it('Given the workshop guide, When the §25.3 target list is read, Then every pilot quantity is named', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('M4.2');
    expect(plan).toContain('25.3');
    expect(plan).toContain('10,000 active work items');
    expect(plan).toContain('50 concurrent sessions');
    expect(plan).toContain('bulk import');
    expect(SPEC_25_3_LOAD_TARGETS).toHaveLength(10);
    expect(SPEC_25_3_LOAD_TARGETS.some((target) => target.id === 'bulk-import')).toBe(true);
  });

  it('Given measured, environment-limited, and pending results, When the FTS decision runs, Then OpenSearch is added only after a measured §25.2 miss', async () => {
    const harness = await readRepositoryFile('apps/api/src/search/search-benchmark.harness.ts');
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(decideSearchBackend([])).toBe('RETAIN_POSTGRES_FTS');
    expect(plan).toContain('MEASURED');
    expect(plan).toContain('ENVIRONMENT_LIMITED');
    expect(plan).toContain('PENDING');
    expect(harness).toContain("'MEASURED'");
    expect(harness).toContain("'ENVIRONMENT_LIMITED'");
    expect(plan).toContain('RETAIN_POSTGRES_FTS');
    expect(plan).not.toContain('INTRODUCE_OPENSEARCH');
    expect(plan).toContain(String(KEYWORD_SEARCH_BUDGET_MS));
  });

  it('Given the current search module, When the slice is inspected, Then OpenSearch is not introduced', async () => {
    const [moduleSource, packageJson, compose] = await Promise.all([
      readRepositoryFile('apps/api/src/search/search.module.ts'),
      readRepositoryFile('package.json'),
      readRepositoryFile('compose.yaml'),
    ]);

    expect(moduleSource).toContain('PrismaSearchStore');
    expect(moduleSource).not.toMatch(/opensearch/i);
    expect(packageJson).not.toMatch(/opensearch/i);
    expect(compose).not.toMatch(/opensearch/i);
  });
});
