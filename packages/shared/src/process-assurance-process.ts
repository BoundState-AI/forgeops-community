// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  ApprovalDecisionSchema,
  AuthoritySeatKeySchema,
  DataClassificationSchema,
  EvidenceTypeSchema,
  EvidenceValiditySchema,
  GateEvaluationResultSchema,
  GateStatusSchema,
  PinKindSchema,
  ProcessAssuranceAiRoleSchema,
  ProcessAssuranceGapOriginSchema,
  ProcessAssuranceGapStateSchema,
  ProcessAssuranceGapWorkItemSchema,
  ProcessAssuranceValiditySchema,
  ProductionReleaseStateSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
} from './process-assurance';

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const IdentityKeySchema = z.string().trim().min(1).max(120);
const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const OptionalTbdText = z.string().trim().min(1).max(160).nullable();
const UniqueUuidArray = (minimum = 0) =>
  z
    .array(z.uuid())
    .min(minimum)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Object bindings must not contain duplicate identifiers.',
    });

export const TRANSFER_GENERATOR_VERSION = 'forgeops-cs3-transfer/1.0.0';
export const PROCESS_DECISION_PACKET_GENERATOR_VERSION =
  'forgeops-cs3-process-decision-packet/1.0.0';

export function isGroundedProcessValue(value: string | null): value is string {
  return (
    value !== null &&
    !['TBD', 'NULL', 'UNKNOWN', 'UNCLASSIFIED', 'ISSUE_UNVERIFIED'].includes(
      value.trim().toUpperCase(),
    )
  );
}

export const TransferConclusionSchema = z.enum([
  'TRANSFER_SCREENABLE',
  'DEVELOPMENT_REQUIRED',
  'NON_COMPARABLE',
  'UNSUPPORTED',
]);
export type TransferConclusion = z.infer<typeof TransferConclusionSchema>;

export const TransferDomainComparabilitySchema = z.enum([
  'COMPARABLE',
  'NON_COMPARABLE',
  'UNSUPPORTED',
  'GAP',
]);
export type TransferDomainComparability = z.infer<typeof TransferDomainComparabilitySchema>;

export const TransferDomainSchema = z.enum([
  'CHEMISTRY',
  'PSD',
  'MORPHOLOGY',
  'DENSITY_FLOW',
  'INTERNAL_STATE',
  'PHASES',
  'INTERSTITIAL_SURFACE_MOISTURE',
  'MANUFACTURING_ROUTE',
  'PROCESS_RESPONSE',
  'EQUIPMENT',
  'SAFETY',
  'APPLICATION',
]);
export type TransferDomain = z.infer<typeof TransferDomainSchema>;

export const TRANSFER_REQUIRED_DOMAINS = [
  'CHEMISTRY',
  'PSD',
  'MORPHOLOGY',
  'PROCESS_RESPONSE',
  'EQUIPMENT',
  'SAFETY',
] as const satisfies readonly TransferDomain[];

export const ProcessEnvelopeStateSchema = z.enum([
  'OBSERVED_POINT',
  'DEVELOPMENT_REGION',
  'QUALIFICATION_CANDIDATE',
  'APPROVED_PROCESS_REGION',
  'INVALIDATED',
]);
export type ProcessEnvelopeState = z.infer<typeof ProcessEnvelopeStateSchema>;

export const ProcessSettingAuthoritySchema = z.enum([
  'NOT_RUN_AUTHORITY',
  'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL',
]);
export type ProcessSettingAuthority = z.infer<typeof ProcessSettingAuthoritySchema>;

export const ProcessParameterSchema = z
  .object({
    name: FrozenText(160),
    value: OptionalTbdText,
    unit: OptionalTbdText,
    source: FrozenText(500).nullable(),
    inferred: z.literal(false),
  })
  .superRefine((parameter, context) => {
    if ((parameter.value === null) !== (parameter.unit === null)) {
      context.addIssue({
        code: 'custom',
        message: 'A process parameter value and unit must be supplied together or both remain TBD.',
      });
    }

    if (parameter.value !== null && parameter.source === null) {
      context.addIssue({
        code: 'custom',
        message:
          'A process parameter value requires an explicit source; numeric limits are never inferred.',
      });
    }
  });
