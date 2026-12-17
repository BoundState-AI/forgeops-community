// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ORGANIZATION_ID } from './organization';
import { SYNTHETIC_PROJECT_ID } from './programs';
import { MES0_COMMIT_TIME, MES0_DISPLAY, MES0_PUMP_COVER_IDS } from './mes0-synthetic-profile';
import {
  MES2A_CONTRACT_VERSION,
  MES2A_SYNTHETIC_VISIBILITY,
  type Mes2aCalibrationRecord,
  type Mes2aEquipmentAsset,
  type Mes2aFixtureAsset,
  type Mes2aGunAsset,
  type Mes2aMetrologyAsset,
  type Mes2aMethodRevision,
  type Mes2aNozzleAsset,
  type Mes2aQualificationRecord,
  type Mes2aToolingAsset,
} from './mes2a-equipment';
import { SYNTHETIC_ROLE_PEOPLE } from './directory';

export const MES2A_COMMIT_TIME = MES0_COMMIT_TIME;
export const MES2A_CALIBRATION_EXPIRES = '2027-08-27T15:00:00.000Z';

export const MES2A_DISPLAY = Object.freeze({
  equipment: MES0_DISPLAY.equipment,
  gun: 'GUN-SYN-HN-01',
  nozzle: 'NOZ-SYN-HN-01',
  fixture: MES0_DISPLAY.fixture,
  tooling: 'TOOL-SYN-HN-MANDREL-CLAMP-1',
  instrument: MES0_DISPLAY.instrument,
  method: 'MTH-SYN-HN-CMM-PROFILE-R1',
  workOrder: MES0_DISPLAY.workOrder,
  run: MES0_DISPLAY.run,
});

export const MES2A_IDS = Object.freeze({
  equipment: '0190f0e5-0000-7000-a000-00000000e001',
  gun: '0190f0e5-0000-7000-a000-00000000e002',
  nozzle: '0190f0e5-0000-7000-a000-00000000e003',
  fixture: '0190f0e5-0000-7000-a000-00000000e004',
  tooling: '0190f0e5-0000-7000-a000-00000000e005',
  instrument: '0190f0e5-0000-7000-a000-00000000e006',
  method: '0190f0e5-0000-7000-a000-00000000e007',
  equipmentCalibration: '0190f0e5-0000-7000-a000-00000000e011',
  instrumentCalibration: '0190f0e5-0000-7000-a000-00000000e012',
  fixtureQualification: '0190f0e5-0000-7000-a000-00000000e013',
  toolingQualification: '0190f0e5-0000-7000-a000-00000000e014',
  evidenceCalibrationEquipment: '0190f0e5-0000-7000-a000-00000000e021',
  evidenceCalibrationInstrument: '0190f0e5-0000-7000-a000-00000000e022',
  evidenceQualificationFixture: '0190f0e5-0000-7000-a000-00000000e023',
  evidenceQualificationTooling: '0190f0e5-0000-7000-a000-00000000e024',
  setupVerification: '0190f0e5-0000-7000-a000-00000000e031',
  epicorObservation: '0190f0e5-0000-7000-a000-00000000e041',
  sprayObservation: '0190f0e5-0000-7000-a000-00000000e042',
});

const actorPersonId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;
const actorSessionId = '0190f0e5-0000-7000-a000-000000000102';

