// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import {
  DATABASE_HEALTH,
  type DatabaseHealthPort,
} from '../../infrastructure/database/database-health.port';
import { Prisma, PrismaService } from '../../infrastructure/database/prisma.service';
import {
  currentOperationalSources,
  type AuditIntegritySource,
  type QueueTelemetrySource,
  type SearchTelemetrySource,
} from './telemetry';
import { ForgeOpsTelemetryRuntime } from './telemetry.runtime';

const DEFAULT_INTERVAL_MS = 15_000;

@Injectable()
export class OperationalTelemetryCollector implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    @Inject(ForgeOpsTelemetryRuntime)
    private readonly telemetry: ForgeOpsTelemetryRuntime,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(DATABASE_HEALTH)
    private readonly databaseHealth: DatabaseHealthPort,
  ) {}

  onModuleInit(): void {
    if (process.env['FORGEOPS_OBSERVABILITY_COLLECTOR_ENABLED']?.toLowerCase() === 'false') {
      return;
    }

    void this.collect();
    this.timer = setInterval(() => void this.collect(), collectorIntervalMs());
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.inFlight;
  }

  async collect(): Promise<void> {
    if (this.inFlight) {
      return this.inFlight;
    }

    this.inFlight = this.collectOnce()
      .catch(() => {
        this.telemetry.increment('forgeops.telemetry.dropped', 1, {
          reason: 'collector_failed',
          component: 'operational_collector',
        });
      })
      .finally(() => {
        this.inFlight = undefined;
      });

    return this.inFlight;
  }

  private async collectOnce(): Promise<void> {
    const span = this.telemetry.startSpan('observability.collect', {
      component: 'operational_collector',
    });
    let failed = false;

    try {
      const sources = currentOperationalSources();

      this.telemetry.gauge('forgeops.process.uptime_seconds', process.uptime());
      this.telemetry.gauge('forgeops.process.heap_bytes', process.memoryUsage().heapUsed);

      await this.recordDatabasePing();
      await this.recordStorageBytes();

      if (sources.queue && !(await this.recordQueue(sources.queue))) {
        failed = true;
      }
      if (sources.search && !(await this.recordSearch(sources.search))) {
        failed = true;
      }
      if (sources.audit && !(await this.recordAudit(sources.audit))) {
        failed = true;
      }

      const snapshot = this.telemetry.snapshot();
      this.telemetry.log('observability_dashboard', {
        requestRate: snapshot.requestRate,
        errorRate: snapshot.errorRate,
        durationMs: snapshot.latencyMs,
        queueDepth: snapshot.queueDepth,
        lagMs: snapshot.searchIndexLagMs,
        failedJobCount: snapshot.failedJobs,
        notificationFailures: snapshot.notificationFailures,
        integrationFailures: snapshot.integrationFailures,
        aiResponseErrors: snapshot.aiResponseErrors,
        costAmount: snapshot.aiCost,
        latencyMs: snapshot.aiLatencyMs,
        integrityStatus: snapshot.auditIntegrity,
        heapBytes: snapshot.heapBytes,
        uptimeSeconds: snapshot.uptimeSeconds,
        storageBytes: snapshot.storageBytes,
        dbPingMs: snapshot.dbPingMs,
      });
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      span.end(failed ? 'ERROR' : 'OK');
    }
  }

  private async recordQueue(source: QueueTelemetrySource): Promise<boolean> {
    try {
      const queue = await source.snapshotQueueDepth();
      const failureCount = queue.failedJobCount + queue.deadLetterCount;
      this.telemetry.gauge('forgeops.queue.depth', queue.queueDepth, {
        pendingCount: queue.pendingCount,
        processingCount: queue.processingCount,
        deadLetterCount: queue.deadLetterCount,
      });
      this.telemetry.gauge('forgeops.job.failures', failureCount, {
        jobName: 'notification_dispatch',
      });
      this.telemetry.gauge('forgeops.notification.failures', failureCount, {
        jobName: 'notification_dispatch',
      });
      this.telemetry.log('queue_depth', {
        queueDepth: queue.queueDepth,
        pendingCount: queue.pendingCount,
        processingCount: queue.processingCount,
        deadLetterCount: queue.deadLetterCount,
        failedJobCount: queue.failedJobCount,
      });
      return true;
    } catch {
      this.telemetry.increment('forgeops.integration.failures', 1, {
        component: 'queue',
        errorCode: 'QUEUE_TELEMETRY_UNAVAILABLE',
      });
      return false;
    }
  }

  private async recordSearch(source: SearchTelemetrySource): Promise<boolean> {
    try {
      const search = await source.snapshotIndexLag();
      this.telemetry.gauge('forgeops.search.index.lag_ms', search.lagMs, {
        indexStatus: search.indexStatus,
        rebuildingCount: search.rebuildingCount,
      });
      this.telemetry.log('search_index_lag', {
        lagMs: search.lagMs,
        indexStatus: search.indexStatus,
        rebuildingCount: search.rebuildingCount,
      });
      return true;
    } catch {
      this.telemetry.increment('forgeops.integration.failures', 1, {
        component: 'search',
        errorCode: 'SEARCH_TELEMETRY_UNAVAILABLE',
      });
      return false;
    }
  }

  private async recordAudit(source: AuditIntegritySource): Promise<boolean> {
    try {
      const audit = await source.inspectIntegrity();
      const integrityValue =
        audit.integrityStatus === 'ok' ? 1 : audit.integrityStatus === 'unknown' ? -1 : 0;
      this.telemetry.gauge('forgeops.audit.integrity', integrityValue, {
        integrityStatus: audit.integrityStatus,
        triggerCount: audit.triggerCount,
        eventCount: audit.eventCount,
      });
      this.telemetry.log('audit_integrity', {
        integrityStatus: audit.integrityStatus,
        triggerCount: audit.triggerCount,
        eventCount: audit.eventCount,
      });
      if (audit.integrityStatus !== 'ok') {
        this.telemetry.log('security_event', {
          integrityStatus: audit.integrityStatus,
          component: 'audit_integrity',
          errorCode: 'AUDIT_INTEGRITY_FAILED',
        });
      }
      return true;
    } catch {
      this.telemetry.gauge('forgeops.audit.integrity', -1, {
        integrityStatus: 'unknown',
        triggerCount: 0,
        eventCount: 0,
      });
      this.telemetry.increment('forgeops.integration.failures', 1, {
        component: 'audit_integrity',
        errorCode: 'AUDIT_TELEMETRY_UNAVAILABLE',
      });
      this.telemetry.log('security_event', {
        integrityStatus: 'unknown',
        component: 'audit_integrity',
        errorCode: 'AUDIT_TELEMETRY_UNAVAILABLE',
      });
      return false;
    }
  }

  private async recordDatabasePing(): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.databaseHealth.ping();
      this.telemetry.gauge('forgeops.db.ping_ms', Date.now() - startedAt);
    } catch {
      this.telemetry.increment('forgeops.integration.failures', 1, {
        component: 'database',
        errorCode: 'DATABASE_PING_FAILED',
      });
      this.telemetry.gauge('forgeops.db.ping_ms', Date.now() - startedAt);
    }
  }

  private async recordStorageBytes(): Promise<void> {
    try {
      const rows = await this.prisma.$queryRaw<Array<{ storage_bytes: bigint | number }>>(
        Prisma.sql`SELECT pg_database_size(current_database()) AS storage_bytes`,
      );
      const value = rows[0]?.storage_bytes ?? 0;
      this.telemetry.gauge(
        'forgeops.storage.bytes',
        typeof value === 'bigint' ? Number(value) : value,
      );
    } catch {
      this.telemetry.increment('forgeops.integration.failures', 1, {
        component: 'storage',
        errorCode: 'STORAGE_SIZE_UNAVAILABLE',
      });
    }
  }
}

function collectorIntervalMs(): number {
  const raw = process.env['FORGEOPS_OBSERVABILITY_INTERVAL_MS'];
  if (raw === undefined) {
    return DEFAULT_INTERVAL_MS;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1000 ? parsed : DEFAULT_INTERVAL_MS;
}
