// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/** Spec §25.2: keyword search under 2 seconds. */
export const KEYWORD_SEARCH_BUDGET_MS = 2_000;

/** Spec §25.2: ordinary API reads under 500 milliseconds at the 95th percentile. */
export const ORDINARY_API_READ_P95_BUDGET_MS = 500;

/** Spec §25.2: ordinary API writes under 1 second at the 95th percentile. */
export const ORDINARY_API_WRITE_P95_BUDGET_MS = 1_000;

/** Spec §25.3: 25 to 150 active users. */
export const PILOT_ACTIVE_USERS_MIN = 25;
export const PILOT_ACTIVE_USERS_MAX = 150;

/** Spec §25.3: 50 concurrent sessions. */
export const PILOT_CONCURRENT_SESSIONS = 50;

/** Spec §25.3: 10,000 active work items. */
export const PILOT_ACTIVE_WORK_ITEMS = 10_000;

/** Spec §25.3: 100,000 total work and relationship records. */
export const PILOT_TOTAL_WORK_AND_RELATIONSHIP_RECORDS = 100_000;

/** Spec §25.3: 5,000 managed requirement records. */
export const PILOT_MANAGED_REQUIREMENT_RECORDS = 5_000;

/** Spec §25.3: 50,000 controlled documents and revisions. */
export const PILOT_CONTROLLED_DOCUMENTS_AND_REVISIONS = 50_000;

/** Spec §25.3: 10 million audit events. */
export const PILOT_AUDIT_EVENTS = 10_000_000;

/** Spec §25.3: 500 GB document and evidence storage. */
export const PILOT_DOCUMENT_EVIDENCE_STORAGE_GB = 500;

/** Spec §25.3: single-standard AI retrieval corpus on the order of thousands of chunks. */
export const PILOT_AI_RETRIEVAL_CHUNKS_ORDER = 1_000;

/** Spec §25.3: bulk import on the order of one standard or one legacy tracker at a time. */
export const PILOT_BULK_IMPORT_BATCH = 1;

export const MeasurementEvidenceKindSchema = z.enum(['MEASURED', 'ENVIRONMENT_LIMITED', 'PENDING']);
export type MeasurementEvidenceKind = z.infer<typeof MeasurementEvidenceKindSchema>;

export const SearchBackendDecisionSchema = z.enum(['RETAIN_POSTGRES_FTS', 'INTRODUCE_OPENSEARCH']);
export type SearchBackendDecision = z.infer<typeof SearchBackendDecisionSchema>;

export const SearchLoadMetricSchema = z.enum([
  'KEYWORD_SEARCH_P95',
  'KEYWORD_SEARCH_CONCURRENT_P95',
  'PHRASE_SEARCH_P95',
  'ORDINARY_API_READ_P95',
  'ORDINARY_API_WRITE_P95',
]);
export type SearchLoadMetric = z.infer<typeof SearchLoadMetricSchema>;

export const SearchLoadTargetSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    specSection: z.enum(['25.2', '25.3']),
    description: z.string().trim().min(1).max(300),
    quantity: z.number().nonnegative(),
    unit: z.string().trim().min(1).max(40),
  })
  .strict();
export type SearchLoadTarget = z.infer<typeof SearchLoadTargetSchema>;

export const SearchMeasurementSchema = z
  .object({
    metric: SearchLoadMetricSchema,
    evidence: MeasurementEvidenceKindSchema,
    observedMs: z.number().nonnegative().nullable(),
    budgetMs: z.number().positive(),
    corpusWorkItems: z.number().int().nonnegative(),
    concurrency: z.number().int().positive(),
    iterations: z.number().int().nonnegative(),
    backend: z.literal('POSTGRES_FTS'),
    notes: z.string().trim().min(1).max(500),
  })
  .strict()
  .superRefine((measurement, context) => {
    if (
      measurement.evidence === 'MEASURED' &&
      (measurement.observedMs === null || measurement.iterations === 0)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['evidence'],
        message: 'Measured evidence requires an observed latency and at least one sample.',
      });
    }

    if (
      measurement.evidence === 'PENDING' &&
      (measurement.observedMs !== null || measurement.iterations !== 0)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['evidence'],
        message: 'Pending evidence cannot contain observed latency samples.',
      });
    }

    if (
      measurement.metric === 'KEYWORD_SEARCH_CONCURRENT_P95' &&
      measurement.evidence === 'MEASURED' &&
      (measurement.concurrency < PILOT_CONCURRENT_SESSIONS ||
        measurement.iterations < measurement.concurrency)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['iterations'],
        message: 'Measured concurrent evidence requires at least one sample per pilot session.',
      });
    }
  });
