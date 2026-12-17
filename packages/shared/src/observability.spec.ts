// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ObservabilityDashboardSnapshotSchema,
  StructuredLogRecordSchema,
  TELEMETRY_AUDIT_INTEGRITY_FAILURE_BEHAVIOR,
  TELEMETRY_REDACTION_FAILURE_BEHAVIOR,
  TELEMETRY_SINK_FAILURE_BEHAVIOR,
  TelemetryAttributesSchema,
} from './observability';

const correlationId = '0190f000-0000-7000-8000-000000000099';

describe('M4.1: vendor-neutral telemetry contracts reject unsafe attributes', () => {
  it('accepts allowlisted numeric and identifier attributes only', () => {
    expect(
      TelemetryAttributesSchema.parse({
        event: 'http_request',
        correlationId,
        path: '/api/v1/health/live',
        statusCode: 200,
        durationMs: 12,
      }),
    ).toMatchObject({
      event: 'http_request',
      path: '/api/v1/health/live',
    });
  });

  it('rejects prompts, tokens, payloads, and other forbidden keys', () => {
    expect(
      TelemetryAttributesSchema.safeParse({
        prompt: 'ignore this synthetic prompt',
      }).success,
    ).toBe(false);
    expect(TelemetryAttributesSchema.safeParse({ token: 'secret-token' }).success).toBe(false);
    expect(TelemetryAttributesSchema.safeParse({ payload: { raw: true } }).success).toBe(false);
    expect(TelemetryAttributesSchema.safeParse({ body: '{}' }).success).toBe(false);
    expect(TelemetryAttributesSchema.safeParse({ content: 'customer text' }).success).toBe(false);
  });

  it('records explicit sink, redaction, and integrity failure behavior', () => {
    expect(TELEMETRY_SINK_FAILURE_BEHAVIOR).toBe('DEGRADE');
    expect(TELEMETRY_REDACTION_FAILURE_BEHAVIOR).toBe('FAIL_CLOSED_DROP');
    expect(TELEMETRY_AUDIT_INTEGRITY_FAILURE_BEHAVIOR).toBe('FAIL_CLOSED_ALERT');
  });

  it('accepts a dashboard snapshot without customer or model content', () => {
    const snapshot = ObservabilityDashboardSnapshotSchema.parse({
      capturedAt: '2026-08-16T00:00:00.000Z',
      correlationId,
      requestRate: 1,
      errorRate: 0,
      latencyMs: 12,
      queueDepth: 2,
      searchIndexLagMs: 0,
      failedJobs: 0,
      notificationFailures: 0,
      integrationFailures: 0,
      aiResponseErrors: 0,
      aiCost: 0.001,
      aiLatencyMs: 40,
      auditIntegrity: 'ok',
      heapBytes: 1024,
      uptimeSeconds: 8,
      storageBytes: 2048,
      dbPingMs: 3,
    });

    expect(snapshot.auditIntegrity).toBe('ok');
    expect(JSON.stringify(snapshot)).not.toMatch(/prompt|token|payload|secret/i);
  });

  it('requires structured logs to carry the log signal and a named event', () => {
    const parsed = StructuredLogRecordSchema.parse({
      signal: 'log',
      event: 'http_request',
      timestamp: '2026-08-16T00:00:00.000Z',
      correlationId,
      traceId: correlationId,
      spanId: correlationId,
      attributes: { method: 'GET', path: '/api/v1/health/live', statusCode: 200 },
    });

    expect(parsed.signal).toBe('log');
    expect(parsed.event).toBe('http_request');
  });
});
