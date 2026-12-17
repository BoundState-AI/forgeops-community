// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { z } from 'zod';

export const EvidenceTypeSchema = z.enum([
  'MEASURED',
  'SUPPLIER_DECLARED',
  'LITERATURE',
  'MODELED',
  'ASSUMED',
  'HUMAN_APPROVED',
]);
export type EvidenceType = z.infer<typeof EvidenceTypeSchema>;

export const EvidenceValiditySchema = z.enum([
  'DRAFT',
  'PENDING_REVIEW',
  'VERIFIED',
  'NON_COMPARABLE',
  'INVALID',
  'EXPIRED',
  'SUPERSEDED',
]);
export type EvidenceValidity = z.infer<typeof EvidenceValiditySchema>;

export const GateIdSchema = z.enum(['G0', 'G1', 'G2', 'G3', 'G4']);
export type GateId = z.infer<typeof GateIdSchema>;

export const GateStatusSchema = z.enum([
  'DRAFT',
  'IN_REVIEW',
  'PASS',
  'PASS_WITH_CONSTRAINT',
  'FAIL',
  'INVALIDATED',
  'SUPERSEDED',
  'PROHIBITED',
]);
export type GateStatus = z.infer<typeof GateStatusSchema>;

export const PinKindSchema = z.enum([
  'PUBLIC_MATERIAL',
  'PUBLIC_SPEC',
  'FIXTURE_ASSUMPTION',
  'SYNTHETIC_IDENTITY',
  'POLICY',
]);
export type PinKind = z.infer<typeof PinKindSchema>;

export const DataClassificationSchema = z.enum(['SYNTHETIC', 'APPROVED_NON_CONTROLLED']);
export type DataClassification = z.infer<typeof DataClassificationSchema>;

export const EvidenceRequirementSchema = z.enum(['REQUIRED', 'OPTIONAL', 'WAIVABLE']);
export type EvidenceRequirement = z.infer<typeof EvidenceRequirementSchema>;

export const AuthoritySeatKeySchema = z.enum([
  'TECHNICAL',
  'MATERIALS',
  'PROCESS',
  'QUALITY',
  'SAFETY',
  'APPLICATION',
]);
export type AuthoritySeatKey = z.infer<typeof AuthoritySeatKeySchema>;

export const ApplicabilityMatrixStateSchema = z.enum([
  'DRAFT',
  'IN_REVIEW',
  'RELEASED',
  'SUPERSEDED',
]);
export type ApplicabilityMatrixState = z.infer<typeof ApplicabilityMatrixStateSchema>;

export const ApplicationCriticalitySchema = z.enum([
  'UNCLASSIFIED',
  'DEVELOPMENT',
  'PRODUCTION_INTENT',
]);
export type ApplicationCriticality = z.infer<typeof ApplicationCriticalitySchema>;

export const EvidenceDomainSchema = z.enum([
  'SAMPLING',
  'CHEMISTRY',
  'PSD_RAW',
  'EXPOSURE_CUSTODY',
  'MANUFACTURING_ROUTE',
  'MORPHOLOGY',
  'DENSITY_FLOW',
  'INTERNAL_STATE',
  'PHASES',
  'INTERSTITIAL_SURFACE_MOISTURE',
  'PACKAGING',
]);
export type EvidenceDomain = z.infer<typeof EvidenceDomainSchema>;

export const ALWAYS_ON_G1_DOMAINS = [
  'SAMPLING',
  'CHEMISTRY',
  'PSD_RAW',
  'EXPOSURE_CUSTODY',
] as const satisfies readonly EvidenceDomain[];

export const CANDIDATE_BASELINE_G1_DOMAINS = [
  'MORPHOLOGY',
  'DENSITY_FLOW',
  'INTERSTITIAL_SURFACE_MOISTURE',
  'PACKAGING',
] as const satisfies readonly EvidenceDomain[];

export const NEW_PRODUCT_ADDITIVE_G1_DOMAINS = [
  'MANUFACTURING_ROUTE',
  'INTERNAL_STATE',
  'PHASES',
] as const satisfies readonly EvidenceDomain[];

export const NEW_PRODUCT_G1_DOMAINS = [
  ...CANDIDATE_BASELINE_G1_DOMAINS,
  ...NEW_PRODUCT_ADDITIVE_G1_DOMAINS,
] as const satisfies readonly EvidenceDomain[];

export const CANDIDATE_G1_DOMAINS = [
  ...ALWAYS_ON_G1_DOMAINS,
  ...CANDIDATE_BASELINE_G1_DOMAINS,
] as const satisfies readonly EvidenceDomain[];

export const G1_DEFAULT_PERMITTED_EVIDENCE_TYPES = [
  'MEASURED',
  'HUMAN_APPROVED',
] as const satisfies readonly EvidenceType[];

export const ArtifactKindSchema = z.enum([
  'RECIPE',
  'RUN_SHEET',
  'DOE_AUTHORIZATION',
  'READINESS_GO',
  'APPROVED_PROCESS_REGION',
  'QUALIFICATION_CLAIM',
  'PRODUCTION_RELEASE',
  'TRANSFER_EXPORT',
  'PROCESS_DECISION_PACKET',
]);
export type ArtifactKind = z.infer<typeof ArtifactKindSchema>;

