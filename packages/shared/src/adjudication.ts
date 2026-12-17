// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  ApplicabilitySchema,
  RequirementLocatorSchema,
  SourceRequirementSchema,
  TailoringAssessmentSchema,
  TailoringEvidenceSummarySchema,
  TailoringSchemeSchema,
} from './tailoring';

/**
 * Generic controlled-adjudication contracts ([D-0054]).
 *
 * This module deliberately models a session-owned, human-authoritative domain
 * rather than extending a legacy matrix row. Controlled terminology and
 * tailoring-code identities remain data in the selected engagement pack and
 * tailoring scheme; no customer, program, or fixture vocabulary is an enum.
 */

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const ControlledText = (max: number) => z.string().trim().min(1).max(max);
const NullableControlledText = (max: number) => ControlledText(max).nullable();

/** Maximum number of live claims or linked evidence summaries sent to Terra. */
export const MAX_ADJUDICATION_CONTEXT_ITEMS = 100;

/**
 * Validate meaningful content without changing the bytes supplied by a human
 * or by the model. `.trim()` is a transform and would make a stored answer
 * differ from what was actually supplied.
 */
const ExactNonblankText = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => value.trim().length > 0, {
      message: 'text must contain at least one non-whitespace character',
    });

const JsonObjectSchema = z
  .record(z.string().min(1).max(120), z.json())
  .refine((value) => Object.keys(value).length <= 100, {
    message: 'a structured value may contain at most 100 top-level fields',
  });

const UniqueUuidListSchema = z
  .array(z.uuid())
  .max(100)
  .refine((value) => new Set(value).size === value.length, {
    message: 'ids must not repeat',
  });

export const AdjudicationSessionStatusSchema = z.enum([
  'DRAFT',
  'IN_REVIEW',
  'FROZEN',
  'SUPERSEDED',
]);
export type AdjudicationSessionStatus = z.infer<typeof AdjudicationSessionStatusSchema>;

/** Facts from which a pack may derive a readiness label; a judgment never stores that label. */
export const AdjudicationImplementationFactSchema = z.enum([
  'NOT_STARTED',
  'IN_PROGRESS',
  'IMPLEMENTED',
  'NOT_REQUIRED',
]);
export type AdjudicationImplementationFact = z.infer<typeof AdjudicationImplementationFactSchema>;

export const AdjudicationVerificationFactSchema = z.enum([
  'NOT_STARTED',
  'PLANNED',
  'VERIFIED',
  'NOT_REQUIRED',
]);
export type AdjudicationVerificationFact = z.infer<typeof AdjudicationVerificationFactSchema>;

export const AdjudicationEvidenceFactSchema = z.enum([
  'NOT_COLLECTED',
  'COLLECTED',
  'ACCEPTED',
  'NOT_REQUIRED',
]);
export type AdjudicationEvidenceFact = z.infer<typeof AdjudicationEvidenceFactSchema>;

/**
 * A controlled engagement pack is the stable configuration identity. Its
 * revisions are immutable snapshots so a later vocabulary change cannot alter
 * what an existing session meant.
 */
export const EngagementPackSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    name: ControlledText(160),
    description: NullableControlledText(2_000),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type EngagementPack = z.infer<typeof EngagementPackSchema>;

/** A pack mapping is configuration only; it is not copied into a judgment. */
export const EngagementPackReadinessMappingSchema = z
  .object({
    id: ControlledText(60),
    label: ControlledText(160),
    definition: ControlledText(2_000),
    implementationFacts: z.array(AdjudicationImplementationFactSchema).min(1).max(4),
    verificationFacts: z.array(AdjudicationVerificationFactSchema).min(1).max(4),
    evidenceFacts: z.array(AdjudicationEvidenceFactSchema).min(1).max(4),
    requiresLifecycleTrigger: z.boolean(),
    requiresOpenAction: z.boolean(),
  })
  .strict();
export type EngagementPackReadinessMapping = z.infer<typeof EngagementPackReadinessMappingSchema>;

export const EngagementPackRevisionConfigurationSchema = z
  .object({
    /** The applicable, immutable tailoring-code vocabulary. */
    tailoringSchemeId: z.uuid(),
    /**
     * Opaque source selectors governed by this immutable pack revision. The
     * Phase 1 vertical seeds one id, but the pack—not a route/UI constant—is
     * the source of that scope decision.
     */
    sourceRequirementIds: z
      .array(z.uuid())
      .min(1)
      .max(100)
      .refine((value) => new Set(value).size === value.length, {
        message: 'source requirement ids must be unique within a pack revision',
      }),
    /** Pack-defined terminology, never a product-wide enum. */
    terminology: z.record(ControlledText(120), ControlledText(300)),
    readinessMappings: z.array(EngagementPackReadinessMappingSchema).min(1).max(50),
    responsibilityRoleNames: z.array(ControlledText(160)).min(1).max(100),
    outputTemplateId: ControlledText(120).nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();
    for (const [index, mapping] of value.readinessMappings.entries()) {
      if (seen.has(mapping.id)) {
        context.addIssue({
          code: 'custom',
          path: ['readinessMappings', index, 'id'],
          message: 'readiness mapping ids must be unique within a pack revision',
        });
      }
      seen.add(mapping.id);
    }

    for (let leftIndex = 0; leftIndex < value.readinessMappings.length; leftIndex += 1) {
      const left = value.readinessMappings[leftIndex];
      if (left === undefined) {
        continue;
      }
      for (
        let rightIndex = leftIndex + 1;
        rightIndex < value.readinessMappings.length;
        rightIndex += 1
      ) {
        const right = value.readinessMappings[rightIndex];
        if (
          right !== undefined &&
          left.implementationFacts.some((fact) => right.implementationFacts.includes(fact)) &&
          left.verificationFacts.some((fact) => right.verificationFacts.includes(fact)) &&
          left.evidenceFacts.some((fact) => right.evidenceFacts.includes(fact))
        ) {
          context.addIssue({
            code: 'custom',
            path: ['readinessMappings', rightIndex],
            message:
              'readiness mappings must not overlap; each persisted fact tuple must select exactly one mapping',
          });
        }
      }
    }
  });
