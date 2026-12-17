// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { EndpointRevisionRefSchema, type EndpointRevisionRef } from './relationships';

/** §6.19 Evidence — immutable single-fact + versioned bundles. */

export const EvidenceRecordSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  kind: z.string(),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  originatingSystem: z.string().min(1).max(200),
  dataReference: z.string().min(1).max(1000),
  validityConditions: z.string().max(4000).nullable(),
  capturedAt: z.iso.datetime(),
  capturedByPersonId: z.uuid(),
  linkedRequirementId: z.uuid().nullable(),
  linkedWorkItemId: z.uuid().nullable(),
});
export type EvidenceRecord = z.infer<typeof EvidenceRecordSchema>;

export const EvidenceBundleSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  linkedRequirementId: z.uuid().nullable(),
  linkedWorkItemId: z.uuid().nullable(),
});
export type EvidenceBundle = z.infer<typeof EvidenceBundleSchema>;

export const EvidenceBundleRevisionSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  bundleId: z.uuid(),
  revisionNumber: z.number().int().positive(),
  manifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
  completeness: z.enum(['COMPLETE', 'PARTIAL', 'UNKNOWN']),
  validityConditions: z.string().max(4000).nullable(),
  originatingSystem: z.string().min(1).max(200),
  capturedAt: z.iso.datetime(),
  capturedByPersonId: z.uuid(),
  previousRevisionId: z.uuid().nullable(),
});
export type EvidenceBundleRevision = z.infer<typeof EvidenceBundleRevisionSchema>;

export const EvidenceBundleMemberSchema = z.object({
  bundleRevisionId: z.uuid(),
  organizationId: z.uuid(),
  memberObjectType: z.enum(['EvidenceRecord', 'SourceRequirement', 'WorkItem', 'Document']),
  memberObjectId: z.uuid(),
  pinnedRevision: EndpointRevisionRefSchema.nullable(),
  memberContentHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
});
export type EvidenceBundleMember = z.infer<typeof EvidenceBundleMemberSchema>;

export const EvidenceVerificationOutcomeSchema = z.enum(['VERIFIED', 'FAILED', 'RETRACTED']);
export type EvidenceVerificationOutcome = z.infer<typeof EvidenceVerificationOutcomeSchema>;

export const EvidenceVerificationEventSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  evidenceObjectType: z.enum(['EvidenceRecord', 'EvidenceBundleRevision']),
  evidenceObjectId: z.uuid(),
  outcome: EvidenceVerificationOutcomeSchema,
  verifiedByPersonId: z.uuid(),
  verifiedAt: z.iso.datetime(),
  rationale: z.string().min(1).max(4000),
});
export type EvidenceVerificationEvent = z.infer<typeof EvidenceVerificationEventSchema>;

export const EvidenceRecordCreateRequestSchema = z
  .object({
    kind: z.string().min(1).max(200),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
    originatingSystem: z.string().min(1).max(200),
    dataReference: z.string().min(1).max(1000),
    validityConditions: z.string().max(4000).nullable().optional(),
    linkedRequirementId: z.uuid().nullable().optional(),
    linkedWorkItemId: z.uuid().nullable().optional(),
  })
  .strict();
export type EvidenceRecordCreateRequest = z.infer<typeof EvidenceRecordCreateRequestSchema>;

export const EvidenceBundleMemberInputSchema = z
  .object({
    memberObjectType: z.enum(['EvidenceRecord', 'SourceRequirement', 'WorkItem', 'Document']),
    memberObjectId: z.uuid(),
    pinnedRevision: EndpointRevisionRefSchema.nullable(),
    memberContentHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
  })
  .strict();
export type EvidenceBundleMemberInput = z.infer<typeof EvidenceBundleMemberInputSchema>;

export const EvidenceBundleRevisionCreateRequestSchema = z
  .object({
    completeness: z.enum(['COMPLETE', 'PARTIAL', 'UNKNOWN']),
    validityConditions: z.string().max(4000).nullable().optional(),
    originatingSystem: z.string().min(1).max(200),
    members: z.array(EvidenceBundleMemberInputSchema).min(1),
  })
  .strict();
export type EvidenceBundleRevisionCreateRequest = z.infer<
  typeof EvidenceBundleRevisionCreateRequestSchema
>;

export const EvidenceBundleCreateWithRevisionRequestSchema = z
  .object({
    linkedRequirementId: z.uuid().nullable().optional(),
    linkedWorkItemId: z.uuid().nullable().optional(),
    revision: EvidenceBundleRevisionCreateRequestSchema,
  })
  .strict()
  .refine((request) => request.linkedRequirementId || request.linkedWorkItemId, {
    message: 'A bundle requires at least one subject link.',
  });
export type EvidenceBundleCreateWithRevisionRequest = z.infer<
  typeof EvidenceBundleCreateWithRevisionRequestSchema
>;

export const EvidenceVerificationCreateRequestSchema = z
  .object({
    outcome: EvidenceVerificationOutcomeSchema,
    rationale: z.string().min(1).max(4000),
  })
  .strict();
export type EvidenceVerificationCreateRequest = z.infer<
  typeof EvidenceVerificationCreateRequestSchema
>;

/**
 * Build the canonical manifest string for deterministic hashing.
 * Stable sort by memberObjectType|memberObjectId|revisionRepr|memberContentHash.
 * The caller (service) must SHA-256 this string (UTF-8) to produce manifestSha256.
 */
export function buildEvidenceBundleManifestCanonicalString(params: {
  completeness: 'COMPLETE' | 'PARTIAL' | 'UNKNOWN';
  validityConditions: string | null;
  originatingSystem: string;
  members: ReadonlyArray<{
    memberObjectType: string;
    memberObjectId: string;
    pinnedRevision: EndpointRevisionRef | null;
    memberContentHash: string | null;
  }>;
}): string {
  const memberLines = [...params.members]
    .map((m) => {
      const rev = serializeEndpointRevision(m.pinnedRevision);
      return [m.memberObjectType, m.memberObjectId, rev, m.memberContentHash ?? ''].join('|');
    })
    .sort((a, b) => a.localeCompare(b));
  const header = [
    params.completeness,
    params.validityConditions ?? '',
    params.originatingSystem,
  ].join('|');
  return [header, ...memberLines].join('\n');
}

function serializeEndpointRevision(revision: EndpointRevisionRef | null): string {
  if (revision === null) return '';

  switch (revision.kind) {
    case 'DOCUMENT_REVISION':
      return `DOCUMENT_REVISION:${revision.revisionId}`;
    case 'WORK_ITEM_VERSION':
      return `WORK_ITEM_VERSION:${revision.version}`;
    case 'EVIDENCE_BUNDLE_REV':
      return `EVIDENCE_BUNDLE_REV:${revision.bundleRevisionId}`;
    case 'DECISION_REVISION':
      return `DECISION_REVISION:${revision.revisionId}`;
    case 'RISK_REVISION':
      return `RISK_REVISION:${revision.revisionId}`;
    case 'CONFIGURATION_BASELINE':
      return `CONFIGURATION_BASELINE:${revision.baselineId}`;
  }
}

export const EVIDENCE_BUNDLE_MANIFEST_V1 = 'evidence-bundle-manifest-v1';
