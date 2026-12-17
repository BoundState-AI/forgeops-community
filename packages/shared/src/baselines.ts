// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { EndpointRevisionRefSchema } from './relationships';

export const BaselinePurposeSchema = z.enum([
  'RELEASE',
  'QUALIFICATION',
  'APPROVAL',
  'VERIFICATION',
  'AUDIT_SNAPSHOT',
]);
export type BaselinePurpose = z.infer<typeof BaselinePurposeSchema>;

export const BaselineSchemaVersion = '1' as const;

export const BaselineMemberRefSchema = z.object({
  objectType: z.enum([
    'SourceRequirement',
    'WorkItem',
    'Document',
    'EvidenceRecord',
    'EvidenceBundle',
  ]),
  objectId: z.uuid(),
  pinnedRevision: EndpointRevisionRefSchema.nullable(),
});
export type BaselineMemberRef = z.infer<typeof BaselineMemberRefSchema>;

export const BaselineRequirementSnapshotSchema = z.object({
  sourceRequirementId: z.uuid(),
  sourceTag: z.string(),
  documentRevisionId: z.uuid(),
  currentAssessmentId: z.uuid().nullable(),
  applicability: z.enum(['APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED']),
  implementationAxisVersionId: z.uuid().nullable(),
  implementationStatus: z.string(),
  verificationAxisVersionId: z.uuid().nullable(),
  verificationStatus: z.string(),
  evidenceAxisVersionId: z.uuid().nullable(),
  evidenceStatus: z.string(),
});
export type BaselineRequirementSnapshot = z.infer<typeof BaselineRequirementSnapshotSchema>;

export const BaselineActionSnapshotSchema = z.object({
  workItemId: z.uuid(),
  workItemVersion: z.number().int().positive(),
  state: z.string(),
  implementsRelationshipIds: z.array(z.uuid()),
});
export type BaselineActionSnapshot = z.infer<typeof BaselineActionSnapshotSchema>;

export const BaselineEvidenceSnapshotSchema = z.object({
  evidenceObjectType: z.enum(['EvidenceRecord', 'EvidenceBundle']),
  evidenceObjectId: z.uuid(),
  bundleRevisionId: z.uuid().nullable(),
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
  completeness: z.enum(['COMPLETE', 'PARTIAL', 'UNKNOWN']).nullable(),
  latestVerificationEventId: z.uuid().nullable(),
  latestVerificationOutcome: z.enum(['VERIFIED', 'FAILED', 'RETRACTED']).nullable(),
  linkedRequirementId: z.uuid().nullable(),
  linkedWorkItemId: z.uuid().nullable(),
  memberPins: z.array(BaselineMemberRefSchema),
});
export type BaselineEvidenceSnapshot = z.infer<typeof BaselineEvidenceSnapshotSchema>;

export const BaselineSnapshotV1Schema = z.object({
  schemaVersion: z.literal(BaselineSchemaVersion),
  projectId: z.uuid(),
  requirementSetId: z.uuid(),
  requirements: z.array(BaselineRequirementSnapshotSchema),
  actions: z.array(BaselineActionSnapshotSchema),
  evidence: z.array(BaselineEvidenceSnapshotSchema),
});
export type BaselineSnapshotV1 = z.infer<typeof BaselineSnapshotV1Schema>;

export const ConfigurationBaselineSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  purpose: BaselinePurposeSchema,
  schemaVersion: z.literal(BaselineSchemaVersion),
  capturedAt: z.iso.datetime(),
  capturedByPersonId: z.uuid(),
  projectId: z.uuid(),
  requirementSetId: z.uuid(),
  snapshot: BaselineSnapshotV1Schema,
  snapshotSha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ConfigurationBaseline = z.infer<typeof ConfigurationBaselineSchema>;

export const BaselineDeltaEntrySchema = z.object({
  objectType: z.enum(['SourceRequirement', 'WorkItem', 'EvidenceRecord', 'EvidenceBundle']),
  objectId: z.uuid(),
  reason: z.string().min(1),
});
export type BaselineDeltaEntry = z.infer<typeof BaselineDeltaEntrySchema>;

export const BaselineReproduceResultSchema = z.object({
  baseline: ConfigurationBaselineSchema,
  storedSnapshot: BaselineSnapshotV1Schema,
  storedSha256: z.string().regex(/^[0-9a-f]{64}$/),
  storedSnapshotHashValid: z.boolean(),
  matchesCurrent: z.boolean(),
  delta: z.array(BaselineDeltaEntrySchema),
});
export type BaselineReproduceResult = z.infer<typeof BaselineReproduceResultSchema>;

export const BaselineImpactBatchStatusSchema = z.enum([
  'PENDING',
  'RUNNING',
  'COMPLETE',
  'TRUNCATED',
]);
export type BaselineImpactBatchStatus = z.infer<typeof BaselineImpactBatchStatusSchema>;

export const BaselineImpactBatchSchema = z.object({
  id: z.uuid(),
  baselineId: z.uuid(),
  organizationId: z.uuid(),
  ownerPersonId: z.uuid(),
  maxDepth: z.number().int().min(1).max(5),
  scopedObjectTypes: z.array(z.string()),
  status: BaselineImpactBatchStatusSchema,
  itemCount: z.number().int(),
  truncatedAtDepth: z.number().int().nullable(),
  createdAt: z.iso.datetime(),
  evaluatedAt: z.iso.datetime().nullable(),
});
export type BaselineImpactBatch = z.infer<typeof BaselineImpactBatchSchema>;

export const BaselineImpactItemSchema = z.object({
  id: z.uuid(),
  batchId: z.uuid(),
  organizationId: z.uuid(),
  affectedObjectType: z.string(),
  affectedObjectId: z.uuid(),
  deltaKind: z.enum(['PIN_MOVED', 'SUPERSEDED', 'REVISION_RELEASED', 'EVIDENCE_SUPERSEDED']),
  depth: z.number().int(),
  reason: z.string(),
});
export type BaselineImpactItem = z.infer<typeof BaselineImpactItemSchema>;

export const BaselineCaptureRequestSchema = z.object({
  purpose: BaselinePurposeSchema,
  projectId: z.uuid(),
  requirementSetId: z.uuid(),
});
export type BaselineCaptureRequest = z.infer<typeof BaselineCaptureRequestSchema>;

export const BaselineListQuerySchema = z
  .object({
    projectId: z.uuid().optional(),
    requirementSetId: z.uuid().optional(),
  })
  .strict();
export type BaselineListQuery = z.infer<typeof BaselineListQuerySchema>;

export const BaselineImpactEvaluationRequestSchema = z.object({
  maxDepth: z.number().int().min(1).max(5).default(3),
});
export type BaselineImpactEvaluationRequest = z.infer<typeof BaselineImpactEvaluationRequestSchema>;

function sortJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonKeys);
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .map((key) => [key, sortJsonKeys(source[key])]),
    );
  }
  return value;
}

export function baselineSnapshotCanonicalJson(snapshot: BaselineSnapshotV1): string {
  return JSON.stringify(sortJsonKeys(BaselineSnapshotV1Schema.parse(snapshot)));
}