export type EngagementPackRevisionConfiguration = z.infer<
  typeof EngagementPackRevisionConfigurationSchema
>;

export const EngagementPackRevisionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    engagementPackId: z.uuid(),
    revision: z.number().int().positive(),
    configuration: EngagementPackRevisionConfigurationSchema,
    contentSha256: Sha256Schema,
    supersedesEngagementPackRevisionId: z.uuid().nullable(),
    createdByPersonId: z.uuid(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type EngagementPackRevision = z.infer<typeof EngagementPackRevisionSchema>;

/** The controlled container for a project-specific adjudication. */
export const AdjudicationSessionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    programId: z.uuid(),
    projectId: z.uuid(),
    engagementPackRevisionId: z.uuid(),
    requirementSetId: z.uuid(),
    documentRevisionId: z.uuid(),
    /** Phase 1 is a deliberately narrow one-requirement vertical. */
    sourceRequirementId: z.uuid(),
    tailoringSchemeId: z.uuid(),
    status: AdjudicationSessionStatusSchema,
    createdByPersonId: z.uuid(),
    createdBySessionId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    frozenByPersonId: z.uuid().nullable(),
    frozenAt: z.iso.datetime().nullable(),
    supersededAt: z.iso.datetime().nullable(),
  })
  .strict();
export type AdjudicationSession = z.infer<typeof AdjudicationSessionSchema>;

/** Immutable ordered scope row for a multi-requirement session. */
export const AdjudicationSessionRequirementSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    ordinal: z.number().int().positive(),
    requirementSetId: z.uuid(),
    sourceDocumentRevisionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    engagementPackRevisionId: z.uuid(),
    baselineSha256: Sha256Schema,
    createdByPersonId: z.uuid(),
    createdBySessionId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type AdjudicationSessionRequirement = z.infer<typeof AdjudicationSessionRequirementSchema>;

/** Public creation selectors. Tenant, program, document revision, and scheme are derived server-side. */
export const AdjudicationSessionCreateRequestSchema = z
  .object({
    projectId: z.uuid(),
    /** Null in Phase 1 means the server selects the configured synthetic revision. */
    engagementPackRevisionId: z.uuid().nullable().default(null),
    requirementSetId: z.uuid(),
    /** Retained as the primary compatibility selector for Phase 1 clients. */
    sourceRequirementId: z.uuid().optional(),
    /** Compatibility list; creation remains single-requirement until writes are membership-aware. */
    sourceRequirementIds: UniqueUuidListSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const ids =
      value.sourceRequirementIds ?? (value.sourceRequirementId ? [value.sourceRequirementId] : []);
    if (ids.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['sourceRequirementIds'],
        message: 'at least one source requirement is required',
      });
    }
    if (ids.length > 1) {
      context.addIssue({
        code: 'custom',
        path: ['sourceRequirementIds'],
        message: 'only one source requirement may be created per session',
      });
    }
    if (
      value.sourceRequirementId !== undefined &&
      value.sourceRequirementIds !== undefined &&
      !value.sourceRequirementIds.includes(value.sourceRequirementId)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['sourceRequirementId'],
        message: 'the primary source requirement must be a session member',
      });
    }
  })
  .transform((value) => {
    const sourceRequirementIds =
      value.sourceRequirementIds ?? (value.sourceRequirementId ? [value.sourceRequirementId] : []);
    const sourceRequirementId = value.sourceRequirementId ?? sourceRequirementIds.at(0);
    if (sourceRequirementId === undefined) {
      throw new Error('at least one source requirement is required');
    }
    return {
      ...value,
      sourceRequirementId,
      sourceRequirementIds,
    };
  });
export type AdjudicationSessionCreateRequest = z.infer<
  typeof AdjudicationSessionCreateRequestSchema
>;

/** A project-scoped route selector; callers never address a session tenant-free. */
export const AdjudicationSessionPathSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
  })
  .strict();
export type AdjudicationSessionPath = z.infer<typeof AdjudicationSessionPathSchema>;

export const AdjudicationSessionListQuerySchema = z
  .object({
    projectId: z.uuid(),
    status: AdjudicationSessionStatusSchema.nullable().default(null),
  })
  .strict();
export type AdjudicationSessionListQuery = z.infer<typeof AdjudicationSessionListQuerySchema>;

/** A server-derived, pack-configured selector that may start a Phase 1 session. */
export const AdjudicationSessionCandidateSchema = z
  .object({
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    sourceRequirementId: z.uuid(),
    sourceTag: ControlledText(200),
  })
  .strict();
export type AdjudicationSessionCandidate = z.infer<typeof AdjudicationSessionCandidateSchema>;

export const AdjudicationSessionCandidateQuerySchema = z.object({ projectId: z.uuid() }).strict();
export type AdjudicationSessionCandidateQuery = z.infer<
  typeof AdjudicationSessionCandidateQuerySchema
>;

export const SessionClaimKindSchema = z.enum([
  'SCOPE_BASIS',
  'CONTEXT',
  'READINESS_BASIS',
  'AUTHORITY_BASIS',
  'OTHER',
]);
export type SessionClaimKind = z.infer<typeof SessionClaimKindSchema>;

export const SessionClaimConfidenceSchema = z.enum(['CONFIRMED', 'ASSUMED', 'TBD']);
export type SessionClaimConfidence = z.infer<typeof SessionClaimConfidenceSchema>;

