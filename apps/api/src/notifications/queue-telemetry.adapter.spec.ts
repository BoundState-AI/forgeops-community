// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetOperationalSources } from '../common/observability/telemetry';
import { QueueTelemetryAdapter } from './queue-telemetry.adapter';

afterEach(() => {
  resetOperationalSources();
});

describe('M4.1: queue depth and job-failure counts are payload-free', () => {
  it('sums pending and processing jobs as depth', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        { state: 'PENDING', count: 3 },
        { state: 'PROCESSING', count: 2 },
        { state: 'FAILED', count: 1 },
        { state: 'DEAD_LETTER', count: 4 },
        { state: 'SUCCEEDED', count: 9 },
      ]),
    };
    const adapter = new QueueTelemetryAdapter(prisma as never);

    await expect(adapter.snapshotQueueDepth()).resolves.toEqual({
      pendingCount: 3,
      processingCount: 2,
      failedJobCount: 1,
      deadLetterCount: 4,
      queueDepth: 5,
    });
  });
});
