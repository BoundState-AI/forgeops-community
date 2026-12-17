// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  hasSearchNextPage,
  SearchPageSchema,
  type SearchPage,
  type SearchQuery,
} from '@forgeops/shared';

import type { SearchStore } from './search.store';
import type { SyntheticSearchCorpus, SyntheticSearchDocument } from './synthetic-search-corpus';

export class InMemorySearchStore implements SearchStore {
  constructor(
    private readonly corpus: SyntheticSearchCorpus,
    private readonly indexStatus: 'READY' | 'REBUILDING' = 'READY',
  ) {}

  async query(organizationId: string, query: SearchQuery): Promise<SearchPage> {
    if (organizationId !== this.corpus.organizationId || this.indexStatus !== 'READY') {
      return emptyPage(organizationId, query, 'REBUILDING');
    }

    const admitted = this.corpus.documents.filter(
      (document) =>
        document.visible &&
        document.organizationId === organizationId &&
        document.permissionVersion === this.corpus.permissionVersion &&
        matchesQuery(document, query),
    );
    const ranked = [...admitted].sort((left, right) => {
      const rankDelta = score(right, query) - score(left, query);
      return (
        rankDelta ||
        left.title.localeCompare(right.title) ||
        left.recordId.localeCompare(right.recordId)
      );
    });
    const page = ranked.slice(query.offset, query.offset + query.limit);

    return SearchPageSchema.parse({
      organizationId,
      items: page.map((document) => ({
        organizationId: document.organizationId,
        recordType: 'WORK_ITEM',
        id: document.recordId,
        displayId: document.displayId,
        title: document.title,
        snippet: snippet(document.searchText),
        projectId: document.projectId,
        projectName: document.projectName,
        type: document.type,
        state: document.state,
        priority: document.priority,
        targetDate: document.targetDate,
        rank: score(document, query),
      })),
      total: ranked.length,
      limit: query.limit,
      offset: query.offset,
      hasMore: hasSearchNextPage(query.offset, query.limit, page.length, ranked.length),
      indexStatus: 'READY',
    });
  }
}

function matchesQuery(document: SyntheticSearchDocument, query: SearchQuery): boolean {
  if (query.projectId && document.projectId !== query.projectId) {
    return false;
  }
  if (query.state && document.state !== query.state) {
    return false;
  }
  if (query.type && document.type !== query.type) {
    return false;
  }
  if (query.priority && document.priority !== query.priority) {
    return false;
  }

  const tokens = tokenize(query.q);
  if (tokens.length === 0) {
    return false;
  }

  const haystack = tokenize(document.searchText);
  if (query.mode === 'PHRASE') {
    return haystack.join(' ').includes(tokens.join(' '));
  }
  return tokens.every((token) => haystack.includes(token));
}

function score(document: SyntheticSearchDocument, query: SearchQuery): number {
  const tokens = tokenize(query.q);
  const title = tokenize(document.title);
  const body = tokenize(document.searchText);
  return tokens.reduce(
    (total, token) => total + (title.includes(token) ? 3 : 0) + (body.includes(token) ? 1 : 0),
    0,
  );
}

function tokenize(value: string): string[] {
  return value
    .toLocaleLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean);
}

function snippet(value: string): string {
  const compact = value.replace(/\s+/gu, ' ').trim();
  return compact.length > 400 ? `${compact.slice(0, 397)}…` : compact;
}

function emptyPage(
  organizationId: string,
  query: SearchQuery,
  indexStatus: 'READY' | 'REBUILDING',
): SearchPage {
  return SearchPageSchema.parse({
    organizationId,
    items: [],
    total: 0,
    limit: query.limit,
    offset: query.offset,
    hasMore: false,
    indexStatus,
  });
}
