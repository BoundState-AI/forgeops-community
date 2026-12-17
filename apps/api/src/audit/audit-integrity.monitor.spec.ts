// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetOperationalSources } from '../common/observability/telemetry';
import { AuditIntegrityMonitor } from './audit-integrity.monitor';

afterEach(() => {
  resetOperationalSources();
});

describe('M4.1: audit-log integrity monitoring is fail-closed', () => {
  it('reports ok only when both append-only triggers are present', async () => {
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          { tgname: 'activity_events_no_update_delete' },
          { tgname: 'activity_events_no_truncate' },
        ])
        .mockResolvedValueOnce([{ event_count: 12 }]),
    };
    const monitor = new AuditIntegrityMonitor(prisma as never);

    await expect(monitor.inspectIntegrity()).resolves.toEqual({
      integrityStatus: 'ok',
      triggerCount: 2,
      eventCount: 12,
    });
  });

  it('reports failed when a required trigger is missing', async () => {
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ tgname: 'activity_events_no_update_delete' }])
        .mockResolvedValueOnce([{ event_count: 3 }]),
    };
    const monitor = new AuditIntegrityMonitor(prisma as never);

    await expect(monitor.inspectIntegrity()).resolves.toMatchObject({
      integrityStatus: 'failed',
      triggerCount: 1,
    });
  });

  it('treats a missing statistics row as zero events', async () => {
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          { tgname: 'activity_events_no_update_delete' },
          { tgname: 'activity_events_no_truncate' },
        ])
        .mockResolvedValueOnce([]),
    };
    const monitor = new AuditIntegrityMonitor(prisma as never);

    await expect(monitor.inspectIntegrity()).resolves.toMatchObject({
      integrityStatus: 'ok',
      eventCount: 0,
    });
  });

  it('clamps a negative statistics estimate to zero events', async () => {
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          { tgname: 'activity_events_no_update_delete' },
          { tgname: 'activity_events_no_truncate' },
        ])
        .mockResolvedValueOnce([{ event_count: -5 }]),
    };
    const monitor = new AuditIntegrityMonitor(prisma as never);

    await expect(monitor.inspectIntegrity()).resolves.toMatchObject({
      integrityStatus: 'ok',
      eventCount: 0,
    });
  });

  it('fails safe when the statistics estimate is not numeric', async () => {
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          { tgname: 'activity_events_no_update_delete' },
          { tgname: 'activity_events_no_truncate' },
        ])
        .mockResolvedValueOnce([{ event_count: 'not-a-number' }]),
    };
    const monitor = new AuditIntegrityMonitor(prisma as never);

    await expect(monitor.inspectIntegrity()).resolves.toMatchObject({
      integrityStatus: 'ok',
      eventCount: 0,
    });
  });

  it('reports unknown when the integrity query itself fails', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockRejectedValue(new Error('catalog unavailable')),
    };
    const monitor = new AuditIntegrityMonitor(prisma as never);

    await expect(monitor.inspectIntegrity()).resolves.toEqual({
      integrityStatus: 'unknown',
      triggerCount: 0,
      eventCount: 0,
    });
  });
});
