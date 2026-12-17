// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  ApprovalDecisionSchema,
  AuthoritySeatKeySchema,
  DataClassificationSchema,
  EvidenceRequirementSchema,
  EvidenceTypeSchema,
  EvidenceValiditySchema,
  GateEvaluationResultSchema,
  GateStatusSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PinKindSchema,
  ProcessAssuranceAiRoleSchema,
  ProcessAssuranceGapOriginSchema,
  ProcessAssuranceGapStateSchema,
  ProcessAssuranceGapWorkItemSchema,
  ProcessAssuranceValiditySchema,
  ProductionReleaseStateSchema,
} from './process-assurance';

const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const IdentityKeySchema = FrozenText(120);
const UniqueSeatArray = z
  .array(AuthoritySeatKeySchema)
  .min(1)
  .refine((seats) => new Set(seats).size === seats.length, {
    message: 'Readiness authority seats must be unique.',
  });

export const READINESS_GENERATOR_VERSION = 'forgeops-cs4-readiness-go/1.0.0';

export const READINESS_EVIDENCE_RECORD_KINDS = {
  PROCEDURE: 'CS4_PROCEDURE_REVISION',
  PREPARATION: 'CS4_PREPARATION_RECORD',
  PERSONNEL: 'CS4_PERSONNEL_ROSTER_REVISION',
  CONDITIONS: 'CS4_CONDITIONS_RECORD',
  ITEM: 'CS4_READINESS_ITEM_EVIDENCE',
} as const;

export const READINESS_CATEGORIES = [
  'MATERIAL',
  'EQUIPMENT',
  'PROCEDURE',
  'PREPARATION',
  'PERSONNEL',
  'EVIDENCE',
  'CONDITIONS',
] as const;
export const ReadinessCategorySchema = z.enum(READINESS_CATEGORIES);
export type ReadinessCategory = z.infer<typeof ReadinessCategorySchema>;

export const ReadinessPolicyStateSchema = z.enum(['DRAFT', 'FROZEN', 'SUPERSEDED']);
export type ReadinessPolicyState = z.infer<typeof ReadinessPolicyStateSchema>;

export const ReadinessItemDispositionSchema = z.enum([
  'SATISFIED',
  'SATISFIED_WITH_CONSTRAINT',
  'NOT_SATISFIED',
  'NOT_APPLICABLE',
]);
export type ReadinessItemDisposition = z.infer<typeof ReadinessItemDispositionSchema>;

export const ReadinessResultSchema = z.enum(['GO', 'GO_WITH_CONSTRAINT', 'NO_GO', 'INVALIDATED']);
export type ReadinessResult = z.infer<typeof ReadinessResultSchema>;

export const ReadinessEvidenceRefSchema = z.object({
  sourceRecordType: FrozenText(80),
  sourceRecordId: z.uuid(),
  sourceRevision: z.number().int().positive().nullable(),
  title: FrozenText(240),
  evidenceType: EvidenceTypeSchema,
  pinKind: PinKindSchema,
  validity: EvidenceValiditySchema,
  contentSha256: Sha256Schema,
  dataClassification: DataClassificationSchema,
});
export type ReadinessEvidenceRef = z.infer<typeof ReadinessEvidenceRefSchema>;

export const ReadinessItemDefinitionSchema = z.object({
  id: z.uuid(),
  policyId: z.uuid(),
  category: ReadinessCategorySchema,
  itemKey: FrozenText(120),
  title: FrozenText(240),
  description: FrozenText(1000),
  requirement: EvidenceRequirementSchema,
  ownerSeat: AuthoritySeatKeySchema,
  allowedEvidenceTypes: z.array(EvidenceTypeSchema).min(1),
  constraintAllowed: z.boolean(),
  ordinal: z.number().int().nonnegative(),
});
export type ReadinessItemDefinition = z.infer<typeof ReadinessItemDefinitionSchema>;