export type ProcessParameter = z.infer<typeof ProcessParameterSchema>;

export const EmpiricalBoundSchema = ProcessParameterSchema;
export type EmpiricalBound = z.infer<typeof EmpiricalBoundSchema>;

export const TransferDomainComparisonSchema = z.object({
  domain: TransferDomainSchema,
  comparability: TransferDomainComparabilitySchema,
  referenceEvidenceType: EvidenceTypeSchema.nullable(),
  candidateEvidenceType: EvidenceTypeSchema.nullable(),
  methodFamily: FrozenText(120).nullable(),
  reasonCode: FrozenText(80),
  message: FrozenText(500),
});
export type TransferDomainComparison = z.infer<typeof TransferDomainComparisonSchema>;

export const TransferAssumptionSchema = z.object({
  key: FrozenText(160),
  value: FrozenText(500),
  rationale: FrozenText(1000),
  owner: FrozenText(160),
  verificationState: z.enum(['UNVERIFIED', 'VERIFIED', 'REPLACED']),
  intendedUse: FrozenText(500),
  replacementTrigger: FrozenText(500),
});
export type TransferAssumption = z.infer<typeof TransferAssumptionSchema>;

export const TransferEvidenceSourceTypeSchema = z.enum(['CHARACTERIZATION_RESULT', 'TEST_RESULT']);
export const TransferEvidenceItemSchema = z
  .object({
    domain: TransferDomainSchema,
    side: z.enum(['REFERENCE', 'CANDIDATE']),
    evidenceType: EvidenceTypeSchema,
    pinKind: PinKindSchema,
    validity: EvidenceValiditySchema,
    methodFamily: FrozenText(120),
    sourceRecordType: TransferEvidenceSourceTypeSchema.nullable(),
    sourceRecordId: z.uuid().nullable(),
    title: FrozenText(200),
    quotedTitle: z.boolean(),
  })
  .superRefine((item, context) => {
    if ((item.sourceRecordType === null) !== (item.sourceRecordId === null)) {
      context.addIssue({
        code: 'custom',
        message: 'Transfer evidence source type and record id must be supplied together.',
      });
    }
    if (
      item.validity === 'VERIFIED' &&
      (item.sourceRecordType === null || item.sourceRecordId === null)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'VERIFIED transfer evidence requires a live bound source record.',
      });
    }
  });
export type TransferEvidenceItem = z.infer<typeof TransferEvidenceItemSchema>;

export const EquipmentConfigurationSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  cellId: FrozenText(80),
  machineId: FrozenText(80),
  gunId: FrozenText(80),
  nozzleId: FrozenText(80),
  nozzleRevision: FrozenText(40),
  feederId: FrozenText(80),
  contentSha256: Sha256Schema,
  revision: z.number().int().positive(),
  validity: ProcessAssuranceValiditySchema,
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type EquipmentConfiguration = z.infer<typeof EquipmentConfigurationSchema>;

export const ProcessConfigurationSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  equipmentConfigurationId: z.uuid(),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  displayKey: FrozenText(120),
  parameters: z.array(ProcessParameterSchema),
  copiedFromMaterialIdentityKey: IdentityKeySchema.nullable(),
  authority: ProcessSettingAuthoritySchema,
  contentSha256: Sha256Schema,
  revision: z.number().int().positive(),
  validity: ProcessAssuranceValiditySchema,
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ProcessConfiguration = z.infer<typeof ProcessConfigurationSchema>;

export const RunRecordSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  equipmentConfigurationId: z.uuid(),
  processConfigurationId: z.uuid(),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  containerId: z.uuid().nullable(),
  displayKey: FrozenText(120),
  startedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  notes: FrozenText(1000).nullable(),
  contentSha256: Sha256Schema,
  revision: z.number().int().positive(),
  validity: ProcessAssuranceValiditySchema,
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

