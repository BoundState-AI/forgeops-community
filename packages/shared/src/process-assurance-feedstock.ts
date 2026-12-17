// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  ApplicationCriticalitySchema,
  AuthoritySeatKeySchema,
  DataClassificationSchema,
  EvidenceDomainSchema,
  EvidenceTypeSchema,
  EvidenceValiditySchema,
  GateEvaluationResultSchema,
  GateGapSchema,
  GateSnapshotSchema,
  PinKindSchema,
  ProcessAssuranceAiRoleSchema,
  ProcessAssuranceGapOriginSchema,
  ProcessAssuranceGapStateSchema,
  ProcessAssuranceGapWorkItemSchema,
  ProcessAssuranceValiditySchema,
  ProductionReleaseStateSchema,
  SupplierManufacturingChangeSchema,
  InvokedRequirementSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
} from './process-assurance';

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const IdentityKeySchema = z.string().trim().min(1).max(120);
const FrozenText = (max: number) => z.string().trim().min(1).max(max);

export const FEEDSTOCK_PASSPORT_GENERATOR_VERSION = 'forgeops-cs2-feedstock-passport/1.0.0';

export const GenealogyOperationTypeSchema = z.enum(['RECEIVED', 'BLEND', 'SPLIT', 'CONDITION']);
export type GenealogyOperationType = z.infer<typeof GenealogyOperationTypeSchema>;

export const FeedstockContainerStatusSchema = z.enum([
  'SEALED',
  'OPEN',
  'QUARANTINE',
  'DEPLETED',
  'INVALIDATED',
]);
export type FeedstockContainerStatus = z.infer<typeof FeedstockContainerStatusSchema>;

export const ExposureEventKindSchema = z.enum([
  'OPENED',
  'ATMOSPHERE',
  'HUMIDITY',
  'TEMPERATURE',
  'TRANSFER',
  'CONTAMINATION',
  'OTHER',
]);
export type ExposureEventKind = z.infer<typeof ExposureEventKindSchema>;

export const PsdBasisSchema = z.enum(['NUMBER', 'VOLUME', 'MASS']);
export type PsdBasis = z.infer<typeof PsdBasisSchema>;

export const CharacterizationSourcePathSchema = z.enum(['PSD_CSV', 'CHEMISTRY_CSV', 'MANUAL']);
export type CharacterizationSourcePath = z.infer<typeof CharacterizationSourcePathSchema>;

export const MethodComparabilitySchema = z.enum(['COMPARABLE', 'NON_COMPARABLE']);
export type MethodComparability = z.infer<typeof MethodComparabilitySchema>;

export const CharacterizationMethodFamilySchema = z.enum([
  'PSD_LASER_DIFFRACTION',
  'PSD_SIEVE',
  'CHEMISTRY_ICP',
  'CHEMISTRY_OES',
  'MORPHOLOGY_SEM',
  'DENSITY_FLOW_HALL',
  'INTERNAL_STATE_XRD',
  'PHASES_XRD',
  'INTERSTITIAL_LECO',
  'PACKAGING_RECORD',
  'SAMPLING_RECORD',
  'MANUFACTURING_ROUTE_RECORD',
]);
export type CharacterizationMethodFamily = z.infer<typeof CharacterizationMethodFamilySchema>;

export const PsdBinSchema = z.object({
  binLow: z.number().finite(),
  binHigh: z.number().finite(),
  fraction: z.number().finite().nonnegative(),
});
export type PsdBin = z.infer<typeof PsdBinSchema>;

export const PsdRepeatSchema = z.object({
  repeatIndex: z.number().int().positive(),
  d10: z.number().finite().positive(),
  d50: z.number().finite().positive(),
  d90: z.number().finite().positive(),
});
export type PsdRepeat = z.infer<typeof PsdRepeatSchema>;

export const PsdDistributionSchema = z
  .object({
    bins: z.array(PsdBinSchema).min(2),
    basis: PsdBasisSchema,
    methodKey: FrozenText(120),
    d10: z.number().finite().positive(),
    d50: z.number().finite().positive(),
    d90: z.number().finite().positive(),
    lowerTailFraction: z.number().finite().nonnegative(),
    upperTailFraction: z.number().finite().nonnegative(),
    repeats: z.array(PsdRepeatSchema).min(1),
    units: FrozenText(40),
  })
  .superRefine((distribution, context) => {
    if (!(distribution.d10 <= distribution.d50 && distribution.d50 <= distribution.d90)) {
      context.addIssue({
        code: 'custom',
        message: 'D10, D50, and D90 must be ordered and complete; D50 alone is never sufficient.',
      });
    }

    for (const bin of distribution.bins) {
      if (bin.binHigh <= bin.binLow) {
        context.addIssue({
          code: 'custom',
          message: 'Each PSD bin must have a high edge greater than its low edge.',
        });
      }
    }
  });
