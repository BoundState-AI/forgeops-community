// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { DecisionDisplayIdSchema } from './decisions';
import { RiskDisplayIdSchema, RiskStateSchema } from './risks';
import { WorkItemStateSchema } from './work-lifecycle';
import { WorkItemDisplayIdSchema, WorkItemTypeSchema } from './work';

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const TRACE_LIMITS = {
  MAX_ROWS_PER_REPORT: 500,
  MAX_IMPL_PER_REQ: 50,
  MAX_VERIF_PER_REQ: 50,
  MAX_EVIDENCE_PER_REQ: 50,
  MAX_DECISION_RISK_LINKS_PER_REQ: 50,
  MAX_BULK_ENDPOINTS: 500,
} as const;

export const TRACE_GAP_CODES = [
  'MISSING_OWNER',
  'MISSING_METHOD',
  'MISSING_RESULT',
  'MISSING_EVIDENCE',
] as const;

export const TraceGapCodeSchema = z.enum(TRACE_GAP_CODES);
export type TraceGapCode = z.infer<typeof TraceGapCodeSchema>;

export const TraceRequirementIdentitySchema = z
  .object({
    sourceOrdinal: z.number().int().nonnegative(),
    sourceRequirementId: z.uuid(),
    sourceTag: z.string().trim().min(1).max(240),
    sourceLocator: z.string().trim().min(1).max(1_000),
    verbatimText: z.string().trim().min(1).max(100_000),
    documentRevisionId: z.uuid(),
  })
  .strict();
export type TraceRequirementIdentity = z.infer<typeof TraceRequirementIdentitySchema>;

export const TraceInterpretationSchema = z
  .object({
    assessmentId: z.uuid().nullable(),
    rationale: z.string().nullable(),
    tailoringCodeId: z.string().nullable(),
    tailoringCodeLabel: z.string().nullable(),
    tailoringCodeDefinition: z.string().nullable(),
  })
  .strict();

export const TraceApplicabilitySchema = z
  .object({
    value: z.enum(['APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED']),
    assessmentId: z.uuid().nullable(),
    approverPersonId: z.uuid().nullable(),
  })
  .strict();

export const TraceOwnerSummarySchema = z
  .object({
    workItemId: z.uuid(),
    displayId: WorkItemDisplayIdSchema,
    accountableOwnerPersonId: z.uuid().nullable(),
    accountableOwnerName: z.string().trim().min(1).max(200).nullable(),
  })
  .strict();
export type TraceOwnerSummary = z.infer<typeof TraceOwnerSummarySchema>;

export const TraceActionSummarySchema = z
  .object({
    relationshipId: z.uuid(),
    workItemId: z.uuid(),
    displayId: WorkItemDisplayIdSchema,
    pinnedVersion: z.number().int().positive(),
    currentVersion: z.number().int().positive(),
    title: z.string().trim().min(1).max(200),
    state: WorkItemStateSchema,
    pinCurrent: z.boolean(),
  })
  .strict();
export type TraceActionSummary = z.infer<typeof TraceActionSummarySchema>;

export const TraceVerificationMethodSchema = z
  .object({
    relationshipId: z.uuid(),
    workItemId: z.uuid(),
    displayId: WorkItemDisplayIdSchema,
    pinnedVersion: z.number().int().positive(),
    currentVersion: z.number().int().positive(),
    type: WorkItemTypeSchema,
    description: z.string().trim().min(1).max(20_000),
    acceptanceCriteria: z.string().trim().min(1).max(20_000).nullable(),
    pinCurrent: z.boolean(),
  })
  .strict();
export type TraceVerificationMethod = z.infer<typeof TraceVerificationMethodSchema>;

export const TraceResultSchema = z
  .object({
    workItemId: z.uuid(),
    displayId: WorkItemDisplayIdSchema,
    state: WorkItemStateSchema,
    verifiedAt: z.iso.datetime().nullable(),
  })
  .strict();
export type TraceResult = z.infer<typeof TraceResultSchema>;

export const TraceEvidenceSummarySchema = z
  .object({
    relationshipId: z.uuid().nullable(),
    evidenceObjectType: z.enum(['EvidenceRecord', 'EvidenceBundle']),
    evidenceObjectId: z.uuid(),
    bundleRevisionId: z.uuid().nullable(),
    kind: z.string().trim().min(1).max(200).nullable(),
    contentSha256: Sha256Schema,
    latestVerificationOutcome: z.enum(['VERIFIED', 'FAILED', 'RETRACTED']).nullable(),
    supported: z.boolean(),
  })
  .strict();
