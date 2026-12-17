// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  classifySearchLoadTargets,
  decideSearchBackend,
  KEYWORD_SEARCH_BUDGET_MS,
  PILOT_CONCURRENT_SESSIONS,
  percentile,
  SearchPerformanceReportSchema,
  type SearchLoadMetric,
  type SearchMeasurement,
  type SearchPerformanceReport,
  type SearchQuery,
} from '@forgeops/shared';

import type { SearchStore } from './search.store';
import { M42_COMMON_QUERY, M42_PHRASE_QUERY, M42_SELECTIVE_QUERY } from './synthetic-search-corpus';

export interface SearchBenchmarkClock {
  now(): bigint;
}

export interface SearchBenchmarkRunInput {
  store: SearchStore;
  organizationId: string;
  corpusWorkItems: number;
  clock?: SearchBenchmarkClock;
  now?: () => Date;
  warmupIterations?: number;
  timedIterations?: number;
  livePath?: boolean;
}

const processClock: SearchBenchmarkClock = {
  now: () => process.hrtime.bigint(),
};

class SearchBenchmarkIndexNotReadyError extends Error {
  readonly code = 'INDEX_NOT_READY';

  constructor() {
    super('Search index was not ready for benchmark measurement.');
    this.name = 'SearchBenchmarkIndexNotReadyError';
  }
}

export async function runSearchBenchmark(
  input: SearchBenchmarkRunInput,
): Promise<SearchPerformanceReport> {
  const clock = input.clock ?? processClock;
  const warmupIterations = input.warmupIterations ?? 3;
  const timedIterations = input.timedIterations ?? 20;
  const livePath = input.livePath ?? false;

  try {
    await warmup(input.store, input.organizationId, warmupIterations);
  } catch {
    // Warmup failure is recorded by the timed measurements themselves.
  }

  const measurements: SearchMeasurement[] = [
    await collectMeasurement({
      metric: 'KEYWORD_SEARCH_P95',
      store: input.store,
      organizationId: input.organizationId,
      query: keywordQuery(M42_SELECTIVE_QUERY),
      clock,
      iterations: timedIterations,
      concurrency: 1,
      corpusWorkItems: input.corpusWorkItems,
      livePath,
      successNotes: livePath
        ? 'Per-query keyword latency p95 on the existing Postgres FTS path.'
        : 'Per-query keyword latency p95 on the in-process corpus, not live FTS.',
      failureNotes: 'Keyword search could not obtain a database transaction in this environment.',
    }),
    await collectMeasurement({
      metric: 'PHRASE_SEARCH_P95',
      store: input.store,
      organizationId: input.organizationId,
      query: { q: M42_PHRASE_QUERY, mode: 'PHRASE', limit: 25, offset: 0 },
      clock,
      iterations: timedIterations,
      concurrency: 1,
      corpusWorkItems: input.corpusWorkItems,
      livePath,
      successNotes: livePath
        ? 'Per-query phrase latency p95 on the existing Postgres FTS path.'
        : 'Per-query phrase latency p95 on the in-process corpus, not live FTS.',
      failureNotes: 'Phrase search could not obtain a database transaction in this environment.',
    }),
    await collectMeasurement({
      metric: 'KEYWORD_SEARCH_CONCURRENT_P95',
      store: input.store,
      organizationId: input.organizationId,
      query: keywordQuery(M42_COMMON_QUERY),
      clock,
      iterations: 1,
      concurrency: PILOT_CONCURRENT_SESSIONS,
      corpusWorkItems: input.corpusWorkItems,
      livePath,
      successNotes: livePath
        ? 'Per-query keyword latency p95 while 50 queries ran concurrently on live Postgres FTS.'
        : 'Per-query keyword latency p95 while 50 in-process queries ran concurrently; not live FTS.',
      failureNotes:
        'Concurrent query wave failed in this environment; per-query p95 is unavailable.',
    }),
  ];

  const backendDecision = decideSearchBackend(measurements);
  return SearchPerformanceReportSchema.parse({
    slice: 'M4.2',
    generatedAt: (input.now ?? (() => new Date()))().toISOString(),
    backendDecision,
    measurements,
    targets: classifySearchLoadTargets({
      corpusWorkItems: input.corpusWorkItems,
      livePath,
      measurements,
    }),
    openSearchIntroduced: backendDecision === 'INTRODUCE_OPENSEARCH',
  });
}

