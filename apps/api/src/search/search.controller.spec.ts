// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, SearchPage } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { SearchService } from './search.service';
import { SearchController } from './search.controller';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const page: SearchPage = {
  organizationId: principal.organizationId,
  items: [],
  total: 0,
  limit: 25,
  offset: 0,
  hasMore: false,
  indexStatus: 'READY',
};

describe('SearchController', () => {
  it('parses browser query strings before invoking the service', async () => {
    const service = { query: vi.fn().mockResolvedValue(page) } as unknown as SearchService;
    const controller = new SearchController(service);

    await controller.query(principal, { q: ' qualification ', limit: '10', offset: '5' });

    expect(service.query).toHaveBeenCalledWith(principal, {
      q: 'qualification',
      mode: 'KEYWORD',
      limit: 10,
      offset: 5,
    });
  });

  it('rejects malformed or missing queries before the service', () => {
    const service = { query: vi.fn() } as unknown as SearchService;
    const controller = new SearchController(service);

    expect(() => controller.query(principal, {})).toThrow(ForgeOpsError);
    expect(() => controller.query(principal, { q: 'x', limit: '101' })).toThrow(ForgeOpsError);
    expect(service.query).not.toHaveBeenCalled();
  });
});
