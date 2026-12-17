// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InMemoryTelemetryAdapter } from '../common/observability/in-memory.adapter';
import {
  ForgeOpsTelemetryRuntime,
  installTelemetryRuntime,
  resetTelemetryRuntime,
} from '../common/observability/telemetry.runtime';
import type { NotificationDispatcher, DispatchBatchResult } from './prisma-notification.dispatcher';
import { NotificationDispatchWorker } from './notification-dispatch.worker';

const idleResult: DispatchBatchResult = {
  claimedJobs: 0,
  deliveredNotifications: 0,
  skippedEvents: 0,
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  resetTelemetryRuntime();
});

describe('NotificationDispatchWorker', () => {
  it('does not start when explicitly disabled', async () => {
    vi.stubEnv('FORGEOPS_NOTIFICATIONS_WORKER_ENABLED', 'false');
    const dispatcher: NotificationDispatcher = {
      dispatchPending: vi.fn().mockResolvedValue(idleResult),
    };
    const worker = new NotificationDispatchWorker(dispatcher);

    worker.onModuleInit();
    await worker.onModuleDestroy();

    expect(dispatcher.dispatchPending).not.toHaveBeenCalled();
  });

  it('runs an initial dispatch and cleans up its poller', async () => {
    vi.stubEnv('FORGEOPS_NOTIFICATIONS_WORKER_ENABLED', 'true');
    const dispatcher: NotificationDispatcher = {
      dispatchPending: vi.fn().mockResolvedValue(idleResult),
    };
    const worker = new NotificationDispatchWorker(dispatcher);

    worker.onModuleInit();
    await vi.waitFor(() => expect(dispatcher.dispatchPending).toHaveBeenCalledTimes(1));
    await worker.onModuleDestroy();

    expect(dispatcher.dispatchPending).toHaveBeenCalledTimes(1);
  });

  it('creates a correlated root span for a background dispatch batch', async () => {
    vi.stubEnv('FORGEOPS_NOTIFICATIONS_WORKER_ENABLED', 'true');
    const sink = new InMemoryTelemetryAdapter();
    installTelemetryRuntime(new ForgeOpsTelemetryRuntime(sink));
    const dispatcher: NotificationDispatcher = {
      dispatchPending: vi.fn().mockResolvedValue(idleResult),
    };
    const worker = new NotificationDispatchWorker(dispatcher);

    worker.onModuleInit();
    await vi.waitFor(() =>
      expect(sink.signals.some((signal) => signal.signal === 'span')).toBe(true),
    );
    await worker.onModuleDestroy();

    const span = sink.signals.find((signal) => signal.signal === 'span');
    expect(span?.correlationId).toEqual(expect.any(String));
    expect(span?.traceId).toBe(span?.correlationId);
    if (span?.signal === 'span') {
      expect(span.parentSpanId).toBeNull();
    }
  });
});