export const ApplicationCaseStateSchema = z.enum(['DRAFT', 'FROZEN', 'INVALIDATED', 'SUPERSEDED']);
export type ApplicationCaseState = z.infer<typeof ApplicationCaseStateSchema>;

export const FeasibilityOutcomeSchema = z.enum(['FEASIBLE', 'DEVELOPMENT_REQUIRED', 'UNSUPPORTED']);
export type FeasibilityOutcome = z.infer<typeof FeasibilityOutcomeSchema>;

export const ProcessAssuranceValiditySchema = z.enum(['VALID', 'INVALIDATED', 'SUPERSEDED']);
export type ProcessAssuranceValidity = z.infer<typeof ProcessAssuranceValiditySchema>;

export const ProcessAssuranceGapOriginSchema = z.enum(['GATE_EVALUATION', 'HUMAN_COMMAND']);
export type ProcessAssuranceGapOrigin = z.infer<typeof ProcessAssuranceGapOriginSchema>;

export const ProcessAssuranceGapStateSchema = z.enum(['OPEN', 'SUPERSEDED']);
export type ProcessAssuranceGapState = z.infer<typeof ProcessAssuranceGapStateSchema>;

export const ProcessAssuranceGapWorkItemLinkTypeSchema = z.enum(['CLOSURE_ACTION']);
export type ProcessAssuranceGapWorkItemLinkType = z.infer<
  typeof ProcessAssuranceGapWorkItemLinkTypeSchema
>;

export const IssuedArtifactKindSchema = z.enum([
  'FEASIBILITY_EXPORT',
  'FEEDSTOCK_PASSPORT',
  'TRANSFER_EXPORT',
  'PROCESS_DECISION_PACKET',
  'READINESS_GO',
  'QUALIFICATION_CLAIM',
]);
export type IssuedArtifactKind = z.infer<typeof IssuedArtifactKindSchema>;

export const ProcessAssuranceAiRoleSchema = z.literal('NONE');
export type ProcessAssuranceAiRole = z.infer<typeof ProcessAssuranceAiRoleSchema>;

export const FEASIBILITY_GENERATOR_VERSION = 'forgeops-cs1-feasibility/1.0.0';
export const PILOT_NOT_PRODUCTION_RELEASE_LABEL = 'PILOT / NOT PRODUCTION RELEASE';
export const PROCESS_ASSURANCE_AI_ROLE = 'NONE' as const;

export const ProductionReleaseStateSchema = z.enum(['NOT_AUTHORIZED']);
export type ProductionReleaseState = z.infer<typeof ProductionReleaseStateSchema>;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const IdentityKeySchema = z.string().trim().min(1).max(120);
const FrozenText = (max: number) => z.string().trim().min(1).max(max);

export const SupplierManufacturingChangeSchema = z.object({
  supplierChanged: z.boolean(),
  manufacturingRouteChanged: z.boolean(),
});
export type SupplierManufacturingChange = z.infer<typeof SupplierManufacturingChangeSchema>;

export const InvokedRequirementSchema = z.object({
  id: FrozenText(160),
  revision: FrozenText(80),
});
export type InvokedRequirement = z.infer<typeof InvokedRequirementSchema>;

export const ApplicationAssumptionSchema = z.object({
  key: FrozenText(160),
  value: FrozenText(500),
  rationale: FrozenText(1000),
  owner: FrozenText(160),
  verificationState: z.enum(['UNVERIFIED', 'VERIFIED', 'REPLACED']),
  intendedUse: FrozenText(500),
  replacementTrigger: FrozenText(500),
});
export type ApplicationAssumption = z.infer<typeof ApplicationAssumptionSchema>;

export const ApplicationAnalogueSchema = z.object({
  materialIdentityKey: IdentityKeySchema,
  role: z.enum(['REFERENCE', 'NON_EQUIVALENT']),
  rationale: FrozenText(1000),
});
export type ApplicationAnalogue = z.infer<typeof ApplicationAnalogueSchema>;

export const FeasibilityClaimSchema = z.object({
  statement: FrozenText(1000),
  basis: FrozenText(1000),
  inferred: z.literal(false),
});
export type FeasibilityClaim = z.infer<typeof FeasibilityClaimSchema>;

export const FeasibilityLimitSchema = z
  .object({
    name: FrozenText(160),
    value: z.string().trim().min(1).max(160).nullable(),
    unit: z.string().trim().min(1).max(40).nullable(),
    source: FrozenText(500).nullable(),
    inferred: z.literal(false),
  })
  .superRefine((limit, context) => {
    if ((limit.value === null) !== (limit.unit === null)) {
      context.addIssue({
        code: 'custom',
        message: 'A feasibility limit value and unit must be supplied together.',
      });
    }

    if (limit.value !== null && limit.source === null) {
      context.addIssue({
        code: 'custom',
        message:
          'A feasibility limit value requires an explicit source; limits are never inferred.',
      });
    }
  });
export type FeasibilityLimit = z.infer<typeof FeasibilityLimitSchema>;