export type PsdDistribution = z.infer<typeof PsdDistributionSchema>;

export const ChemistryAnalyteSchema = z.object({
  analyte: FrozenText(40),
  value: z.number().finite(),
  unit: FrozenText(40),
});
export type ChemistryAnalyte = z.infer<typeof ChemistryAnalyteSchema>;

export const ChemistryDistributionSchema = z.object({
  methodKey: FrozenText(120),
  analytes: z.array(ChemistryAnalyteSchema).min(1),
  unitsBasis: FrozenText(40),
});
export type ChemistryDistribution = z.infer<typeof ChemistryDistributionSchema>;

export const BokFactValueSchema = z.union([
  z.string().trim().min(1).max(500),
  z.number().finite(),
  z.boolean(),
]);
export type BokFactValue = z.infer<typeof BokFactValueSchema>;

export const BokFactSchema = z.object({
  factKey: FrozenText(120),
  value: BokFactValueSchema,
  unit: FrozenText(40).nullable(),
  qualifier: FrozenText(200).nullable(),
});
export type BokFact = z.infer<typeof BokFactSchema>;

export const BokFactPayloadSchema = z.object({
  methodKey: FrozenText(120),
  facts: z.array(BokFactSchema).min(1),
});
export type BokFactPayload = z.infer<typeof BokFactPayloadSchema>;

export const CharacterizationMethodSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  methodKey: FrozenText(120),
  family: CharacterizationMethodFamilySchema,
  domain: EvidenceDomainSchema,
  displayName: FrozenText(160),
  defaultUnits: FrozenText(40),
  createdAt: z.iso.datetime(),
});
export type CharacterizationMethod = z.infer<typeof CharacterizationMethodSchema>;

export const FeedstockProductSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  designation: FrozenText(80),
  displayKey: FrozenText(120),
  supplierName: FrozenText(160),
  supplierSite: FrozenText(160),
  packaging: FrozenText(200),
  dataRights: FrozenText(200),
  isCandidate: z.boolean(),
  isNewProduct: z.boolean(),
  supplierManufacturingChange: SupplierManufacturingChangeSchema,
  fieldClassifications: z.record(z.string(), PinKindSchema),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type FeedstockProduct = z.infer<typeof FeedstockProductSchema>;

export const FeedstockLotSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  productId: z.uuid(),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  displayKey: FrozenText(120),
  originOperation: GenealogyOperationTypeSchema,
  originOperationId: z.uuid(),
  supplierLotCode: FrozenText(120),
  receivedAt: z.iso.datetime(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
});
export type FeedstockLot = z.infer<typeof FeedstockLotSchema>;

export const FeedstockGenealogyEdgeSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  operationId: z.uuid(),
  operationType: GenealogyOperationTypeSchema,
  ancestorLotId: z.uuid(),
  descendantLotId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type FeedstockGenealogyEdge = z.infer<typeof FeedstockGenealogyEdgeSchema>;

export const FeedstockContainerSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  lotId: z.uuid(),
  displayKey: FrozenText(120),
  status: FeedstockContainerStatusSchema,
  custodyHolderPersonId: z.uuid().nullable(),
  custodyRecordedAt: z.iso.datetime().nullable(),
  custodyLocation: FrozenText(160).nullable(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type FeedstockContainer = z.infer<typeof FeedstockContainerSchema>;

export const ContainerCustodyEventSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  containerId: z.uuid(),
  custodyHolderPersonId: z.uuid(),
  custodyLocation: FrozenText(160),
  recordedAt: z.iso.datetime(),
  recordedByPersonId: z.uuid(),
  recordedSessionId: z.uuid(),
});
export type ContainerCustodyEvent = z.infer<typeof ContainerCustodyEventSchema>;

export const PowderSampleSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  lotId: z.uuid(),
  containerId: z.uuid(),
  materialIdentityId: z.uuid(),
  displayKey: FrozenText(120),
  representative: z.boolean(),
  samplingEventAt: z.iso.datetime(),
  methodId: z.uuid(),
  sampledByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type PowderSample = z.infer<typeof PowderSampleSchema>;

