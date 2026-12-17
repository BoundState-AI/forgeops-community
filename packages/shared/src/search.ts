// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  PriorityClassSchema,
  WorkItemTypeSchema,
  type PriorityClass,
  type WorkItemType,
} from './work';
import { WorkItemStateSchema, type WorkItemState } from './work-lifecycle';

export const SearchIndexStatusSchema = z.enum(['READY', 'REBUILDING']);
export type SearchIndexStatus = z.infer<typeof SearchIndexStatusSchema>;

export const SearchModeSchema = z.enum(['KEYWORD', 'PHRASE']);
export type SearchMode = z.infer<typeof SearchModeSchema>;

export const SEARCH_PAGE_SIZE = 25;
export const SEARCH_MAX_QUERY_OFFSET = 10_000;
export const SEARCH_MAX_QUERY_LENGTH = 200;

export function hasSearchNextPage(
  offset: number,
  limit: number,
  itemCount: number,
  total: number,
): boolean {
  return offset + itemCount < total && offset + limit <= SEARCH_MAX_QUERY_OFFSET;
}

/** Keep query-string integers narrower than z.coerce.number(). */
const QueryInteger = z
  .union([z.number().int(), z.string().regex(/^\d{1,6}$/)])
  .transform((value) => (typeof value === 'number' ? value : Number(value)));

export const SearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(SEARCH_MAX_QUERY_LENGTH),
  mode: SearchModeSchema.default('KEYWORD'),
  projectId: z.uuid().optional(),
  state: WorkItemStateSchema.optional(),
  type: WorkItemTypeSchema.optional(),
  priority: PriorityClassSchema.optional(),
  ownerPersonId: z.uuid().optional(),
  requesterPersonId: z.uuid().optional(),
  limit: QueryInteger.pipe(z.number().int().min(1).max(100)).default(SEARCH_PAGE_SIZE),
  offset: QueryInteger.pipe(z.number().int().min(0).max(SEARCH_MAX_QUERY_OFFSET)).default(0),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchResultRecordTypeSchema = z.literal('WORK_ITEM');
export type SearchResultRecordType = z.infer<typeof SearchResultRecordTypeSchema>;

export const WorkSearchResultSchema = z.object({
  organizationId: z.uuid(),
  recordType: SearchResultRecordTypeSchema,
  id: z.uuid(),
  displayId: z.string().regex(/^WORK-\d{6,}$/),
  title: z.string().trim().min(1).max(200),
  snippet: z.string().trim().min(1).max(400),
  projectId: z.uuid(),
  projectName: z.string().trim().min(1).max(160),
  type: WorkItemTypeSchema,
  state: WorkItemStateSchema,
  priority: PriorityClassSchema.nullable(),
  targetDate: z.iso.datetime().nullable(),
  rank: z.number().nonnegative(),
});
export type WorkSearchResult = z.infer<typeof WorkSearchResultSchema>;

export const SearchPageSchema = z.object({
  organizationId: z.uuid(),
  items: z.array(WorkSearchResultSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
  hasMore: z.boolean(),
  indexStatus: SearchIndexStatusSchema,
});
export type SearchPage = z.infer<typeof SearchPageSchema>;

// Compile-time references keep the public contract visibly tied to the M1
// work vocabularies even when consumers only import inferred types.
export type SearchWorkFilter = {
  state?: WorkItemState;
  type?: WorkItemType;
  priority?: PriorityClass;
};

export * from './performance-search';