export const CitedFixtureAssumptionSchema = z.object({
  key: FrozenText(160),
  verificationState: z.enum(['UNVERIFIED', 'VERIFIED', 'REPLACED']),
});
export type CitedFixtureAssumption = z.infer<typeof CitedFixtureAssumptionSchema>;

export const ProcessAssuranceIdempotencyKeySchema = z.string().trim().min(8).max(200);

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalizeJson(entry)).join(',')}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalizeJson(record[key])}`)
    .join(',')}}`;
}

export function hashCanonicalJson(value: unknown): string {
  return createHash('sha256').update(canonicalizeJson(value)).digest('hex');
}

export const MaterialIdentitySchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  identityKey: IdentityKeySchema,
  designationSystem: FrozenText(40),
  designation: FrozenText(80),
  gradeVariant: FrozenText(80).nullable(),
  governingSpecFamily: FrozenText(160).nullable(),
  governingSpecRevision: FrozenText(80),
  productForm: FrozenText(120).nullable(),
  condition: FrozenText(120).nullable(),
  manufacturingRoute: FrozenText(160).nullable(),
  fieldClassifications: z.record(z.string(), PinKindSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type MaterialIdentity = z.infer<typeof MaterialIdentitySchema>;

export const FixtureAssumptionRecordSchema = z.object({
  key: FrozenText(160),
  value: FrozenText(500),
  rationale: FrozenText(1000),
  owner: FrozenText(160),
  verificationState: z.enum(['UNVERIFIED', 'VERIFIED', 'REPLACED']),
  intendedUse: FrozenText(500),
  replacementTrigger: FrozenText(500),
});
export type FixtureAssumptionRecord = z.infer<typeof FixtureAssumptionRecordSchema>;

const FixturePinBase = {
  key: FrozenText(160),
  value: FrozenText(500),
  replaceable: z.boolean(),
};

export const FixturePinSchema = z.discriminatedUnion('kind', [
  z.object({
    ...FixturePinBase,
    kind: z.enum(['PUBLIC_MATERIAL', 'PUBLIC_SPEC']),
    citedPublicSource: FrozenText(500),
    assumption: z.null(),
  }),
  z.object({
    ...FixturePinBase,
    kind: z.literal('FIXTURE_ASSUMPTION'),
    citedPublicSource: z.null(),
    assumption: FixtureAssumptionRecordSchema,
  }),
  z.object({
    ...FixturePinBase,
    kind: z.enum(['SYNTHETIC_IDENTITY', 'POLICY']),
    citedPublicSource: FrozenText(500).nullable(),
    assumption: z.null(),
  }),
]);
export type FixturePin = z.infer<typeof FixturePinSchema>;

export const FixtureManifestSchema = z.object({
  version: z.number().int().positive(),
  format: z.literal('forgeops.process-assurance-fixture/v1'),
  dataClassification: DataClassificationSchema,
  pins: z.array(FixturePinSchema).min(1),
  contentSha256: Sha256Schema,
});
export type FixtureManifest = z.infer<typeof FixtureManifestSchema>;

export const ApplicabilityPredicateSchema = z.object({
  identityKey: IdentityKeySchema.nullable(),
  designation: FrozenText(80).nullable(),
  isCandidate: z.boolean().nullable(),
  isNewProduct: z.boolean().nullable(),
  criticality: ApplicationCriticalitySchema.nullable(),
  intendedEvidenceUse: FrozenText(160).nullable(),
  supplierManufacturingChange: SupplierManufacturingChangeSchema.nullable(),
  invokedRequirements: z.array(InvokedRequirementSchema).min(1).nullable(),
});
export type ApplicabilityPredicate = z.infer<typeof ApplicabilityPredicateSchema>;

export const ApplicabilityRuleSchema = z.object({
  id: FrozenText(80),
  order: z.number().int().nonnegative(),
  predicates: ApplicabilityPredicateSchema,
  requiredDomains: z.array(EvidenceDomainSchema),
  permittedEvidenceTypes: z.array(EvidenceTypeSchema).min(1),
  defaultAction: z.enum(['REQUIRE', 'PROHIBIT']),
});
export type ApplicabilityRule = z.infer<typeof ApplicabilityRuleSchema>;

export const GateEvidenceItemSchema = z.object({
  domain: EvidenceDomainSchema,
  evidenceType: EvidenceTypeSchema,
  pinKind: PinKindSchema,
  validity: EvidenceValiditySchema,
  dataClassification: DataClassificationSchema,
  materialIdentityKey: IdentityKeySchema,
  methodId: FrozenText(120),
  instrumentId: FrozenText(120),
  laboratoryId: FrozenText(120),
  rawAssetSha256: Sha256Schema,
  reviewerPersonId: z.uuid(),
  realWorldAuthority: z.literal(false),
});
export type GateEvidenceItem = z.infer<typeof GateEvidenceItemSchema>;

export const RequestedFeasibilityDispositionSchema = z.enum([
  'NONE',
  'FEASIBLE',
  'DEVELOPMENT_REQUIRED',
  'UNSUPPORTED',
]);
export type RequestedFeasibilityDisposition = z.infer<typeof RequestedFeasibilityDispositionSchema>;

export const GateSnapshotSchema = z.object({
  gate: GateIdSchema,
  targetMaterialIdentityKey: IdentityKeySchema,
  evidenceMaterialIdentityKey: IdentityKeySchema,
  criticality: ApplicationCriticalitySchema,
  isCandidate: z.boolean().nullable(),
  isNewProduct: z.boolean().nullable(),
  designation: FrozenText(80),
  intendedEvidenceUse: FrozenText(160).nullable().default(null),
  supplierManufacturingChange: SupplierManufacturingChangeSchema.nullable().default(null),
  invokedRequirements: z.array(InvokedRequirementSchema).default([]),
  dataClassification: DataClassificationSchema,
  governingSpecRevision: FrozenText(80),
  requestedDisposition: RequestedFeasibilityDispositionSchema,
  requirementsBaselinePresent: z.boolean(),
  technicalApproverPresent: z.boolean(),
  intakeComplete: z.boolean().default(true),
  analoguesRecorded: z.boolean().default(true),
  baselineFrozen: z.boolean().default(true),
  baselineReleased: z.boolean().default(true),
  citedFixtureAssumptions: z.array(CitedFixtureAssumptionSchema).default([]),
  evidence: z.array(GateEvidenceItemSchema),
});
export type GateSnapshot = z.infer<typeof GateSnapshotSchema>;

export const G0GateSnapshotSchema = GateSnapshotSchema.extend({
  gate: z.literal('G0'),
  intakeComplete: z.boolean(),
  analoguesRecorded: z.boolean(),
  baselineFrozen: z.boolean(),
  baselineReleased: z.boolean(),
});
export type G0GateSnapshot = z.infer<typeof G0GateSnapshotSchema>;

export const GateGapSchema = z.object({
  domain: EvidenceDomainSchema.nullable(),
  code: FrozenText(80),
  message: FrozenText(500),
});
export type GateGap = z.infer<typeof GateGapSchema>;

export const GateEvaluationResultSchema = z.object({
  gate: GateIdSchema,
  status: GateStatusSchema,
  ruleIds: z.array(FrozenText(80)),
  gaps: z.array(GateGapSchema),
  productionReleaseState: ProductionReleaseStateSchema,
});
export type GateEvaluationResult = z.infer<typeof GateEvaluationResultSchema>;

export const ApprovalDecisionSchema = z.enum(['APPROVE', 'REJECT', 'REQUEST_CHANGES']);
export type ApprovalDecision = z.infer<typeof ApprovalDecisionSchema>;

export const ApprovalEventSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  actorPersonId: z.uuid(),
  actorSessionId: z.uuid().nullable(),
  seat: AuthoritySeatKeySchema.nullable(),
  roleContext: FrozenText(64).nullable(),
  authenticationContext: z.record(z.string(), z.json()).nullable(),
  targetType: FrozenText(120),
  targetId: z.uuid(),
  targetRevision: z.number().int().positive(),
  decision: ApprovalDecisionSchema,
  createdAt: z.iso.datetime(),
});
export type ApprovalEvent = z.infer<typeof ApprovalEventSchema>;