/**
 * Selects the sample whose evidence is current for a container.
 *
 * Representative samples take precedence, and the newest representative is
 * selected by creation time with the id as a deterministic tie-breaker. When
 * no representative exists, the newest sample is returned instead.
 */
export function selectCurrentPowderSample(samples: PowderSample[]): PowderSample | null {
  const newest = (candidates: PowderSample[]): PowderSample | null =>
    candidates.reduce<PowderSample | null>((current, candidate) => {
      if (!current) {
        return candidate;
      }
      const createdAtOrder = candidate.createdAt.localeCompare(current.createdAt);
      return createdAtOrder > 0 || (createdAtOrder === 0 && candidate.id > current.id)
        ? candidate
        : current;
    }, null);

  return newest(samples.filter((sample) => sample.representative)) ?? newest(samples);
}

export const ExposureEventSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  containerId: z.uuid(),
  kind: ExposureEventKindSchema,
  occurredAt: z.iso.datetime(),
  recordedAt: z.iso.datetime(),
  details: FrozenText(1000),
  recordedByPersonId: z.uuid(),
});
export type ExposureEvent = z.infer<typeof ExposureEventSchema>;

export const CharacterizationResultSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  methodId: z.uuid(),
  methodKey: FrozenText(120),
  methodFamily: CharacterizationMethodFamilySchema,
  sampleId: z.uuid(),
  containerId: z.uuid(),
  lotId: z.uuid(),
  materialIdentityId: z.uuid(),
  materialIdentityKey: IdentityKeySchema,
  domain: EvidenceDomainSchema,
  evidenceType: EvidenceTypeSchema,
  pinKind: PinKindSchema,
  validity: EvidenceValiditySchema,
  dataClassification: DataClassificationSchema,
  sourcePath: CharacterizationSourcePathSchema,
  rawAssetSha256: Sha256Schema,
  instrumentId: FrozenText(120),
  laboratoryId: FrozenText(120),
  payload: z.record(z.string(), z.json()),
  basis: PsdBasisSchema.nullable(),
  units: FrozenText(40).nullable(),
  confidence: z.number().min(0).max(1).nullable(),
  reviewerPersonId: z.uuid().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  createdByPersonId: z.uuid(),
  createdSessionId: z.uuid(),
  realWorldAuthority: z.literal(false),
  createdAt: z.iso.datetime(),
});
export type CharacterizationResult = z.infer<typeof CharacterizationResultSchema>;

export const FeedstockWaiverSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  lotId: z.uuid().nullable(),
  containerId: z.uuid().nullable(),
  sampleId: z.uuid().nullable(),
  domain: EvidenceDomainSchema,
  rationale: FrozenText(1000),
  residualRisk: FrozenText(1000),
  expiry: z.iso.datetime(),
  reopeningTriggers: z.array(FrozenText(200)).min(1),
  approvalEventId: z.uuid().nullable(),
  setsFieldVerified: z.literal(false),
  createdAt: z.iso.datetime(),
});
export type FeedstockWaiver = z.infer<typeof FeedstockWaiverSchema>;

export const FeedstockPassportSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  productId: z.uuid(),
  lotId: z.uuid(),
  containerId: z.uuid(),
  sampleId: z.uuid().nullable(),
  evaluationId: z.uuid(),
  displayKey: FrozenText(120),
  revision: z.number().int().positive(),
  snapshotSha256: Sha256Schema,
  validity: ProcessAssuranceValiditySchema,
  productionReleaseState: ProductionReleaseStateSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  createdAt: z.iso.datetime(),
});
export type FeedstockPassport = z.infer<typeof FeedstockPassportSchema>;

export const IssuedFeedstockPassportSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  passportId: z.uuid(),
  lotId: z.uuid(),
  containerId: z.uuid(),
  kind: z.literal('FEEDSTOCK_PASSPORT'),
  generatorVersion: z.literal(FEEDSTOCK_PASSPORT_GENERATOR_VERSION),
  contentSha256: Sha256Schema,
  inputSnapshotSha256: Sha256Schema,
  approvalState: FrozenText(80),
  dataClassification: DataClassificationSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  productionReleaseState: ProductionReleaseStateSchema,
  createdAt: z.iso.datetime(),
});
export type IssuedFeedstockPassport = z.infer<typeof IssuedFeedstockPassportSchema>;

