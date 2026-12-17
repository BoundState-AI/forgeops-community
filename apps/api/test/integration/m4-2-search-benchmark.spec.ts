// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { KEYWORD_SEARCH_BUDGET_MS } from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { measureLiveSearchPath } from '../../src/search/search-benchmark.live';

const describeWithDatabase = process.env['DATABASE_URL'] ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let prisma: PrismaService;

beforeAll(() => {
  if (!process.env['DATABASE_URL']) {
    return;
  }
  prisma = new PrismaService();
});

afterAll(async () => {
  await prisma?.$disconnect();
});

describeWithDatabase('M4.2: live Postgres FTS search path', () => {
  it('measures keyword search on the seeded corpus and retains FTS when under budget', async () => {
    const report = await measureLiveSearchPath({
      prisma,
      warmupIterations: 1,
      timedIterations: 5,
    });
    const keyword = report.measurements.find(
      (measurement) => measurement.metric === 'KEYWORD_SEARCH_P95',
    );
    const concurrent = report.measurements.find(
      (measurement) => measurement.metric === 'KEYWORD_SEARCH_CONCURRENT_P95',
    );

    expect(keyword?.evidence).toBe('MEASURED');
    expect(keyword?.backend).toBe('POSTGRES_FTS');
    expect(keyword?.observedMs).not.toBeNull();
    expect(keyword?.observedMs ?? Number.POSITIVE_INFINITY).toBeLessThan(KEYWORD_SEARCH_BUDGET_MS);
    expect(keyword?.iterations).toBe(5);
    expect(concurrent?.iterations).toBe(50);
    expect(concurrent?.notes).toMatch(/Per-query keyword latency p95/i);
    expect(report.backendDecision).toBe('RETAIN_POSTGRES_FTS');
    expect(report.openSearchIntroduced).toBe(false);
    expect(report.targets.find((target) => target.target.id === 'active-users')).toMatchObject({
      evidence: 'PENDING',
      observedQuantity: null,
    });
    expect(report.targets.find((target) => target.target.id === 'bulk-import')?.evidence).toBe(
      'PENDING',
    );
    expect(
      report.targets.find((target) => target.target.id === 'concurrent-sessions'),
    ).toMatchObject({
      evidence: 'ENVIRONMENT_LIMITED',
      observedQuantity: null,
    });
    expect(
      report.targets.find((target) => target.target.id === 'concurrent-sessions')?.notes,
    ).toMatch(/authenticated workload/i);
  });
});
