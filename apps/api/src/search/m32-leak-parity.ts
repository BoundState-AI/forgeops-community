// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
// In-memory only. The database integration suite checks the live index separately.
import type { AuthenticatedPrincipal, SearchPage, SearchQuery } from '@forgeops/shared';

import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { InMemorySearchStore } from './in-memory-search.store';
import { SearchService } from './search.service';
import {
  buildSyntheticSearchCorpus,
  M42_LEAK_QUERY,
  M42_ORGANIZATION_ID,
} from './synthetic-search-corpus';

export interface SearchLeakParityResult {
  withRestricted: SearchPage;
  withoutRestricted: SearchPage;
}

export function leakQueryPrincipal(
  roleKeys: AuthenticatedPrincipal['roleKeys'] = [],
): AuthenticatedPrincipal {
  return {
    organizationId: M42_ORGANIZATION_ID,
    personId: '0190f042-0000-7000-8000-000000000002',
    sessionId: '0190f042-0000-7000-8000-000000000003',
    displayName: 'Synthetic Viewer',
    email: 'viewer@synthetic.invalid',
    roleKeys,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

export async function runSearchLeakParity(): Promise<SearchLeakParityResult> {
  const query: SearchQuery = { q: M42_LEAK_QUERY, mode: 'KEYWORD', limit: 25, offset: 0 };
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const principal = leakQueryPrincipal();
  const [withRestricted, withoutRestricted] = await Promise.all([
    new SearchService(
      new InMemorySearchStore(
        buildSyntheticSearchCorpus({ workItemCount: 8, includeRestrictedMatch: true }),
      ),
      policy,
    ).query(principal, query),
    new SearchService(
      new InMemorySearchStore(
        buildSyntheticSearchCorpus({ workItemCount: 8, includeRestrictedMatch: false }),
      ),
      policy,
    ).query(principal, query),
  ]);

  return { withRestricted, withoutRestricted };
}
