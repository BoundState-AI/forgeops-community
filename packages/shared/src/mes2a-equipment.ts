// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  MES0_SYNTHETIC_VISIBILITY,
  Mes0AdapterStatusSchema,
  Mes0VisibilitySchema,
  type Mes0AdapterStatus,
  type Mes0Visibility,
} from './mes0';

export const MES2A_CONTRACT_VERSION = 'forgeops-mes2a-equipment/1.0.0' as const;
export const MES2A_SYNTHETIC_VISIBILITY: Mes0Visibility = MES0_SYNTHETIC_VISIBILITY;

const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const UuidSchema = z.uuid();

export const Mes2aAssetKindSchema = z.enum([
  'EQUIPMENT',
  'GUN',
  'NOZZLE',
  'TOOLING',
  'FIXTURE',
  'METROLOGY',
]);
export type Mes2aAssetKind = z.infer<typeof Mes2aAssetKindSchema>;

export const Mes2aLifecycleStateSchema = z.enum([
  'CANDIDATE',
  'APPROVED',
  'IN_SERVICE',
  'SUSPENDED',
  'QUARANTINED',
  'RETIRED',
]);
export type Mes2aLifecycleState = z.infer<typeof Mes2aLifecycleStateSchema>;

export const Mes2aHoldStateSchema = z.enum(['OPEN', 'RELEASED']);
export type Mes2aHoldState = z.infer<typeof Mes2aHoldStateSchema>;

export const Mes2aCalibrationValiditySchema = z.enum([
  'VALID',
  'EXPIRED',
  'MISSING',
  'INDETERMINATE',
]);
export type Mes2aCalibrationValidity = z.infer<typeof Mes2aCalibrationValiditySchema>;

export const Mes2aQualificationStatusSchema = z.enum([
  'QUALIFIED',
  'EXPIRED',
  'MISSING',
  'REVOKED',
  'INDETERMINATE',
]);
export type Mes2aQualificationStatus = z.infer<typeof Mes2aQualificationStatusSchema>;

export const Mes2aMethodRevisionStateSchema = z.enum(['DRAFT', 'RELEASED', 'SUPERSEDED']);
export type Mes2aMethodRevisionState = z.infer<typeof Mes2aMethodRevisionStateSchema>;

export const Mes2aAdapterKindSchema = z.enum(['ERP_WORK_ORDER', 'PROCESS_CONTROLLER']);
export type Mes2aAdapterKind = z.infer<typeof Mes2aAdapterKindSchema>;

export const Mes2aAdapterSourceShapeSchema = z.enum([
  'EPICOR_SHAPED',
  'SPRAYMANAGER_SHAPED',
  'GENERIC',
]);
export type Mes2aAdapterSourceShape = z.infer<typeof Mes2aAdapterSourceShapeSchema>;

export const Mes2aAdapterFallbackModeSchema = z.enum(['NONE', 'SIMULATED', 'MANUAL']);
export type Mes2aAdapterFallbackMode = z.infer<typeof Mes2aAdapterFallbackModeSchema>;

export const Mes2aReadinessStatusSchema = z.enum(['PASS', 'REFUSED']);
export type Mes2aReadinessStatus = z.infer<typeof Mes2aReadinessStatusSchema>;

export const Mes2aRefusalCodeSchema = z.enum([
  'UNKNOWN_IDENTITY',
  'WRONG_IDENTITY',
  'LIFECYCLE_NOT_IN_SERVICE',
  'SCOPE_MISMATCH',
  'CALIBRATION_MISSING',
  'CALIBRATION_EXPIRED',
  'CALIBRATION_INDETERMINATE',
  'QUALIFICATION_MISSING',
  'QUALIFICATION_EXPIRED',
  'QUALIFICATION_REVOKED',
  'OPEN_QUALITY_HOLD',
  'MAINTENANCE_DUE',
  'METHOD_REVISION_MISMATCH',
  'METHOD_REVISION_MISSING',
  'SETUP_VERIFICATION_MISSING',
  'EVIDENCE_GAP',
  'ADAPTER_UNAVAILABLE',
  'ADAPTER_STALE',
  'ADAPTER_MALFORMED',
  'ADAPTER_UNAUTHORIZED',
  'ADAPTER_UNBOUND',
  'ADAPTER_CONTRACT_INCOMPATIBLE',
  'ADAPTER_FALLBACK_NOT_AUTHORITATIVE',
  'SUBSTITUTION_DISPOSITION_REQUIRED',
  'BASELINE_IMPACT_REQUIRED',
  'ERP_WRITE_FORBIDDEN',
  'CONTROLLER_MUTATION_FORBIDDEN',
  'TENANT_PROJECT_MISMATCH',
]);
export type Mes2aRefusalCode = z.infer<typeof Mes2aRefusalCodeSchema>;

