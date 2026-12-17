// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), 'utf8');
}

describe('M1.5c: permission-filtered search is a bounded M1 vertical', () => {
  it('records the slice bounds and fail-closed index contract', async () => {
    const plan = await readRepositoryFile('docs/workflows.md');

    expect(plan).toContain('M1.5c');
    expect(plan).toContain('exact phrase');
    expect(plan).toContain('permission version');
    expect(plan).toMatch(/fail[- ]closed/);
    expect(plan).toContain('M2.1–M2.5');
    expect(plan).toContain('M3');
  });

  it('keeps the API route policy-gated and the store tenant- and index-scoped', async () => {
    const policy = await readRepositoryFile('packages/policy/src/policy.ts');
    const controller = await readRepositoryFile('apps/api/src/search/search.controller.ts');
    const service = await readRepositoryFile('apps/api/src/search/search.service.ts');
    const store = await readRepositoryFile('apps/api/src/search/prisma-search.store.ts');
    const migration = await readRepositoryFile(
      'apps/api/prisma/migrations/20260811100000_m1_5c_search/migration.sql',
    );

    expect(policy).toContain("'search.read'");
    expect(controller).toContain("@Controller('search')");
    expect(controller).toContain("@RequireAction('search.read')");
    expect(service).toContain("action: 'search.read'");
    expect(service).toContain('principal.organizationId');
    expect(store).toContain('document."organization_id"');
    expect(store).toContain('permission_version');
    expect(store).toContain('has_missing_documents');
    expect(migration).toContain('search_documents_search_text_fts_idx');
    expect(migration).toContain('work_items_search_index');
    expect(migration).toContain('permission_version');
  });

  it('exposes bounded results and authoritative work links through API and browser surfaces', async () => {
    const shared = await readRepositoryFile('packages/shared/src/search.ts');
    const api = await readRepositoryFile('apps/web/lib/forgeops-api.ts');
    const page = await readRepositoryFile('apps/web/app/search/page.tsx');
    const integration = await readRepositoryFile('apps/api/test/integration/m1-5c-search.spec.ts');
    const browser = await readRepositoryFile('test/e2e/m1-5c-search.spec.ts');

    expect(shared).toContain('SearchPageSchema');
    expect(shared).toContain('SEARCH_MAX_QUERY_OFFSET');
    expect(api).toContain('searchWork');
    expect(page).toContain('data-testid="search-results"');
    expect(page).toContain('/work/${encodeURIComponent(item.id)}');
    expect(page).toMatch(/No partial\s+results are shown/);
    expect(integration).toContain('exact phrase search');
    expect(integration).toContain('organization boundary');
    expect(browser).toContain('M1.5c');
  });
});
