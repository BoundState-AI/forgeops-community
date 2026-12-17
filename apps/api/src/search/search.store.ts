// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { SearchPage, SearchQuery } from '@forgeops/shared';

export const SEARCH_STORE = Symbol('SEARCH_STORE');

export interface SearchStore {
  query(organizationId: string, query: SearchQuery): Promise<SearchPage>;
}