export const CreateFeedstockProductRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  materialIdentityId: z.uuid(),
  displayKey: FrozenText(120),
  supplierName: FrozenText(160),
  supplierSite: FrozenText(160),
  packaging: FrozenText(200),
  dataRights: FrozenText(200),
  isCandidate: z.boolean(),
  isNewProduct: z.boolean(),
  supplierManufacturingChange: SupplierManufacturingChangeSchema,
  fieldClassifications: z.record(z.string(), PinKindSchema),
});
export type CreateFeedstockProductRequest = z.infer<typeof CreateFeedstockProductRequestSchema>;

export const ReceiveFeedstockLotRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  productId: z.uuid(),
  displayKey: FrozenText(120),
  supplierLotCode: FrozenText(120),
  receivedAt: z.iso.datetime(),
});
export type ReceiveFeedstockLotRequest = z.infer<typeof ReceiveFeedstockLotRequestSchema>;

export const SplitFeedstockLotRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  displayKeys: z.array(FrozenText(120)).min(1),
});
export type SplitFeedstockLotRequest = z.infer<typeof SplitFeedstockLotRequestSchema>;

export const BlendFeedstockLotsRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  inputLotIds: z.array(z.uuid()).min(2),
  displayKey: FrozenText(120),
});
export type BlendFeedstockLotsRequest = z.infer<typeof BlendFeedstockLotsRequestSchema>;

export const ConditionFeedstockLotRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  displayKey: FrozenText(120),
  conditionNote: FrozenText(500),
});
export type ConditionFeedstockLotRequest = z.infer<typeof ConditionFeedstockLotRequestSchema>;

export const CreateFeedstockContainerRequestSchema = z.object({
  lotId: z.uuid(),
  displayKey: FrozenText(120),
  status: FeedstockContainerStatusSchema,
});
export type CreateFeedstockContainerRequest = z.infer<typeof CreateFeedstockContainerRequestSchema>;

export const RecordContainerCustodyRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  custodyHolderPersonId: z.uuid(),
  custodyLocation: FrozenText(160),
});
export type RecordContainerCustodyRequest = z.infer<typeof RecordContainerCustodyRequestSchema>;

export const RecordExposureEventRequestSchema = z.object({
  kind: ExposureEventKindSchema,
  occurredAt: z.iso.datetime(),
  details: FrozenText(1000),
});
export type RecordExposureEventRequest = z.infer<typeof RecordExposureEventRequestSchema>;

export const CreatePowderSampleRequestSchema = z.object({
  containerId: z.uuid(),
  displayKey: FrozenText(120),
  representative: z.boolean(),
  samplingEventAt: z.iso.datetime(),
  methodId: z.uuid(),
});
export type CreatePowderSampleRequest = z.infer<typeof CreatePowderSampleRequestSchema>;

export const ImportCharacterizationRequestSchema = z.object({
  sampleId: z.uuid(),
  methodId: z.uuid(),
  domain: EvidenceDomainSchema,
  evidenceType: EvidenceTypeSchema,
  pinKind: PinKindSchema,
  sourcePath: CharacterizationSourcePathSchema,
  csvText: z.string().min(1).max(200_000).nullable(),
  manualPayload: z.record(z.string(), z.json()).nullable(),
  instrumentId: FrozenText(120),
  laboratoryId: FrozenText(120),
  confidence: z.number().min(0).max(1).nullable(),
  reviewerPersonId: z.uuid().nullable(),
});
export type ImportCharacterizationRequest = z.infer<typeof ImportCharacterizationRequestSchema>;

export const CompareCharacterizationRequestSchema = z.object({
  leftResultId: z.uuid(),
  rightResultId: z.uuid(),
});
export type CompareCharacterizationRequest = z.infer<typeof CompareCharacterizationRequestSchema>;

export const CharacterizationComparisonSchema = z.object({
  leftResultId: z.uuid(),
  rightResultId: z.uuid(),
  comparability: MethodComparabilitySchema,
  reasonCode: FrozenText(80),
  message: FrozenText(500),
});
export type CharacterizationComparison = z.infer<typeof CharacterizationComparisonSchema>;

export const EvaluateFeedstockG1RequestSchema = z.object({
  containerId: z.uuid(),
  expectedRevision: z.number().int().positive(),
  criticality: ApplicationCriticalitySchema,
  intendedEvidenceUse: FrozenText(160),
  invokedRequirements: z.array(InvokedRequirementSchema).min(1),
  persistGaps: z.literal(true).default(true),
});
export type EvaluateFeedstockG1Request = z.infer<typeof EvaluateFeedstockG1RequestSchema>;