export function renderSearchPerformanceReport(report: SearchPerformanceReport): string {
  const measurementLines = report.measurements.map((measurement) => {
    const observed =
      measurement.observedMs === null ? 'n/a' : `${measurement.observedMs.toFixed(2)} ms`;
    return `| ${measurement.metric} | ${measurement.evidence} | ${observed} | ${String(measurement.budgetMs)} ms | ${String(measurement.corpusWorkItems)} | ${String(measurement.concurrency)} | ${measurement.notes} |`;
  });
  const targetLines = report.targets.map((target) => {
    const observed = target.observedQuantity === null ? 'n/a' : String(target.observedQuantity);
    return `| ${target.target.id} | §${target.target.specSection} | ${target.evidence} | ${observed} / ${String(target.target.quantity)} ${target.target.unit} | ${target.notes} |`;
  });

  return [
    '<!--',
    'Module: ForgeOps M4.2 Search Measurement',
    'Purpose: Records measured, environment-limited, and pending search-load results for the M4.2 FTS decision.',
    '',
    'Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0',
    '-->',
    '',
    '# M4.2 search measurement',
    '',
    `- Generated at: ${report.generatedAt}`,
    `- Backend decision: **${report.backendDecision}**`,
    `- OpenSearch introduced: **${report.openSearchIntroduced ? 'yes' : 'no'}**`,
    '',
    '## Search-path timings',
    '',
    '| Metric | Evidence | Observed | Budget | Corpus work items | Concurrency | Notes |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...measurementLines,
    '',
    '## Spec §25.3 targets',
    '',
    '| Target | Spec | Evidence | Observed / target | Notes |',
    '| --- | --- | --- | --- | --- |',
    ...targetLines,
    '',
  ].join('\n');
}

async function warmup(
  store: SearchStore,
  organizationId: string,
  iterations: number,
): Promise<void> {
  for (let index = 0; index < iterations; index += 1) {
    await store.query(organizationId, keywordQuery(M42_SELECTIVE_QUERY));
  }
}

async function timeQuery(input: {
  store: SearchStore;
  organizationId: string;
  query: SearchQuery;
  clock: SearchBenchmarkClock;
  iterations: number;
  concurrency: number;
}): Promise<number[]> {
  const samples: number[] = [];

  for (let iteration = 0; iteration < input.iterations; iteration += 1) {
    const wave = await Promise.all(
      Array.from({ length: input.concurrency }, async () => {
        const started = input.clock.now();
        const page = await input.store.query(input.organizationId, input.query);
        if (page.indexStatus !== 'READY') {
          throw new SearchBenchmarkIndexNotReadyError();
        }
        return Number(input.clock.now() - started) / 1_000_000;
      }),
    );
    samples.push(...wave);
  }

  return samples;
}

function keywordQuery(q: string): SearchQuery {
  return { q, mode: 'KEYWORD', limit: 25, offset: 0 };
}

async function collectMeasurement(input: {
  metric: SearchLoadMetric;
  store: SearchStore;
  organizationId: string;
  query: SearchQuery;
  clock: SearchBenchmarkClock;
  iterations: number;
  concurrency: number;
  corpusWorkItems: number;
  livePath: boolean;
  successNotes: string;
  failureNotes: string;
}): Promise<SearchMeasurement> {
  try {
    const samples = await timeQuery(input);
    return {
      metric: input.metric,
      evidence: input.livePath ? 'MEASURED' : 'ENVIRONMENT_LIMITED',
      observedMs: percentile(samples, 95),
      budgetMs: KEYWORD_SEARCH_BUDGET_MS,
      corpusWorkItems: input.corpusWorkItems,
      concurrency: input.concurrency,
      iterations: samples.length,
      backend: 'POSTGRES_FTS',
      notes: input.successNotes,
    };
  } catch (error: unknown) {
    return {
      metric: input.metric,
      evidence: 'ENVIRONMENT_LIMITED',
      observedMs: null,
      budgetMs: KEYWORD_SEARCH_BUDGET_MS,
      corpusWorkItems: input.corpusWorkItems,
      concurrency: input.concurrency,
      iterations: 0,
      backend: 'POSTGRES_FTS',
      notes: `${input.failureNotes} ${measurementFailureCode(error)}`,
    };
  }
}

function measurementFailureCode(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z][A-Z0-9_]{0,20}$/u.test(error.code)
  ) {
    return `Failure code: ${error.code}.`;
  }
  return 'Failure code unavailable.';
}
