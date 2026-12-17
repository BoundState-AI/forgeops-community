// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import { correlationStorage, currentSpanId } from '../correlation/correlation-context';
import { InMemoryTelemetryAdapter } from './in-memory.adapter';
import { ForgeOpsTelemetryRuntime } from './telemetry.runtime';

const correlationId = '0190f000-0000-7000-8000-000000000099';

describe('M4.1: structured logs, metrics, and traces share one correlation context', () => {
  it('attaches correlation, trace, and span identifiers to every signal', () => {
    const sink = new InMemoryTelemetryAdapter();
    const runtime = new ForgeOpsTelemetryRuntime(sink);

    correlationStorage.run(
      { correlationId, traceId: correlationId, spanId: '0190f000-0000-7000-8000-000000000100' },
      () => {
        runtime.log('http_request', {
          method: 'GET',
          path: '/api/v1/health/live',
          statusCode: 200,
        });
        runtime.increment('forgeops.http.requests', 1, { method: 'GET' });
        runtime.startSpan('http.server', { method: 'GET' }).end('OK');
      },
    );

    expect(sink.signals).toHaveLength(3);
    for (const signal of sink.signals.slice(0, 2)) {
      expect(signal.correlationId).toBe(correlationId);
      expect(signal.traceId).toBe(correlationId);
      expect(signal.spanId).toBe('0190f000-0000-7000-8000-000000000100');
    }
    const span = sink.signals[2];
    expect(span?.signal).toBe('span');
    if (span?.signal === 'span') {
      expect(span.correlationId).toBe(correlationId);
      expect(span.traceId).toBe(correlationId);
      expect(span.spanId).not.toBe('0190f000-0000-7000-8000-000000000100');
      expect(span.parentSpanId).toBe('0190f000-0000-7000-8000-000000000100');
    }
  });

  it('installs nested span context for operation signals and restores each parent', () => {
    const sink = new InMemoryTelemetryAdapter();
    const runtime = new ForgeOpsTelemetryRuntime(sink);

    correlationStorage.run({ correlationId, traceId: correlationId }, () => {
      const requestSpan = runtime.startSpan('http.server');
      const requestSpanId = currentSpanId();
      expect(requestSpanId).toEqual(expect.any(String));
      runtime.log('http_request', { method: 'GET', path: '/api/v1/health/live' });

      const providerSpan = runtime.startSpan('ai.provider.execute');
      const providerSpanId = currentSpanId();
      expect(providerSpanId).toEqual(expect.any(String));
      expect(providerSpanId).not.toBe(requestSpanId);
      runtime.log('ai_execution', { task: 'SYNTHETIC_TEST' });

      providerSpan.end('OK');
      expect(currentSpanId()).toBe(requestSpanId);
      requestSpan.end('OK');
      expect(currentSpanId()).toBeNull();
    });

    const requestLog = sink.signals.find(
      (signal) => signal.signal === 'log' && signal.event === 'http_request',
    );
    const aiLog = sink.signals.find(
      (signal) => signal.signal === 'log' && signal.event === 'ai_execution',
    );
    const spans = sink.signals.filter((signal) => signal.signal === 'span');
    const requestSpan = spans.find(
      (signal) => signal.signal === 'span' && signal.name === 'http.server',
    );
    const providerSpan = spans.find(
      (signal) => signal.signal === 'span' && signal.name === 'ai.provider.execute',
    );

    expect(requestLog?.spanId).toBe(requestSpan?.spanId);
    expect(aiLog?.spanId).toBe(providerSpan?.spanId);
    if (requestSpan?.signal === 'span' && providerSpan?.signal === 'span') {
      expect(requestSpan.parentSpanId).toBeNull();
      expect(providerSpan.parentSpanId).toBe(requestSpan.spanId);
    }
  });

  it('drops unsafe attributes and still lets the caller continue', () => {
    const sink = new InMemoryTelemetryAdapter();
    const runtime = new ForgeOpsTelemetryRuntime(sink);

    runtime.log('http_request', { prompt: 'do not emit this' });

    expect(
      sink.signals.some((signal) => signal.signal === 'log' && signal.event === 'http_request'),
    ).toBe(false);
    expect(
      sink.signals.some(
        (signal) => signal.signal === 'log' && signal.event === 'telemetry_dropped',
      ),
    ).toBe(true);
    expect(runtime.snapshot().requestRate).toBe(0);
  });

  it('degrades when the sink throws instead of failing the caller', () => {
    const runtime = new ForgeOpsTelemetryRuntime({
      emit: () => {
        throw new Error('sink unavailable');
      },
    });

    expect(() =>
      runtime.log('http_request', { method: 'GET', path: '/api/v1/health/live' }),
    ).not.toThrow();
  });

  it('aggregates queue, search, job, AI, and audit dashboard fields', () => {
    const runtime = new ForgeOpsTelemetryRuntime(new InMemoryTelemetryAdapter());
    runtime.increment('forgeops.http.requests', 2);
    runtime.increment('forgeops.http.errors', 1);
    runtime.record('forgeops.http.duration_ms', 20, 'histogram');
    runtime.gauge('forgeops.queue.depth', 4);
    runtime.gauge('forgeops.search.index.lag_ms', 1500);
    runtime.increment('forgeops.job.failures', 1);
    runtime.increment('forgeops.ai.cost', 0.25);
    runtime.record('forgeops.ai.latency_ms', 40, 'histogram');
    runtime.gauge('forgeops.audit.integrity', 1);

    const snapshot = runtime.snapshot();
    expect(snapshot.requestRate).toBe(2);
    expect(snapshot.errorRate).toBe(1);
    expect(snapshot.latencyMs).toBe(20);
    expect(snapshot.queueDepth).toBe(4);
    expect(snapshot.searchIndexLagMs).toBe(1500);
    expect(snapshot.failedJobs).toBe(1);
    expect(snapshot.aiCost).toBe(0.25);
    expect(snapshot.aiLatencyMs).toBe(40);
    expect(snapshot.auditIntegrity).toBe('ok');
  });

  it('calculates request and error rates from interval deltas', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime('2026-08-16T18:00:00.000Z');
      const runtime = new ForgeOpsTelemetryRuntime(new InMemoryTelemetryAdapter());
      runtime.increment('forgeops.http.requests', 100);
      runtime.increment('forgeops.http.errors', 20);

      vi.advanceTimersByTime(2000);
      const active = runtime.snapshot();
      expect(active.requestRate).toBe(50);
      expect(active.errorRate).toBe(10);

      vi.advanceTimersByTime(2000);
      const idle = runtime.snapshot();
      expect(idle.requestRate).toBe(0);
      expect(idle.errorRate).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
