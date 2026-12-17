// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  hasSearchNextPage,
  SEARCH_MAX_QUERY_OFFSET,
  SearchPageSchema,
  SearchQuerySchema,
  WorkSearchResultSchema,
} from './search';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000090';

describe('search contracts', () => {
  it('normalizes browser query strings into a bounded search request', () => {
    expect(
      SearchQuerySchema.parse({
        q: '  qualification evidence  ',
        mode: 'PHRASE',
        projectId,
        limit: '10',
        offset: '20',
      }),
    ).toEqual({
      q: 'qualification evidence',
      mode: 'PHRASE',
      projectId,
      limit: 10,
      offset: 20,
    });
  });

  it('rejects empty, overlong, and unbounded queries', () => {
    expect(SearchQuerySchema.safeParse({ q: '   ' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: 'x'.repeat(201) }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: 'x', limit: '101' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: 'x', offset: '10001' }).success).toBe(false);
  });

  it('does not advertise a page beyond the bounded offset ceiling', () => {
    expect(hasSearchNextPage(SEARCH_MAX_QUERY_OFFSET, 25, 25, SEARCH_MAX_QUERY_OFFSET + 26)).toBe(
      false,
    );
    expect(
      hasSearchNextPage(SEARCH_MAX_QUERY_OFFSET - 25, 25, 25, SEARCH_MAX_QUERY_OFFSET + 26),
    ).toBe(true);
  });

  it('requires result links to stay typed as work records', () => {
    const result = WorkSearchResultSchema.parse({
      organizationId,
      recordType: 'WORK_ITEM',
      id: '0190f000-0000-7000-8000-0000000000a0',
      displayId: 'WORK-000001',
      title: 'Synthetic qualification evidence',
      snippet: 'Synthetic qualification evidence is required.',
      projectId,
      projectName: 'Synthetic Pilot Project',
      type: 'TASK',
      state: 'TRIAGED',
      priority: 'P2',
      targetDate: null,
      rank: 0.5,
    });

    expect(result.recordType).toBe('WORK_ITEM');
    expect(
      SearchPageSchema.parse({
        organizationId,
        items: [result],
        total: 1,
        limit: 25,
        offset: 0,
        hasMore: false,
        indexStatus: 'READY',
      }).items,
    ).toHaveLength(1);
  });
});
