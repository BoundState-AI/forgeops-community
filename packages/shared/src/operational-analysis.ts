// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER } from './retrieval';

export const OPERATIONAL_ANALYSIS_SOURCE_LIMIT = 50;
export const OPERATIONAL_ANALYSIS_SCAN_CAP = 500;

export const OperationalAnalysisMetricKeySchema = z.enum([
  'STALLED_WORK',
  'OWNERSHIP_GAPS',
  'BOTTLENECK_PATTERNS',
  'REPEATED_REVIEW_FAILURES',
  'INCONSISTENT_DATES',
  'WORKLOAD_IMBALANCE',
  'LIKELY_SCHEDULE_SLIPPAGE',
  'MISSING_EVIDENCE',
  'CONTRADICTORY_RECORDS',
]);
export type OperationalAnalysisMetricKey = z.infer<typeof OperationalAnalysisMetricKeySchema>;

export const OperationalAnalysisSourceKindSchema = z.enum([
  'WORK_ITEM',
  'DOCUMENT_REVIEW',
  'DECISION',
  'EVIDENCE_RECORD',
  'RELATIONSHIP',
]);
export type OperationalAnalysisSourceKind = z.infer<typeof OperationalAnalysisSourceKindSchema>;

export const OperationalAnalysisSourceRefSchema = z
  .object({
    recordKind: OperationalAnalysisSourceKindSchema,
    recordId: z.uuid(),
    revisionId: z.uuid().nullable(),
    displayId: z.string().trim().min(1).max(200),
    title: z.string().trim().min(1).max(300),
    detail: z.string().trim().min(1).max(500),
    /** App-relative path a manager can open for this source. */
    openPath: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .regex(/^\/(?!\/)/u, 'openPath must be an app-relative path.'),
  })
  .strict();
export type OperationalAnalysisSourceRef = z.infer<typeof OperationalAnalysisSourceRefSchema>;

export const OperationalAnalysisMetricSchema = z
  .object({
    key: OperationalAnalysisMetricKeySchema,
    label: z.string().trim().min(1).max(160),
    summary: z.string().trim().min(1).max(1_000),
    /**
     * Count of findings observed inside the bounded authorized scan.
     * When hasMore is true this is an incomplete lower bound, never a claimed full-population total.
     */
    count: z.number().int().nonnegative(),
    sources: z.array(OperationalAnalysisSourceRefSchema).max(OPERATIONAL_ANALYSIS_SOURCE_LIMIT),
    hasMore: z.boolean(),
    scanTruncated: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.count === 0 && value.sources.length !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['sources'],
        message: 'A zero-count metric cannot list source records.',
      });
    }
    if (value.count > 0 && value.sources.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['sources'],
        message: 'Every non-zero analysis metric must include drill-down source records.',
      });
    }
    if (value.sources.length > value.count) {
      context.addIssue({
        code: 'custom',
        path: ['count'],
        message: 'Metric count cannot be less than the returned source-record count.',
      });
    }
    if (value.hasMore && value.count === 0) {
      context.addIssue({
        code: 'custom',
        path: ['hasMore'],
        message: 'hasMore requires a positive observed count.',
      });
    }
  });
export type OperationalAnalysisMetric = z.infer<typeof OperationalAnalysisMetricSchema>;

export const OperationalAnalysisRequestSchema = z.object({}).strict();
export type OperationalAnalysisRequest = z.infer<typeof OperationalAnalysisRequestSchema>;

export const OperationalAnalysisResultSchema = z
  .object({
    organizationId: z.uuid(),
    generatedAt: z.iso.datetime(),
    availability: z.enum(['READY', 'REBUILDING']),
    disclaimer: z.literal(RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER),
    metrics: z.array(OperationalAnalysisMetricSchema).max(20),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.availability === 'REBUILDING' && value.metrics.length !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['availability'],
        message: 'A rebuilding analysis cannot expose metrics.',
      });
    }
    if (value.availability === 'READY' && value.metrics.length !== 9) {
      context.addIssue({
        code: 'custom',
        path: ['metrics'],
        message: 'A ready analysis must include all nine metric keys.',
      });
    }
    const keys = value.metrics.map((metric) => metric.key);
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: 'custom',
        path: ['metrics'],
        message: 'Analysis metrics must be unique by key.',
      });
    }
  });
export type OperationalAnalysisResult = z.infer<typeof OperationalAnalysisResultSchema>;