export const CouponSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  runId: z.uuid(),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  displayKey: FrozenText(120),
  substrateNote: FrozenText(500),
  contentSha256: Sha256Schema,
  createdAt: z.iso.datetime(),
});
export type Coupon = z.infer<typeof CouponSchema>;

export const TestResultSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    pilotId: z.uuid(),
    couponId: z.uuid(),
    materialIdentityId: z.uuid(),
    materialIdentityKey: IdentityKeySchema,
    displayKey: FrozenText(120),
    methodKey: FrozenText(120),
    evidenceType: EvidenceTypeSchema,
    pinKind: PinKindSchema,
    validity: EvidenceValiditySchema,
    approvalEventId: z.uuid().nullable(),
    response: FrozenText(500),
    measuredValue: OptionalTbdText,
    unit: OptionalTbdText,
    source: FrozenText(500).nullable(),
    inferred: z.literal(false),
    contentSha256: Sha256Schema,
    createdByPersonId: z.uuid(),
    createdAt: z.iso.datetime(),
  })
  .superRefine((result, context) => {
    if ((result.measuredValue === null) !== (result.unit === null)) {
      context.addIssue({
        code: 'custom',
        message: 'A measured test value and unit must be supplied together or both remain TBD.',
      });
    }
    if (result.measuredValue !== null && result.source === null) {
      context.addIssue({
        code: 'custom',
        message:
          'A measured test value requires an explicit source; numeric limits are never inferred.',
      });
    }
    if (result.validity === 'VERIFIED' && result.approvalEventId === null) {
      context.addIssue({
        code: 'custom',
        message: 'Verified test evidence requires its human approval event.',
      });
    }
  });
export type TestResult = z.infer<typeof TestResultSchema>;

export const DoePlanSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  displayKey: FrozenText(120),
  authority: z.literal('NOT_RUN_AUTHORITY'),
  literatureOrModelOnly: z.boolean(),
  notes: FrozenText(1000),
  contentSha256: Sha256Schema,
  revision: z.number().int().positive(),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
});
export type DoePlan = z.infer<typeof DoePlanSchema>;

export const TransferAssessmentSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  referenceMaterialIdentityId: z.uuid(),
  referenceMaterialIdentityKey: IdentityKeySchema,
  referenceIdentityRevision: z.number().int().positive(),
  candidateMaterialIdentityId: z.uuid(),
  candidateMaterialIdentityKey: IdentityKeySchema,
  candidateIdentityRevision: z.number().int().positive(),
  domainComparisons: z.array(TransferDomainComparisonSchema),
  assumptions: z.array(TransferAssumptionSchema),
  evidence: z.array(TransferEvidenceItemSchema),
  conclusion: TransferConclusionSchema,
  generatedNarrative: FrozenText(4000),
  quotedEvidenceTitles: z.array(FrozenText(200)),
  snapshotSha256: Sha256Schema,
  revision: z.number().int().positive(),
  validity: ProcessAssuranceValiditySchema,
  invalidationReason: FrozenText(500).nullable(),
  invalidatedAt: z.iso.datetime().nullable(),
  approvalEventId: z.uuid().nullable(),
  evaluationResult: z.lazy(() => TransferEvaluationResultSchema).nullable(),
  evaluatedByPersonId: z.uuid().nullable(),
  evaluatedAt: z.iso.datetime().nullable(),
  productionReleaseState: ProductionReleaseStateSchema,
  createdByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type TransferAssessment = z.infer<typeof TransferAssessmentSchema>;

export const ProcessEnvelopeSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  equipmentConfigurationId: z.uuid(),
  processConfigurationId: z.uuid(),
  runId: z.uuid(),
  state: ProcessEnvelopeStateSchema,
  couponIds: UniqueUuidArray(1),
  testResultIds: UniqueUuidArray(),
  scope: FrozenText(1000),
  empiricalBounds: z.array(EmpiricalBoundSchema),
  responses: z.array(FrozenText(500)),
  identifiedGaps: z.array(FrozenText(500)),
  allowedUse: FrozenText(1000),
  snapshotSha256: Sha256Schema,
  revision: z.number().int().positive(),
  validity: ProcessAssuranceValiditySchema,
  invalidationReason: FrozenText(500).nullable(),
  invalidatedAt: z.iso.datetime().nullable(),
  gateEvaluationId: z.uuid().nullable(),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ProcessEnvelope = z.infer<typeof ProcessEnvelopeSchema>;