export const MatrixReviewDecisionSchema = z.object({
  ownerPersonId: z.uuid(),
  reviewerPersonId: z.uuid(),
});
export type MatrixReviewDecision = z.infer<typeof MatrixReviewDecisionSchema>;

export const MatrixReleaseDecisionSchema = z.object({
  ownerPersonId: z.uuid(),
  reviewerPersonIds: z.array(z.uuid()).min(1),
});
export type MatrixReleaseDecision = z.infer<typeof MatrixReleaseDecisionSchema>;

/** @deprecated Client-supplied reviewer ids are not a dual-review. */
export const MatrixPublishRequestSchema = MatrixReleaseDecisionSchema;
export type MatrixPublishRequest = MatrixReleaseDecision;

export const SeatAssignmentCommandSchema = z.object({
  seat: AuthoritySeatKeySchema,
  holderPersonId: z.uuid(),
  deputyPersonId: z.uuid(),
});
export type SeatAssignmentCommand = z.infer<typeof SeatAssignmentCommandSchema>;

export const SeatAssignmentRequestSchema = SeatAssignmentCommandSchema.extend({
  actorPersonId: z.uuid(),
  holderRoleKeys: z.array(z.string().min(1).max(64)),
  deputyRoleKeys: z.array(z.string().min(1).max(64)),
});
export type SeatAssignmentRequest = z.infer<typeof SeatAssignmentRequestSchema>;

export const ArtifactEligibilityRequestSchema = z.object({
  artifactKind: ArtifactKindSchema,
  evaluation: GateEvaluationResultSchema.optional(),
  g1Evaluation: GateEvaluationResultSchema.optional(),
  g2Evaluation: GateEvaluationResultSchema.optional(),
  g3Evaluation: GateEvaluationResultSchema.optional(),
  g4Evaluation: GateEvaluationResultSchema.optional(),
  g1Stale: z.boolean().default(false),
  g2Stale: z.boolean().default(false),
  g3Stale: z.boolean().default(false),
  g4Stale: z.boolean().default(false),
  sourceMaterialIdentityKey: IdentityKeySchema.nullable().default(null),
  targetMaterialIdentityKey: IdentityKeySchema.nullable().default(null),
  copiesParametersAcrossIdentities: z.boolean().default(false),
  treatsFixtureAssumptionAsMeasured: z.boolean().default(false),
  productionReleaseRequested: z.boolean().default(false),
  claimedEnvelopeState: z
    .enum([
      'OBSERVED_POINT',
      'DEVELOPMENT_REGION',
      'QUALIFICATION_CANDIDATE',
      'APPROVED_PROCESS_REGION',
      'INVALIDATED',
    ])
    .nullable()
    .default(null),
  couponCount: z.number().int().nonnegative().nullable().default(null),
});
export type ArtifactEligibilityRequest = z.infer<typeof ArtifactEligibilityRequestSchema>;