export const ReadinessPolicySchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  revision: z.number().int().positive(),
  state: ReadinessPolicyStateSchema,
  sourceCitation: FrozenText(500),
  sourceIssue: FrozenText(80).nullable(),
  sourceIssueVerified: z.boolean(),
  requiredSeats: UniqueSeatArray,
  snapshotSha256: Sha256Schema,
  validity: ProcessAssuranceValiditySchema,
  invalidationReason: FrozenText(500).nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ReadinessPolicy = z.infer<typeof ReadinessPolicySchema>;
export const ReadinessPolicyListSchema = z.array(ReadinessPolicySchema);

export const ReadinessBindingSchema = z.object({
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  containerId: z.uuid(),
  passportId: z.uuid(),
  g1EvaluationId: z.uuid(),
  g1SnapshotSha256: Sha256Schema,
  equipmentConfigurationId: z.uuid(),
  equipmentConfigurationRevision: z.number().int().positive(),
  equipmentConfigurationSha256: Sha256Schema,
  processConfigurationId: z.uuid(),
  processConfigurationRevision: z.number().int().positive(),
  processConfigurationSha256: Sha256Schema,
  processEnvelopeId: z.uuid(),
  processEnvelopeRevision: z.number().int().positive(),
  processEnvelopeSha256: Sha256Schema,
  g2EvaluationId: z.uuid(),
  g2SnapshotSha256: Sha256Schema,
  procedureRevisionId: z.uuid().nullable(),
  procedureSha256: Sha256Schema.nullable(),
  preparationRecordId: z.uuid().nullable(),
  preparationSha256: Sha256Schema.nullable(),
  personnelRosterRevisionId: z.uuid().nullable(),
  personnelRosterSha256: Sha256Schema.nullable(),
  conditionsRecordId: z.uuid().nullable(),
  conditionsSha256: Sha256Schema.nullable(),
});
export type ReadinessBinding = z.infer<typeof ReadinessBindingSchema>;

export const ReadinessItemInputSchema = z
  .object({
    definitionId: z.uuid(),
    disposition: ReadinessItemDispositionSchema,
    evidence: z.array(ReadinessEvidenceRefSchema),
    constraintRationale: FrozenText(1000).nullable(),
    ownerPersonId: z.uuid().nullable(),
  })
  .superRefine((item, context) => {
    if (item.disposition === 'SATISFIED_WITH_CONSTRAINT' && item.constraintRationale === null) {
      context.addIssue({
        code: 'custom',
        path: ['constraintRationale'],
        message: 'A constrained readiness item requires an explicit rationale.',
      });
    }
    if (item.disposition === 'SATISFIED_WITH_CONSTRAINT' && item.ownerPersonId === null) {
      context.addIssue({
        code: 'custom',
        path: ['ownerPersonId'],
        message: 'A constrained readiness item requires a named owner.',
      });
    }
    if (item.disposition !== 'SATISFIED_WITH_CONSTRAINT' && item.constraintRationale !== null) {
      context.addIssue({
        code: 'custom',
        path: ['constraintRationale'],
        message: 'Constraint rationale is only valid for a constrained item.',
      });
    }
  });
export type ReadinessItemInput = z.infer<typeof ReadinessItemInputSchema>;

