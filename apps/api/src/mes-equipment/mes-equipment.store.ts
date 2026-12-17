// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  Mes2aAdapterObservation,
  Mes2aAssetKind,
  Mes2aCalibrationRecord,
  Mes2aCalibrationValidity,
  Mes2aCreateEquipmentAssetRequest,
  Mes2aCreateMethodRevisionRequest,
  Mes2aEquipmentAsset,
  Mes2aEvaluateReadinessRequest,
  Mes2aFixtureAsset,
  Mes2aGunAsset,
  Mes2aLifecycleState,
  Mes2aLifecycleTransitionRequest,
  Mes2aMaintenanceRecord,
  Mes2aMethodRevision,
  Mes2aMetrologyAsset,
  Mes2aNozzleAsset,
  Mes2aObserveAdapterRequest,
  Mes2aOpenHoldRequest,
  Mes2aOperationReadiness,
  Mes2aQualificationRecord,
  Mes2aQualificationStatus,
  Mes2aQualityHold,
  Mes2aRecordCalibrationRequest,
  Mes2aRecordMaintenanceRequest,
  Mes2aRecordQualificationRequest,
  Mes2aRecordSetupVerificationRequest,
  Mes2aRecordSubstitutionRequest,
  Mes2aReleaseHoldRequest,
  Mes2aSetupVerification,
  Mes2aSubstitutionDisposition,
  Mes2aToolingAsset,
  Mes0Visibility,
} from '@forgeops/shared';

export const MES_EQUIPMENT_STORE = Symbol('MES_EQUIPMENT_STORE');

export type MesEquipmentMutationContext = {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
};

export type Mes2aAssetRoster = {
  equipment: Mes2aEquipmentAsset[];
  guns: Mes2aGunAsset[];
  nozzles: Mes2aNozzleAsset[];
  tooling: Mes2aToolingAsset[];
  fixtures: Mes2aFixtureAsset[];
  metrology: Mes2aMetrologyAsset[];
  methods: Mes2aMethodRevision[];
  openHolds: Mes2aQualityHold[];
  adapterObservations: Mes2aAdapterObservation[];
};

export type Mes2aAssetDetail =
  | { kind: 'EQUIPMENT'; asset: Mes2aEquipmentAsset }
  | { kind: 'GUN'; asset: Mes2aGunAsset }
  | { kind: 'NOZZLE'; asset: Mes2aNozzleAsset }
  | { kind: 'TOOLING'; asset: Mes2aToolingAsset }
  | { kind: 'FIXTURE'; asset: Mes2aFixtureAsset }
  | { kind: 'METROLOGY'; asset: Mes2aMetrologyAsset };

export type Mes2aResolvedAssetRef = {
  assetKind: Mes2aAssetKind;
  assetId: string;
  displayId: string;
  lifecycleState: Mes2aLifecycleState;
  organizationId: string;
  projectId: string;
  torqueOrientationSensitive?: boolean;
};

export type Mes2aReadinessContext = {
  hasMasters: boolean;
  equipment: Mes2aResolvedAssetRef | null;
  gun: Mes2aResolvedAssetRef | null;
  nozzle: Mes2aResolvedAssetRef | null;
  fixture: Mes2aResolvedAssetRef | null;
  tooling: Mes2aResolvedAssetRef | null;
  instrument: Mes2aResolvedAssetRef | null;
  method: {
    displayId: string;
    state: Mes2aMethodRevision['state'];
    metrologyAssetDisplayId: string;
    organizationId: string;
    projectId: string;
  } | null;
  calibrationByDisplayId: Readonly<Record<string, Mes2aCalibrationValidity>>;
  qualificationByDisplayId: Readonly<Record<string, Mes2aQualificationStatus>>;
  openHoldDisplayIds: readonly string[];
  maintenanceDueDisplayIds: readonly string[];
  setupVerifiedDisplayIds: readonly string[];
  adapterObservations: readonly {
    id: string;
    status: Mes2aAdapterObservation['status'];
    fallbackMode: Mes2aAdapterObservation['fallbackMode'];
  }[];
  missingAdapterObservationIds: readonly string[];
};