export const SessionClaimApprovalStateSchema = z.enum([
  'DRAFT',
  'APPROVED',
  'REJECTED',
  'SUPERSEDED',
]);
export type SessionClaimApprovalState = z.infer<typeof SessionClaimApprovalStateSchema>;

/**
 * A claim is immutable evidence/context. Corrections use `supersedesSessionClaimId`
 * rather than an in-place edit, preserving exactly what an advisor or judgment used.
 */
export const SessionClaimSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    /** Stable identity shared by a claim's revision chain. */
    logicalId: z.uuid(),
    sourceRequirementId: z.uuid().nullable(),
    kind: SessionClaimKindSchema,
    statement: ControlledText(8_000),
    structuredValue: JsonObjectSchema,
    sourceLabel: NullableControlledText(300),
    sourceDocumentRevisionId: z.uuid().nullable(),
    evidenceDocumentRevisionId: z.uuid().nullable(),
    confidence: SessionClaimConfidenceSchema,
    approvalState: SessionClaimApprovalStateSchema,
    ownerPersonId: z.uuid().nullable(),
    effectiveAt: z.iso.datetime().nullable(),
    approvedByPersonId: z.uuid().nullable(),
    approvedAt: z.iso.datetime().nullable(),
    supersedesSessionClaimId: z.uuid().nullable(),
    supersededAt: z.iso.datetime().nullable(),
    createdByPersonId: z.uuid(),
    createdBySessionId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type SessionClaim = z.infer<typeof SessionClaimSchema>;

export const SessionClaimCreateRequestSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid().nullable().default(null),
    kind: SessionClaimKindSchema,
    statement: ControlledText(8_000),
    structuredValue: JsonObjectSchema,
    sourceLabel: NullableControlledText(300).default(null),
    sourceDocumentRevisionId: z.uuid().nullable().default(null),
    evidenceDocumentRevisionId: z.uuid().nullable().default(null),
    confidence: SessionClaimConfidenceSchema,
    ownerPersonId: z.uuid().nullable().default(null),
    effectiveAt: z.iso.datetime().nullable().default(null),
  })
  .strict();
export type SessionClaimCreateRequest = z.infer<typeof SessionClaimCreateRequestSchema>;

/** A replacement claim carries a new immutable statement and references the revision it replaces. */
export const SessionClaimSupersedeRequestSchema = SessionClaimCreateRequestSchema.extend({
  supersedesSessionClaimId: z.uuid(),
}).strict();
export type SessionClaimSupersedeRequest = z.infer<typeof SessionClaimSupersedeRequestSchema>;

export const AdjudicationDependencyKindSchema = z.enum(['REQUIREMENT_JUDGMENT', 'ACTION_RECORD']);
export type AdjudicationDependencyKind = z.infer<typeof AdjudicationDependencyKindSchema>;

export const AdjudicationStalenessResolutionKindSchema = z.enum([
  'REVIEWED',
  'REACCEPTED',
  'RETIRED',
]);
export type AdjudicationStalenessResolutionKind = z.infer<
  typeof AdjudicationStalenessResolutionKindSchema
>;

export const AdjudicationStalenessResolutionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    stalenessFlagId: z.uuid(),
    resolutionKind: AdjudicationStalenessResolutionKindSchema,
    rationale: ControlledText(8_000),
    resolvedByPersonId: z.uuid(),
    resolvedSessionId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type AdjudicationStalenessResolution = z.infer<typeof AdjudicationStalenessResolutionSchema>;

export const AdjudicationStalenessFlagSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    dependencyId: z.uuid(),
    dependencyKind: AdjudicationDependencyKindSchema,
    requirementJudgmentId: z.uuid().nullable(),
    actionRecordId: z.uuid().nullable(),
    supersededClaimId: z.uuid(),
    successorClaimId: z.uuid(),
    openedAt: z.iso.datetime(),
    resolution: AdjudicationStalenessResolutionSchema.nullable(),
  })
  .strict();
export type AdjudicationStalenessFlag = z.infer<typeof AdjudicationStalenessFlagSchema>;

export const AdjudicationStalenessListQuerySchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    unresolvedOnly: z.boolean().default(true),
  })
  .strict();
export type AdjudicationStalenessListQuery = z.infer<typeof AdjudicationStalenessListQuerySchema>;

export const AdjudicationStalenessResolveRequestSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    stalenessFlagId: z.uuid(),
    resolutionKind: AdjudicationStalenessResolutionKindSchema,
    rationale: ControlledText(8_000),
  })
  .strict();
export type AdjudicationStalenessResolveRequest = z.infer<
  typeof AdjudicationStalenessResolveRequestSchema
>;

export const AdjudicationFreezeArtifactKindSchema = z.enum([
  'CONTRACT_DISPOSITION',
  'READINESS_ROADMAP',
  'IMPLEMENTATION_GUIDE',
  'RECONCILIATION_REPORT',
]);
export type AdjudicationFreezeArtifactKind = z.infer<typeof AdjudicationFreezeArtifactKindSchema>;

export const AdjudicationFreezeGateCodeSchema = z.enum([
  'SESSION_NOT_IN_REVIEW',
  'NO_MEMBERSHIP',
  'MISSING_JUDGMENT',
  'UNRESOLVED_STALENESS',
  'UNCONFIRMED_ACTION',
  'ORPHAN_ACTION',
  'ALREADY_FROZEN',
]);
export type AdjudicationFreezeGateCode = z.infer<typeof AdjudicationFreezeGateCodeSchema>;

export const AdjudicationFreezeGateFailureSchema = z
  .object({
    code: AdjudicationFreezeGateCodeSchema,
    sourceRequirementId: z.uuid().nullable(),
    dimension: z
      .enum(['CONTRACT_DISPOSITION', 'EXECUTION_READINESS', 'RESPONSIBILITY_AUTHORITY'])
      .nullable(),
    actionRecordId: z.uuid().nullable(),
    message: ControlledText(500),
  })
  .strict();