export const ReadinessItemSchema = ReadinessItemInputSchema.extend({
  id: z.uuid(),
  reviewId: z.uuid(),
  category: ReadinessCategorySchema,
  itemKey: FrozenText(120),
  title: FrozenText(240),
  requirement: EvidenceRequirementSchema,
  ownerSeat: AuthoritySeatKeySchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ReadinessItem = z.infer<typeof ReadinessItemSchema>;

export const ReadinessReviewSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  policyId: z.uuid(),
  policyRevision: z.number().int().positive(),
  displayKey: FrozenText(120),
  revision: z.number().int().positive(),
  binding: ReadinessBindingSchema,
  result: ReadinessResultSchema,
  validity: ProcessAssuranceValiditySchema,
  invalidationReason: FrozenText(500).nullable(),
  invalidatedAt: z.iso.datetime().nullable(),
  snapshotSha256: Sha256Schema,
  gateEvaluationId: z.uuid().nullable(),
  productionReleaseState: ProductionReleaseStateSchema,
  createdByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ReadinessReview = z.infer<typeof ReadinessReviewSchema>;
export const ReadinessReviewListSchema = z.array(ReadinessReviewSchema);

export const ReadinessApprovalSchema = z.object({
  personId: z.uuid(),
  seat: AuthoritySeatKeySchema,
  decision: ApprovalDecisionSchema,
});
export type ReadinessApproval = z.infer<typeof ReadinessApprovalSchema>;

export const G3ReadinessItemSnapshotSchema = z.object({
  definitionId: z.uuid(),
  category: ReadinessCategorySchema,
  itemKey: FrozenText(120),
  requirement: EvidenceRequirementSchema,
  ownerSeat: AuthoritySeatKeySchema,
  allowedEvidenceTypes: z.array(EvidenceTypeSchema).min(1),
  constraintAllowed: z.boolean(),
  disposition: ReadinessItemDispositionSchema,
  evidence: z.array(ReadinessEvidenceRefSchema),
  constraintRationale: FrozenText(1000).nullable(),
  ownerPersonId: z.uuid().nullable(),
});
export type G3ReadinessItemSnapshot = z.infer<typeof G3ReadinessItemSnapshotSchema>;

export const G3GateSnapshotSchema = z.object({
  gate: z.literal('G3'),
  reviewId: z.uuid(),
  reviewRevision: z.number().int().positive(),
  policyId: z.uuid(),
  policyRevision: z.number().int().positive(),
  policySnapshotSha256: Sha256Schema,
  policyState: ReadinessPolicyStateSchema,
  policySourceIssueVerified: z.boolean(),
  policyCurrent: z.boolean(),
  configurationDriftDetected: z.boolean(),
  binding: ReadinessBindingSchema,
  materialBindingMatches: z.boolean(),
  equipmentBindingMatches: z.boolean(),
  processBindingMatches: z.boolean(),
  procedureBindingMatches: z.boolean(),
  preparationBindingMatches: z.boolean(),
  personnelBindingMatches: z.boolean(),
  evidenceBindingMatches: z.boolean(),
  conditionsBindingMatches: z.boolean(),
  g1Status: GateStatusSchema.nullable(),
  g1Stale: z.boolean(),
  g2Status: GateStatusSchema.nullable(),
  g2Stale: z.boolean(),
  requiredSeats: UniqueSeatArray,
  occupiedSeats: z.array(AuthoritySeatKeySchema),
  approvals: z.array(ReadinessApprovalSchema),
  reviewCreatorPersonId: z.uuid(),
  items: z.array(G3ReadinessItemSnapshotSchema).min(1),
  productionReleaseRequested: z.boolean(),
  dataClassification: DataClassificationSchema,
});
export type G3GateSnapshot = z.infer<typeof G3GateSnapshotSchema>;

export const CreateReadinessPolicyRequestSchema = z
  .object({
    projectId: z.uuid(),
    pilotId: z.uuid(),
    displayKey: FrozenText(120),
    sourceCitation: FrozenText(500),
    sourceIssue: FrozenText(80).nullable(),
    sourceIssueVerified: z.boolean(),
    requiredSeats: UniqueSeatArray,
    itemDefinitions: z
      .array(ReadinessItemDefinitionSchema.omit({ id: true, policyId: true }))
      .min(1),
  })
  .superRefine((policy, context) => {
    for (const category of READINESS_CATEGORIES) {
      if (!policy.itemDefinitions.some((definition) => definition.category === category)) {
        context.addIssue({
          code: 'custom',
          path: ['itemDefinitions'],
          message: `Frozen readiness policy requires at least one ${category} item.`,
        });
      }
    }
  });
export type CreateReadinessPolicyRequest = z.infer<typeof CreateReadinessPolicyRequestSchema>;

export const FreezeReadinessPolicyRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
});
export type FreezeReadinessPolicyRequest = z.infer<typeof FreezeReadinessPolicyRequestSchema>;