export const IssueFeedstockPassportRequestSchema = z.object({
  containerId: z.uuid(),
  expectedRevision: z.number().int().positive(),
  evaluationId: z.uuid(),
});
export type IssueFeedstockPassportRequest = z.infer<typeof IssueFeedstockPassportRequestSchema>;

export const CreateFeedstockWaiverRequestSchema = z.object({
  lotId: z.uuid().nullable(),
  containerId: z.uuid().nullable(),
  sampleId: z.uuid().nullable(),
  domain: EvidenceDomainSchema,
  rationale: FrozenText(1000),
  residualRisk: FrozenText(1000),
  expiry: z.iso.datetime(),
  reopeningTriggers: z.array(FrozenText(200)).min(1),
});
export type CreateFeedstockWaiverRequest = z.infer<typeof CreateFeedstockWaiverRequestSchema>;

export const FeedstockG1SnapshotContextSchema = z.object({
  product: FeedstockProductSchema,
  lot: FeedstockLotSchema,
  container: FeedstockContainerSchema,
  sample: PowderSampleSchema.nullable(),
  exposures: z.array(ExposureEventSchema),
  custodyEvents: z.array(ContainerCustodyEventSchema),
  results: z.array(CharacterizationResultSchema),
  methods: z.array(CharacterizationMethodSchema),
  criticality: ApplicationCriticalitySchema,
  intendedEvidenceUse: FrozenText(160),
  invokedRequirements: z.array(InvokedRequirementSchema).min(1),
  dataClassification: DataClassificationSchema,
  governingSpecRevision: FrozenText(80),
  requirementsAuthorityPresent: z.boolean(),
  materialsAuthorityPresent: z.boolean(),
  qualityAuthorityPresent: z.boolean(),
  asOf: z.iso.datetime(),
});
export type FeedstockG1SnapshotContext = z.infer<typeof FeedstockG1SnapshotContextSchema>;

export const FeedstockG1SnapshotSchema = GateSnapshotSchema.extend({
  gate: z.literal('G1'),
  feedstockContext: z.object({
    productId: z.uuid(),
    lotId: z.uuid(),
    containerId: z.uuid(),
    sampleId: z.uuid().nullable(),
    evidenceResultIds: z.array(z.uuid()),
    latestExposureId: z.uuid().nullable(),
    latestCustodyEventId: z.uuid().nullable(),
    custodyHolderPersonId: z.uuid().nullable(),
    custodyRecordedAt: z.iso.datetime().nullable(),
    asOf: z.iso.datetime(),
  }),
});
export type FeedstockG1Snapshot = z.infer<typeof FeedstockG1SnapshotSchema>;

export const BuiltG1SnapshotSchema = z.object({
  snapshot: FeedstockG1SnapshotSchema,
  builderGaps: z.array(GateGapSchema),
  evidenceResultIds: z.array(z.uuid()),
  latestExposureId: z.uuid().nullable(),
  latestCustodyEventId: z.uuid().nullable(),
  custodyHolderPersonId: z.uuid().nullable(),
});
export type BuiltG1Snapshot = z.infer<typeof BuiltG1SnapshotSchema>;

export const FeedstockPassportDetailSchema = FeedstockPassportSchema.extend({
  product: FeedstockProductSchema,
  lot: FeedstockLotSchema,
  container: FeedstockContainerSchema,
  custodyEvents: z.array(ContainerCustodyEventSchema),
  sample: PowderSampleSchema.nullable(),
  ancestors: z.array(FeedstockGenealogyEdgeSchema),
  exposures: z.array(ExposureEventSchema),
  results: z.array(CharacterizationResultSchema),
  evaluation: GateEvaluationResultSchema.nullable(),
  evaluationId: z.uuid().nullable(),
  evaluationSnapshotSha256: Sha256Schema.nullable(),
  currentEligibility: z.enum(['CURRENT', 'INVALIDATED', 'NOT_EVALUATED']),
  gaps: z.array(
    z.object({
      id: z.uuid(),
      code: FrozenText(80),
      message: FrozenText(500),
      domain: EvidenceDomainSchema.nullable(),
      ownerSeat: AuthoritySeatKeySchema,
      ownerPersonId: z.uuid().nullable(),
      origin: ProcessAssuranceGapOriginSchema,
      state: ProcessAssuranceGapStateSchema,
    }),
  ),
  gapWorkItems: z.array(ProcessAssuranceGapWorkItemSchema),
  artifact: IssuedFeedstockPassportSchema.nullable(),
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
    gate: z.literal('G1'),
    gateStatus: z.string().nullable(),
    snapshotHash: Sha256Schema.nullable(),
    validity: ProcessAssuranceValiditySchema,
    aiRole: ProcessAssuranceAiRoleSchema,
    namedApproverPersonId: z.uuid().nullable(),
    productionReleaseState: ProductionReleaseStateSchema,
    productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  }),
});
export type FeedstockPassportDetail = z.infer<typeof FeedstockPassportDetailSchema>;