export const G2EvidenceItemSchema = z.object({
  kind: z.enum(['REFERENCE', 'DEVELOPMENT', 'LITERATURE', 'MODELED', 'DOE', 'COUPON', 'TEST']),
  evidenceType: EvidenceTypeSchema,
  pinKind: PinKindSchema,
  validity: EvidenceValiditySchema,
  materialIdentityKey: IdentityKeySchema,
  approved: z.boolean(),
});
export type G2EvidenceItem = z.infer<typeof G2EvidenceItemSchema>;

export const G2GateSnapshotSchema = z.object({
  gate: z.literal('G2'),
  targetMaterialIdentityKey: IdentityKeySchema,
  evidenceMaterialIdentityKey: IdentityKeySchema,
  claimedEnvelopeState: ProcessEnvelopeStateSchema,
  couponCount: z.number().int().nonnegative(),
  testResultCount: z.number().int().nonnegative(),
  hasApprovedReferenceOrDevelopmentEvidence: z.boolean(),
  scopeIdentified: z.boolean(),
  empiricalBoundsPresent: z.boolean(),
  responsesPresent: z.boolean(),
  gapsIdentified: z.boolean(),
  allowedUseIdentified: z.boolean(),
  safetySeatOccupied: z.boolean(),
  empiricalOrCouponAnchorsPresent: z.boolean(),
  literatureOrModelOnly: z.boolean(),
  doePlanOnly: z.boolean(),
  physicalSettingsPresent: z.boolean(),
  g1Status: GateStatusSchema.nullable(),
  g1Stale: z.boolean(),
  g2InputsStale: z.boolean(),
  copiesParametersAcrossIdentities: z.boolean(),
  treatsFixtureAssumptionAsMeasured: z.boolean(),
  productionReleaseRequested: z.boolean(),
  dataClassification: DataClassificationSchema,
  evidence: z.array(G2EvidenceItemSchema),
});
export type G2GateSnapshot = z.infer<typeof G2GateSnapshotSchema>;

export const TransferSnapshotSchema = z.object({
  referenceMaterialIdentityKey: IdentityKeySchema,
  candidateMaterialIdentityKey: IdentityKeySchema,
  referenceDesignation: FrozenText(80),
  candidateDesignation: FrozenText(80),
  evidence: z.array(TransferEvidenceItemSchema),
  assumptions: z.array(TransferAssumptionSchema),
});
export type TransferSnapshot = z.infer<typeof TransferSnapshotSchema>;

export const TransferEvaluationResultSchema = z.object({
  conclusion: TransferConclusionSchema,
  domainComparisons: z.array(TransferDomainComparisonSchema),
  gaps: z.array(
    z.object({
      domain: TransferDomainSchema.nullable(),
      code: FrozenText(80),
      message: FrozenText(500),
    }),
  ),
  generatedNarrative: FrozenText(4000),
  productionReleaseState: ProductionReleaseStateSchema,
});
export type TransferEvaluationResult = z.infer<typeof TransferEvaluationResultSchema>;

export const CreateEquipmentConfigurationRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  cellId: FrozenText(80),
  machineId: FrozenText(80),
  gunId: FrozenText(80),
  nozzleId: FrozenText(80),
  nozzleRevision: FrozenText(40),
  feederId: FrozenText(80),
});
export type CreateEquipmentConfigurationRequest = z.infer<
  typeof CreateEquipmentConfigurationRequestSchema
>;

export const CreateProcessConfigurationRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  equipmentConfigurationId: z.uuid(),
  materialIdentityId: z.uuid(),
  displayKey: FrozenText(120),
  parameters: z.array(ProcessParameterSchema),
  copiedFromMaterialIdentityKey: IdentityKeySchema.nullable(),
});
export type CreateProcessConfigurationRequest = z.infer<
  typeof CreateProcessConfigurationRequestSchema