export type TraceEvidenceSummary = z.infer<typeof TraceEvidenceSummarySchema>;

export const TraceDecisionRefSchema = z
  .object({
    relationshipId: z.uuid(),
    decisionId: z.uuid(),
    revisionId: z.uuid(),
    displayId: DecisionDisplayIdSchema,
    selectedOption: z.string().trim().min(1).max(2_000),
  })
  .strict();
export type TraceDecisionRef = z.infer<typeof TraceDecisionRefSchema>;

export const TraceRiskRefSchema = z
  .object({
    relationshipId: z.uuid(),
    riskId: z.uuid(),
    revisionId: z.uuid(),
    displayId: RiskDisplayIdSchema,
    state: RiskStateSchema,
    score: z.number().int().min(1).max(25),
  })
  .strict();
export type TraceRiskRef = z.infer<typeof TraceRiskRefSchema>;

export const RequirementTraceSchema = z
  .object({
    requirement: TraceRequirementIdentitySchema,
    interpretation: TraceInterpretationSchema,
    applicability: TraceApplicabilitySchema,
    owners: z.array(TraceOwnerSummarySchema).max(TRACE_LIMITS.MAX_IMPL_PER_REQ),
    actions: z.array(TraceActionSummarySchema).max(TRACE_LIMITS.MAX_IMPL_PER_REQ),
    methods: z.array(TraceVerificationMethodSchema).max(TRACE_LIMITS.MAX_VERIF_PER_REQ),
    results: z.array(TraceResultSchema).max(TRACE_LIMITS.MAX_VERIF_PER_REQ),
    evidence: z.array(TraceEvidenceSummarySchema).max(TRACE_LIMITS.MAX_EVIDENCE_PER_REQ),
    decisions: z.array(TraceDecisionRefSchema).max(TRACE_LIMITS.MAX_DECISION_RISK_LINKS_PER_REQ),
    risks: z.array(TraceRiskRefSchema).max(TRACE_LIMITS.MAX_DECISION_RISK_LINKS_PER_REQ),
    gaps: z.array(TraceGapCodeSchema).max(4),
  })
  .strict();
export type RequirementTrace = z.infer<typeof RequirementTraceSchema>;

const TraceGapGroupSchema = z
  .object({
    count: z.number().int().nonnegative(),
    requirementIds: z.array(z.uuid()),
  })
  .strict()
  .refine((group) => group.count === group.requirementIds.length, {
    message: 'gap count must equal the number of requirement ids',
  });

function compareTraceText(left: string, right: string): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

export const TraceabilityGapSummarySchema = z
  .object({
    totalRequirements: z.number().int().nonnegative(),
    byCode: z
      .object({
        MISSING_OWNER: TraceGapGroupSchema,
        MISSING_METHOD: TraceGapGroupSchema,
        MISSING_RESULT: TraceGapGroupSchema,
        MISSING_EVIDENCE: TraceGapGroupSchema,
      })
      .strict(),
  })
  .strict();
export type TraceabilityGapSummary = z.infer<typeof TraceabilityGapSummarySchema>;