export type SearchMeasurement = z.infer<typeof SearchMeasurementSchema>;

export const SearchLoadTargetResultSchema = z
  .object({
    target: SearchLoadTargetSchema,
    evidence: MeasurementEvidenceKindSchema,
    observedQuantity: z.number().nonnegative().nullable(),
    notes: z.string().trim().min(1).max(500),
  })
  .strict();
export type SearchLoadTargetResult = z.infer<typeof SearchLoadTargetResultSchema>;

export const SearchPerformanceReportSchema = z
  .object({
    slice: z.literal('M4.2'),
    generatedAt: z.iso.datetime(),
    backendDecision: SearchBackendDecisionSchema,
    measurements: z.array(SearchMeasurementSchema).min(1),
    targets: z.array(SearchLoadTargetResultSchema).min(1),
    openSearchIntroduced: z.boolean(),
  })
  .strict()
  .superRefine((report, context) => {
    if (report.openSearchIntroduced !== (report.backendDecision === 'INTRODUCE_OPENSEARCH')) {
      context.addIssue({
        code: 'custom',
        path: ['openSearchIntroduced'],
        message: 'OpenSearch introduction must match the backend decision.',
      });
    }

    const decided = decideSearchBackend(report.measurements);
    if (report.backendDecision !== decided) {
      context.addIssue({
        code: 'custom',
        path: ['backendDecision'],
        message: 'Backend decision must match decideSearchBackend(measurements).',
      });
    }
  });
export type SearchPerformanceReport = z.infer<typeof SearchPerformanceReportSchema>;

export const SPEC_25_3_LOAD_TARGETS: readonly SearchLoadTarget[] = [
  {
    id: 'active-users',
    specSection: '25.3',
    description: '25 to 150 active users',
    quantity: PILOT_ACTIVE_USERS_MAX,
    unit: 'users',
  },
  {
    id: 'concurrent-sessions',
    specSection: '25.3',
    description: '50 concurrent sessions',
    quantity: PILOT_CONCURRENT_SESSIONS,
    unit: 'sessions',
  },
  {
    id: 'active-work-items',
    specSection: '25.3',
    description: '10,000 active work items',
    quantity: PILOT_ACTIVE_WORK_ITEMS,
    unit: 'work-items',
  },
  {
    id: 'work-and-relationship-records',
    specSection: '25.3',
    description: '100,000 total work and relationship records',
    quantity: PILOT_TOTAL_WORK_AND_RELATIONSHIP_RECORDS,
    unit: 'records',
  },
  {
    id: 'managed-requirements',
    specSection: '25.3',
    description: '5,000 managed requirement records',
    quantity: PILOT_MANAGED_REQUIREMENT_RECORDS,
    unit: 'requirements',
  },
  {
    id: 'controlled-documents',
    specSection: '25.3',
    description: '50,000 controlled documents and revisions',
    quantity: PILOT_CONTROLLED_DOCUMENTS_AND_REVISIONS,
    unit: 'documents',
  },
  {
    id: 'audit-events',
    specSection: '25.3',
    description: '10 million audit events',
    quantity: PILOT_AUDIT_EVENTS,
    unit: 'events',
  },
  {
    id: 'document-evidence-storage',
    specSection: '25.3',
    description: '500 GB document and evidence storage',
    quantity: PILOT_DOCUMENT_EVIDENCE_STORAGE_GB,
    unit: 'GB',
  },
  {
    id: 'ai-retrieval-chunks',
    specSection: '25.3',
    description: 'single-standard AI retrieval corpus on the order of thousands of chunks',
    quantity: PILOT_AI_RETRIEVAL_CHUNKS_ORDER,
    unit: 'chunks',
  },
  {
    id: 'bulk-import',
    specSection: '25.3',
    description: 'bulk import on the order of one standard or one legacy tracker at a time',
    quantity: PILOT_BULK_IMPORT_BATCH,
    unit: 'import',
  },
];

export function measuredKeywordSearchMissesBudget(measurement: SearchMeasurement): boolean {
  return (
    measurement.metric === 'KEYWORD_SEARCH_P95' &&
    measurement.evidence === 'MEASURED' &&
    measurement.observedMs !== null &&
    measurement.observedMs >= measurement.budgetMs
  );
}

/**
 * OpenSearch is introduced only when a measured keyword-search result misses
 * Spec §25.2. Environment-limited or pending results cannot authorize a new
 * search backend.
 */
export function decideSearchBackend(
  measurements: readonly SearchMeasurement[],
): SearchBackendDecision {
  return measurements.some(measuredKeywordSearchMissesBudget)
    ? 'INTRODUCE_OPENSEARCH'
    : 'RETAIN_POSTGRES_FTS';
}

