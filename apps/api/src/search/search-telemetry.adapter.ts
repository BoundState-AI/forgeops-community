// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import {
  registerOperationalSource,
  unregisterOperationalSource,
  type SearchIndexLagSnapshot,
  type SearchTelemetrySource,
} from '../common/observability/telemetry';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';

type SearchLagRow = {
  status: string;
  lag_ms: number | string;
  has_stale_permissions: boolean;
  has_stale_sources: boolean;
  has_missing_documents: boolean;
};

@Injectable()
export class SearchTelemetryAdapter
  implements SearchTelemetrySource, OnModuleInit, OnModuleDestroy
{
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    registerOperationalSource('search', this);
  }

  onModuleDestroy(): void {
    unregisterOperationalSource('search');
  }

  async snapshotIndexLag(): Promise<SearchIndexLagSnapshot> {
    const rows = await this.prisma.$queryRaw<SearchLagRow[]>(Prisma.sql`
      SELECT state."status"::text AS status,
             EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - state."updated_at")) * 1000 AS lag_ms,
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
    `);

    if (rows.length === 0) {
      return { lagMs: 0, rebuildingCount: 0, indexStatus: 'READY' };
    }

    let rebuildingCount = 0;
    let maxLag = 0;
    for (const row of rows) {
      const lag = Number(row.lag_ms);
      const rebuilding =
        row.status === 'REBUILDING' ||
        row.has_stale_permissions ||
        row.has_stale_sources ||
        row.has_missing_documents;
      if (rebuilding) {
        rebuildingCount += 1;
        if (Number.isFinite(lag) && lag > maxLag) {
          maxLag = lag;
        }
      }
    }

    return {
      lagMs: Math.max(0, maxLag),
      rebuildingCount,
      indexStatus: rebuildingCount > 0 ? 'REBUILDING' : 'READY',
    };
  }
}