export const TraceabilityReportSnapshotV1Schema = z
  .object({
    schemaVersion: z.literal('1'),
    capturedAt: z.iso.datetime(),
    capturedByPersonId: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    rows: z.array(RequirementTraceSchema).min(1).max(TRACE_LIMITS.MAX_ROWS_PER_REPORT),
    gapSummary: TraceabilityGapSummarySchema,
  })
  .strict()
  .superRefine((snapshot, context) => {
    const seenRequirementIds = new Set<string>();
    for (const [rowIndex, row] of snapshot.rows.entries()) {
      const requirementId = row.requirement.sourceRequirementId;
      if (seenRequirementIds.has(requirementId)) {
        context.addIssue({
          code: 'custom',
          path: ['rows', rowIndex, 'requirement', 'sourceRequirementId'],
          message: 'report requirement ids must be unique',
        });
      }
      seenRequirementIds.add(requirementId);

      if (new Set(row.gaps).size !== row.gaps.length) {
        context.addIssue({
          code: 'custom',
          path: ['rows', rowIndex, 'gaps'],
          message: 'trace gap codes must be unique',
        });
      }
      const sortedGaps = [...row.gaps].sort(
        (left, right) => TRACE_GAP_CODES.indexOf(left) - TRACE_GAP_CODES.indexOf(right),
      );
      if (row.gaps.some((gap, index) => gap !== sortedGaps[index])) {
        context.addIssue({
          code: 'custom',
          path: ['rows', rowIndex, 'gaps'],
          message: 'trace gap codes must use canonical order',
        });
      }
      if (row.applicability.value !== 'APPLICABLE' && row.gaps.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['rows', rowIndex, 'gaps'],
          message: 'only applicable requirements may have derived trace gaps',
        });
      }

      const previous = snapshot.rows[rowIndex - 1];
      if (previous) {
        const previousKey = previous.requirement;
        const currentKey = row.requirement;
        const order =
          previousKey.sourceOrdinal - currentKey.sourceOrdinal ||
          compareTraceText(previousKey.sourceTag, currentKey.sourceTag) ||
          compareTraceText(previousKey.sourceRequirementId, currentKey.sourceRequirementId);
        if (order > 0) {
          context.addIssue({
            code: 'custom',
            path: ['rows', rowIndex, 'requirement'],
            message: 'report rows must use canonical requirement order',
          });
        }
      }
    }

    if (snapshot.gapSummary.totalRequirements !== snapshot.rows.length) {
      context.addIssue({
        code: 'custom',
        path: ['gapSummary', 'totalRequirements'],
        message: 'gap summary total must equal report row count',
      });
    }

    for (const code of TRACE_GAP_CODES) {
      const expected = snapshot.rows
        .filter((row) => row.gaps.includes(code))
        .map((row) => row.requirement.sourceRequirementId);
      const actual = snapshot.gapSummary.byCode[code].requirementIds;
      if (
        actual.length !== expected.length ||
        actual.some((requirementId, index) => requirementId !== expected[index])
      ) {
        context.addIssue({
          code: 'custom',
          path: ['gapSummary', 'byCode', code, 'requirementIds'],
          message: 'gap summary requirement ids must exactly match report rows',
        });
      }
    }
  });
export type TraceabilityReportSnapshotV1 = z.infer<typeof TraceabilityReportSnapshotV1Schema>;

export const TraceabilityReportArtifactFormatSchema = z.enum(['CSV', 'XLSX']);
export type TraceabilityReportArtifactFormat = z.infer<
  typeof TraceabilityReportArtifactFormatSchema
>;

export const TraceabilityReportArtifactSchema = z
  .object({
    id: z.uuid(),
    traceabilityReportId: z.uuid(),
    format: TraceabilityReportArtifactFormatSchema,
    contentSha256: Sha256Schema,
    rendererVersion: z.string().trim().min(1).max(80),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type TraceabilityReportArtifact = z.infer<typeof TraceabilityReportArtifactSchema>;

export const TraceabilityReportIdSchema = z.uuid();

export const TraceabilityReportSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    schemaVersion: z.literal('1'),
    snapshot: TraceabilityReportSnapshotV1Schema,
    snapshotSha256: Sha256Schema,
    capturedAt: z.iso.datetime(),
    capturedByPersonId: z.uuid(),
    createdAt: z.iso.datetime(),
    artifacts: z.array(TraceabilityReportArtifactSchema),
  })
  .strict();
export type TraceabilityReport = z.infer<typeof TraceabilityReportSchema>;

export const TraceRequestSchema = z
  .object({
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    sourceRequirementId: z.uuid(),
  })
  .strict();
export type TraceRequest = z.infer<typeof TraceRequestSchema>;

export const TraceabilityScopeSchema = z
  .object({ projectId: z.uuid(), requirementSetId: z.uuid() })
  .strict();
export type TraceabilityScope = z.infer<typeof TraceabilityScopeSchema>;

export const TraceabilityReportCaptureRequestSchema = TraceabilityScopeSchema;
export type TraceabilityReportCaptureRequest = z.infer<
  typeof TraceabilityReportCaptureRequestSchema
>;

export const TraceabilityReportListItemSchema = TraceabilityReportSchema.omit({
  snapshot: true,
}).extend({ rowCount: z.number().int().positive() });
export type TraceabilityReportListItem = z.infer<typeof TraceabilityReportListItemSchema>;

function sortJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonKeys);
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, sortJsonKeys(record[key])]),
    );
  }
  return value;
}

export function traceabilitySnapshotCanonicalJson(snapshot: TraceabilityReportSnapshotV1): string {
  return JSON.stringify(sortJsonKeys(TraceabilityReportSnapshotV1Schema.parse(snapshot)));
}

export function escapeSpreadsheetFormula(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}