export const FeedstockWorkbenchSchema = z.object({
  products: z.array(FeedstockProductSchema),
  lots: z.array(FeedstockLotSchema),
  containers: z.array(FeedstockContainerSchema),
  samples: z.array(PowderSampleSchema),
  methods: z.array(CharacterizationMethodSchema),
  passports: z.array(FeedstockPassportSchema),
});
export type FeedstockWorkbench = z.infer<typeof FeedstockWorkbenchSchema>;

export const ProcessAssuranceFeedstockParamsSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
});
export const ProcessAssurancePassportParamsSchema = ProcessAssuranceFeedstockParamsSchema.extend({
  passportId: z.uuid(),
});

export const SYNTHETIC_FEEDSTOCK_PRODUCT_IDS = {
  SAE_4340: '0190f000-0000-7000-8000-000000000e00',
  SAE_4330: '0190f000-0000-7000-8000-000000000e01',
  SAE_4330M: '0190f000-0000-7000-8000-000000000e02',
  SAE_4330V: '0190f000-0000-7000-8000-000000000e03',
} as const;

export const SYNTHETIC_FEEDSTOCK_LOT_IDS = {
  SAE_4340: '0190f000-0000-7000-8000-000000000e10',
  SAE_4330_COMPLETE: '0190f000-0000-7000-8000-000000000e11',
  SAE_4330_INCOMPLETE: '0190f000-0000-7000-8000-000000000e12',
} as const;

export const SYNTHETIC_FEEDSTOCK_CONTAINER_IDS = {
  SAE_4340: '0190f000-0000-7000-8000-000000000e20',
  SAE_4330_COMPLETE: '0190f000-0000-7000-8000-000000000e21',
  SAE_4330_INCOMPLETE: '0190f000-0000-7000-8000-000000000e22',
} as const;

export const SYNTHETIC_POWDER_SAMPLE_IDS = {
  SAE_4340: '0190f000-0000-7000-8000-000000000e30',
  SAE_4330_COMPLETE: '0190f000-0000-7000-8000-000000000e31',
  SAE_4330_INCOMPLETE: '0190f000-0000-7000-8000-000000000e32',
} as const;

export const SYNTHETIC_CHARACTERIZATION_METHOD_IDS = {
  PSD_ISO_13320: '0190f000-0000-7000-8000-000000000e40',
  PSD_ASTM_B214: '0190f000-0000-7000-8000-000000000e41',
  CHEMISTRY_ICP: '0190f000-0000-7000-8000-000000000e42',
  MORPHOLOGY_SEM: '0190f000-0000-7000-8000-000000000e43',
  DENSITY_FLOW_HALL: '0190f000-0000-7000-8000-000000000e44',
  INTERSTITIAL_LECO: '0190f000-0000-7000-8000-000000000e45',
  PACKAGING_RECORD: '0190f000-0000-7000-8000-000000000e46',
  SAMPLING_RECORD: '0190f000-0000-7000-8000-000000000e47',
  MANUFACTURING_ROUTE_RECORD: '0190f000-0000-7000-8000-000000000e48',
  INTERNAL_STATE_XRD: '0190f000-0000-7000-8000-000000000e49',
  PHASES_XRD: '0190f000-0000-7000-8000-000000000e4a',
  EXPOSURE_RECORD: '0190f000-0000-7000-8000-000000000e4b',
} as const;

export function isCompletePsdDistribution(value: unknown): value is PsdDistribution {
  return PsdDistributionSchema.safeParse(value).success;
}

export function isCompleteChemistryDistribution(value: unknown): value is ChemistryDistribution {
  return ChemistryDistributionSchema.safeParse(value).success;
}