export function classifySearchLoadTargets(input: {
  corpusWorkItems: number;
  livePath: boolean;
  measurements: readonly SearchMeasurement[];
}): SearchLoadTargetResult[] {
  const concurrent = input.measurements.find(
    (measurement) => measurement.metric === 'KEYWORD_SEARCH_CONCURRENT_P95',
  );
  const concurrentQueriesMeasured =
    concurrent?.evidence === 'MEASURED' &&
    concurrent.observedMs !== null &&
    concurrent.concurrency >= PILOT_CONCURRENT_SESSIONS &&
    concurrent.iterations >= concurrent.concurrency;

  return SPEC_25_3_LOAD_TARGETS.map((target) => {
    if (target.id === 'active-work-items') {
      const reachedPilot = input.corpusWorkItems >= PILOT_ACTIVE_WORK_ITEMS;
      return {
        target,
        evidence: input.livePath && reachedPilot ? 'MEASURED' : 'ENVIRONMENT_LIMITED',
        observedQuantity: input.corpusWorkItems,
        notes:
          input.livePath && reachedPilot
            ? 'Live FTS corpus reached the pilot active work-item count.'
            : reachedPilot
              ? 'In-process corpus reached the pilot count; this is not the live FTS path.'
              : 'Local run used a smaller corpus than the 10,000-item pilot target.',
      };
    }
    if (target.id === 'concurrent-sessions') {
      return {
        target,
        evidence: 'ENVIRONMENT_LIMITED',
        observedQuantity: null,
        notes: concurrentQueriesMeasured
          ? 'Fifty FTS queries completed concurrently, but no 50-session authenticated workload was generated.'
          : concurrent?.evidence === 'ENVIRONMENT_LIMITED'
            ? 'Concurrent query wave did not complete; 50 sessions are not marked measured.'
            : 'Fifty concurrent sessions were not executed on the live FTS path.',
      };
    }
    if (target.id === 'active-users') {
      return {
        target,
        evidence: 'PENDING',
        observedQuantity: null,
        notes: 'No 25-150 signed-in users or search principals were generated in this slice.',
      };
    }
    if (target.id === 'work-and-relationship-records') {
      return pendingTarget(
        target,
        `Relationship-record scale (${String(PILOT_TOTAL_WORK_AND_RELATIONSHIP_RECORDS)}) is outside the current work-item FTS path.`,
      );
    }
    if (target.id === 'managed-requirements') {
      return pendingTarget(
        target,
        `Requirement search (${String(PILOT_MANAGED_REQUIREMENT_RECORDS)} records) is not on the M1.5c work-item FTS path.`,
      );
    }
    if (target.id === 'controlled-documents') {
      return pendingTarget(
        target,
        `Document/revision search (${String(PILOT_CONTROLLED_DOCUMENTS_AND_REVISIONS)}) is not on the current FTS path.`,
      );
    }
    if (target.id === 'audit-events') {
      return pendingTarget(
        target,
        `Audit-event volume (${String(PILOT_AUDIT_EVENTS)}) is not a search-index measurement.`,
      );
    }
    if (target.id === 'document-evidence-storage') {
      return pendingTarget(
        target,
        `Object storage (${String(PILOT_DOCUMENT_EVIDENCE_STORAGE_GB)} GB) is not a search-index measurement.`,
      );
    }
    if (target.id === 'ai-retrieval-chunks') {
      return pendingTarget(
        target,
        `AI retrieval chunk scale (order ${String(PILOT_AI_RETRIEVAL_CHUNKS_ORDER)}) is owned by retrieval, not work-item FTS.`,
      );
    }
    return pendingTarget(
      target,
      'Bulk import of one standard or legacy tracker was not executed in this search slice.',
    );
  });
}

function pendingTarget(target: SearchLoadTarget, notes: string): SearchLoadTargetResult {
  return {
    target,
    evidence: 'PENDING',
    observedQuantity: null,
    notes,
  };
}

export function percentile(samples: readonly number[], p: number): number {
  if (samples.length === 0) {
    throw new Error('Cannot compute a percentile of an empty sample set.');
  }
  if (p < 0 || p > 100) {
    throw new Error('Percentile must be between 0 and 100 inclusive.');
  }

  const ordered = [...samples].sort((left, right) => left - right);
  const index = Math.min(
    ordered.length - 1,
    Math.max(0, Math.ceil((p / 100) * ordered.length) - 1),
  );
  const value = ordered[index];
  if (value === undefined) {
    throw new Error('Percentile index was empty after sorting.');
  }
  return value;
}