export const ArtifactEligibilityCommandSchema = z.object({
  artifactKind: ArtifactKindSchema,
  evaluationId: z.uuid(),
});
export type ArtifactEligibilityCommand = z.infer<typeof ArtifactEligibilityCommandSchema>;

export const SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID = '0190f000-0000-7000-8000-0000000000a0';
export const SYNTHETIC_FIXTURE_MANIFEST_ID = '0190f000-0000-7000-8000-0000000000a1';
export const SYNTHETIC_APPLICABILITY_MATRIX_ID = '0190f000-0000-7000-8000-0000000000a2';
export const SYNTHETIC_APPLICABILITY_MATRIX_V2_ID = '0190f000-0000-7000-8000-0000000000a3';

/**
 * These are revoked synthetic AuthSession rows created by the database seed.
 * Process-assurance approvals intentionally cannot use invented session ids:
 * the persistence boundary verifies that each approval is bound to the same
 * tenant/person/session tuple. They are audit identities only and cannot be
 * used to authenticate.
 */
export const SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS = {
  QUALITY_PUBLISHER: '0190f000-0000-7000-8000-0000000000c0',
  ENGINEER_REVIEWER: '0190f000-0000-7000-8000-0000000000c3',
  MANUFACTURING_REVIEWER: '0190f000-0000-7000-8000-0000000000c4',
} as const;

export const SYNTHETIC_MATERIAL_IDENTITY_IDS = {
  SAE_4340: '0190f000-0000-7000-8000-0000000000b0',
  SAE_4330: '0190f000-0000-7000-8000-0000000000b1',
  SAE_4330M: '0190f000-0000-7000-8000-0000000000b2',
  SAE_4330V: '0190f000-0000-7000-8000-0000000000b3',
} as const;

export const SYNTHETIC_MATERIAL_IDENTITY_KEYS = {
  SAE_4340: 'sae-4340-uns-g43400',
  SAE_4330: 'sae-4330-unmodified',
  SAE_4330M: 'sae-4330m-modified',
  SAE_4330V: 'sae-4330v-vanadium',
} as const;

export const SYNTHETIC_MEASURED_HASH =
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
export const SYNTHETIC_LAB_ID = 'SYN-LAB-01';
export const SYNTHETIC_INSTRUMENT_ID = 'SYN-INST-01';
export const SYNTHETIC_METHOD_ID = 'SYN-METHOD-ISO13320-V1';

type ProvisionalMatrixContext = Pick<
  ApplicabilityPredicate,
  'intendedEvidenceUse' | 'supplierManufacturingChange' | 'invokedRequirements'
>;

function provisionalMatrixContext(
  overrides: Partial<SupplierManufacturingChange> = {},
): ProvisionalMatrixContext {
  return {
    intendedEvidenceUse: 'DEVELOPMENT',
    supplierManufacturingChange: {
      supplierChanged: false,
      manufacturingRouteChanged: false,
      ...overrides,
    },
    invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
  };
}

function candidateRouteRule(input: {
  id: string;
  order: number;
  identityKey: string;
  designation: string;
  supplierChanged: boolean;
}): ApplicabilityRule {
  return {
    id: input.id,
    order: input.order,
    predicates: {
      identityKey: input.identityKey,
      designation: input.designation,
      isCandidate: true,
      isNewProduct: null,
      criticality: 'DEVELOPMENT',
      ...provisionalMatrixContext({
        supplierChanged: input.supplierChanged,
        manufacturingRouteChanged: true,
      }),
    },
    requiredDomains: [...CANDIDATE_G1_DOMAINS, ...NEW_PRODUCT_ADDITIVE_G1_DOMAINS],
    permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
    defaultAction: 'REQUIRE',
  };
}