export type AdjudicationFreezeGateFailure = z.infer<typeof AdjudicationFreezeGateFailureSchema>;

export const AdjudicationFreezePreviewSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    eligible: z.boolean(),
    membershipCount: z.number().int().nonnegative(),
    currentJudgmentCount: z.number().int().nonnegative(),
    unresolvedStalenessCount: z.number().int().nonnegative(),
    openActionCount: z.number().int().nonnegative(),
    failures: z.array(AdjudicationFreezeGateFailureSchema).max(1000),
  })
  .strict();
export type AdjudicationFreezePreview = z.infer<typeof AdjudicationFreezePreviewSchema>;

const Base64BytesSchema = z.string().min(1);

export const AdjudicationFreezeArtifactSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    adjudicationFreezeId: z.uuid(),
    kind: AdjudicationFreezeArtifactKindSchema,
    contentBase64: Base64BytesSchema,
    contentSha256: Sha256Schema,
    rendererVersion: ControlledText(80),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type AdjudicationFreezeArtifact = z.infer<typeof AdjudicationFreezeArtifactSchema>;

export const AdjudicationFreezeSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    snapshotBase64: Base64BytesSchema,
    snapshotSha256: Sha256Schema,
    createdByPersonId: z.uuid(),
    createdBySessionId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    artifacts: z.array(AdjudicationFreezeArtifactSchema).length(4),
  })
  .strict();
export type AdjudicationFreeze = z.infer<typeof AdjudicationFreezeSchema>;

export const AdjudicationFreezePathSchema = z
  .object({ projectId: z.uuid(), adjudicationSessionId: z.uuid() })
  .strict();
export type AdjudicationFreezePath = z.infer<typeof AdjudicationFreezePathSchema>;

export const RequirementJudgmentDimensionSchema = z.enum([
  'CONTRACT_DISPOSITION',
  'EXECUTION_READINESS',
  'RESPONSIBILITY_AUTHORITY',
]);
export type RequirementJudgmentDimension = z.infer<typeof RequirementJudgmentDimensionSchema>;

/**
 * Contract disposition is distinct from execution progress. `tailoringCodeId`
 * is an opaque selected-scheme identity; service/database validation proves it
 * belongs to that scheme and never permits an invented code.
 */
export const ContractDispositionJudgmentInputSchema = z
  .object({
    applicability: ApplicabilitySchema,
    tailoringSchemeId: z.uuid(),
    tailoringCodeId: ControlledText(60).nullable().default(null),
    rationale: NullableControlledText(12_000).default(null),
    /** Required by the database for a native NOT_APPLICABLE judgment. */
    scopeBasisSessionClaimId: z.uuid().nullable().default(null),
    evidenceDocumentRevisionIds: UniqueUuidListSchema.default([]),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.applicability === 'NOT_APPLICABLE' && value.rationale === null) {
      context.addIssue({
        code: 'custom',
        path: ['rationale'],
        message: 'a rationale is required for a NOT_APPLICABLE disposition',
      });
    }
    if (value.applicability === 'NOT_APPLICABLE' && value.scopeBasisSessionClaimId === null) {
      context.addIssue({
        code: 'custom',
        path: ['scopeBasisSessionClaimId'],
        message: 'a NOT_APPLICABLE disposition requires an approved scope-basis claim',
      });
    }
  });
export type ContractDispositionJudgmentInput = z.infer<
  typeof ContractDispositionJudgmentInputSchema
>;

/** A factual lifecycle trigger. A pack may map this fact set to a display label. */
export const AdjudicationLifecycleTriggerSchema = z
  .object({
    description: ControlledText(2_000),
    expectedAt: z.iso.datetime().nullable(),
    sourceSessionClaimId: z.uuid().nullable(),
  })
  .strict();
export type AdjudicationLifecycleTrigger = z.infer<typeof AdjudicationLifecycleTriggerSchema>;

/**
 * Persisted readiness inputs are facts, not a free-form or persisted derived
 * readiness label. The pack determines the visible label from these facts.
 */
export const ExecutionReadinessJudgmentInputSchema = z
  .object({
    implementationFact: AdjudicationImplementationFactSchema,
    verificationFact: AdjudicationVerificationFactSchema,
    evidenceFact: AdjudicationEvidenceFactSchema,
    lifecycleTrigger: AdjudicationLifecycleTriggerSchema.nullable().default(null),
    /** Open structured actions supporting an incomplete implementation. */
    openActionRecordIds: UniqueUuidListSchema.default([]),
    externalDependency: NullableControlledText(2_000).default(null),
    basisSessionClaimIds: UniqueUuidListSchema.default([]),
  })
  .strict();
export type ExecutionReadinessJudgmentInput = z.infer<typeof ExecutionReadinessJudgmentInputSchema>;

/**
 * Resolves the immutable pack-defined label for persisted readiness facts.
 * The label is intentionally derived rather than stored in a judgment. A
 * missing mapping is invalid at the authoritative-write boundary; returning
 * null lets callers show the configuration fault without inventing a label.
 */
export function selectEngagementPackReadinessMapping(
  configuration: Pick<EngagementPackRevisionConfiguration, 'readinessMappings'>,
  readiness: Pick<
    ExecutionReadinessJudgmentInput,
    'implementationFact' | 'verificationFact' | 'evidenceFact'
  >,
): EngagementPackReadinessMapping | null {
  const matches = configuration.readinessMappings.filter(
    (mapping) =>
      mapping.implementationFacts.includes(readiness.implementationFact) &&
      mapping.verificationFacts.includes(readiness.verificationFact) &&
      mapping.evidenceFacts.includes(readiness.evidenceFact),
  );

  return matches.length === 1 ? (matches[0] ?? null) : null;
}

