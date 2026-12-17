// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  hasSearchNextPage,
  SearchPageSchema,
  SearchIndexStatusSchema,
  WorkSearchResultSchema,
  type SearchPage,
  type SearchQuery,
} from '@forgeops/shared';

import { PrismaService, Prisma } from '../infrastructure/database/prisma.service';
import type { SearchStore } from './search.store';

interface SearchIndexRow {
  status: string;
  permission_version: number;
  has_stale_permissions: boolean;
  has_stale_sources: boolean;
  has_missing_documents: boolean;
}

interface SearchResultRow {
  organization_id: string;
  record_id: string;
  display_id: string;
  title: string;
  search_text: string;
  project_id: string;
  project_name: string;
  type: string;
  state: string;
  priority: string | null;
  target_date: Date | null;
  rank: number;
}

@Injectable()
export class PrismaSearchStore implements SearchStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async query(organizationId: string, query: SearchQuery): Promise<SearchPage> {
    return this.prisma.$transaction(
      async (transaction) => {
        const indexRows = await transaction.$queryRaw<SearchIndexRow[]>(Prisma.sql`
      SELECT state."status"::text AS status,
             state."permission_version" AS permission_version,
             EXISTS (
               SELECT 1
                 FROM "search_documents" AS stale
                WHERE stale."organization_id" = state."organization_id"
                  AND stale."permission_version" <> state."permission_version"
             ) AS has_stale_permissions,
             EXISTS (
               SELECT 1
                 FROM "search_documents" AS stale
                 LEFT JOIN "work_items" AS source
                   ON source."organization_id" = stale."organization_id"
                  AND source."work_item_id" = stale."record_id"
                 LEFT JOIN "projects" AS project
                   ON project."organization_id" = stale."organization_id"
                  AND project."project_id" = stale."project_id"
                WHERE stale."organization_id" = state."organization_id"
                  AND stale."record_type" = 'WORK_ITEM'
                  AND (source."work_item_id" IS NULL
                       OR project."project_id" IS NULL
                       OR stale."source_updated_at" <> source."updated_at"
                       OR stale."project_id" <> source."project_id")
             ) AS has_stale_sources,
             EXISTS (
               SELECT 1
                 FROM "work_items" AS source
                 LEFT JOIN "search_documents" AS indexed
                   ON indexed."organization_id" = source."organization_id"
                  AND indexed."record_type" = 'WORK_ITEM'
                  AND indexed."record_id" = source."work_item_id"
                WHERE source."organization_id" = state."organization_id"
                  AND indexed."search_document_id" IS NULL
             ) AS has_missing_documents
       FROM "search_index_states" AS state
      WHERE state."organization_id" = ${organizationId}::uuid
    `);

        const index = indexRows[0];
        const indexStatus = this.resolveIndexStatus(index);

        if (!index || indexStatus !== 'READY') {
          return emptyPage(organizationId, query, indexStatus);
        }

        const tsQuery =
          query.mode === 'PHRASE'
            ? Prisma.sql`phraseto_tsquery('simple', ${query.q})`
            : Prisma.sql`websearch_to_tsquery('simple', ${query.q})`;
        const rank = Prisma.sql`ts_rank_cd(
      to_tsvector('simple', document."search_text"),
      ${tsQuery}
    )`;
        const filters: Prisma.Sql[] = [
          Prisma.sql`document."organization_id" = ${organizationId}::uuid`,
          Prisma.sql`document."record_type" = 'WORK_ITEM'`,
          Prisma.sql`document."permission_version" = ${index.permission_version}`,
          Prisma.sql`to_tsvector('simple', document."search_text") @@ ${tsQuery}`,
        ];

        if (query.projectId) {
          filters.push(Prisma.sql`document."project_id" = ${query.projectId}::uuid`);
        }
        if (query.state) {
          filters.push(Prisma.sql`document."state" = ${query.state}::"work_item_state"`);
        }
        if (query.type) {
          filters.push(Prisma.sql`document."type" = ${query.type}::"work_item_type"`);
        }
        if (query.priority) {
          filters.push(Prisma.sql`document."priority" = ${query.priority}::"priority_class"`);
        }
        if (query.ownerPersonId) {
          filters.push(
            Prisma.sql`document."accountable_owner_person_id" = ${query.ownerPersonId}::uuid`,
          );
        }
        if (query.requesterPersonId) {
          filters.push(
            Prisma.sql`document."requester_person_id" = ${query.requesterPersonId}::uuid`,
          );
        }

        const where = Prisma.join(filters, ' AND ');
        const currentReadyState = Prisma.sql`
          JOIN "search_index_states" AS current_state
            ON current_state."organization_id" = document."organization_id"
           AND current_state."status" = 'READY'
           AND current_state."permission_version" = document."permission_version"
        `;
        const [rows, countRows] = await Promise.all([
          transaction.$queryRaw<SearchResultRow[]>(Prisma.sql`
        SELECT document."organization_id" AS organization_id,
               document."record_id" AS record_id,
               document."display_id" AS display_id,
               document."title" AS title,
               document."search_text" AS search_text,
               document."project_id" AS project_id,
               project."name" AS project_name,
               document."type"::text AS type,
               document."state"::text AS state,
               document."priority"::text AS priority,
               document."target_date" AS target_date,
               ${rank} AS rank
          FROM "search_documents" AS document
          JOIN "projects" AS project
            ON project."organization_id" = document."organization_id"
           AND project."project_id" = document."project_id"
          ${currentReadyState}
         WHERE ${where}
         ORDER BY rank DESC, document."title" ASC, document."record_id" ASC
         LIMIT ${query.limit}
        OFFSET ${query.offset}
      `),
          transaction.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*) AS total
          FROM "search_documents" AS document
          JOIN "projects" AS project
            ON project."organization_id" = document."organization_id"
           AND project."project_id" = document."project_id"
          ${currentReadyState}
         WHERE ${where}
      `),
        ]);

        const items = rows.map((row) =>
          WorkSearchResultSchema.parse({
            organizationId: row.organization_id,
            recordType: 'WORK_ITEM',
            id: row.record_id,
            displayId: row.display_id,
            title: row.title,
            snippet: snippet(row.search_text),
            projectId: row.project_id,
            projectName: row.project_name,
            type: row.type,
            state: row.state,
            priority: row.priority,
            targetDate: row.target_date?.toISOString() ?? null,
            rank: Number(row.rank),
          }),
        );
        const total = Number(countRows[0]?.total ?? 0n);

        return SearchPageSchema.parse({
          organizationId,
          items,
          total,
          limit: query.limit,
          offset: query.offset,
          hasMore: hasSearchNextPage(query.offset, query.limit, items.length, total),
          indexStatus,
        });
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  private resolveIndexStatus(index: SearchIndexRow | undefined): 'READY' | 'REBUILDING' {
    if (!index) {
      return 'REBUILDING';
    }

    const parsed = SearchIndexStatusSchema.safeParse(index.status);

    if (!parsed.success || parsed.data !== 'READY') {
      return 'REBUILDING';
    }

    return index.has_stale_permissions || index.has_stale_sources || index.has_missing_documents
      ? 'REBUILDING'
      : 'READY';
  }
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

function snippet(value: string): string {
  const compact = value.replace(/\s+/gu, ' ').trim();
  return compact.length > 400 ? `${compact.slice(0, 397)}…` : compact;
}