>;

export const CreateRunRecordRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  equipmentConfigurationId: z.uuid(),
  processConfigurationId: z.uuid(),
  materialIdentityId: z.uuid(),
  containerId: z.uuid().nullable(),
  displayKey: FrozenText(120),
  startedAt: z.iso.datetime(),
  notes: FrozenText(1000).nullable(),
});
export type CreateRunRecordRequest = z.infer<typeof CreateRunRecordRequestSchema>;

export const CreateCouponRequestSchema = z.object({
  runId: z.uuid(),
  displayKey: FrozenText(120),
  substrateNote: FrozenText(500),
});
export type CreateCouponRequest = z.infer<typeof CreateCouponRequestSchema>;

export const CreateTestResultRequestSchema = z
  .object({
    couponId: z.uuid(),
    displayKey: FrozenText(120),
    methodKey: FrozenText(120),
    evidenceType: EvidenceTypeSchema,
    pinKind: PinKindSchema,
    response: FrozenText(500),
    measuredValue: OptionalTbdText,
    unit: OptionalTbdText,
    source: FrozenText(500).nullable(),
  })
  .superRefine((result, context) => {
    if ((result.measuredValue === null) !== (result.unit === null)) {
      context.addIssue({
        code: 'custom',
        message: 'A measured test value and unit must be supplied together or both remain TBD.',
      });
    }
    if (result.measuredValue !== null && result.source === null) {
      context.addIssue({
        code: 'custom',
        message:
          'A measured test value requires an explicit source; numeric limits are never inferred.',
      });
    }
  });
export type CreateTestResultRequest = z.infer<typeof CreateTestResultRequestSchema>;

export const ReviewTestResultRequestSchema = z.object({
  decision: ApprovalDecisionSchema,
});
export type ReviewTestResultRequest = z.infer<typeof ReviewTestResultRequestSchema>;

export const CreateDoePlanRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  materialIdentityId: z.uuid(),
  displayKey: FrozenText(120),
  literatureOrModelOnly: z.boolean(),
  notes: FrozenText(1000),
});
export type CreateDoePlanRequest = z.infer<typeof CreateDoePlanRequestSchema>;

export const CreateTransferAssessmentRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  referenceMaterialIdentityId: z.uuid(),
  candidateMaterialIdentityId: z.uuid(),
  evidence: z.array(TransferEvidenceItemSchema),
  assumptions: z.array(TransferAssumptionSchema),
});
export type CreateTransferAssessmentRequest = z.infer<typeof CreateTransferAssessmentRequestSchema>;

export const EvaluateTransferRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  persistGaps: z.literal(true).default(true),
});
export type EvaluateTransferRequest = z.infer<typeof EvaluateTransferRequestSchema>;

export const ReviewTransferAssessmentRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  decision: ApprovalDecisionSchema,
});
export type ReviewTransferAssessmentRequest = z.infer<typeof ReviewTransferAssessmentRequestSchema>;

export const CreateProcessEnvelopeRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  materialIdentityId: z.uuid(),
  equipmentConfigurationId: z.uuid(),
  processConfigurationId: z.uuid(),
  runId: z.uuid(),
  couponIds: UniqueUuidArray(1),
  testResultIds: UniqueUuidArray(),
  claimedState: ProcessEnvelopeStateSchema,
  scope: FrozenText(1000),
  empiricalBounds: z.array(EmpiricalBoundSchema),
  responses: z.array(FrozenText(500)),
  identifiedGaps: z.array(FrozenText(500)),
  allowedUse: FrozenText(1000),
});
export type CreateProcessEnvelopeRequest = z.infer<typeof CreateProcessEnvelopeRequestSchema>;

export const PromoteProcessEnvelopeRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  targetState: ProcessEnvelopeStateSchema,
});
export type PromoteProcessEnvelopeRequest = z.infer<typeof PromoteProcessEnvelopeRequestSchema>;