export function createMes2aPumpCoverEquipmentAsset(): Mes2aEquipmentAsset {
  return {
    kind: 'MES2A_EQUIPMENT_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.equipment,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES2A_DISPLAY.equipment,
    name: 'Synthetic industrial pump-cover cold-spray cell 1',
    location: 'SYN-CELL-BAY-01',
    ownerPersonId: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId,
    lifecycleState: 'IN_SERVICE',
    configurationRevision: 'SYN-1',
    effectiveFrom: MES2A_COMMIT_TIME,
    effectiveTo: null,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverGunAsset(): Mes2aGunAsset {
  return {
    kind: 'MES2A_GUN_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.gun,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    equipmentAssetId: MES2A_IDS.equipment,
    displayId: MES2A_DISPLAY.gun,
    name: 'Synthetic cold-spray gun 01',
    lifecycleState: 'IN_SERVICE',
    configurationRevision: 'SYN-1',
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverNozzleAsset(): Mes2aNozzleAsset {
  return {
    kind: 'MES2A_NOZZLE_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.nozzle,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    gunAssetId: MES2A_IDS.gun,
    equipmentAssetId: MES2A_IDS.equipment,
    displayId: MES2A_DISPLAY.nozzle,
    name: 'Synthetic cold-spray nozzle 01',
    lifecycleState: 'IN_SERVICE',
    configurationRevision: 'SYN-1',
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverFixtureAsset(): Mes2aFixtureAsset {
  return {
    kind: 'MES2A_FIXTURE_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.fixture,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES2A_DISPLAY.fixture,
    name: 'Synthetic pump-cover mandrel fixture',
    lifecycleState: 'IN_SERVICE',
    revision: 'SYN-1',
    setupInstructions: 'Seat mandrel on SYN datum pins; verify orientation mark A-forward.',
    applicableOperationKinds: ['WORKHOLDING', 'COLD_SPRAY', 'METROLOGY', 'INSPECTION'],
    torqueOrientationSensitive: true,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverToolingAsset(): Mes2aToolingAsset {
  return {
    kind: 'MES2A_TOOLING_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.tooling,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES2A_DISPLAY.tooling,
    name: 'Synthetic mandrel clamp tooling',
    lifecycleState: 'IN_SERVICE',
    revision: 'SYN-1',
    setupInstructions: 'Torque clamp fasteners to 12 N·m in star pattern.',
    applicableOperationKinds: ['WORKHOLDING', 'COLD_SPRAY'],
    torqueOrientationSensitive: true,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverMetrologyAsset(): Mes2aMetrologyAsset {
  return {
    kind: 'MES2A_METROLOGY_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.instrument,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES2A_DISPLAY.instrument,
    name: 'Synthetic pump-cover CMM',
    lifecycleState: 'IN_SERVICE',
    units: 'mm',
    resolution: '0.001 mm',
    uncertainty: '0.005 mm',
    currentMethodRevisionId: MES2A_IDS.method,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverMethodRevision(): Mes2aMethodRevision {
  return {
    kind: 'MES2A_METHOD_REVISION',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.method,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    metrologyAssetId: MES2A_IDS.instrument,
    displayId: MES2A_DISPLAY.method,
    methodName: 'SYNTHETIC_FIXTURE_METHOD',
    revision: 'R1',
    state: 'RELEASED',
    requiredQualifiers: ['AS_MEASURED'],
    units: 'mm',
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverEquipmentCalibration(): Mes2aCalibrationRecord {
  return {
    kind: 'MES2A_CALIBRATION_RECORD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.equipmentCalibration,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    assetKind: 'EQUIPMENT',
    assetId: MES2A_IDS.equipment,
    assetDisplayId: MES2A_DISPLAY.equipment,
    validity: 'VALID',
    calibratedAt: MES2A_COMMIT_TIME,
    expiresAt: MES2A_CALIBRATION_EXPIRES,
    evidenceRecordIds: [MES2A_IDS.evidenceCalibrationEquipment],
    actorPersonId,
    actorSessionId,
    commitTime: MES2A_COMMIT_TIME,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverInstrumentCalibration(): Mes2aCalibrationRecord {
  return {
    kind: 'MES2A_CALIBRATION_RECORD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.instrumentCalibration,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    assetKind: 'METROLOGY',
    assetId: MES2A_IDS.instrument,
    assetDisplayId: MES2A_DISPLAY.instrument,
    validity: 'VALID',
    calibratedAt: MES2A_COMMIT_TIME,
    expiresAt: MES2A_CALIBRATION_EXPIRES,
    evidenceRecordIds: [MES2A_IDS.evidenceCalibrationInstrument],
    actorPersonId,
    actorSessionId,
    commitTime: MES2A_COMMIT_TIME,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverFixtureQualification(): Mes2aQualificationRecord {
  return {
    kind: 'MES2A_QUALIFICATION_RECORD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.fixtureQualification,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    assetKind: 'FIXTURE',
    assetId: MES2A_IDS.fixture,
    assetDisplayId: MES2A_DISPLAY.fixture,
    status: 'QUALIFIED',
    qualifiedAt: MES2A_COMMIT_TIME,
    expiresAt: MES2A_CALIBRATION_EXPIRES,
    evidenceRecordIds: [MES2A_IDS.evidenceQualificationFixture],
    actorPersonId,
    actorSessionId,
    commitTime: MES2A_COMMIT_TIME,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverToolingQualification(): Mes2aQualificationRecord {
  return {
    kind: 'MES2A_QUALIFICATION_RECORD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: MES2A_IDS.toolingQualification,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    assetKind: 'TOOLING',
    assetId: MES2A_IDS.tooling,
    assetDisplayId: MES2A_DISPLAY.tooling,
    status: 'QUALIFIED',
    qualifiedAt: MES2A_COMMIT_TIME,
    expiresAt: MES2A_CALIBRATION_EXPIRES,
    evidenceRecordIds: [MES2A_IDS.evidenceQualificationTooling],
    actorPersonId,
    actorSessionId,
    commitTime: MES2A_COMMIT_TIME,
    visibility: MES2A_SYNTHETIC_VISIBILITY,
  };
}

export function createMes2aPumpCoverMasterBundle() {
  return {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
    equipment: createMes2aPumpCoverEquipmentAsset(),
    gun: createMes2aPumpCoverGunAsset(),
    nozzle: createMes2aPumpCoverNozzleAsset(),
    fixture: createMes2aPumpCoverFixtureAsset(),
    tooling: createMes2aPumpCoverToolingAsset(),
    instrument: createMes2aPumpCoverMetrologyAsset(),
    method: createMes2aPumpCoverMethodRevision(),
    calibrations: [
      createMes2aPumpCoverEquipmentCalibration(),
      createMes2aPumpCoverInstrumentCalibration(),
    ],
    qualifications: [
      createMes2aPumpCoverFixtureQualification(),
      createMes2aPumpCoverToolingQualification(),
    ],
  };
}
