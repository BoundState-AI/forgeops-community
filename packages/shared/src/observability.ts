// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { CorrelationIdSchema } from './audit';

export const TELEMETRY_TRACE_ID_HEADER = 'x-trace-id';

export const TelemetrySignalKindSchema = z.enum(['log', 'metric', 'span']);
export type TelemetrySignalKind = z.infer<typeof TelemetrySignalKindSchema>;

export const TelemetryFailureBehaviorSchema = z.enum([
  'DEGRADE',
  'FAIL_CLOSED_DROP',
  'FAIL_CLOSED_ALERT',
]);
export type TelemetryFailureBehavior = z.infer<typeof TelemetryFailureBehaviorSchema>;

export const TelemetryMetricNameSchema = z.enum([
  'forgeops.http.requests',
  'forgeops.http.errors',
  'forgeops.http.duration_ms',
  'forgeops.queue.depth',
  'forgeops.search.index.lag_ms',
  'forgeops.job.failures',
  'forgeops.notification.failures',
  'forgeops.integration.failures',
  'forgeops.ai.cost',
  'forgeops.ai.latency_ms',
  'forgeops.ai.token_count',
  'forgeops.ai.response_errors',
  'forgeops.audit.integrity',
  'forgeops.db.ping_ms',
  'forgeops.process.uptime_seconds',
  'forgeops.process.heap_bytes',
  'forgeops.storage.bytes',
  'forgeops.source_intake.reconciled',
  'forgeops.source_intake.multipart_reaped',
  'forgeops.telemetry.dropped',
]);
export type TelemetryMetricName = z.infer<typeof TelemetryMetricNameSchema>;

export const TelemetryLogEventSchema = z.enum([
  'http_request',
  'job_failure',
  'queue_depth',
  'search_index_lag',
  'ai_execution',
  'audit_integrity',
  'security_event',
  'observability_dashboard',
  'telemetry_dropped',
]);
export type TelemetryLogEvent = z.infer<typeof TelemetryLogEventSchema>;

export const TelemetryMetricTypeSchema = z.enum(['counter', 'gauge', 'histogram']);
export type TelemetryMetricType = z.infer<typeof TelemetryMetricTypeSchema>;

export const TelemetrySpanStatusSchema = z.enum(['OK', 'ERROR']);
export type TelemetrySpanStatus = z.infer<typeof TelemetrySpanStatusSchema>;

export const AuditIntegrityStatusSchema = z.enum(['ok', 'failed', 'unknown']);
export type AuditIntegrityStatus = z.infer<typeof AuditIntegrityStatusSchema>;

export const TELEMETRY_SAFE_ATTRIBUTE_KEYS = [
  'event',
  'name',
  'kind',
  'signal',
  'correlationId',
  'traceId',
  'spanId',
  'parentSpanId',
  'method',
  'path',
  'statusCode',
  'durationMs',
  'latencyMs',
  'organizationId',
  'task',
  'providerKind',
  'model',
  'engine',
  'promptTemplateVersion',
  'outcome',
  'failureCode',
  'metricName',
  'metricType',
  'value',
  'unit',
  'currency',
  'queueDepth',
  'pendingCount',
  'processingCount',
  'deadLetterCount',
  'failedJobCount',
  'indexStatus',
  'lagMs',
  'rebuildingCount',
  'eventCount',
  'triggerCount',
  'integrityStatus',
  'promptTokenCount',
  'completionTokenCount',
  'totalTokenCount',
  'costAmount',
  'jobName',
  'jobState',
  'errorCode',
  'errorClass',
  'droppedCount',
  'reason',
  'timestamp',
  'startedAt',
  'endedAt',
  'status',
  'service',
  'component',
  'requestRate',
  'errorRate',
  'notificationFailures',
  'integrationFailures',
  'aiResponseErrors',
  'heapBytes',
  'uptimeSeconds',
  'storageBytes',
  'dbPingMs',
] as const;

export type TelemetrySafeAttributeKey = (typeof TELEMETRY_SAFE_ATTRIBUTE_KEYS)[number];

export const TELEMETRY_FORBIDDEN_ATTRIBUTE_KEYS = [
  'prompt',
  'prompts',
  'token',
  'tokens',
  'authorization',
  'cookie',
  'password',
  'secret',
  'apiKey',
  'apikey',
  'accessToken',
  'refreshToken',
  'idToken',
  'bearer',
  'payload',
  'body',
  'content',
  'raw',
  'input',
  'output',
  'message',
  'details',
  'summary',
  'title',
  'snippet',
  'searchText',
  'q',
  'query',
  'customer',
  'controlled',
  'cui',
  'itar',
] as const;

