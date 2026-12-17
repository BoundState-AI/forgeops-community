// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { KEYWORD_SEARCH_BUDGET_MS } from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import { InMemorySearchStore } from './in-memory-search.store';
import { runSearchBenchmark } from './search-benchmark.harness';
import { buildSyntheticSearchCorpus } from './synthetic-search-corpus';

describe('M4.2: search benchmark harness', () => {
  it('classifies in-process timings as environment-limited and retains Postgres FTS', async () => {
    const corpus = buildSyntheticSearchCorpus({ workItemCount: 200 });
    const report = await runSearchBenchmark({
      store: new InMemorySearchStore(corpus),
      organizationId: corpus.organizationId,
      corpusWorkItems: corpus.documents.length,
      now: () => new Date('2026-08-16T12:00:00.000Z'),
      warmupIterations: 1,
      timedIterations: 4,
    });

    expect(report.backendDecision).toBe('RETAIN_POSTGRES_FTS');
    expect(report.openSearchIntroduced).toBe(false);
    expect(
      report.measurements.every((measurement) => measurement.evidence === 'ENVIRONMENT_LIMITED'),
    ).toBe(true);
    expect(report.measurements.every((measurement) => measurement.backend === 'POSTGRES_FTS')).toBe(
      true,
    );
    expect(
      report.targets.find((target) => target.target.id === 'active-work-items')?.evidence,
    ).toBe('ENVIRONMENT_LIMITED');
    expect(
      report.targets.find((target) => target.target.id === 'concurrent-sessions'),
    ).toMatchObject({
      evidence: 'ENVIRONMENT_LIMITED',
      observedQuantity: null,
    });
    expect(report.targets.find((target) => target.target.id === 'active-users')).toMatchObject({
      evidence: 'PENDING',
      observedQuantity: null,
    });
    expect(report.targets.find((target) => target.target.id === 'bulk-import')?.evidence).toBe(
      'PENDING',
    );
    expect(report.targets.filter((target) => target.evidence === 'PENDING').length).toBeGreaterThan(
      0,
    );

    const concurrent = report.measurements.find(
      (measurement) => measurement.metric === 'KEYWORD_SEARCH_CONCURRENT_P95',
    );
    expect(concurrent?.iterations).toBeGreaterThan(1);
    expect(concurrent?.concurrency).toBe(50);
    expect(concurrent?.notes).toMatch(/Per-query keyword latency p95/i);
  });

  it('records one in-memory sample per concurrent query, not one batch wall-clock', async () => {
    let tick = 0n;
    const corpus = buildSyntheticSearchCorpus({ workItemCount: 20 });
    const report = await runSearchBenchmark({
      store: new InMemorySearchStore(corpus),
      organizationId: corpus.organizationId,
      corpusWorkItems: corpus.documents.length,
      warmupIterations: 0,
      timedIterations: 2,
      clock: {
        now: () => {
          tick += 1_000_000n;
          return tick;
        },
      },
      now: () => new Date('2026-08-16T12:00:00.000Z'),
    });

    const concurrent = report.measurements.find(
      (measurement) => measurement.metric === 'KEYWORD_SEARCH_CONCURRENT_P95',
    );
    expect(concurrent?.evidence).toBe('ENVIRONMENT_LIMITED');
    expect(concurrent?.iterations).toBe(50);
    expect(concurrent?.observedMs).toBeLessThan(KEYWORD_SEARCH_BUDGET_MS);
    expect(report.backendDecision).toBe('RETAIN_POSTGRES_FTS');
    expect(
      report.targets.find((target) => target.target.id === 'active-work-items')?.evidence,
    ).toBe('ENVIRONMENT_LIMITED');
  });

  it('records only a safe failure code when a measurement cannot complete', async () => {
    const codedFailure = await runSearchBenchmark({
      store: {
        query: async () => Promise.reject({ code: 'P2024', message: 'credential-like detail' }),
      },
      organizationId: '0190f042-0000-7000-8000-000000000001',
      corpusWorkItems: 10_000,
      livePath: true,
      warmupIterations: 0,
      timedIterations: 1,
    });
    expect(codedFailure.measurements.every((measurement) => /P2024/u.test(measurement.notes))).toBe(
      true,
    );
    expect(JSON.stringify(codedFailure)).not.toContain('credential-like detail');

    const uncodedFailure = await runSearchBenchmark({
      store: { query: async () => Promise.reject(new Error('private detail')) },
      organizationId: '0190f042-0000-7000-8000-000000000001',
      corpusWorkItems: 10_000,
      livePath: true,
      warmupIterations: 0,
      timedIterations: 1,
    });
    expect(
      uncodedFailure.measurements.every((measurement) =>
        /Failure code unavailable/u.test(measurement.notes),
      ),
    ).toBe(true);
    expect(JSON.stringify(uncodedFailure)).not.toContain('private detail');
  });

  it('does not count a fail-closed rebuilding page as measured FTS evidence', async () => {
    const corpus = buildSyntheticSearchCorpus({ workItemCount: 200 });
    const report = await runSearchBenchmark({
      store: new InMemorySearchStore(corpus, 'REBUILDING'),
      organizationId: corpus.organizationId,
      corpusWorkItems: corpus.documents.length,
      livePath: true,
      warmupIterations: 1,
      timedIterations: 2,
    });

    expect(
      report.measurements.every(
        (measurement) =>
          measurement.evidence === 'ENVIRONMENT_LIMITED' &&
          measurement.observedMs === null &&
          measurement.iterations === 0 &&
          /INDEX_NOT_READY/u.test(measurement.notes),
      ),
    ).toBe(true);
    expect(report.backendDecision).toBe('RETAIN_POSTGRES_FTS');
  });
});
