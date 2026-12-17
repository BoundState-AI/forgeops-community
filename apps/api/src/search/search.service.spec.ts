// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, SearchPage, SearchQuery } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { PolicyService } from '../policy/policy.service';
import { SearchService } from './search.service';
import type { SearchStore } from './search.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const query: SearchQuery = { q: 'qualification', mode: 'KEYWORD', limit: 25, offset: 0 };
const page: SearchPage = {
  organizationId,
  items: [],
  total: 0,
  limit: 25,
  offset: 0,
  hasMore: false,
  indexStatus: 'READY',
};

function makeStore(overrides: Partial<SearchStore> = {}): SearchStore {
  return {
    query: vi.fn().mockResolvedValue(page),
    ...overrides,
  };
}

describe('SearchService', () => {
  it('authorizes once and passes only the authenticated organization to the store', async () => {
    const store = makeStore();
    const service = new SearchService(store, new PolicyService(() => ({ effect: 'ALLOW' })));

    await expect(service.query(principal, query)).resolves.toEqual(page);
    expect(store.query).toHaveBeenCalledWith(organizationId, query);
  });

  it('fails closed when the search policy denies access', async () => {
    const store = makeStore();
    const service = new SearchService(
      store,
      new PolicyService(() => ({
        effect: 'DENY',
        reason: 'synthetic-deny',
      })),
    );

    await expect(service.query(principal, query)).rejects.toThrow();
    expect(store.query).not.toHaveBeenCalled();
  });
});