export type Mes2aResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: Mes2aRefusalCode; readonly message: string };

export function mes2aOk<T>(value: T): Mes2aResult<T> {
  return { ok: true, value };
}

export function mes2aFail(code: Mes2aRefusalCode, message: string): Mes2aResult<never> {
  return { ok: false, code, message };
}

const VisibilityField = Mes0VisibilitySchema.default(MES2A_SYNTHETIC_VISIBILITY);

export const Mes2aAssetRefSchema = z
  .object({
    assetKind: Mes2aAssetKindSchema,
    assetId: UuidSchema,
    displayId: FrozenText(120),
  })
  .strict();
export type Mes2aAssetRef = z.infer<typeof Mes2aAssetRefSchema>;

export const Mes2aEquipmentAssetSchema = z
  .object({
    kind: z.literal('MES2A_EQUIPMENT_ASSET'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    displayId: FrozenText(120),
    name: FrozenText(200),
    location: FrozenText(200),
    ownerPersonId: UuidSchema.nullable(),
    lifecycleState: Mes2aLifecycleStateSchema,
    configurationRevision: FrozenText(40),
    effectiveFrom: z.string().datetime({ offset: true }),
    effectiveTo: z.string().datetime({ offset: true }).nullable(),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aEquipmentAsset = z.infer<typeof Mes2aEquipmentAssetSchema>;

export const Mes2aGunAssetSchema = z
  .object({
    kind: z.literal('MES2A_GUN_ASSET'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    equipmentAssetId: UuidSchema,
    displayId: FrozenText(120),
    name: FrozenText(200),
    lifecycleState: Mes2aLifecycleStateSchema,
    configurationRevision: FrozenText(40),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aGunAsset = z.infer<typeof Mes2aGunAssetSchema>;

export const Mes2aNozzleAssetSchema = z
  .object({
    kind: z.literal('MES2A_NOZZLE_ASSET'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    gunAssetId: UuidSchema.nullable(),
    equipmentAssetId: UuidSchema,
    displayId: FrozenText(120),
    name: FrozenText(200),
    lifecycleState: Mes2aLifecycleStateSchema,
    configurationRevision: FrozenText(40),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aNozzleAsset = z.infer<typeof Mes2aNozzleAssetSchema>;

export const Mes2aToolingAssetSchema = z
  .object({
    kind: z.literal('MES2A_TOOLING_ASSET'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    displayId: FrozenText(120),
    name: FrozenText(200),
    lifecycleState: Mes2aLifecycleStateSchema,
    revision: FrozenText(40),
    setupInstructions: FrozenText(2000),
    applicableOperationKinds: z.array(FrozenText(40)).min(1),
    torqueOrientationSensitive: z.boolean(),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aToolingAsset = z.infer<typeof Mes2aToolingAssetSchema>;

export const Mes2aFixtureAssetSchema = z
  .object({
    kind: z.literal('MES2A_FIXTURE_ASSET'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    displayId: FrozenText(120),
    name: FrozenText(200),
    lifecycleState: Mes2aLifecycleStateSchema,
    revision: FrozenText(40),
    setupInstructions: FrozenText(2000),
    applicableOperationKinds: z.array(FrozenText(40)).min(1),
    torqueOrientationSensitive: z.boolean(),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aFixtureAsset = z.infer<typeof Mes2aFixtureAssetSchema>;

export const Mes2aMetrologyAssetSchema = z
  .object({
    kind: z.literal('MES2A_METROLOGY_ASSET'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    displayId: FrozenText(120),
    name: FrozenText(200),
    lifecycleState: Mes2aLifecycleStateSchema,
    units: FrozenText(40),
    resolution: FrozenText(80).nullable(),
    uncertainty: FrozenText(80).nullable(),
    currentMethodRevisionId: UuidSchema.nullable(),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aMetrologyAsset = z.infer<typeof Mes2aMetrologyAssetSchema>;

export const Mes2aMethodRevisionSchema = z
  .object({
    kind: z.literal('MES2A_METHOD_REVISION'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    metrologyAssetId: UuidSchema,
    displayId: FrozenText(120),
    methodName: FrozenText(160),
    revision: FrozenText(40),
    state: Mes2aMethodRevisionStateSchema,
    requiredQualifiers: z.array(FrozenText(80)),
    units: FrozenText(40),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aMethodRevision = z.infer<typeof Mes2aMethodRevisionSchema>;

export const Mes2aCalibrationRecordSchema = z
  .object({
    kind: z.literal('MES2A_CALIBRATION_RECORD'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    assetKind: Mes2aAssetKindSchema,
    assetId: UuidSchema,
    assetDisplayId: FrozenText(120),
    validity: Mes2aCalibrationValiditySchema,
    calibratedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    evidenceRecordIds: z.array(UuidSchema).min(1),
    actorPersonId: UuidSchema,
    actorSessionId: UuidSchema,
    commitTime: z.string().datetime({ offset: true }),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aCalibrationRecord = z.infer<typeof Mes2aCalibrationRecordSchema>;

export const Mes2aMaintenanceRecordSchema = z
  .object({
    kind: z.literal('MES2A_MAINTENANCE_RECORD'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    assetKind: Mes2aAssetKindSchema,
    assetId: UuidSchema,
    assetDisplayId: FrozenText(120),
    maintenanceKind: z.enum(['PERFORMED', 'DUE', 'OVERDUE']),
    dueAt: z.string().datetime({ offset: true }).nullable(),
    performedAt: z.string().datetime({ offset: true }).nullable(),
    evidenceRecordIds: z.array(UuidSchema),
    actorPersonId: UuidSchema,
    actorSessionId: UuidSchema,
    commitTime: z.string().datetime({ offset: true }),
    visibility: Mes0VisibilitySchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.maintenanceKind === 'PERFORMED' && value.performedAt === null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['performedAt'],
        message: 'Performed maintenance requires performedAt.',
      });
    }
    if (value.maintenanceKind !== 'PERFORMED' && value.dueAt === null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueAt'],
        message: 'Due or overdue maintenance requires dueAt.',
      });
    }
  });
export type Mes2aMaintenanceRecord = z.infer<typeof Mes2aMaintenanceRecordSchema>;

export const Mes2aQualificationRecordSchema = z
  .object({
    kind: z.literal('MES2A_QUALIFICATION_RECORD'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    assetKind: Mes2aAssetKindSchema,
    assetId: UuidSchema,
    assetDisplayId: FrozenText(120),
    status: Mes2aQualificationStatusSchema,
    qualifiedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }).nullable(),
    evidenceRecordIds: z.array(UuidSchema).min(1),
    actorPersonId: UuidSchema,
    actorSessionId: UuidSchema,
    commitTime: z.string().datetime({ offset: true }),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aQualificationRecord = z.infer<typeof Mes2aQualificationRecordSchema>;

export const Mes2aQualityHoldSchema = z
  .object({
    kind: z.literal('MES2A_QUALITY_HOLD'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    assetKind: Mes2aAssetKindSchema,
    assetId: UuidSchema,
    assetDisplayId: FrozenText(120),
    state: Mes2aHoldStateSchema,
    reason: FrozenText(500),
    openedAt: z.string().datetime({ offset: true }),
    releasedAt: z.string().datetime({ offset: true }).nullable(),
    openedByPersonId: UuidSchema,
    releasedByPersonId: UuidSchema.nullable(),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aQualityHold = z.infer<typeof Mes2aQualityHoldSchema>;

export const Mes2aSetupVerificationSchema = z
  .object({
    kind: z.literal('MES2A_SETUP_VERIFICATION'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    fixtureOrToolingAssetId: UuidSchema,
    assetKind: z.enum(['FIXTURE', 'TOOLING']),
    assetDisplayId: FrozenText(120),
    operationInstanceId: UuidSchema.nullable(),
    torqueValue: FrozenText(40).nullable(),
    orientationValue: FrozenText(40).nullable(),
    measuredAt: z.string().datetime({ offset: true }),
    evidenceRecordIds: z.array(UuidSchema),
    actorPersonId: UuidSchema,
    actorSessionId: UuidSchema,
    commitTime: z.string().datetime({ offset: true }),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aSetupVerification = z.infer<typeof Mes2aSetupVerificationSchema>;

export const Mes2aSubstitutionDispositionSchema = z
  .object({
    kind: z.literal('MES2A_SUBSTITUTION_DISPOSITION'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    original: Mes2aAssetRefSchema,
    replacement: Mes2aAssetRefSchema,
    reason: FrozenText(500),
    baselineImpactRef: FrozenText(120),
    effectiveTime: z.string().datetime({ offset: true }),
    actorPersonId: UuidSchema,
    actorSessionId: UuidSchema,
    commitTime: z.string().datetime({ offset: true }),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aSubstitutionDisposition = z.infer<typeof Mes2aSubstitutionDispositionSchema>;

export const Mes2aAdapterObservationSchema = z
  .object({
    kind: z.literal('MES2A_ADAPTER_OBSERVATION'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    adapterKind: Mes2aAdapterKindSchema,
    sourceShape: Mes2aAdapterSourceShapeSchema,
    adapterContractVersion: FrozenText(120),
    status: Mes0AdapterStatusSchema,
    fallbackMode: Mes2aAdapterFallbackModeSchema,
    externalId: FrozenText(120),
    externalSessionId: FrozenText(120).nullable(),
    equipmentDisplayId: FrozenText(120).nullable(),
    travelerInstanceId: UuidSchema.nullable(),
    operationInstanceId: UuidSchema.nullable(),
    observedAt: z.string().datetime({ offset: true }),
    snapshotDigestSha256: Sha256Schema,
    erpInventoryMutated: z.literal(false),
    controllerCommandIssued: z.literal(false),
    provenanceJson: z.record(z.string(), z.unknown()),
    actorPersonId: UuidSchema,
    actorSessionId: UuidSchema,
    commitTime: z.string().datetime({ offset: true }),
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aAdapterObservation = z.infer<typeof Mes2aAdapterObservationSchema>;

export const Mes2aReadinessRefusalSchema = z
  .object({
    code: Mes2aRefusalCodeSchema,
    message: FrozenText(500),
    assetDisplayId: FrozenText(120).nullable(),
  })
  .strict();
export type Mes2aReadinessRefusal = z.infer<typeof Mes2aReadinessRefusalSchema>;

export const Mes2aOperationReadinessSchema = z
  .object({
    kind: z.literal('MES2A_OPERATION_READINESS'),
    contractVersion: z.literal(MES2A_CONTRACT_VERSION),
    id: UuidSchema,
    organizationId: UuidSchema,
    projectId: UuidSchema,
    travelerInstanceId: UuidSchema.nullable(),
    operationKind: FrozenText(40),
    equipmentDisplayId: FrozenText(120),
    gunDisplayId: FrozenText(120).nullable(),
    nozzleDisplayId: FrozenText(120).nullable(),
    fixtureDisplayId: FrozenText(120),
    toolingDisplayId: FrozenText(120).nullable(),
    instrumentDisplayId: FrozenText(120),
    methodDisplayId: FrozenText(120),
    status: Mes2aReadinessStatusSchema,
    refusals: z.array(Mes2aReadinessRefusalSchema),
    adapterObservationIds: z.array(UuidSchema),
    evaluatedAt: z.string().datetime({ offset: true }),
    actorPersonId: UuidSchema,
    actorSessionId: UuidSchema,
    visibility: Mes0VisibilitySchema,
  })
  .strict();
export type Mes2aOperationReadiness = z.infer<typeof Mes2aOperationReadinessSchema>;

export const Mes2aCreateEquipmentAssetRequestSchema = z
  .object({
    displayId: FrozenText(120),
    name: FrozenText(200),
    location: FrozenText(200),
    ownerPersonId: UuidSchema.nullable().optional(),
    lifecycleState: Mes2aLifecycleStateSchema.default('CANDIDATE'),
    configurationRevision: FrozenText(40),
    effectiveFrom: z.string().datetime({ offset: true }),
    effectiveTo: z.string().datetime({ offset: true }).nullable().optional(),
    visibility: VisibilityField.optional(),
  })
  .strict();
export type Mes2aCreateEquipmentAssetRequest = z.infer<
  typeof Mes2aCreateEquipmentAssetRequestSchema
>;

export const Mes2aLifecycleTransitionRequestSchema = z
  .object({
    toState: Mes2aLifecycleStateSchema,
    reason: FrozenText(500),
    effectiveTime: z.string().datetime({ offset: true }),
  })
  .strict();
export type Mes2aLifecycleTransitionRequest = z.infer<typeof Mes2aLifecycleTransitionRequestSchema>;

export const Mes2aRecordCalibrationRequestSchema = z
  .object({
    assetKind: Mes2aAssetKindSchema,
    assetDisplayId: FrozenText(120),
    calibratedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    evidenceRecordIds: z.array(UuidSchema).min(1),
    validity: Mes2aCalibrationValiditySchema.default('VALID'),
  })
  .strict();
export type Mes2aRecordCalibrationRequest = z.infer<typeof Mes2aRecordCalibrationRequestSchema>;

export const Mes2aRecordMaintenanceRequestSchema = z
  .object({
    assetKind: Mes2aAssetKindSchema,
    assetDisplayId: FrozenText(120),
    maintenanceKind: z.enum(['PERFORMED', 'DUE', 'OVERDUE']),
    dueAt: z.string().datetime({ offset: true }).nullable().optional(),
    performedAt: z.string().datetime({ offset: true }).nullable().optional(),
    evidenceRecordIds: z.array(UuidSchema).default([]),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.maintenanceKind === 'PERFORMED' && !value.performedAt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['performedAt'],
        message: 'Performed maintenance requires performedAt.',
      });
    }
    if (value.maintenanceKind !== 'PERFORMED' && !value.dueAt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueAt'],
        message: 'Due or overdue maintenance requires dueAt.',
      });
    }
  });
export type Mes2aRecordMaintenanceRequest = z.infer<typeof Mes2aRecordMaintenanceRequestSchema>;

export const Mes2aRecordQualificationRequestSchema = z
  .object({
    assetKind: Mes2aAssetKindSchema,
    assetDisplayId: FrozenText(120),
    status: Mes2aQualificationStatusSchema.default('QUALIFIED'),
    qualifiedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
    evidenceRecordIds: z.array(UuidSchema).min(1),
  })
  .strict();
export type Mes2aRecordQualificationRequest = z.infer<typeof Mes2aRecordQualificationRequestSchema>;

export const Mes2aOpenHoldRequestSchema = z
  .object({
    assetKind: Mes2aAssetKindSchema,
    assetDisplayId: FrozenText(120),
    reason: FrozenText(500),
  })
  .strict();
export type Mes2aOpenHoldRequest = z.infer<typeof Mes2aOpenHoldRequestSchema>;

export const Mes2aReleaseHoldRequestSchema = z
  .object({
    rationale: FrozenText(500),
  })
  .strict();
export type Mes2aReleaseHoldRequest = z.infer<typeof Mes2aReleaseHoldRequestSchema>;

export const Mes2aCreateMethodRevisionRequestSchema = z
  .object({
    metrologyDisplayId: FrozenText(120),
    displayId: FrozenText(120),
    methodName: FrozenText(160),
    revision: FrozenText(40),
    state: Mes2aMethodRevisionStateSchema.default('RELEASED'),
    requiredQualifiers: z.array(FrozenText(80)).default([]),
    units: FrozenText(40),
  })
  .strict();
export type Mes2aCreateMethodRevisionRequest = z.infer<
  typeof Mes2aCreateMethodRevisionRequestSchema
>;

export const Mes2aRecordSetupVerificationRequestSchema = z
  .object({
    assetKind: z.enum(['FIXTURE', 'TOOLING']),
    assetDisplayId: FrozenText(120),
    operationInstanceId: UuidSchema.nullable().optional(),
    torqueValue: FrozenText(40).nullable().optional(),
    orientationValue: FrozenText(40).nullable().optional(),
    measuredAt: z.string().datetime({ offset: true }),
    evidenceRecordIds: z.array(UuidSchema).default([]),
  })
  .strict();
export type Mes2aRecordSetupVerificationRequest = z.infer<
  typeof Mes2aRecordSetupVerificationRequestSchema
>;

export const Mes2aRecordSubstitutionRequestSchema = z
  .object({
    original: Mes2aAssetRefSchema,
    replacement: Mes2aAssetRefSchema,
    reason: FrozenText(500),
    baselineImpactRef: FrozenText(120),
    effectiveTime: z.string().datetime({ offset: true }),
  })
  .strict();
export type Mes2aRecordSubstitutionRequest = z.infer<typeof Mes2aRecordSubstitutionRequestSchema>;

export const Mes2aObserveAdapterRequestSchema = z
  .object({
    adapterKind: Mes2aAdapterKindSchema,
    sourceShape: Mes2aAdapterSourceShapeSchema,
    externalId: FrozenText(120),
    externalSessionId: FrozenText(120).nullable().optional(),
    equipmentDisplayId: FrozenText(120).nullable().optional(),
    travelerInstanceId: UuidSchema.nullable().optional(),
    operationInstanceId: UuidSchema.nullable().optional(),
    observedAt: z.string().datetime({ offset: true }),
    status: Mes0AdapterStatusSchema,
    fallbackMode: Mes2aAdapterFallbackModeSchema.default('SIMULATED'),
    snapshotDigestSha256: Sha256Schema,
    provenanceJson: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();
export type Mes2aObserveAdapterRequest = z.infer<typeof Mes2aObserveAdapterRequestSchema>;

export const Mes2aEvaluateReadinessRequestSchema = z
  .object({
    travelerInstanceId: UuidSchema.nullable().optional(),
    operationKind: FrozenText(40),
    equipmentDisplayId: FrozenText(120),
    gunDisplayId: FrozenText(120).nullable().optional(),
    nozzleDisplayId: FrozenText(120).nullable().optional(),
    fixtureDisplayId: FrozenText(120),
    toolingDisplayId: FrozenText(120).nullable().optional(),
    instrumentDisplayId: FrozenText(120),
    methodDisplayId: FrozenText(120),
    requireSetupVerification: z.boolean().default(false),
    requireAdapterObservation: z.boolean().default(false),
    adapterObservationIds: z.array(UuidSchema).default([]),
    evaluatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type Mes2aEvaluateReadinessRequest = z.infer<typeof Mes2aEvaluateReadinessRequestSchema>;

export type Mes2aReadinessInputAsset = {
  readonly displayId: string;
  readonly lifecycleState: Mes2aLifecycleState;
  readonly organizationId: string;
  readonly projectId: string;
  readonly torqueOrientationSensitive?: boolean;
};

export type Mes2aReadinessEvaluationInput = {
  readonly organizationId: string;
  readonly projectId: string;
  readonly operationKind: string;
  readonly evaluatedAt: string;
  readonly equipment: Mes2aReadinessInputAsset | null;
  readonly gun: Mes2aReadinessInputAsset | null;
  readonly nozzle: Mes2aReadinessInputAsset | null;
  readonly fixture: Mes2aReadinessInputAsset | null;
  readonly tooling: Mes2aReadinessInputAsset | null;
  readonly instrument: Mes2aReadinessInputAsset | null;
  readonly method: {
    readonly displayId: string;
    readonly state: Mes2aMethodRevisionState;
    readonly metrologyAssetDisplayId: string;
    readonly organizationId: string;
    readonly projectId: string;
  } | null;
  readonly calibrationByDisplayId: Readonly<Record<string, Mes2aCalibrationValidity>>;
  readonly qualificationByDisplayId: Readonly<Record<string, Mes2aQualificationStatus>>;
  readonly openHoldDisplayIds: readonly string[];
  readonly maintenanceDueDisplayIds: readonly string[];
  readonly setupVerifiedDisplayIds: readonly string[];
  readonly evidenceGapDisplayIds: readonly string[];
  readonly adapterObservations: readonly {
    readonly id: string;
    readonly status: Mes0AdapterStatus;
    readonly fallbackMode: Mes2aAdapterFallbackMode;
  }[];
  readonly requireSetupVerification: boolean;
  readonly requireAdapterObservation: boolean;
  readonly expectedEquipmentDisplayId: string;
  readonly expectedFixtureDisplayId: string;
  readonly expectedInstrumentDisplayId: string;
  readonly expectedMethodDisplayId: string;
  readonly expectedGunDisplayId: string | null;
  readonly expectedNozzleDisplayId: string | null;
  readonly expectedToolingDisplayId: string | null;
};

function pushRefusal(
  refusals: Mes2aReadinessRefusal[],
  code: Mes2aRefusalCode,
  message: string,
  assetDisplayId: string | null,
): void {
  refusals.push({ code, message, assetDisplayId });
}

function assertInService(
  refusals: Mes2aReadinessRefusal[],
  asset: Mes2aReadinessInputAsset | null,
  expectedDisplayId: string | null,
  label: string,
): void {
  if (!expectedDisplayId) return;
  if (!asset) {
    pushRefusal(
      refusals,
      'UNKNOWN_IDENTITY',
      `Unknown ${label} identity ${expectedDisplayId}.`,
      expectedDisplayId,
    );
    return;
  }
  if (asset.displayId !== expectedDisplayId) {
    pushRefusal(
      refusals,
      'WRONG_IDENTITY',
      `Wrong ${label} identity: expected ${expectedDisplayId}.`,
      asset.displayId,
    );
  }
  if (asset.lifecycleState !== 'IN_SERVICE' && asset.lifecycleState !== 'APPROVED') {
    pushRefusal(
      refusals,
      'LIFECYCLE_NOT_IN_SERVICE',
      `${label} ${asset.displayId} is not approved/in-service.`,
      asset.displayId,
    );
  }
}

function assertScope(
  refusals: Mes2aReadinessRefusal[],
  asset: { organizationId: string; projectId: string; displayId: string } | null,
  organizationId: string,
  projectId: string,
): void {
  if (!asset) return;
  if (asset.organizationId !== organizationId || asset.projectId !== projectId) {
    pushRefusal(
      refusals,
      'TENANT_PROJECT_MISMATCH',
      `Asset ${asset.displayId} is outside the authenticated tenant/project.`,
      asset.displayId,
    );
  }
}

function assertCalibration(
  refusals: Mes2aReadinessRefusal[],
  displayId: string | null,
  validity: Mes2aCalibrationValidity | undefined,
): void {
  if (!displayId) return;
  if (!validity || validity === 'MISSING') {
    pushRefusal(
      refusals,
      'CALIBRATION_MISSING',
      `Calibration missing for ${displayId}.`,
      displayId,
    );
    return;
  }
  if (validity === 'EXPIRED') {
    pushRefusal(
      refusals,
      'CALIBRATION_EXPIRED',
      `Calibration expired for ${displayId}.`,
      displayId,
    );
    return;
  }
  if (validity === 'INDETERMINATE') {
    pushRefusal(
      refusals,
      'CALIBRATION_INDETERMINATE',
      `Calibration indeterminate for ${displayId}.`,
      displayId,
    );
  }
}

function assertQualification(
  refusals: Mes2aReadinessRefusal[],
  displayId: string | null,
  status: Mes2aQualificationStatus | undefined,
): void {
  if (!displayId) return;
  if (!status || status === 'MISSING') {
    pushRefusal(
      refusals,
      'QUALIFICATION_MISSING',
      `Qualification missing for ${displayId}.`,
      displayId,
    );
    return;
  }
  if (status === 'EXPIRED') {
    pushRefusal(
      refusals,
      'QUALIFICATION_EXPIRED',
      `Qualification expired for ${displayId}.`,
      displayId,
    );
    return;
  }
  if (status === 'REVOKED' || status === 'INDETERMINATE') {
    pushRefusal(
      refusals,
      'QUALIFICATION_REVOKED',
      `Qualification not valid for ${displayId}.`,
      displayId,
    );
  }
}

/**
 * Deterministic operation readiness evaluator. Missing or indeterminate inputs
 * refuse; the function never invents a PASS.
 */
export function evaluateMes2aOperationReadiness(input: Mes2aReadinessEvaluationInput): {
  readonly status: Mes2aReadinessStatus;
  readonly refusals: readonly Mes2aReadinessRefusal[];
} {
  const refusals: Mes2aReadinessRefusal[] = [];

  assertInService(refusals, input.equipment, input.expectedEquipmentDisplayId, 'equipment');
  assertInService(refusals, input.gun, input.expectedGunDisplayId, 'gun');
  assertInService(refusals, input.nozzle, input.expectedNozzleDisplayId, 'nozzle');
  assertInService(refusals, input.fixture, input.expectedFixtureDisplayId, 'fixture');
  assertInService(refusals, input.tooling, input.expectedToolingDisplayId, 'tooling');
  assertInService(refusals, input.instrument, input.expectedInstrumentDisplayId, 'instrument');

  for (const asset of [
    input.equipment,
    input.gun,
    input.nozzle,
    input.fixture,
    input.tooling,
    input.instrument,
  ]) {
    assertScope(refusals, asset, input.organizationId, input.projectId);
  }

  assertCalibration(
    refusals,
    input.expectedEquipmentDisplayId,
    input.calibrationByDisplayId[input.expectedEquipmentDisplayId],
  );
  assertCalibration(
    refusals,
    input.expectedInstrumentDisplayId,
    input.calibrationByDisplayId[input.expectedInstrumentDisplayId],
  );

  assertQualification(
    refusals,
    input.expectedFixtureDisplayId,
    input.qualificationByDisplayId[input.expectedFixtureDisplayId],
  );
  if (input.expectedToolingDisplayId) {
    assertQualification(
      refusals,
      input.expectedToolingDisplayId,
      input.qualificationByDisplayId[input.expectedToolingDisplayId],
    );
  }

  for (const holdId of input.openHoldDisplayIds) {
    pushRefusal(refusals, 'OPEN_QUALITY_HOLD', `Open quality hold on ${holdId}.`, holdId);
  }
  for (const dueId of input.maintenanceDueDisplayIds) {
    pushRefusal(refusals, 'MAINTENANCE_DUE', `Maintenance due on ${dueId}.`, dueId);
  }
  for (const gapId of input.evidenceGapDisplayIds) {
    pushRefusal(refusals, 'EVIDENCE_GAP', `Evidence gap on ${gapId}.`, gapId);
  }

  if (!input.method) {
    pushRefusal(
      refusals,
      'METHOD_REVISION_MISSING',
      `Method revision ${input.expectedMethodDisplayId} is missing.`,
      input.expectedMethodDisplayId,
    );
  } else {
    assertScope(refusals, input.method, input.organizationId, input.projectId);
    if (input.method.displayId !== input.expectedMethodDisplayId) {
      pushRefusal(
        refusals,
        'METHOD_REVISION_MISMATCH',
        `Method revision mismatch for ${input.expectedMethodDisplayId}.`,
        input.method.displayId,
      );
    }
    if (input.method.state !== 'RELEASED') {
      pushRefusal(
        refusals,
        'METHOD_REVISION_MISMATCH',
        `Method revision ${input.method.displayId} is not released.`,
        input.method.displayId,
      );
    }
    if (input.method.metrologyAssetDisplayId !== input.expectedInstrumentDisplayId) {
      pushRefusal(
        refusals,
        'METHOD_REVISION_MISMATCH',
        `Method revision ${input.method.displayId} is not bound to instrument ${input.expectedInstrumentDisplayId}.`,
        input.method.displayId,
      );
    }
  }

  const setupSensitiveAssets = [input.fixture, input.tooling].filter(
    (asset): asset is Mes2aReadinessInputAsset =>
      Boolean(asset?.torqueOrientationSensitive) || input.requireSetupVerification,
  );
  for (const asset of setupSensitiveAssets) {
    if (!input.setupVerifiedDisplayIds.includes(asset.displayId)) {
      pushRefusal(
        refusals,
        'SETUP_VERIFICATION_MISSING',
        `Setup verification missing for ${asset.displayId}.`,
        asset.displayId,
      );
    }
  }

  if (input.requireAdapterObservation) {
    if (input.adapterObservations.length === 0) {
      pushRefusal(
        refusals,
        'ADAPTER_UNAVAILABLE',
        'Required adapter observation is missing.',
        null,
      );
    }
    for (const observation of input.adapterObservations) {
      if (observation.fallbackMode !== 'NONE') {
        pushRefusal(
          refusals,
          'ADAPTER_FALLBACK_NOT_AUTHORITATIVE',
          `Adapter observation ${observation.id} used non-authoritative fallback ${observation.fallbackMode}.`,
          null,
        );
      }
      switch (observation.status) {
        case 'OK':
          break;
        case 'UNAVAILABLE':
          pushRefusal(
            refusals,
            'ADAPTER_UNAVAILABLE',
            `Adapter observation ${observation.id} is unavailable.`,
            null,
          );
          break;
        case 'STALE':
          pushRefusal(
            refusals,
            'ADAPTER_STALE',
            `Adapter observation ${observation.id} is stale.`,
            null,
          );
          break;
        case 'MALFORMED':
          pushRefusal(
            refusals,
            'ADAPTER_MALFORMED',
            `Adapter observation ${observation.id} is malformed.`,
            null,
          );
          break;
        case 'UNAUTHORIZED':
          pushRefusal(
            refusals,
            'ADAPTER_UNAUTHORIZED',
            `Adapter observation ${observation.id} is unauthorized.`,
            null,
          );
          break;
        case 'UNBOUND':
          pushRefusal(
            refusals,
            'ADAPTER_UNBOUND',
            `Adapter observation ${observation.id} is unbound.`,
            null,
          );
          break;
        case 'CONTRACT_INCOMPATIBLE':
          pushRefusal(
            refusals,
            'ADAPTER_CONTRACT_INCOMPATIBLE',
            `Adapter observation ${observation.id} is contract-incompatible.`,
            null,
          );
          break;
        default:
          pushRefusal(
            refusals,
            'ADAPTER_MALFORMED',
            `Adapter observation ${observation.id} has an unknown status.`,
            null,
          );
      }
    }
  }

  return {
    status: refusals.length === 0 ? 'PASS' : 'REFUSED',
    refusals,
  };
}

export function mes2aAdapterContractVersion(kind: Mes2aAdapterKind): string {
  return kind === 'ERP_WORK_ORDER'
    ? MES0_ERP_ADAPTER_CONTRACT_VERSION
    : MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION;
}

export function refuseMes2aErpMutation(): Mes2aResult<never> {
  return mes2aFail(
    'ERP_WRITE_FORBIDDEN',
    'MES2A Epicor-shaped adapters are read/reference only and cannot mutate or decrement ERP inventory.',
  );
}

export function refuseMes2aControllerMutation(): Mes2aResult<never> {
  return mes2aFail(
    'CONTROLLER_MUTATION_FORBIDDEN',
    'MES2A SprayManager-shaped adapters are read/reference only and cannot command equipment or alter machine state.',
  );
}

export function mapMes0AdapterStatusToRefusal(status: Mes0AdapterStatus): Mes2aRefusalCode | null {
  switch (status) {
    case 'OK':
      return null;
    case 'UNAVAILABLE':
      return 'ADAPTER_UNAVAILABLE';
    case 'STALE':
      return 'ADAPTER_STALE';
    case 'MALFORMED':
      return 'ADAPTER_MALFORMED';
    case 'UNAUTHORIZED':
      return 'ADAPTER_UNAUTHORIZED';
    case 'UNBOUND':
      return 'ADAPTER_UNBOUND';
    case 'CONTRACT_INCOMPATIBLE':
      return 'ADAPTER_CONTRACT_INCOMPATIBLE';
    default:
      return 'ADAPTER_MALFORMED';
  }
}