export const EvaluateProcessG2RequestSchema = z.object({
  envelopeId: z.uuid(),
  expectedRevision: z.number().int().positive(),
  targetState: ProcessEnvelopeStateSchema.optional(),
  persistGaps: z.literal(true).default(true),
});
export type EvaluateProcessG2Request = z.infer<typeof EvaluateProcessG2RequestSchema>;

export const IssueTransferExportRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
});
export type IssueTransferExportRequest = z.infer<typeof IssueTransferExportRequestSchema>;

export const IssueProcessDecisionPacketRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  evaluationId: z.uuid(),
});
export type IssueProcessDecisionPacketRequest = z.infer<
  typeof IssueProcessDecisionPacketRequestSchema
>;

export const IssuedTransferArtifactSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  transferAssessmentId: z.uuid(),
  kind: z.literal('TRANSFER_EXPORT'),
  generatorVersion: z.literal(TRANSFER_GENERATOR_VERSION),
  contentSha256: Sha256Schema,
  inputSnapshotSha256: Sha256Schema,
  approvalState: FrozenText(80),
  dataClassification: DataClassificationSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
});
export type IssuedTransferArtifact = z.infer<typeof IssuedTransferArtifactSchema>;

export const IssuedProcessDecisionPacketSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  envelopeId: z.uuid(),
  kind: z.literal('PROCESS_DECISION_PACKET'),
  generatorVersion: z.literal(PROCESS_DECISION_PACKET_GENERATOR_VERSION),
  contentSha256: Sha256Schema,
  inputSnapshotSha256: Sha256Schema,
  approvalState: FrozenText(80),
  dataClassification: DataClassificationSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
});
export type IssuedProcessDecisionPacket = z.infer<typeof IssuedProcessDecisionPacketSchema>;

export const TransferAssessmentDetailSchema = TransferAssessmentSchema.extend({
  evaluation: TransferEvaluationResultSchema.nullable(),
  gaps: z.array(
    z.object({
      id: z.uuid(),
      code: FrozenText(80),
      message: FrozenText(500),
      domain: FrozenText(80).nullable(),
      ownerSeat: AuthoritySeatKeySchema,
      ownerPersonId: z.uuid().nullable(),
      origin: ProcessAssuranceGapOriginSchema,
      state: ProcessAssuranceGapStateSchema,
    }),
  ),
  gapWorkItems: z.array(ProcessAssuranceGapWorkItemSchema),
  artifact: IssuedTransferArtifactSchema.nullable(),
  authorityStrip: z.object({
    authority: z.literal('TRANSFER_SCREENING'),
    gateStatus: z.string().nullable(),
    snapshotHash: Sha256Schema.nullable(),
    validity: ProcessAssuranceValiditySchema,
    aiRole: ProcessAssuranceAiRoleSchema,
    namedApproverPersonId: z.uuid().nullable(),
    productionReleaseState: ProductionReleaseStateSchema,
    productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  }),
});
export type TransferAssessmentDetail = z.infer<typeof TransferAssessmentDetailSchema>;

export const ProcessEnvelopeDetailSchema = ProcessEnvelopeSchema.extend({
  equipment: EquipmentConfigurationSchema,
  processConfiguration: ProcessConfigurationSchema,
  run: RunRecordSchema,
  coupons: z.array(CouponSchema),
  testResults: z.array(TestResultSchema),
  evaluation: GateEvaluationResultSchema.nullable(),
  evaluationId: z.uuid().nullable(),
  evaluationValidity: ProcessAssuranceValiditySchema.nullable(),
  evaluationClaimedEnvelopeState: ProcessEnvelopeStateSchema.nullable(),
  evaluationSnapshotSha256: Sha256Schema.nullable(),
  gaps: z.array(
    z.object({
      id: z.uuid(),
      code: FrozenText(80),
      message: FrozenText(500),
      domain: FrozenText(80).nullable(),
      ownerSeat: AuthoritySeatKeySchema,
      ownerPersonId: z.uuid().nullable(),
      origin: ProcessAssuranceGapOriginSchema,
      state: ProcessAssuranceGapStateSchema,
    }),
  ),
  gapWorkItems: z.array(ProcessAssuranceGapWorkItemSchema),
  artifact: IssuedProcessDecisionPacketSchema.nullable(),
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
    gate: z.literal('G2'),
    gateStatus: z.string().nullable(),
    snapshotHash: Sha256Schema.nullable(),
    validity: ProcessAssuranceValiditySchema,
    aiRole: ProcessAssuranceAiRoleSchema,
    namedApproverPersonId: z.uuid().nullable(),
    productionReleaseState: ProductionReleaseStateSchema,
    productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  }),
});
export type ProcessEnvelopeDetail = z.infer<typeof ProcessEnvelopeDetailSchema>;