/** Responsibility and approval authority are independent facts, never inferred from WorkItem ownership. */
export const ResponsibilityAuthorityJudgmentInputSchema = z
  .object({
    obligatedActor: ControlledText(300),
    performingOrganization: ControlledText(300),
    decisionAuthority: ControlledText(300),
    supportingOrganization: NullableControlledText(300).default(null),
    externalDependency: NullableControlledText(2_000).default(null),
    confidence: SessionClaimConfidenceSchema,
    basisSessionClaimIds: UniqueUuidListSchema.default([]),
  })
  .strict();
export type ResponsibilityAuthorityJudgmentInput = z.infer<
  typeof ResponsibilityAuthorityJudgmentInputSchema
>;

const RequirementJudgmentBaseSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    /** Attribution only. A proposal is never authoritative by this link alone. */
    advisorProposalTurnId: z.uuid().nullable(),
    adjudicatedByPersonId: z.uuid(),
    adjudicatedBySessionId: z.uuid().nullable(),
    adjudicatedAt: z.iso.datetime(),
    supersedesRequirementJudgmentId: z.uuid().nullable(),
    supersededAt: z.iso.datetime().nullable(),
  })
  .strict();

export const ContractDispositionJudgmentSchema = RequirementJudgmentBaseSchema.extend({
  dimension: z.literal('CONTRACT_DISPOSITION'),
  value: ContractDispositionJudgmentInputSchema,
}).strict();
export type ContractDispositionJudgment = z.infer<typeof ContractDispositionJudgmentSchema>;

export const ExecutionReadinessJudgmentSchema = RequirementJudgmentBaseSchema.extend({
  dimension: z.literal('EXECUTION_READINESS'),
  value: ExecutionReadinessJudgmentInputSchema,
}).strict();
export type ExecutionReadinessJudgment = z.infer<typeof ExecutionReadinessJudgmentSchema>;

export const ResponsibilityAuthorityJudgmentSchema = RequirementJudgmentBaseSchema.extend({
  dimension: z.literal('RESPONSIBILITY_AUTHORITY'),
  value: ResponsibilityAuthorityJudgmentInputSchema,
}).strict();
export type ResponsibilityAuthorityJudgment = z.infer<typeof ResponsibilityAuthorityJudgmentSchema>;

/** One row per independent human-authoritative dimension; no composite status is writable. */
export const RequirementJudgmentSchema = z.discriminatedUnion('dimension', [
  ContractDispositionJudgmentSchema,
  ExecutionReadinessJudgmentSchema,
  ResponsibilityAuthorityJudgmentSchema,
]);
export type RequirementJudgment = z.infer<typeof RequirementJudgmentSchema>;

export const CurrentRequirementJudgmentsSchema = z
  .object({
    contractDisposition: ContractDispositionJudgmentSchema.nullable(),
    executionReadiness: ExecutionReadinessJudgmentSchema.nullable(),
    responsibilityAuthority: ResponsibilityAuthorityJudgmentSchema.nullable(),
  })
  .strict();
export type CurrentRequirementJudgments = z.infer<typeof CurrentRequirementJudgmentsSchema>;

export const ActionRecordStateSchema = z.enum([
  'PROPOSED',
  'ACCEPTED',
  'CONFIRMED',
  'CLOSED',
  'SUPERSEDED',
]);
export type ActionRecordState = z.infer<typeof ActionRecordStateSchema>;

/** A queryable package, separate from the legacy narrative-only roadmap shape. */
export const WorkPackageInputSchema = z
  .object({
    title: ControlledText(200),
    objective: ControlledText(8_000),
    ownerOrganization: ControlledText(300),
    responsibleRole: ControlledText(300),
    affectedSourceRequirementIds: UniqueUuidListSchema.min(1),
    dependencyDescription: NullableControlledText(2_000).default(null),
    deliverable: NullableControlledText(2_000).default(null),
    evidenceExpectation: NullableControlledText(4_000).default(null),
    exitCriteria: ControlledText(8_000),
    gateOrApprovalPoint: NullableControlledText(2_000).default(null),
  })
  .strict();
export type WorkPackageInput = z.infer<typeof WorkPackageInputSchema>;

export const WorkPackageSchema = WorkPackageInputSchema.extend({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  adjudicationSessionId: z.uuid(),
  /** Immutable provenance for the non-authoritative proposal that created this package. */
  advisorProposalTurnId: z.uuid(),
  state: ActionRecordStateSchema,
  createdByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
  confirmedByPersonId: z.uuid().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
}).strict();
export type WorkPackage = z.infer<typeof WorkPackageSchema>;

export const WorkPackageCreateRequestSchema = WorkPackageInputSchema.extend({
  projectId: z.uuid(),
  adjudicationSessionId: z.uuid(),
}).strict();
export type WorkPackageCreateRequest = z.infer<typeof WorkPackageCreateRequestSchema>;

/** The only package form a model may produce; it has no authority or side effect. */
export const ProposedWorkPackageSchema = WorkPackageInputSchema.extend({
  authoritative: z.literal(false),
}).strict();
export type ProposedWorkPackage = z.infer<typeof ProposedWorkPackageSchema>;

export const ActionRecordInputSchema = z
  .object({
    workPackageId: z.uuid().nullable().default(null),
    sourceRequirementId: z.uuid(),
    title: ControlledText(200),
    description: ControlledText(8_000),
    ownerOrganization: ControlledText(300),
    responsibleRole: ControlledText(300),
    responsiblePersonId: z.uuid().nullable().default(null),
    priority: NullableControlledText(60).default(null),
    dueAt: z.iso.datetime().nullable().default(null),
    lifecycleTrigger: AdjudicationLifecycleTriggerSchema.nullable().default(null),
    deliverable: NullableControlledText(2_000).default(null),
    objectiveExitCriteria: ControlledText(8_000),
    evidenceExpectation: NullableControlledText(4_000).default(null),
    approvalAuthority: NullableControlledText(300).default(null),
    dependencyDescription: NullableControlledText(2_000).default(null),
  })
  .strict();
