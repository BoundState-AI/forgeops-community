// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import {
  registerOperationalSource,
  unregisterOperationalSource,
  type AuditIntegritySnapshot,
  type AuditIntegritySource,
} from '../common/observability/telemetry';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';

const REQUIRED_TRIGGERS = [
  'activity_events_no_update_delete',
  'activity_events_no_truncate',
] as const;

type AuditEventCountRow = {
  event_count: bigint | number | string;
};

@Injectable()
export class AuditIntegrityMonitor implements AuditIntegritySource, OnModuleInit, OnModuleDestroy {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    registerOperationalSource('audit', this);
  }

  onModuleDestroy(): void {
    unregisterOperationalSource('audit');
  }

  async inspectIntegrity(): Promise<AuditIntegritySnapshot> {
    try {
      const triggers = await this.prisma.$queryRaw<Array<{ tgname: string }>>(Prisma.sql`
        SELECT trigger_record.tgname::text AS tgname
          FROM pg_trigger AS trigger_record
          JOIN pg_class AS table_record ON table_record.oid = trigger_record.tgrelid
          JOIN pg_namespace AS namespace_record ON namespace_record.oid = table_record.relnamespace
         WHERE namespace_record.nspname = 'public'
           AND table_record.relname = 'activity_events'
           AND NOT trigger_record.tgisinternal
           AND trigger_record.tgenabled <> 'D'
      `);
      const names = new Set(triggers.map((row) => row.tgname));
      const triggerCount = REQUIRED_TRIGGERS.filter((name) => names.has(name)).length;
      const counts = await this.prisma.$queryRaw<AuditEventCountRow[]>(Prisma.sql`
        SELECT COALESCE(stats.n_live_tup, 0)::bigint AS event_count
          FROM pg_stat_user_tables AS stats
         WHERE stats.schemaname = 'public'
           AND stats.relname = 'activity_events'
      `);
      const eventCount = Number(counts[0]?.event_count ?? 0);

      return {
        integrityStatus: triggerCount === REQUIRED_TRIGGERS.length ? 'ok' : 'failed',
        triggerCount,
        eventCount: Number.isFinite(eventCount) ? Math.max(0, eventCount) : 0,
      };
    } catch {
      return {
        integrityStatus: 'unknown',
        triggerCount: 0,
        eventCount: 0,
      };
    }
  }
}