export interface MesEquipmentStore {
  listAssets(organizationId: string, projectId: string): Promise<Mes2aAssetRoster>;

  loadAsset(organizationId: string, assetId: string): Promise<Mes2aAssetDetail | null>;

  hasEquipmentMasters(organizationId: string, projectId: string): Promise<boolean>;

  loadReadinessContext(
    organizationId: string,
    projectId: string,
    displayIds: {
      equipmentDisplayId: string;
      gunDisplayId: string | null;
      nozzleDisplayId: string | null;
      fixtureDisplayId: string;
      toolingDisplayId: string | null;
      instrumentDisplayId: string;
      methodDisplayId: string;
      evaluatedAt: string;
      adapterObservationIds?: readonly string[];
    },
  ): Promise<Mes2aReadinessContext>;

  createEquipmentAsset(
    params: MesEquipmentMutationContext & {
      projectId: string;
      assetId: string;
      configRevisionId: string;
      request: Mes2aCreateEquipmentAssetRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aEquipmentAsset | null>;

  transitionLifecycle(
    params: MesEquipmentMutationContext & {
      assetId: string;
      eventId: string;
      request: Mes2aLifecycleTransitionRequest;
    },
  ): Promise<Mes2aAssetDetail | null>;

  recordCalibration(
    params: MesEquipmentMutationContext & {
      projectId: string;
      recordId: string;
      request: Mes2aRecordCalibrationRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aCalibrationRecord | null>;

  recordMaintenance(
    params: MesEquipmentMutationContext & {
      projectId: string;
      recordId: string;
      request: Mes2aRecordMaintenanceRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aMaintenanceRecord | null>;

  recordQualification(
    params: MesEquipmentMutationContext & {
      projectId: string;
      recordId: string;
      request: Mes2aRecordQualificationRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aQualificationRecord | null>;

  openHold(
    params: MesEquipmentMutationContext & {
      projectId: string;
      holdId: string;
      request: Mes2aOpenHoldRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aQualityHold | null>;

  releaseHold(
    params: MesEquipmentMutationContext & {
      holdId: string;
      request: Mes2aReleaseHoldRequest;
    },
  ): Promise<Mes2aQualityHold | null>;

  createMethodRevision(
    params: MesEquipmentMutationContext & {
      projectId: string;
      methodId: string;
      request: Mes2aCreateMethodRevisionRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aMethodRevision | null>;

  recordSetupVerification(
    params: MesEquipmentMutationContext & {
      projectId: string;
      verificationId: string;
      request: Mes2aRecordSetupVerificationRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aSetupVerification | null>;

  recordSubstitution(
    params: MesEquipmentMutationContext & {
      projectId: string;
      dispositionId: string;
      request: Mes2aRecordSubstitutionRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aSubstitutionDisposition | null>;

  observeAdapter(
    params: MesEquipmentMutationContext & {
      projectId: string;
      observationId: string;
      request: Mes2aObserveAdapterRequest;
      adapterContractVersion: string;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aAdapterObservation | null>;

  loadAdapterObservation(
    organizationId: string,
    observationId: string,
  ): Promise<Mes2aAdapterObservation | null>;

  evaluateReadiness(
    params: MesEquipmentMutationContext & {
      projectId: string;
      readinessId: string;
      request: Mes2aEvaluateReadinessRequest;
      status: Mes2aOperationReadiness['status'];
      refusals: Mes2aOperationReadiness['refusals'];
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aOperationReadiness | null>;

  loadReadiness(
    organizationId: string,
    readinessId: string,
  ): Promise<Mes2aOperationReadiness | null>;

  seedPumpCoverMasters(
    params: MesEquipmentMutationContext & {
      projectId: string;
    },
  ): Promise<{ seeded: boolean; equipmentAssetId: string }>;
}