export type ActionRecordInput = z.infer<typeof ActionRecordInputSchema>;

/**
 * The only action form a model may produce. A model cannot know a durable
 * WorkPackage id, so it must leave that reference null; the transaction that
 * persists one required package binds the one proposed action to it.
 */
export const ProposedActionRecordSchema = ActionRecordInputSchema.omit({
  workPackageId: true,
})
  .extend({
    workPackageId: z.null(),
    authoritative: z.literal(false),
  })
  .strict();
export type ProposedActionRecord = z.infer<typeof ProposedActionRecordSchema>;

export const ActionRecordConfirmationLinkSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    actionRecordId: z.uuid(),
    workItemId: z.uuid(),
    confirmedByPersonId: z.uuid(),
    confirmedAt: z.iso.datetime(),
  })
  .strict();
export type ActionRecordConfirmationLink = z.infer<typeof ActionRecordConfirmationLinkSchema>;

export const ActionRecordSchema = ActionRecordInputSchema.extend({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  adjudicationSessionId: z.uuid(),
  /** Immutable provenance for the non-authoritative proposal that created this action. */
  advisorProposalTurnId: z.uuid(),
  state: ActionRecordStateSchema,
  createdByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
  confirmationLink: ActionRecordConfirmationLinkSchema.nullable(),
  supersededAt: z.iso.datetime().nullable(),
}).strict();
export type ActionRecord = z.infer<typeof ActionRecordSchema>;

export const ActionRecordCreateRequestSchema = ActionRecordInputSchema.extend({
  projectId: z.uuid(),
  adjudicationSessionId: z.uuid(),
}).strict();
export type ActionRecordCreateRequest = z.infer<typeof ActionRecordCreateRequestSchema>;

/** Confirmation is an explicit human command; it never accepts a model proposal. */
export const ActionRecordConfirmWorkItemRequestSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    actionRecordId: z.uuid(),
    workItemId: z.uuid(),
  })
  .strict();
export type ActionRecordConfirmWorkItemRequest = z.infer<
  typeof ActionRecordConfirmWorkItemRequestSchema
>;

export const AdjudicationCitationSourceKindSchema = z.enum([
  'REQUIREMENT',
  'SESSION_CLAIM',
  'EVIDENCE_SUMMARY',
]);
export type AdjudicationCitationSourceKind = z.infer<typeof AdjudicationCitationSourceKindSchema>;

/** A model citation is a pointer plus its exact quoted text; the service verifies the pointer and quote. */
export const AdjudicationSourceCitationSchema = z
  .object({
    sourceKind: AdjudicationCitationSourceKindSchema,
    sourceId: z.uuid(),
    sourceTag: NullableControlledText(200),
    locator: RequirementLocatorSchema.nullable(),
    quotedText: ExactNonblankText(12_000),
  })
  .strict();
export type AdjudicationSourceCitation = z.infer<typeof AdjudicationSourceCitationSchema>;

export const AdjudicationAdvisorQuestionOutputSchema = z
  .object({
    /** The exact assistant text shown to the human. */
    renderedMessage: ExactNonblankText(12_000),
    focusedQuestion: ExactNonblankText(4_000),
    citedSupportingSourceText: z.array(AdjudicationSourceCitationSchema).min(1).max(20),
    assumptions: z.array(ControlledText(2_000)).max(50),
    uncertainty: NullableControlledText(4_000),
  })
  .strict();
export type AdjudicationAdvisorQuestionOutput = z.infer<
  typeof AdjudicationAdvisorQuestionOutputSchema
>;

export const AdjudicationAdvisorAnswerOutputSchema = z
  .object({
    /** Exact canonical human answer. No trim or whitespace normalization is permitted. */
    answer: ExactNonblankText(12_000),
  })
  .strict();
export type AdjudicationAdvisorAnswerOutput = z.infer<typeof AdjudicationAdvisorAnswerOutputSchema>;

/** Model suggestions use human-editable inputs, but remain untrusted proposals. */
export const AdjudicationAdvisorProposalOutputSchema = z
  .object({
    /** Structural guard: a model response can never claim to be authoritative. */
    authoritative: z.literal(false),
    renderedMessage: ExactNonblankText(16_000),
    proposedContractDisposition: ContractDispositionJudgmentInputSchema,
    proposedExecutionReadiness: ExecutionReadinessJudgmentInputSchema,
    proposedResponsibilityAuthority: ResponsibilityAuthorityJudgmentInputSchema,
    /** Phase 1 always carries one non-authoritative package/action pair. */
    proposedWorkPackage: ProposedWorkPackageSchema,
    proposedActions: z.array(ProposedActionRecordSchema).length(1),
    identifiedEvidenceNeeds: z.array(ControlledText(2_000)).max(50),
    /** Advisory only: a possible gap is never an authoritative nonconformance. */
    possibleGap: NullableControlledText(4_000),
    /** Advisory closure idea only; an ActionRecord is separate and human-controlled. */
    proposedClosureAction: NullableControlledText(4_000),
    citedSupportingSourceText: z.array(AdjudicationSourceCitationSchema).min(1).max(20),
    assumptions: z.array(ControlledText(2_000)).max(50),
    uncertainty: NullableControlledText(4_000),
    /** Informational only; no policy may use this to authorize acceptance. */
    confidence: z.number().min(0).max(1).multipleOf(0.001).nullable(),
  })
  .strict();
export type AdjudicationAdvisorProposalOutput = z.infer<
  typeof AdjudicationAdvisorProposalOutputSchema