export function createAppendixARules(): ApplicabilityRule[] {
  return [
    {
      id: 'unclassified-criticality',
      order: 0,
      predicates: {
        identityKey: null,
        designation: null,
        isCandidate: null,
        isNewProduct: null,
        criticality: 'UNCLASSIFIED',
        intendedEvidenceUse: null,
        supplierManufacturingChange: null,
        invokedRequirements: null,
      },
      requiredDomains: [],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'PROHIBIT',
    },
    {
      id: 'all-4330-candidate-lots',
      order: 10,
      predicates: {
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation: '4330',
        isCandidate: true,
        isNewProduct: null,
        criticality: 'DEVELOPMENT',
        ...provisionalMatrixContext(),
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'REQUIRE',
    },
    {
      id: 'new-4330-product-route',
      order: 20,
      predicates: {
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        designation: '4330',
        isCandidate: true,
        isNewProduct: true,
        criticality: 'DEVELOPMENT',
        ...provisionalMatrixContext(),
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS, ...NEW_PRODUCT_ADDITIVE_G1_DOMAINS],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'REQUIRE',
    },
    candidateRouteRule({
      id: '4330-supplier-stable-new-route',
      order: 21,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      designation: '4330',
      supplierChanged: false,
    }),
    candidateRouteRule({
      id: '4330-supplier-change-new-route',
      order: 22,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      designation: '4330',
      supplierChanged: true,
    }),
    {
      id: 'all-4330m-candidate-lots',
      order: 30,
      predicates: {
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
        designation: '4330M',
        isCandidate: true,
        isNewProduct: null,
        criticality: 'DEVELOPMENT',
        ...provisionalMatrixContext(),
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'REQUIRE',
    },
    {
      id: 'new-4330m-product-route',
      order: 35,
      predicates: {
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
        designation: '4330M',
        isCandidate: true,
        isNewProduct: true,
        criticality: 'DEVELOPMENT',
        ...provisionalMatrixContext(),
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS, ...NEW_PRODUCT_ADDITIVE_G1_DOMAINS],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'REQUIRE',
    },
    candidateRouteRule({
      id: '4330m-supplier-stable-new-route',
      order: 36,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
      designation: '4330M',
      supplierChanged: false,
    }),
    candidateRouteRule({
      id: '4330m-supplier-change-new-route',
      order: 37,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
      designation: '4330M',
      supplierChanged: true,
    }),
    {
      id: 'all-4330v-candidate-lots',
      order: 40,
      predicates: {
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V,
        designation: '4330V',
        isCandidate: true,
        isNewProduct: null,
        criticality: 'DEVELOPMENT',
        ...provisionalMatrixContext(),
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'REQUIRE',
    },
    {
      id: 'new-4330v-product-route',
      order: 45,
      predicates: {
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V,
        designation: '4330V',
        isCandidate: true,
        isNewProduct: true,
        criticality: 'DEVELOPMENT',
        ...provisionalMatrixContext(),
      },
      requiredDomains: [...CANDIDATE_G1_DOMAINS, ...NEW_PRODUCT_ADDITIVE_G1_DOMAINS],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'REQUIRE',
    },
    candidateRouteRule({
      id: '4330v-supplier-stable-new-route',
      order: 46,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V,
      designation: '4330V',
      supplierChanged: false,
    }),
    candidateRouteRule({
      id: '4330v-supplier-change-new-route',
      order: 47,
      identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V,
      designation: '4330V',
      supplierChanged: true,
    }),
    {
      id: '4340-analogue-lots',
      order: 50,
      predicates: {
        identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        designation: '4340',
        isCandidate: false,
        isNewProduct: null,
        criticality: 'DEVELOPMENT',
        ...provisionalMatrixContext(),
      },
      requiredDomains: [...ALWAYS_ON_G1_DOMAINS],
      permittedEvidenceTypes: [...G1_DEFAULT_PERMITTED_EVIDENCE_TYPES],
      defaultAction: 'REQUIRE',
    },
  ];
}

const IntakeText = FrozenText(2000);

export const ProcessAssuranceProjectParamsSchema = z.object({ projectId: z.uuid() });
export const ProcessAssurancePilotParamsSchema = ProcessAssuranceProjectParamsSchema.extend({
  pilotId: z.uuid(),
});
export const ProcessAssuranceCaseParamsSchema = ProcessAssurancePilotParamsSchema.extend({
  caseId: z.uuid(),
});

export const ApplicationCaseIntakeSchema = z.object({
  displayKey: FrozenText(120),
  function: IntakeText,
  criticality: ApplicationCriticalitySchema,
  substrate: IntakeText,
  substrateCondition: IntakeText,
  geometryAccess: IntakeText,
  environment: IntakeText,
  requiredProperties: IntakeText,
  finishingInspection: IntakeText,
  assumptions: z.array(ApplicationAssumptionSchema),
  analogues: z.array(ApplicationAnalogueSchema),
  requirementsBaselineRevisionId: z.uuid(),
});
export type ApplicationCaseIntake = z.infer<typeof ApplicationCaseIntakeSchema>;

export const CreateApplicationCaseRequestSchema = ApplicationCaseIntakeSchema.extend({
  projectId: z.uuid(),
  pilotId: z.uuid(),
});
export type CreateApplicationCaseRequest = z.infer<typeof CreateApplicationCaseRequestSchema>;

export const UpdateApplicationCaseRequestSchema = ApplicationCaseIntakeSchema.partial().extend({
  expectedRevision: z.number().int().positive(),
});
export type UpdateApplicationCaseRequest = z.infer<typeof UpdateApplicationCaseRequestSchema>;

export const FreezeApplicationCaseRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
});
export type FreezeApplicationCaseRequest = z.infer<typeof FreezeApplicationCaseRequestSchema>;

export const EvaluateApplicationCaseG0RequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  requestedDisposition: RequestedFeasibilityDispositionSchema,
  persistGaps: z.literal(true).default(true),
});
export type EvaluateApplicationCaseG0Request = z.infer<
  typeof EvaluateApplicationCaseG0RequestSchema
