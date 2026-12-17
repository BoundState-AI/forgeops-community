// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  OperationalAnalysisMetricSchema,
  OperationalAnalysisResultSchema,
} from './operational-analysis';

const ORG = '0190f000-0000-7000-8000-000000000001';
const WORK = '0190f000-0000-7000-8000-0000000000c1';

const source = {
  recordKind: 'WORK_ITEM' as const,
  recordId: WORK,
  revisionId: null,
  displayId: 'WORK-000042',
  title: 'Synthetic stalled follow-up',
  detail: 'No state change for 14 days.',
  openPath: `/work/${WORK}`,
};

function empty(key: string, label: string) {
  return {
    key,
    label,
    summary: 'None.',
    count: 0,
    sources: [],
    hasMore: false,
    scanTruncated: false,
  };
}

describe('operational analysis contracts', () => {
  it('rejects a non-zero metric without source records', () => {
    expect(
      OperationalAnalysisMetricSchema.safeParse({
        key: 'STALLED_WORK',
        label: 'Stalled work',
        summary: 'Work has not advanced.',
        count: 1,
        sources: [],
        hasMore: false,
        scanTruncated: false,
      }).success,
    ).toBe(false);
  });

  it('rejects sources without openPath', () => {
    expect(
      OperationalAnalysisMetricSchema.safeParse({
        key: 'STALLED_WORK',
        label: 'Stalled work',
        summary: 'One item.',
        count: 1,
        sources: [{ ...source, openPath: undefined }],
        hasMore: false,
        scanTruncated: false,
      }).success,
    ).toBe(false);
  });

  it('requires all nine metrics on a ready analysis', () => {
    const result = OperationalAnalysisResultSchema.parse({
      organizationId: ORG,
      generatedAt: '2026-08-16T12:00:00.000Z',
      availability: 'READY',
      disclaimer: 'Results are limited to your authorized data.',
      metrics: [
        {
          key: 'STALLED_WORK',
          label: 'Stalled work',
          summary: 'One authorized work item is stalled.',
          count: 1,
          sources: [source],
          hasMore: false,
          scanTruncated: false,
        },
        empty('OWNERSHIP_GAPS', 'Ownership gaps'),
        empty('BOTTLENECK_PATTERNS', 'Bottleneck patterns'),
        empty('REPEATED_REVIEW_FAILURES', 'Repeated review failures'),
        empty('INCONSISTENT_DATES', 'Inconsistent dates'),
        empty('WORKLOAD_IMBALANCE', 'Workload imbalance'),
        empty('LIKELY_SCHEDULE_SLIPPAGE', 'Likely schedule slippage'),
        empty('MISSING_EVIDENCE', 'Missing evidence'),
        empty('CONTRADICTORY_RECORDS', 'Contradictory records'),
      ],
    });
    expect(result.metrics).toHaveLength(9);
  });

  it('rejects contradictory metric counts and incomplete result shapes', () => {
    const baseMetric = {
      key: 'STALLED_WORK' as const,
      label: 'Stalled work',
      summary: 'Bounded findings.',
      count: 0,
      sources: [],
      hasMore: false,
      scanTruncated: false,
    };

    expect(
      OperationalAnalysisMetricSchema.safeParse({
        ...baseMetric,
        sources: [source],
      }).success,
    ).toBe(false);
    expect(
      OperationalAnalysisMetricSchema.safeParse({
        ...baseMetric,
        count: 1,
        sources: [source, { ...source, recordId: ORG }],
      }).success,
    ).toBe(false);
    expect(
      OperationalAnalysisMetricSchema.safeParse({
        ...baseMetric,
        hasMore: true,
      }).success,
    ).toBe(false);

    expect(
      OperationalAnalysisResultSchema.safeParse({
        organizationId: ORG,
        generatedAt: '2026-08-16T12:00:00.000Z',
        availability: 'REBUILDING',
        disclaimer: 'Results are limited to your authorized data.',
        metrics: [],
      }).success,
    ).toBe(true);
    expect(
      OperationalAnalysisResultSchema.safeParse({
        organizationId: ORG,
        generatedAt: '2026-08-16T12:00:00.000Z',
        availability: 'REBUILDING',
        disclaimer: 'Results are limited to your authorized data.',
        metrics: [baseMetric],
      }).success,
    ).toBe(false);
    expect(
      OperationalAnalysisResultSchema.safeParse({
        organizationId: ORG,
        generatedAt: '2026-08-16T12:00:00.000Z',
        availability: 'READY',
        disclaimer: 'Results are limited to your authorized data.',
        metrics: [baseMetric],
      }).success,
    ).toBe(false);
    expect(
      OperationalAnalysisResultSchema.safeParse({
        organizationId: ORG,
        generatedAt: '2026-08-16T12:00:00.000Z',
        availability: 'READY',
        disclaimer: 'Results are limited to your authorized data.',
        metrics: Array.from({ length: 9 }, () => baseMetric),
      }).success,
    ).toBe(false);
  });
});