>;

export const AdjudicationAdvisorRunStatusSchema = z.enum([
  'PENDING',
  'QUESTIONED',
  'PROPOSED',
  'FAILED',
]);
export type AdjudicationAdvisorRunStatus = z.infer<typeof AdjudicationAdvisorRunStatusSchema>;

/** The immutable model operation that a run executed. */
export const AdjudicationAdvisorOperationSchema = z.enum([
  'ASK_FOCUSED_QUESTION',
  'PROPOSE_AFTER_ANSWER',
]);
export type AdjudicationAdvisorOperation = z.infer<typeof AdjudicationAdvisorOperationSchema>;

/** A durable, visible failure record without credentials, URLs, or raw provider diagnostics. */
export const AdjudicationAdvisorRunFailureSchema = z
  .object({
    code: z.enum([
      'MODEL_UNAVAILABLE',
      'MODEL_TIMEOUT',
      'MALFORMED_OUTPUT',
      'UNSUPPORTED_CODE',
      'ABANDONED',
    ]),
    message: ControlledText(500),
    occurredAt: z.iso.datetime(),
  })
  .strict();
export type AdjudicationAdvisorRunFailure = z.infer<typeof AdjudicationAdvisorRunFailureSchema>;

/**
 * A redacted run summary for the workbench. The immutable input snapshot stays
 * on the run record; the UI receives enough state to render a pending call,
 * visible failure, and retry lineage without treating a run as authority.
 */
const AdjudicationAdvisorRunSummaryBaseSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    operation: AdjudicationAdvisorOperationSchema,
    status: AdjudicationAdvisorRunStatusSchema,
    retryOfAssistantRunId: z.uuid().nullable(),
    model: ControlledText(120),
    reasoningLevel: z.literal('high'),
    promptTemplateVersion: ControlledText(120),
    requestedAt: z.iso.datetime(),
    failure: AdjudicationAdvisorRunFailureSchema.nullable(),
  })
  .strict();

export const AdjudicationAdvisorRunSummarySchema =
  AdjudicationAdvisorRunSummaryBaseSchema.superRefine((value, context) => {
    if (value.status === 'FAILED' && value.failure === null) {
      context.addIssue({
        code: 'custom',
        path: ['failure'],
        message: 'a failed advisor run must expose its visible failure',
      });
    }
    if (value.status !== 'FAILED' && value.failure !== null) {
      context.addIssue({
        code: 'custom',
        path: ['failure'],
        message: 'only a failed advisor run may carry a failure record',
      });
    }
  });
export type AdjudicationAdvisorRunSummary = z.infer<typeof AdjudicationAdvisorRunSummarySchema>;

/** Server-built immutable context supplied to either advisor model operation. */
export const AdjudicationAdvisorContextSchema = z
  .object({
    organizationId: z.uuid(),
    programId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    requirementSetId: z.uuid(),
    sourceRequirementId: z.uuid(),
    engagementPackRevision: EngagementPackRevisionSchema,
    requirement: SourceRequirementSchema,
    currentAssessment: TailoringAssessmentSchema.nullable(),
    tailoringScheme: TailoringSchemeSchema,
    relevantClaims: z.array(SessionClaimSchema).max(MAX_ADJUDICATION_CONTEXT_ITEMS),
    linkedEvidenceSummaries: z
      .array(TailoringEvidenceSummarySchema)
      .max(MAX_ADJUDICATION_CONTEXT_ITEMS),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.requirement.id !== value.sourceRequirementId) {
      context.addIssue({
        code: 'custom',
        path: ['requirement'],
        message: 'advisor context requirement identity must match sourceRequirementId',
      });
    }
    if (value.tailoringScheme.id !== value.engagementPackRevision.configuration.tailoringSchemeId) {
      context.addIssue({
        code: 'custom',
        path: ['tailoringScheme'],
        message: 'advisor context scheme must match the engagement pack revision',
      });
    }
  });
export type AdjudicationAdvisorContext = z.infer<typeof AdjudicationAdvisorContextSchema>;

/** Input snapshot for a model call that asks one focused question. */
export const AdjudicationAdvisorQuestionInputSchema = AdjudicationAdvisorContextSchema.safeExtend({
  operation: z.literal('ASK_FOCUSED_QUESTION'),
  humanQuestion: NullableControlledText(8_000),
  additionalContext: NullableControlledText(8_000),
}).strict();
export type AdjudicationAdvisorQuestionInput = z.infer<
  typeof AdjudicationAdvisorQuestionInputSchema
>;

/** Input snapshot for the model call made after the single canonical human answer. */
export const AdjudicationAdvisorProposalInputSchema = AdjudicationAdvisorContextSchema.safeExtend({
  operation: z.literal('PROPOSE_AFTER_ANSWER'),
  advisorQuestionTurnId: z.uuid(),
  question: AdjudicationAdvisorQuestionOutputSchema,
  advisorAnswerTurnId: z.uuid(),
  answer: AdjudicationAdvisorAnswerOutputSchema,
  /** Optional human context supplied alongside the exact answer. */
  additionalContext: NullableControlledText(8_000).default(null),
}).strict();
export type AdjudicationAdvisorProposalInput = z.infer<
  typeof AdjudicationAdvisorProposalInputSchema
>;

/** Public command to request a focused advisor question. Context is loaded and frozen server-side. */
export const AdjudicationAdvisorQuestionRequestSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    humanQuestion: NullableControlledText(8_000).default(null),
    additionalContext: NullableControlledText(8_000).default(null),
    retryOfAssistantRunId: z.uuid().nullable().default(null),
  })
  .strict();
export type AdjudicationAdvisorQuestionRequest = z.infer<
  typeof AdjudicationAdvisorQuestionRequestSchema
>;

