// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InMemoryTelemetryAdapter } from './in-memory.adapter';
import { OperationalTelemetryCollector } from './operational.collector';
import { registerOperationalSource, resetOperationalSources } from './telemetry';
import { ForgeOpsTelemetryRuntime } from './telemetry.runtime';

afterEach(() => {
  resetOperationalSources();
});

describe('M4.1: operational collectors emit queue, search, job, AI, and audit telemetry', () => {
  it('records source snapshots and a dashboard event without payloads', async () => {
    const sink = new InMemoryTelemetryAdapter();
    const runtime = new ForgeOpsTelemetryRuntime(sink);
    registerOperationalSource('queue', {
      snapshotQueueDepth: async () => ({
        pendingCount: 2,
        processingCount: 1,
        failedJobCount: 1,
        deadLetterCount: 1,
        queueDepth: 3,
      }),
    });
    registerOperationalSource('search', {
      snapshotIndexLag: async () => ({
        lagMs: 2500,
        rebuildingCount: 1,
        indexStatus: 'REBUILDING',
      }),
    });
    registerOperationalSource('audit', {
      inspectIntegrity: async () => ({
        integrityStatus: 'ok',
        triggerCount: 2,
        eventCount: 4,
      }),
    });

    const collector = new OperationalTelemetryCollector(
      runtime,
      { $queryRaw: vi.fn().mockResolvedValue([{ storage_bytes: 4096 }]) } as never,
      { ping: vi.fn().mockResolvedValue(undefined) },
    );

    await collector.collect();

    const serialized = JSON.stringify(sink.signals);
    expect(serialized).toContain('forgeops.queue.depth');
    expect(serialized).toContain('forgeops.search.index.lag_ms');
    expect(serialized).toContain('forgeops.audit.integrity');
    expect(serialized).toContain('observability_dashboard');
    expect(serialized).not.toMatch(/prompt|authorization|payload|customer/i);

    const snapshot = runtime.snapshot();
    expect(snapshot.queueDepth).toBe(3);
    expect(snapshot.searchIndexLagMs).toBe(2500);
    expect(snapshot.auditIntegrity).toBe('ok');
    expect(snapshot.failedJobs).toBe(2);
    expect(snapshot.notificationFailures).toBe(2);
  });

  it('isolates a failed source and still emits later source telemetry and a dashboard', async () => {
    const sink = new InMemoryTelemetryAdapter();
    const runtime = new ForgeOpsTelemetryRuntime(sink);
    registerOperationalSource('queue', {
      snapshotQueueDepth: async () => {
        throw new Error('queue source unavailable');
      },
    });
    registerOperationalSource('search', {
      snapshotIndexLag: async () => ({
        lagMs: 10,
        rebuildingCount: 0,
        indexStatus: 'READY',
      }),
    });
    registerOperationalSource('audit', {
      inspectIntegrity: async () => ({
        integrityStatus: 'ok',
        triggerCount: 2,
        eventCount: 1,
      }),
    });

    const collector = new OperationalTelemetryCollector(
      runtime,
      { $queryRaw: vi.fn().mockResolvedValue([{ storage_bytes: 1 }]) } as never,
      { ping: vi.fn().mockResolvedValue(undefined) },
    );

    await expect(collector.collect()).resolves.toBeUndefined();
    expect(
      sink.signals.some(
        (signal) => signal.signal === 'metric' && signal.name === 'forgeops.integration.failures',
      ),
    ).toBe(true);
    expect(
      sink.signals.some(
        (signal) => signal.signal === 'metric' && signal.name === 'forgeops.search.index.lag_ms',
      ),
    ).toBe(true);
    expect(
      sink.signals.some((signal) => signal.signal === 'log' && signal.event === 'audit_integrity'),
    ).toBe(true);
    expect(
      sink.signals.some(
        (signal) => signal.signal === 'log' && signal.event === 'observability_dashboard',
      ),
    ).toBe(true);
    expect(
      sink.signals.some((signal) => signal.signal === 'span' && signal.status === 'ERROR'),
    ).toBe(true);
  });

  it('records a security event when audit integrity is not ok', async () => {
    const sink = new InMemoryTelemetryAdapter();
    const runtime = new ForgeOpsTelemetryRuntime(sink);
    registerOperationalSource('audit', {
      inspectIntegrity: async () => ({
        integrityStatus: 'failed',
        triggerCount: 0,
        eventCount: 0,
      }),
    });

    const collector = new OperationalTelemetryCollector(
      runtime,
      { $queryRaw: vi.fn().mockResolvedValue([{ storage_bytes: 1 }]) } as never,
      { ping: vi.fn().mockResolvedValue(undefined) },
    );

    await collector.collect();

    expect(
      sink.signals.some((signal) => signal.signal === 'log' && signal.event === 'security_event'),
    ).toBe(true);
    expect(runtime.snapshot().auditIntegrity).toBe('failed');
  });
});