export const TelemetryAttributeValueSchema = z.union([
  z.string().max(200),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
export type TelemetryAttributeValue = z.infer<typeof TelemetryAttributeValueSchema>;

export const TelemetryAttributesSchema = z
  .record(z.string(), TelemetryAttributeValueSchema)
  .superRefine((value, context) => {
    for (const key of Object.keys(value)) {
      if (!(TELEMETRY_SAFE_ATTRIBUTE_KEYS as readonly string[]).includes(key)) {
        context.addIssue({
          code: 'custom',
          path: [key],
          message: 'Telemetry attributes must use the secret-safe allowlist.',
        });
      }
    }
  });
export type TelemetryAttributes = z.infer<typeof TelemetryAttributesSchema>;

export const TelemetryCorrelationSchema = z.object({
  correlationId: CorrelationIdSchema,
  traceId: CorrelationIdSchema,
  spanId: CorrelationIdSchema,
  parentSpanId: CorrelationIdSchema.nullable(),
});
export type TelemetryCorrelation = z.infer<typeof TelemetryCorrelationSchema>;

export const StructuredLogRecordSchema = z.object({
  signal: z.literal('log'),
  event: TelemetryLogEventSchema,
  timestamp: z.iso.datetime({ offset: true }),
  correlationId: CorrelationIdSchema.nullable(),
  traceId: CorrelationIdSchema.nullable(),
  spanId: CorrelationIdSchema.nullable(),
  attributes: TelemetryAttributesSchema,
});
export type StructuredLogRecord = z.infer<typeof StructuredLogRecordSchema>;

export const MetricRecordSchema = z.object({
  signal: z.literal('metric'),
  name: TelemetryMetricNameSchema,
  type: TelemetryMetricTypeSchema,
  value: z.number().finite(),
  timestamp: z.iso.datetime({ offset: true }),
  correlationId: CorrelationIdSchema.nullable(),
  traceId: CorrelationIdSchema.nullable(),
  spanId: CorrelationIdSchema.nullable(),
  attributes: TelemetryAttributesSchema,
});
export type MetricRecord = z.infer<typeof MetricRecordSchema>;

export const SpanRecordSchema = z.object({
  signal: z.literal('span'),
  name: z.string().trim().min(1).max(120),
  status: TelemetrySpanStatusSchema,
  startedAt: z.iso.datetime({ offset: true }),
  endedAt: z.iso.datetime({ offset: true }),
  durationMs: z.number().finite().nonnegative(),
  correlationId: CorrelationIdSchema.nullable(),
  traceId: CorrelationIdSchema.nullable(),
  spanId: CorrelationIdSchema,
  parentSpanId: CorrelationIdSchema.nullable(),
  attributes: TelemetryAttributesSchema,
});
export type SpanRecord = z.infer<typeof SpanRecordSchema>;

export const TelemetrySignalSchema = z.discriminatedUnion('signal', [
  StructuredLogRecordSchema,
  MetricRecordSchema,
  SpanRecordSchema,
]);
export type TelemetrySignal = z.infer<typeof TelemetrySignalSchema>;

export const ObservabilityDashboardSnapshotSchema = z.object({
  capturedAt: z.iso.datetime({ offset: true }),
  correlationId: CorrelationIdSchema.nullable(),
  requestRate: z.number().finite().nonnegative(),
  errorRate: z.number().finite().nonnegative(),
  latencyMs: z.number().finite().nonnegative(),
  queueDepth: z.number().int().nonnegative(),
  searchIndexLagMs: z.number().finite().nonnegative(),
  failedJobs: z.number().int().nonnegative(),
  notificationFailures: z.number().int().nonnegative(),
  integrationFailures: z.number().int().nonnegative(),
  aiResponseErrors: z.number().int().nonnegative(),
  aiCost: z.number().finite().nonnegative(),
  aiLatencyMs: z.number().finite().nonnegative(),
  auditIntegrity: AuditIntegrityStatusSchema,
  heapBytes: z.number().finite().nonnegative(),
  uptimeSeconds: z.number().finite().nonnegative(),
  storageBytes: z.number().finite().nonnegative(),
  dbPingMs: z.number().finite().nonnegative(),
});
export type ObservabilityDashboardSnapshot = z.infer<typeof ObservabilityDashboardSnapshotSchema>;

export const TELEMETRY_SINK_FAILURE_BEHAVIOR: TelemetryFailureBehavior = 'DEGRADE';
export const TELEMETRY_REDACTION_FAILURE_BEHAVIOR: TelemetryFailureBehavior = 'FAIL_CLOSED_DROP';
export const TELEMETRY_AUDIT_INTEGRITY_FAILURE_BEHAVIOR: TelemetryFailureBehavior =
  'FAIL_CLOSED_ALERT';