export const ProcessAssuranceProcessWorkbenchSchema = z.object({
  equipment: z.array(EquipmentConfigurationSchema),
  processConfigurations: z.array(ProcessConfigurationSchema),
  runs: z.array(RunRecordSchema),
  coupons: z.array(CouponSchema),
  testResults: z.array(TestResultSchema),
  doePlans: z.array(DoePlanSchema),
  transfers: z.array(TransferAssessmentSchema),
  envelopes: z.array(ProcessEnvelopeSchema),
});
export type ProcessAssuranceProcessWorkbench = z.infer<
  typeof ProcessAssuranceProcessWorkbenchSchema
>;

export const ProcessAssuranceTransferParamsSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  assessmentId: z.uuid(),
});
export const ProcessAssuranceEnvelopeParamsSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  envelopeId: z.uuid(),
});

export const SYNTHETIC_EQUIPMENT_CONFIGURATION_ID = '0190f000-0000-7000-8000-000000000f00';
export const SYNTHETIC_PROCESS_CONFIGURATION_ID = '0190f000-0000-7000-8000-000000000f10';
export const SYNTHETIC_RUN_RECORD_ID = '0190f000-0000-7000-8000-000000000f20';
export const SYNTHETIC_COUPON_IDS = {
  OBSERVED: '0190f000-0000-7000-8000-000000000f30',
  DEVELOPMENT_A: '0190f000-0000-7000-8000-000000000f31',
  DEVELOPMENT_B: '0190f000-0000-7000-8000-000000000f32',
} as const;
export const SYNTHETIC_TEST_RESULT_IDS = {
  OBSERVED: '0190f000-0000-7000-8000-000000000f40',
  DEVELOPMENT_A: '0190f000-0000-7000-8000-000000000f41',
  DEVELOPMENT_B: '0190f000-0000-7000-8000-000000000f42',
} as const;
export const SYNTHETIC_DOE_PLAN_ID = '0190f000-0000-7000-8000-000000000f50';
export const SYNTHETIC_TRANSFER_ASSESSMENT_ID = '0190f000-0000-7000-8000-000000000f60';
export const SYNTHETIC_ENVELOPE_OBSERVED_ID = '0190f000-0000-7000-8000-000000000f70';
export const SYNTHETIC_ENVELOPE_DEVELOPMENT_ID = '0190f000-0000-7000-8000-000000000f71';

export const PROCESS_ASSURANCE_BANNED_GENERATED_PHRASES = [
  'equivalent to 4340',
  'drop-in replacement',
  'same as 4340',
  'qualified process',
  'approved for production',
  'production released',
  'favorite recipe',
  '4340 recipe applies',
  'material equivalent',
  'process equivalent',
  'qualified region',
] as const;

export function stripQuotedTitles(narrative: string, quotedTitles: readonly string[]): string {
  return quotedTitles.reduce((text, title) => text.split(`"${title}"`).join(''), narrative);
}

export function generatedNarrativeContainsBannedPhrase(
  narrative: string,
  quotedTitles: readonly string[] = [],
): string | null {
  const inspected = stripQuotedTitles(narrative, quotedTitles).toLowerCase();
  return (
    PROCESS_ASSURANCE_BANNED_GENERATED_PHRASES.find((phrase) => inspected.includes(phrase)) ?? null
  );
}
