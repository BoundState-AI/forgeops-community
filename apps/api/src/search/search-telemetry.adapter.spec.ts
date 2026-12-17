// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetOperationalSources } from '../common/observability/telemetry';
import { SearchTelemetryAdapter } from './search-telemetry.adapter';

afterEach(() => {
  resetOperationalSources();
});

describe('M4.1: search-index lag is computed without document content', () => {
  it('returns zero lag when every index is ready and current', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          status: 'READY',
          lag_ms: 800,
          has_stale_permissions: false,
          has_stale_sources: false,
          has_missing_documents: false,
        },
      ]),
    };
    const adapter = new SearchTelemetryAdapter(prisma as never);

    await expect(adapter.snapshotIndexLag()).resolves.toEqual({
      lagMs: 0,
      rebuildingCount: 0,
      indexStatus: 'READY',
    });
  });

  it('uses every fail-closed search drift predicate when calculating lag', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          status: 'READY',
          lag_ms: 50,
          has_stale_permissions: true,
          has_stale_sources: false,
          has_missing_documents: false,
        },
        {
          status: 'READY',
          lag_ms: 1200,
          has_stale_permissions: false,
          has_stale_sources: true,
          has_missing_documents: false,
        },
        {
          status: 'READY',
          lag_ms: 4000,
          has_stale_permissions: false,
          has_stale_sources: false,
          has_missing_documents: true,
        },
      ]),
    };
    const adapter = new SearchTelemetryAdapter(prisma as never);

    await expect(adapter.snapshotIndexLag()).resolves.toEqual({
      lagMs: 4000,
      rebuildingCount: 3,
      indexStatus: 'REBUILDING',
    });
  });
});