>;

export const CreateFeasibilityDispositionRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  outcome: FeasibilityOutcomeSchema,
  claims: z.array(FeasibilityClaimSchema),
  limits: z.array(FeasibilityLimitSchema),
  gateEvaluationId: z.uuid(),
});
export type CreateFeasibilityDispositionRequest = z.infer<
  typeof CreateFeasibilityDispositionRequestSchema
>;

export const CreateProcessAssuranceGapCommandSchema = z.object({
  expectedRevision: z.number().int().positive(),
  code: FrozenText(80),
  message: FrozenText(500),
  ownerSeat: AuthoritySeatKeySchema,
  domain: EvidenceDomainSchema.nullable(),
});
export type CreateProcessAssuranceGapCommand = z.infer<
  typeof CreateProcessAssuranceGapCommandSchema
>;

export const ExportFeasibilityArtifactRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  dispositionId: z.uuid(),
});
export type ExportFeasibilityArtifactRequest = z.infer<
  typeof ExportFeasibilityArtifactRequestSchema
>;

export const ApplicationCaseFrozenSnapshotSchema = ApplicationCaseIntakeSchema.extend({
  caseId: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  revision: z.number().int().positive(),
  dataClassification: DataClassificationSchema,
  analogueIdentitySnapshots: z.array(
    z.object({
      materialIdentityKey: IdentityKeySchema,
      role: z.enum(['REFERENCE', 'NON_EQUIVALENT']),
      designation: FrozenText(160).nullable(),
      governingSpecRevision: FrozenText(80).nullable(),
    }),
  ),
});
export type ApplicationCaseFrozenSnapshot = z.infer<typeof ApplicationCaseFrozenSnapshotSchema>;

export const ProcessAssuranceGapSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  caseId: z.uuid().nullable(),
  lotId: z.uuid().nullable().optional(),
  containerId: z.uuid().nullable().optional(),
  transferAssessmentId: z.uuid().nullable().optional(),
  envelopeId: z.uuid().nullable().optional(),
  runId: z.uuid().nullable().optional(),
  dispositionId: z.uuid().nullable(),
  gateEvaluationId: z.uuid().nullable(),
  origin: ProcessAssuranceGapOriginSchema,
  domain: EvidenceDomainSchema.nullable(),
  code: FrozenText(80),
  message: FrozenText(500),
  ownerSeat: AuthoritySeatKeySchema,
  ownerPersonId: z.uuid().nullable(),
  state: ProcessAssuranceGapStateSchema,
  createdAt: z.iso.datetime(),
});
export type ProcessAssuranceGap = z.infer<typeof ProcessAssuranceGapSchema>;

export const ProcessAssuranceGapWorkItemSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  gapId: z.uuid(),
  workItemId: z.uuid(),
  workItemDisplayId: FrozenText(24),
  linkType: ProcessAssuranceGapWorkItemLinkTypeSchema,
  createdAt: z.iso.datetime(),
});
export type ProcessAssuranceGapWorkItem = z.infer<typeof ProcessAssuranceGapWorkItemSchema>;

export const FeasibilityDispositionSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  caseId: z.uuid(),
  caseRevision: z.number().int().positive(),
  outcome: FeasibilityOutcomeSchema,
  analogueLinks: z.array(ApplicationAnalogueSchema),
  claims: z.array(FeasibilityClaimSchema),
  limits: z.array(FeasibilityLimitSchema),
  validity: ProcessAssuranceValiditySchema,
  invalidationTriggers: z.array(FrozenText(80)),
  invalidationReason: FrozenText(500).nullable(),
  invalidatedAt: z.iso.datetime().nullable(),
  gateEvaluationId: z.uuid(),
  technicalApprovalEventId: z.uuid().nullable(),
  productionReleaseState: ProductionReleaseStateSchema,
  createdByPersonId: z.uuid(),
  createdSessionId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type FeasibilityDisposition = z.infer<typeof FeasibilityDispositionSchema>;

export const IssuedFeasibilityArtifactSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  caseId: z.uuid(),
  dispositionId: z.uuid(),
  kind: z.literal('FEASIBILITY_EXPORT'),
  generatorVersion: FrozenText(80),
  contentSha256: Sha256Schema,
  inputSnapshotSha256: Sha256Schema,
  approvalState: FrozenText(80),
  dataClassification: DataClassificationSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
});
export type IssuedFeasibilityArtifact = z.infer<typeof IssuedFeasibilityArtifactSchema>;

export const ApplicationCaseSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  function: IntakeText,
  criticality: ApplicationCriticalitySchema,
  substrate: IntakeText,
  substrateCondition: IntakeText,
  geometryAccess: IntakeText,
  environment: IntakeText,
  requiredProperties: IntakeText,
  finishingInspection: IntakeText,
  assumptions: z.array(ApplicationAssumptionSchema),
  analogues: z.array(ApplicationAnalogueSchema),
  requirementsBaselineRevisionId: z.uuid(),
  state: ApplicationCaseStateSchema,
  revision: z.number().int().positive(),
  frozenSnapshot: ApplicationCaseFrozenSnapshotSchema.nullable(),
  frozenSnapshotSha256: Sha256Schema.nullable(),
  frozenAt: z.iso.datetime().nullable(),
  frozenByPersonId: z.uuid().nullable(),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ApplicationCase = z.infer<typeof ApplicationCaseSchema>;

