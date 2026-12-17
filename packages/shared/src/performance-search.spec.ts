// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  classifySearchLoadTargets,
  decideSearchBackend,
  KEYWORD_SEARCH_BUDGET_MS,
  PILOT_ACTIVE_WORK_ITEMS,
  PILOT_CONCURRENT_SESSIONS,
  percentile,
  SearchPerformanceReportSchema,
  SPEC_25_3_LOAD_TARGETS,
  type SearchMeasurement,
} from './performance-search';

function measurement(overrides: Partial<SearchMeasurement> = {}): SearchMeasurement {
  return {
    metric: 'KEYWORD_SEARCH_P95',
    evidence: 'MEASURED',
    observedMs: 120,
    budgetMs: KEYWORD_SEARCH_BUDGET_MS,
    corpusWorkItems: PILOT_ACTIVE_WORK_ITEMS,
    concurrency: 1,
    iterations: 20,
    backend: 'POSTGRES_FTS',
    notes: 'Synthetic measured sample.',
    ...overrides,
  };
}

describe('M4.2: performance search contracts', () => {
  it('records every Spec §25.3 validation target', () => {
    expect(SPEC_25_3_LOAD_TARGETS.map((target) => target.id)).toEqual([
      'active-users',
      'concurrent-sessions',
      'active-work-items',
      'work-and-relationship-records',
      'managed-requirements',
      'controlled-documents',
      'audit-events',
      'document-evidence-storage',
      'ai-retrieval-chunks',
      'bulk-import',
    ]);
    expect(SPEC_25_3_LOAD_TARGETS[2]?.quantity).toBe(PILOT_ACTIVE_WORK_ITEMS);
    expect(SPEC_25_3_LOAD_TARGETS[1]?.quantity).toBe(PILOT_CONCURRENT_SESSIONS);
  });

  it('retains Postgres FTS unless a measured keyword-search result misses the §25.2 budget', () => {
    expect(decideSearchBackend([measurement()])).toBe('RETAIN_POSTGRES_FTS');
    expect(
      decideSearchBackend([
        measurement({
          evidence: 'ENVIRONMENT_LIMITED',
          observedMs: KEYWORD_SEARCH_BUDGET_MS + 50,
          notes: 'Local host could not load the pilot corpus.',
        }),
      ]),
    ).toBe('RETAIN_POSTGRES_FTS');
    expect(
      decideSearchBackend([
        measurement({
          evidence: 'PENDING',
          observedMs: null,
          notes: '500 GB storage is not a search-path measurement.',
        }),
      ]),
    ).toBe('RETAIN_POSTGRES_FTS');
    expect(
      decideSearchBackend([
        measurement({
          observedMs: KEYWORD_SEARCH_BUDGET_MS,
          notes: 'Measured keyword search reached the two-second budget.',
        }),
      ]),
    ).toBe('INTRODUCE_OPENSEARCH');
  });

  it('rejects a report that introduces OpenSearch without the matching decision', () => {
    expect(
      SearchPerformanceReportSchema.safeParse({
        slice: 'M4.2',
        generatedAt: '2026-08-16T00:00:00.000Z',
        backendDecision: 'RETAIN_POSTGRES_FTS',
        measurements: [measurement()],
        targets: [
          {
            target: SPEC_25_3_LOAD_TARGETS[0],
            evidence: 'PENDING',
            observedQuantity: null,
            notes: 'Not a search-path measurement.',
          },
        ],
        openSearchIntroduced: true,
      }).success,
    ).toBe(false);
  });

  it('rejects a retained-FTS decision when a measured keyword search misses the budget', () => {
    expect(
      SearchPerformanceReportSchema.safeParse({
        slice: 'M4.2',
        generatedAt: '2026-08-16T00:00:00.000Z',
        backendDecision: 'RETAIN_POSTGRES_FTS',
        measurements: [
          measurement({
            observedMs: KEYWORD_SEARCH_BUDGET_MS,
            notes: 'Measured keyword search reached the two-second budget.',
          }),
        ],
        targets: [
          {
            target: SPEC_25_3_LOAD_TARGETS[0],
            evidence: 'PENDING',
            observedQuantity: null,
            notes: 'Not a search-path measurement.',
          },
        ],
        openSearchIntroduced: false,
      }).success,
    ).toBe(false);
  });

  it('rejects measured evidence without observations and undersampled concurrency', () => {
    expect(
      SearchPerformanceReportSchema.safeParse({
        slice: 'M4.2',
        generatedAt: '2026-08-16T00:00:00.000Z',
        backendDecision: 'RETAIN_POSTGRES_FTS',
        measurements: [measurement({ observedMs: null, iterations: 0 })],
        targets: [
          {
            target: SPEC_25_3_LOAD_TARGETS[0],
            evidence: 'PENDING',
            observedQuantity: null,
            notes: 'Not a search-path measurement.',
          },
        ],
        openSearchIntroduced: false,
      }).success,
    ).toBe(false);

    const undersampled = measurement({
      metric: 'KEYWORD_SEARCH_CONCURRENT_P95',
      concurrency: PILOT_CONCURRENT_SESSIONS,
      iterations: 1,
    });
    expect(
      classifySearchLoadTargets({
        corpusWorkItems: PILOT_ACTIVE_WORK_ITEMS,
        livePath: true,
        measurements: [undersampled],
      }).find((target) => target.target.id === 'concurrent-sessions'),
    ).toMatchObject({ evidence: 'ENVIRONMENT_LIMITED', observedQuantity: null });

    const sampledQueries = measurement({
      metric: 'KEYWORD_SEARCH_CONCURRENT_P95',
      concurrency: PILOT_CONCURRENT_SESSIONS,
      iterations: PILOT_CONCURRENT_SESSIONS,
    });
    expect(
      classifySearchLoadTargets({
        corpusWorkItems: PILOT_ACTIVE_WORK_ITEMS,
        livePath: true,
        measurements: [sampledQueries],
      }).find((target) => target.target.id === 'concurrent-sessions'),
    ).toMatchObject({ evidence: 'ENVIRONMENT_LIMITED', observedQuantity: null });
  });

  it('does not mark 50 sessions or 150 users measured without a completed concurrent wave or user load', () => {
    const targets = classifySearchLoadTargets({
      corpusWorkItems: 1_191,
      livePath: true,
      measurements: [
        measurement({
          metric: 'KEYWORD_SEARCH_CONCURRENT_P95',
          evidence: 'ENVIRONMENT_LIMITED',
          observedMs: null,
          concurrency: PILOT_CONCURRENT_SESSIONS,
          iterations: 0,
          notes: 'Concurrent wave failed.',
        }),
      ],
    });

    expect(targets.find((target) => target.target.id === 'concurrent-sessions')).toMatchObject({
      evidence: 'ENVIRONMENT_LIMITED',
      observedQuantity: null,
    });
    expect(targets.find((target) => target.target.id === 'active-users')).toMatchObject({
      evidence: 'PENDING',
      observedQuantity: null,
    });
    expect(targets.find((target) => target.target.id === 'bulk-import')?.evidence).toBe('PENDING');
  });

  it('computes a deterministic inclusive percentile including p=0', () => {
    expect(percentile([10, 20, 30, 40], 0)).toBe(10);
    expect(percentile([10, 20, 30, 40], 95)).toBe(40);
    expect(percentile([10, 20, 30, 40], 100)).toBe(40);
    expect(percentile([5], 0)).toBe(5);
    expect(percentile([5], 95)).toBe(5);
    expect(() => percentile([], 95)).toThrow(/empty sample set/);
  });
});
