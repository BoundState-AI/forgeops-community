// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  ObservabilityDashboardSnapshotSchema,
  type ObservabilityDashboardSnapshot,
  type TelemetryAttributes,
  type TelemetryLogEvent,
  type TelemetryMetricName,
  type TelemetryMetricType,
  type TelemetrySignal,
  type TelemetrySpanStatus,
} from '@forgeops/shared/observability';
import { v7 as uuidv7 } from 'uuid';

import {
  correlationStorage,
  currentCorrelationId,
  currentSpanId,
  currentTraceId,
} from '../correlation/correlation-context';
import { redactTelemetryAttributes } from './secret-safe';
import {
  TELEMETRY_SINK,
  type StartedSpan,
  type TelemetryRuntime as TelemetryRuntimePort,
  type TelemetrySink,
} from './telemetry';

type MetricTotals = {
  requestCount: number;
  errorCount: number;
  latencyTotal: number;
  latencySamples: number;
  queueDepth: number;
  searchIndexLagMs: number;
  failedJobs: number;
  notificationFailures: number;
  integrationFailures: number;
  aiResponseErrors: number;
  aiCost: number;
  aiLatencyTotal: number;
  aiLatencySamples: number;
  dropped: number;
  heapBytes: number;
  uptimeSeconds: number;
  storageBytes: number;
  dbPingMs: number;
  auditIntegrity: ObservabilityDashboardSnapshot['auditIntegrity'];
};

const EMPTY_TOTALS: MetricTotals = {
  requestCount: 0,
  errorCount: 0,
  latencyTotal: 0,
  latencySamples: 0,
  queueDepth: 0,
  searchIndexLagMs: 0,
  failedJobs: 0,
  notificationFailures: 0,
  integrationFailures: 0,
  aiResponseErrors: 0,
  aiCost: 0,
  aiLatencyTotal: 0,
  aiLatencySamples: 0,
  dropped: 0,
  heapBytes: 0,
  uptimeSeconds: 0,
  storageBytes: 0,
  dbPingMs: 0,
  auditIntegrity: 'unknown',
};

let installedRuntime: ForgeOpsTelemetryRuntime | null = null;

export function installTelemetryRuntime(runtime: ForgeOpsTelemetryRuntime): void {
  installedRuntime = runtime;
}

export function getTelemetryRuntime(): ForgeOpsTelemetryRuntime {
  if (installedRuntime === null) {
    installedRuntime = new ForgeOpsTelemetryRuntime({ emit: () => undefined });
  }
  return installedRuntime;
}

export function resetTelemetryRuntime(): void {
  installedRuntime = null;
}

@Injectable()
export class ForgeOpsTelemetryRuntime implements TelemetryRuntimePort {
  private readonly totals: MetricTotals = { ...EMPTY_TOTALS };
  private rateBaseline = {
    capturedAtMs: Date.now(),
    requestCount: 0,
    errorCount: 0,
  };

  constructor(
    @Inject(TELEMETRY_SINK)
    private readonly sink: TelemetrySink,
  ) {}

  log(event: TelemetryLogEvent, attributes: Record<string, unknown> = {}): void {
    const redacted = this.safeAttributes(attributes);
    if (redacted === null) {
      return;
    }
    this.emit({
      signal: 'log',
      event,
      timestamp: new Date().toISOString(),
      ...this.correlationFields(),
      attributes: redacted,
    });
  }

  increment(name: TelemetryMetricName, value = 1, attributes: Record<string, unknown> = {}): void {
    this.record(name, value, 'counter', attributes);
  }

  gauge(name: TelemetryMetricName, value: number, attributes: Record<string, unknown> = {}): void {
    this.record(name, value, 'gauge', attributes);
  }

  record(
    name: TelemetryMetricName,
    value: number,
    type: TelemetryMetricType = 'histogram',
    attributes: Record<string, unknown> = {},
  ): void {
    const redacted = this.safeAttributes({
      metricName: name,
      metricType: type,
      value,
      ...attributes,
    });
    if (redacted === null) {
      return;
    }
    this.applyMetric(name, type, value, attributes);
    this.emit({
      signal: 'metric',
      name,
      type,
      value,
      timestamp: new Date().toISOString(),
      ...this.correlationFields(),
      attributes: redacted,
    });
  }

  startSpan(name: string, attributes: Record<string, unknown> = {}): StartedSpan {
    const startedAt = new Date();
    const spanId = uuidv7();
    const parentContext = correlationStorage.getStore();
    const parentSpanId = parentContext?.spanId ?? null;
    let ended = false;

    if (parentContext) {
      correlationStorage.enterWith({ ...parentContext, spanId });
    }

    return {
      end: (status: TelemetrySpanStatus = 'OK', endAttributes: Record<string, unknown> = {}) => {
        if (ended) {
          return;
        }
        ended = true;

        let redacted: TelemetryAttributes | null;
        try {
          redacted = this.safeAttributes({ name, status, ...attributes, ...endAttributes });
        } finally {
          if (parentContext) {
            correlationStorage.enterWith(parentContext);
          }
        }
        if (redacted === null) {
          return;
        }
        const endedAt = new Date();
        this.emit({
          signal: 'span',
          name,
          status,
          startedAt: startedAt.toISOString(),
          endedAt: endedAt.toISOString(),
          durationMs: Math.max(0, endedAt.getTime() - startedAt.getTime()),
          correlationId: parentContext?.correlationId ?? null,
          traceId: parentContext?.traceId ?? parentContext?.correlationId ?? null,
          spanId,
          parentSpanId,
          attributes: redacted,
        });
      },
    };
  }