export const ApplicationCaseDetailSchema = ApplicationCaseSchema.extend({
  latestEvaluation: GateEvaluationResultSchema.nullable(),
  latestEvaluationId: z.uuid().nullable(),
  latestEvaluationSnapshotSha256: Sha256Schema.nullable(),
  dispositions: z.array(FeasibilityDispositionSchema),
  gaps: z.array(ProcessAssuranceGapSchema),
  gapWorkItems: z.array(ProcessAssuranceGapWorkItemSchema),
  artifacts: z.array(IssuedFeasibilityArtifactSchema),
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
    gate: GateIdSchema,
    gateStatus: GateStatusSchema.nullable(),
    snapshotHash: Sha256Schema.nullable(),
    validity: ProcessAssuranceValiditySchema,
    aiRole: ProcessAssuranceAiRoleSchema,
    namedApproverPersonId: z.uuid().nullable(),
    technicalSeatOccupied: z.boolean(),
    productionReleaseState: ProductionReleaseStateSchema,
    productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  }),
});
export type ApplicationCaseDetail = z.infer<typeof ApplicationCaseDetailSchema>;

export function isIntakeComplete(intake: ApplicationCaseIntake): boolean {
  const isKnown = (value: string): boolean => {
    const normalized = value.trim().toUpperCase();
    return (
      normalized.length > 0 && !['TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED'].includes(normalized)
    );
  };

  return (
    isKnown(intake.function) &&
    isKnown(intake.substrate) &&
    isKnown(intake.substrateCondition) &&
    isKnown(intake.geometryAccess) &&
    isKnown(intake.environment) &&
    isKnown(intake.requiredProperties) &&
    isKnown(intake.finishingInspection) &&
    intake.requirementsBaselineRevisionId.length > 0 &&
    Array.isArray(intake.assumptions)
  );
}

export function ownerSeatForGapCode(code: string): AuthoritySeatKey {
  switch (code) {
    case 'ANALOGUES_MISSING':
    case 'MISSING_APPROVER':
    case 'FIXTURE_ASSUMPTION_NOT_EVIDENCE':
    case 'EQUIVALENCE_REFUSED':
      return 'TECHNICAL';
    case 'ISSUE_UNVERIFIED':
    case 'EVIDENCE_MISSING':
    case 'EVIDENCE_NOT_VERIFIED':
    case 'EVIDENCE_TYPE_NOT_PERMITTED':
    case 'SUPPLIER_DECLARED_NOT_PERMITTED':
    case 'ASSUMED_NOT_EVIDENCE':
    case 'NON_COMPARABLE':
    case 'METHOD_RECORD_MISMATCH':
    case 'BOK_FACT_INCOMPLETE':
    case 'PSD_INCOMPLETE':
    case 'CHEMISTRY_INCOMPLETE':
    case 'SAMPLING_NOT_REPRESENTATIVE':
    case 'SAMPLING_METHOD_INVALID':
      return 'MATERIALS';
    case 'EXPOSURE_STALE':
    case 'EXPOSURE_EVIDENCE_STALE':
    case 'CUSTODY_MISSING':
    case 'CUSTODY_HISTORY_MISSING':
    case 'EXPOSURE_MISSING':
    case 'CONTAINER_STATUS_INELIGIBLE':
      return 'QUALITY';
    case 'AUTHORITY_PACK_MISSING':
    case 'AUTHORITY_SEAT_MISSING':
      return 'TECHNICAL';
    case 'G2_SCOPE_MISSING':
    case 'G2_BOUNDS_MISSING':
    case 'G2_RESPONSES_MISSING':
    case 'G2_ALLOWED_USE_MISSING':
    case 'G2_EMPIRICAL_ANCHOR_MISSING':
    case 'G2_LITERATURE_NOT_RUN_AUTHORITY':
    case 'G2_DOE_NOT_RUN_AUTHORITY':
    case 'G2_SINGLE_COUPON_NOT_REGION':
      return 'PROCESS';
    case 'G2_SAFETY_MISSING':
      return 'SAFETY';
    case 'G2_G1_MISSING':
      return 'MATERIALS';
    case 'G2_G1_STALE':
    case 'G2_STALE':
      return 'QUALITY';
    case 'G2_PARAMETER_COPY_REFUSED':
    case 'TRANSFER_SAME_IDENTITY':
    case 'TRANSFER_IDENTITY_GAP':
      return 'TECHNICAL';
    default:
      return 'APPLICATION';
  }
}

export function workItemTypeForGapCode(code: string): 'ACTION' | 'INVESTIGATION' | 'TEST_ACTIVITY' {
  if (code === 'ISSUE_UNVERIFIED') {
    return 'INVESTIGATION';
  }

  if (code === 'INTAKE_INCOMPLETE' || code === 'MISSING_BASELINE') {
    return 'TEST_ACTIVITY';
  }

  return 'ACTION';
}
