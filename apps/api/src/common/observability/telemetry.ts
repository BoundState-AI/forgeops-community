// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AuditIntegrityStatus,
  ObservabilityDashboardSnapshot,
  TelemetryLogEvent,
  TelemetryMetricName,
  TelemetryMetricType,
  TelemetrySignal,
  TelemetrySpanStatus,
} from '@forgeops/shared/observability';

export const TELEMETRY_SINK = Symbol('TELEMETRY_SINK');
export const TELEMETRY_RUNTIME = Symbol('TELEMETRY_RUNTIME');

export interface TelemetrySink {
  emit(signal: TelemetrySignal): void;
}

export interface StartedSpan {
  end(status?: TelemetrySpanStatus, attributes?: Record<string, unknown>): void;
}

export interface TelemetryRuntime {
  log(event: TelemetryLogEvent, attributes?: Record<string, unknown>): void;
  increment(name: TelemetryMetricName, value?: number, attributes?: Record<string, unknown>): void;
  gauge(name: TelemetryMetricName, value: number, attributes?: Record<string, unknown>): void;
  record(
    name: TelemetryMetricName,
    value: number,
    type?: TelemetryMetricType,
    attributes?: Record<string, unknown>,
  ): void;
  startSpan(name: string, attributes?: Record<string, unknown>): StartedSpan;
  snapshot(): ObservabilityDashboardSnapshot;
}

export const QUEUE_TELEMETRY_SOURCE = Symbol('QUEUE_TELEMETRY_SOURCE');
export const SEARCH_TELEMETRY_SOURCE = Symbol('SEARCH_TELEMETRY_SOURCE');
export const AUDIT_INTEGRITY_SOURCE = Symbol('AUDIT_INTEGRITY_SOURCE');

export interface QueueDepthSnapshot {
  pendingCount: number;
  processingCount: number;
  failedJobCount: number;
  deadLetterCount: number;
  queueDepth: number;
}

export interface SearchIndexLagSnapshot {
  lagMs: number;
  rebuildingCount: number;
  indexStatus: 'READY' | 'REBUILDING';
}

export interface AuditIntegritySnapshot {
  integrityStatus: AuditIntegrityStatus;
  triggerCount: number;
  eventCount: number;
}

export interface QueueTelemetrySource {
  snapshotQueueDepth(): Promise<QueueDepthSnapshot>;
}

export interface SearchTelemetrySource {
  snapshotIndexLag(now?: Date): Promise<SearchIndexLagSnapshot>;
}

export interface AuditIntegritySource {
  inspectIntegrity(): Promise<AuditIntegritySnapshot>;
}

export interface OperationalSourceRegistry {
  queue?: QueueTelemetrySource;
  search?: SearchTelemetrySource;
  audit?: AuditIntegritySource;
}

const operationalSources: OperationalSourceRegistry = {};

export function registerOperationalSource<K extends keyof OperationalSourceRegistry>(
  kind: K,
  source: OperationalSourceRegistry[K],
): void {
  operationalSources[kind] = source;
}

export function unregisterOperationalSource(kind: keyof OperationalSourceRegistry): void {
  switch (kind) {
    case 'queue':
      delete operationalSources.queue;
      break;
    case 'search':
      delete operationalSources.search;
      break;
    case 'audit':
      delete operationalSources.audit;
      break;
  }
}

export function currentOperationalSources(): OperationalSourceRegistry {
  return operationalSources;
}

export function resetOperationalSources(): void {
  delete operationalSources.queue;
  delete operationalSources.search;
  delete operationalSources.audit;
}