/** Public command carrying the exact response to the one outstanding focused question. */
export const AdjudicationAdvisorAnswerRequestSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    advisorQuestionTurnId: z.uuid(),
    answer: ExactNonblankText(12_000),
    additionalContext: NullableControlledText(8_000).default(null),
    retryOfAssistantRunId: z.uuid().nullable().default(null),
  })
  .strict();
export type AdjudicationAdvisorAnswerRequest = z.infer<
  typeof AdjudicationAdvisorAnswerRequestSchema
>;

/**
 * A failed proposal retry reuses the already immutable question and exact
 * human answer from the failed run's snapshot. It must not manufacture a
 * second human answer turn merely to retry model transport.
 */
export const AdjudicationAdvisorProposalRetryRequestSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    retryOfAssistantRunId: z.uuid(),
  })
  .strict();
export type AdjudicationAdvisorProposalRetryRequest = z.infer<
  typeof AdjudicationAdvisorProposalRetryRequestSchema
>;

export const AdvisorTurnKindSchema = z.enum([
  'ASSISTANT_QUESTION',
  'HUMAN_ANSWER',
  'ASSISTANT_PROPOSAL',
]);
export type AdvisorTurnKind = z.infer<typeof AdvisorTurnKindSchema>;

const AdvisorTurnBaseSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    assistantRunId: z.uuid().nullable(),
    replyToAdvisorTurnId: z.uuid().nullable(),
    createdByPersonId: z.uuid(),
    createdBySessionId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict();

/**
 * Append-only transcript DTO. The database additionally enforces reply
 * topology and at most one unresolved question; this shape makes invalid
 * terminal forms impossible at the transport boundary.
 */
export const AdvisorTurnSchema = z.discriminatedUnion('kind', [
  AdvisorTurnBaseSchema.extend({
    kind: z.literal('ASSISTANT_QUESTION'),
    assistantRunId: z.uuid(),
    replyToAdvisorTurnId: z.null(),
    question: AdjudicationAdvisorQuestionOutputSchema,
    answer: z.null(),
    proposal: z.null(),
  }).strict(),
  AdvisorTurnBaseSchema.extend({
    kind: z.literal('HUMAN_ANSWER'),
    assistantRunId: z.null(),
    replyToAdvisorTurnId: z.uuid(),
    question: z.null(),
    answer: AdjudicationAdvisorAnswerOutputSchema,
    proposal: z.null(),
  }).strict(),
  AdvisorTurnBaseSchema.extend({
    kind: z.literal('ASSISTANT_PROPOSAL'),
    assistantRunId: z.uuid(),
    replyToAdvisorTurnId: z.uuid(),
    question: z.null(),
    answer: z.null(),
    proposal: AdjudicationAdvisorProposalOutputSchema,
  }).strict(),
]);
export type AdvisorTurn = z.infer<typeof AdvisorTurnSchema>;

/**
 * A human accept command carries all three independently editable values. It
 * links the immutable proposal for provenance but never trusts its fields as an
 * authority shortcut; policy enforcement remains server-side. The current
 * judgment identities are an optimistic-concurrency token: every human edit
 * must affirm the exact three current records it reviewed.
 */
export const AdjudicationCurrentJudgmentIdsSchema = z
  .object({
    contractDisposition: z.uuid().nullable(),
    executionReadiness: z.uuid().nullable(),
    responsibilityAuthority: z.uuid().nullable(),
  })
  .strict();
export type AdjudicationCurrentJudgmentIds = z.infer<typeof AdjudicationCurrentJudgmentIdsSchema>;

export const AdjudicationJudgmentAcceptRequestSchema = z
  .object({
    projectId: z.uuid(),
    adjudicationSessionId: z.uuid(),
    sourceRequirementId: z.uuid(),
    advisorProposalTurnId: z.uuid(),
    expectedCurrentJudgmentIds: AdjudicationCurrentJudgmentIdsSchema,
    contractDisposition: ContractDispositionJudgmentInputSchema,
    executionReadiness: ExecutionReadinessJudgmentInputSchema,
    responsibilityAuthority: ResponsibilityAuthorityJudgmentInputSchema,
  })
  .strict();
export type AdjudicationJudgmentAcceptRequest = z.infer<
  typeof AdjudicationJudgmentAcceptRequestSchema
>;

/** A compact, tenant/project-bound session row for the workbench list. */
export const AdjudicationSessionListItemSchema = z
  .object({
    session: AdjudicationSessionSchema,
    sourceTag: ControlledText(200),
    status: AdjudicationSessionStatusSchema,
    updatedAt: z.iso.datetime(),
  })
  .strict();
export type AdjudicationSessionListItem = z.infer<typeof AdjudicationSessionListItemSchema>;

/** The complete Phase 1 workbench DTO. Proposals and current human authority stay visibly separate. */
export const AdjudicationSessionDetailSchema = z
  .object({
    session: AdjudicationSessionSchema,
    engagementPackRevision: EngagementPackRevisionSchema,
    requirement: SourceRequirementSchema,
    currentAssessment: TailoringAssessmentSchema.nullable(),
    tailoringScheme: TailoringSchemeSchema,
    claims: z.array(SessionClaimSchema),
    /** Immutable evidence summaries supplied to an advisor context, if any. */
    linkedEvidenceSummaries: z.array(TailoringEvidenceSummarySchema).default([]),
    advisorTurns: z.array(AdvisorTurnSchema),
    latestAdvisorRun: AdjudicationAdvisorRunSummarySchema.nullable(),
    currentJudgments: CurrentRequirementJudgmentsSchema,
    workPackages: z.array(WorkPackageSchema),
    actionRecords: z.array(ActionRecordSchema),
  })
  .strict();
export type AdjudicationSessionDetail = z.infer<typeof AdjudicationSessionDetailSchema>;