export const CreateReadinessReviewRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  policyId: z.uuid(),
  displayKey: FrozenText(120),
  binding: ReadinessBindingSchema,
  items: z.array(ReadinessItemInputSchema).min(1),
});
export type CreateReadinessReviewRequest = z.infer<typeof CreateReadinessReviewRequestSchema>;

export const EvaluateReadinessG3RequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  persistGaps: z.literal(true).default(true),
});
export type EvaluateReadinessG3Request = z.infer<typeof EvaluateReadinessG3RequestSchema>;

export const ReviewReadinessRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  seat: AuthoritySeatKeySchema,
  decision: ApprovalDecisionSchema,
});
export type ReviewReadinessRequest = z.infer<typeof ReviewReadinessRequestSchema>;

export const IssueReadinessGoRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  evaluationId: z.uuid(),
});
export type IssueReadinessGoRequest = z.infer<typeof IssueReadinessGoRequestSchema>;

export const IssuedReadinessGoArtifactSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  readinessReviewId: z.uuid(),
  kind: z.literal('READINESS_GO'),
  generatorVersion: z.literal(READINESS_GENERATOR_VERSION),
  contentSha256: Sha256Schema,
  inputSnapshotSha256: Sha256Schema,
  approvalState: FrozenText(80),
  dataClassification: DataClassificationSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
});
export type IssuedReadinessGoArtifact = z.infer<typeof IssuedReadinessGoArtifactSchema>;

export const ReadinessReviewDetailSchema = ReadinessReviewSchema.extend({
  policy: ReadinessPolicySchema,
  itemDefinitions: z.array(ReadinessItemDefinitionSchema),
  items: z.array(ReadinessItemSchema),
  evaluation: GateEvaluationResultSchema.nullable(),
  evaluationValidity: ProcessAssuranceValiditySchema.nullable(),
  approvals: z.array(ReadinessApprovalSchema),
  gaps: z.array(
    z.object({
      id: z.uuid(),
      code: FrozenText(80),
      message: FrozenText(500),
      ownerSeat: AuthoritySeatKeySchema,
      ownerPersonId: z.uuid().nullable(),
      origin: ProcessAssuranceGapOriginSchema,
      state: ProcessAssuranceGapStateSchema,
    }),
  ),
  gapWorkItems: z.array(ProcessAssuranceGapWorkItemSchema),
  artifact: IssuedReadinessGoArtifactSchema.nullable(),
  failedPredicates: z.array(
    z.object({
      code: FrozenText(80),
      message: FrozenText(500),
      ownerSeat: AuthoritySeatKeySchema,
      ownerPersonId: z.uuid().nullable(),
      workItemDisplayId: FrozenText(24).nullable(),
    }),
  ),
  authorityStrip: z.object({
    gate: z.literal('G3'),
    gateStatus: GateStatusSchema.nullable(),
    snapshotHash: Sha256Schema,
    validity: ProcessAssuranceValiditySchema,
    aiRole: ProcessAssuranceAiRoleSchema,
    namedApproverPersonId: z.uuid().nullable(),
    productionReleaseState: ProductionReleaseStateSchema,
    productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  }),
});
export type ReadinessReviewDetail = z.infer<typeof ReadinessReviewDetailSchema>;

export const ProcessAssuranceReadinessParamsSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  reviewId: z.uuid(),
});
export const ProcessAssuranceReadinessArtifactParamsSchema = z.object({
  reviewId: z.uuid(),
});

export const SYNTHETIC_READINESS_POLICY_ID = '0190f000-0000-7000-8000-000000001100';
export const SYNTHETIC_READINESS_REVIEW_IDS = {
  GO: '0190f000-0000-7000-8000-000000001110',
  NO_GO: '0190f000-0000-7000-8000-000000001111',
} as const;
export const SYNTHETIC_READINESS_BINDING_IDS = {
  PROCEDURE_REVISION: '0190f000-0000-7000-8000-000000001120',
  PREPARATION_RECORD: '0190f000-0000-7000-8000-000000001121',
  PERSONNEL_ROSTER_REVISION: '0190f000-0000-7000-8000-000000001122',
  CONDITIONS_RECORD: '0190f000-0000-7000-8000-000000001123',
} as const;