  snapshot(): ObservabilityDashboardSnapshot {
    const capturedAtMs = Date.now();
    const elapsedSeconds = Math.max(1, (capturedAtMs - this.rateBaseline.capturedAtMs) / 1000);
    const requestRate = Math.max(
      0,
      (this.totals.requestCount - this.rateBaseline.requestCount) / elapsedSeconds,
    );
    const errorRate = Math.max(
      0,
      (this.totals.errorCount - this.rateBaseline.errorCount) / elapsedSeconds,
    );
    const latencyMs =
      this.totals.latencySamples === 0 ? 0 : this.totals.latencyTotal / this.totals.latencySamples;
    const aiLatencyMs =
      this.totals.aiLatencySamples === 0
        ? 0
        : this.totals.aiLatencyTotal / this.totals.aiLatencySamples;

    const snapshot = ObservabilityDashboardSnapshotSchema.parse({
      capturedAt: new Date(capturedAtMs).toISOString(),
      correlationId: currentCorrelationId(),
      requestRate,
      errorRate,
      latencyMs,
      queueDepth: this.totals.queueDepth,
      searchIndexLagMs: this.totals.searchIndexLagMs,
      failedJobs: this.totals.failedJobs,
      notificationFailures: this.totals.notificationFailures,
      integrationFailures: this.totals.integrationFailures,
      aiResponseErrors: this.totals.aiResponseErrors,
      aiCost: this.totals.aiCost,
      aiLatencyMs,
      auditIntegrity: this.totals.auditIntegrity,
      heapBytes: this.totals.heapBytes,
      uptimeSeconds: this.totals.uptimeSeconds,
      storageBytes: this.totals.storageBytes,
      dbPingMs: this.totals.dbPingMs,
    });

    this.rateBaseline = {
      capturedAtMs,
      requestCount: this.totals.requestCount,
      errorCount: this.totals.errorCount,
    };
    return snapshot;
  }

  resetTotals(): void {
    Object.assign(this.totals, EMPTY_TOTALS);
    this.rateBaseline = {
      capturedAtMs: Date.now(),
      requestCount: 0,
      errorCount: 0,
    };
  }

  private correlationFields(): {
    correlationId: string | null;
    traceId: string | null;
    spanId: string | null;
  } {
    return {
      correlationId: currentCorrelationId(),
      traceId: currentTraceId(),
      spanId: currentSpanId(),
    };
  }

  private safeAttributes(attributes: Record<string, unknown>): TelemetryAttributes | null {
    const redacted = redactTelemetryAttributes(attributes);
    if (!redacted.ok) {
      this.totals.dropped += 1;
      this.emitDropped(redacted.reason);
      return null;
    }
    return redacted.attributes;
  }

  private emitDropped(reason: string): void {
    try {
      this.sink.emit({
        signal: 'log',
        event: 'telemetry_dropped',
        timestamp: new Date().toISOString(),
        ...this.correlationFields(),
        attributes: {
          reason,
          droppedCount: this.totals.dropped,
        },
      });
      this.sink.emit({
        signal: 'metric',
        name: 'forgeops.telemetry.dropped',
        type: 'counter',
        value: 1,
        timestamp: new Date().toISOString(),
        ...this.correlationFields(),
        attributes: {
          metricName: 'forgeops.telemetry.dropped',
          metricType: 'counter',
          value: 1,
          reason,
        },
      });
    } catch {
      // Sink failure is degraded: the originating request must continue.
    }
  }

  private emit(signal: TelemetrySignal): void {
    try {
      this.sink.emit(signal);
    } catch {
      this.totals.dropped += 1;
    }
  }

  private applyMetric(
    name: TelemetryMetricName,
    type: TelemetryMetricType,
    value: number,
    attributes: Record<string, unknown>,
  ): void {
    switch (name) {
      case 'forgeops.http.requests':
        this.totals.requestCount += value;
        break;
      case 'forgeops.http.errors':
        this.totals.errorCount += value;
        break;
      case 'forgeops.http.duration_ms':
        this.totals.latencyTotal += value;
        this.totals.latencySamples += 1;
        break;
      case 'forgeops.queue.depth':
        this.totals.queueDepth = value;
        break;
      case 'forgeops.search.index.lag_ms':
        this.totals.searchIndexLagMs = value;
        break;
      case 'forgeops.job.failures':
        this.totals.failedJobs = type === 'gauge' ? value : this.totals.failedJobs + value;
        break;
      case 'forgeops.notification.failures':
        this.totals.notificationFailures =
          type === 'gauge' ? value : this.totals.notificationFailures + value;
        break;
      case 'forgeops.integration.failures':
        this.totals.integrationFailures += value;
        break;
      case 'forgeops.ai.cost':
        this.totals.aiCost += value;
        break;
      case 'forgeops.ai.latency_ms':
        this.totals.aiLatencyTotal += value;
        this.totals.aiLatencySamples += 1;
        break;
      case 'forgeops.ai.response_errors':
        this.totals.aiResponseErrors += value;
        break;
      case 'forgeops.audit.integrity':
        this.totals.auditIntegrity = value > 0 ? 'ok' : value < 0 ? 'unknown' : 'failed';
        break;
      case 'forgeops.process.heap_bytes':
        this.totals.heapBytes = value;
        break;
      case 'forgeops.process.uptime_seconds':
        this.totals.uptimeSeconds = value;
        break;
      case 'forgeops.storage.bytes':
        this.totals.storageBytes = value;
        break;
      case 'forgeops.db.ping_ms':
        this.totals.dbPingMs = value;
        break;
      case 'forgeops.telemetry.dropped':
        this.totals.dropped += value;
        break;
      default:
        if (type === 'gauge' && attributes['integrityStatus'] === 'ok') {
          this.totals.auditIntegrity = 'ok';
        }
        break;
    }
  }
}
