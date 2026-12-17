// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  MES2A_CONTRACT_VERSION,
  MES2A_SYNTHETIC_VISIBILITY,
  Mes2aAdapterObservationSchema,
  Mes2aCalibrationRecordSchema,
  Mes2aEquipmentAssetSchema,
  Mes2aFixtureAssetSchema,
  Mes2aGunAssetSchema,
  Mes2aMaintenanceRecordSchema,
  Mes2aMethodRevisionSchema,
  Mes2aMetrologyAssetSchema,
  Mes2aNozzleAssetSchema,
  Mes2aOperationReadinessSchema,
  Mes2aQualificationRecordSchema,
  Mes2aQualityHoldSchema,
  Mes2aSetupVerificationSchema,
  Mes2aSubstitutionDispositionSchema,
  Mes2aToolingAssetSchema,
  Mes0VisibilitySchema,
  createMes2aPumpCoverMasterBundle,
  mes2aAdapterContractVersion,
  MES2A_DISPLAY,
  MES2A_IDS,
  type Mes2aAdapterObservation,
  type Mes2aAssetKind,
  type Mes2aCalibrationRecord,
  type Mes2aCalibrationValidity,
  type Mes2aCreateEquipmentAssetRequest,
  type Mes2aCreateMethodRevisionRequest,
  type Mes2aEquipmentAsset,
  type Mes2aEvaluateReadinessRequest,
  type Mes2aFixtureAsset,
  type Mes2aGunAsset,
  type Mes2aLifecycleState,
  type Mes2aLifecycleTransitionRequest,
  type Mes2aMaintenanceRecord,
  type Mes2aMethodRevision,
  type Mes2aMetrologyAsset,
  type Mes2aNozzleAsset,
  type Mes2aObserveAdapterRequest,
  type Mes2aOpenHoldRequest,
  type Mes2aOperationReadiness,
  type Mes2aQualificationRecord,
  type Mes2aQualificationStatus,
  type Mes2aQualityHold,
  type Mes2aRecordCalibrationRequest,
  type Mes2aRecordMaintenanceRequest,
  type Mes2aRecordQualificationRequest,
  type Mes2aRecordSetupVerificationRequest,
  type Mes2aRecordSubstitutionRequest,
  type Mes2aReleaseHoldRequest,
  type Mes2aSetupVerification,
  type Mes2aSubstitutionDisposition,
  type Mes2aToolingAsset,
  type Mes0Visibility,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  Mes2aAssetDetail,
  Mes2aAssetRoster,
  Mes2aReadinessContext,
  Mes2aResolvedAssetRef,
  MesEquipmentMutationContext,
  MesEquipmentStore,
} from './mes-equipment.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

type Mes2aDelegate = {
  findFirst: (args: unknown) => Promise<Record<string, unknown> | null>;
  findMany: (args: unknown) => Promise<Array<Record<string, unknown>>>;
  create: (args: unknown) => Promise<Record<string, unknown>>;
  update: (args: unknown) => Promise<Record<string, unknown>>;
  updateMany: (args: unknown) => Promise<{ count: number }>;
  count: (args: unknown) => Promise<number>;
};

type Mes2aPrismaClient = {
  mes2aEquipmentAsset: Mes2aDelegate;
  mes2aGunAsset: Mes2aDelegate;
  mes2aNozzleAsset: Mes2aDelegate;
  mes2aEquipmentConfigRevision: Mes2aDelegate;
  mes2aToolingAsset: Mes2aDelegate;
  mes2aFixtureAsset: Mes2aDelegate;
  mes2aMetrologyAsset: Mes2aDelegate;
  mes2aMethodRevision: Mes2aDelegate;
  mes2aCalibrationRecord: Mes2aDelegate;
  mes2aMaintenanceRecord: Mes2aDelegate;
  mes2aQualificationRecord: Mes2aDelegate;
  mes2aQualityHold: Mes2aDelegate;
  mes2aSetupVerification: Mes2aDelegate;
  mes2aSubstitutionDisposition: Mes2aDelegate;
  mes2aAdapterObservation: Mes2aDelegate;
  mes2aOperationReadiness: Mes2aDelegate;
  mes2aLifecycleEvent: Mes2aDelegate;
  evidenceRecord: {
    findMany: (args: unknown) => Promise<Array<{ id: string }>>;
    create: (args: unknown) => Promise<unknown>;
  };
  idempotencyRecord: PrismaService['idempotencyRecord'];
  $executeRaw: PrismaService['$executeRaw'];
};

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function asVisibility(value: unknown): Mes0Visibility {
  return Mes0VisibilitySchema.parse(value);
}

function throwRefusal(code: string, message: string): never {
  throw new ForgeOpsError('CONFLICT', message, { code });
}

function mes2aDb(client: PrismaService | TransactionClient): Mes2aPrismaClient {
  return client as unknown as Mes2aPrismaClient;
}

function iso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function requireIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function mapEquipment(row: Record<string, unknown>): Mes2aEquipmentAsset {
  return Mes2aEquipmentAssetSchema.parse({
    kind: 'MES2A_EQUIPMENT_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    name: row.name,
    location: row.location,
    ownerPersonId: row.ownerPersonId ?? null,
    lifecycleState: row.lifecycleState,
    configurationRevision: row.configurationRevision,
    effectiveFrom: requireIso(row.effectiveFrom as Date | string),
    effectiveTo: iso(row.effectiveTo as Date | string | null),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapGun(row: Record<string, unknown>): Mes2aGunAsset {
  return Mes2aGunAssetSchema.parse({
    kind: 'MES2A_GUN_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    equipmentAssetId: row.equipmentAssetId,
    displayId: row.displayId,
    name: row.name,
    lifecycleState: row.lifecycleState,
    configurationRevision: row.configurationRevision,
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapNozzle(row: Record<string, unknown>): Mes2aNozzleAsset {
  return Mes2aNozzleAssetSchema.parse({
    kind: 'MES2A_NOZZLE_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    gunAssetId: row.gunAssetId ?? null,
    equipmentAssetId: row.equipmentAssetId,
    displayId: row.displayId,
    name: row.name,
    lifecycleState: row.lifecycleState,
    configurationRevision: row.configurationRevision,
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapTooling(row: Record<string, unknown>): Mes2aToolingAsset {
  return Mes2aToolingAssetSchema.parse({
    kind: 'MES2A_TOOLING_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    name: row.name,
    lifecycleState: row.lifecycleState,
    revision: row.revision,
    setupInstructions: row.setupInstructions,
    applicableOperationKinds: stringArray(row.applicableOperationKinds),
    torqueOrientationSensitive: Boolean(row.torqueOrientationSensitive),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapFixture(row: Record<string, unknown>): Mes2aFixtureAsset {
  return Mes2aFixtureAssetSchema.parse({
    kind: 'MES2A_FIXTURE_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    name: row.name,
    lifecycleState: row.lifecycleState,
    revision: row.revision,
    setupInstructions: row.setupInstructions,
    applicableOperationKinds: stringArray(row.applicableOperationKinds),
    torqueOrientationSensitive: Boolean(row.torqueOrientationSensitive),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapMetrology(row: Record<string, unknown>): Mes2aMetrologyAsset {
  return Mes2aMetrologyAssetSchema.parse({
    kind: 'MES2A_METROLOGY_ASSET',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    name: row.name,
    lifecycleState: row.lifecycleState,
    units: row.units,
    resolution: row.resolution ?? null,
    uncertainty: row.uncertainty ?? null,
    currentMethodRevisionId: row.currentMethodRevisionId ?? null,
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapMethod(row: Record<string, unknown>): Mes2aMethodRevision {
  return Mes2aMethodRevisionSchema.parse({
    kind: 'MES2A_METHOD_REVISION',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    metrologyAssetId: row.metrologyAssetId,
    displayId: row.displayId,
    methodName: row.methodName,
    revision: row.revision,
    state: row.state,
    requiredQualifiers: stringArray(row.requiredQualifiers),
    units: row.units,
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapCalibration(row: Record<string, unknown>): Mes2aCalibrationRecord {
  return Mes2aCalibrationRecordSchema.parse({
    kind: 'MES2A_CALIBRATION_RECORD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    assetKind: row.assetKind,
    assetId: row.assetId,
    assetDisplayId: row.assetDisplayId,
    validity: row.validity,
    calibratedAt: requireIso(row.calibratedAt as Date | string),
    expiresAt: requireIso(row.expiresAt as Date | string),
    evidenceRecordIds: stringArray(row.evidenceRecordIds),
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    commitTime: requireIso(row.commitTime as Date | string),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapMaintenance(row: Record<string, unknown>): Mes2aMaintenanceRecord {
  return Mes2aMaintenanceRecordSchema.parse({
    kind: 'MES2A_MAINTENANCE_RECORD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    assetKind: row.assetKind,
    assetId: row.assetId,
    assetDisplayId: row.assetDisplayId,
    maintenanceKind: row.maintenanceKind,
    dueAt: iso(row.dueAt as Date | string | null),
    performedAt: iso(row.performedAt as Date | string | null),
    evidenceRecordIds: stringArray(row.evidenceRecordIds),
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    commitTime: requireIso(row.commitTime as Date | string),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapQualification(row: Record<string, unknown>): Mes2aQualificationRecord {
  return Mes2aQualificationRecordSchema.parse({
    kind: 'MES2A_QUALIFICATION_RECORD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    assetKind: row.assetKind,
    assetId: row.assetId,
    assetDisplayId: row.assetDisplayId,
    status: row.status,
    qualifiedAt: requireIso(row.qualifiedAt as Date | string),
    expiresAt: iso(row.expiresAt as Date | string | null),
    evidenceRecordIds: stringArray(row.evidenceRecordIds),
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    commitTime: requireIso(row.commitTime as Date | string),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapHold(row: Record<string, unknown>): Mes2aQualityHold {
  return Mes2aQualityHoldSchema.parse({
    kind: 'MES2A_QUALITY_HOLD',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    assetKind: row.assetKind,
    assetId: row.assetId,
    assetDisplayId: row.assetDisplayId,
    state: row.state,
    reason: row.reason,
    openedAt: requireIso(row.openedAt as Date | string),
    releasedAt: iso(row.releasedAt as Date | string | null),
    openedByPersonId: row.openedByPersonId,
    releasedByPersonId: row.releasedByPersonId ?? null,
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapSetup(row: Record<string, unknown>): Mes2aSetupVerification {
  return Mes2aSetupVerificationSchema.parse({
    kind: 'MES2A_SETUP_VERIFICATION',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    fixtureOrToolingAssetId: row.fixtureOrToolingAssetId,
    assetKind: row.assetKind,
    assetDisplayId: row.assetDisplayId,
    operationInstanceId: row.operationInstanceId ?? null,
    torqueValue: row.torqueValue ?? null,
    orientationValue: row.orientationValue ?? null,
    measuredAt: requireIso(row.measuredAt as Date | string),
    evidenceRecordIds: stringArray(row.evidenceRecordIds),
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    commitTime: requireIso(row.commitTime as Date | string),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapSubstitution(row: Record<string, unknown>): Mes2aSubstitutionDisposition {
  return Mes2aSubstitutionDispositionSchema.parse({
    kind: 'MES2A_SUBSTITUTION_DISPOSITION',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    original: {
      assetKind: row.originalAssetKind,
      assetId: row.originalAssetId,
      displayId: row.originalDisplayId,
    },
    replacement: {
      assetKind: row.replacementAssetKind,
      assetId: row.replacementAssetId,
      displayId: row.replacementDisplayId,
    },
    reason: row.reason,
    baselineImpactRef: row.baselineImpactRef,
    effectiveTime: requireIso(row.effectiveTime as Date | string),
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    commitTime: requireIso(row.commitTime as Date | string),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapObservation(row: Record<string, unknown>): Mes2aAdapterObservation {
  return Mes2aAdapterObservationSchema.parse({
    kind: 'MES2A_ADAPTER_OBSERVATION',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    adapterKind: row.adapterKind,
    sourceShape: row.sourceShape,
    adapterContractVersion: row.adapterContractVersion,
    status: row.status,
    fallbackMode: row.fallbackMode,
    externalId: row.externalId,
    externalSessionId: row.externalSessionId ?? null,
    equipmentDisplayId: row.equipmentDisplayId ?? null,
    travelerInstanceId: row.travelerInstanceId ?? null,
    operationInstanceId: row.operationInstanceId ?? null,
    observedAt: requireIso(row.observedAt as Date | string),
    snapshotDigestSha256: row.snapshotDigestSha256,
    erpInventoryMutated: false,
    controllerCommandIssued: false,
    provenanceJson: row.provenanceJson ?? {},
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    commitTime: requireIso(row.commitTime as Date | string),
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapReadiness(row: Record<string, unknown>): Mes2aOperationReadiness {
  return Mes2aOperationReadinessSchema.parse({
    kind: 'MES2A_OPERATION_READINESS',
    contractVersion: MES2A_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    travelerInstanceId: row.travelerInstanceId ?? null,
    operationKind: row.operationKind,
    equipmentDisplayId: row.equipmentDisplayId,
    gunDisplayId: row.gunDisplayId ?? null,
    nozzleDisplayId: row.nozzleDisplayId ?? null,
    fixtureDisplayId: row.fixtureDisplayId,
    toolingDisplayId: row.toolingDisplayId ?? null,
    instrumentDisplayId: row.instrumentDisplayId,
    methodDisplayId: row.methodDisplayId,
    status: row.status,
    refusals: row.refusalsJson ?? [],
    adapterObservationIds: stringArray(row.adapterObservationIds),
    evaluatedAt: requireIso(row.evaluatedAt as Date | string),
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    visibility: asVisibility(row.visibilityJson),
  });
}

function toResolved(
  kind: Mes2aAssetKind,
  row: Record<string, unknown> | null,
): Mes2aResolvedAssetRef | null {
  if (!row) return null;
  return {
    assetKind: kind,
    assetId: String(row.id),
    displayId: String(row.displayId),
    lifecycleState: row.lifecycleState as Mes2aLifecycleState,
    organizationId: String(row.organizationId),
    projectId: String(row.projectId),
    ...(typeof row.torqueOrientationSensitive === 'boolean'
      ? { torqueOrientationSensitive: row.torqueOrientationSensitive }
      : {}),
  };
}

function latestByDisplayId<T extends { assetDisplayId: string; commitTime: Date | string }>(
  rows: T[],
): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    const existing = map.get(row.assetDisplayId);
    if (!existing) {
      map.set(row.assetDisplayId, row);
      continue;
    }
    const existingTime = new Date(existing.commitTime).getTime();
    const candidateTime = new Date(row.commitTime).getTime();
    if (candidateTime >= existingTime) map.set(row.assetDisplayId, row);
  }
  return map;
}

@Injectable()
export class PrismaMesEquipmentStore implements MesEquipmentStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listAssets(organizationId: string, projectId: string): Promise<Mes2aAssetRoster> {
    const db = mes2aDb(this.prisma);
    const [
      equipment,
      guns,
      nozzles,
      tooling,
      fixtures,
      metrology,
      methods,
      openHolds,
      adapterObservations,
    ] = await Promise.all([
      db.mes2aEquipmentAsset.findMany({
        where: { organizationId, projectId },
        orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aGunAsset.findMany({
        where: { organizationId, projectId },
        orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aNozzleAsset.findMany({
        where: { organizationId, projectId },
        orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aToolingAsset.findMany({
        where: { organizationId, projectId },
        orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aFixtureAsset.findMany({
        where: { organizationId, projectId },
        orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aMetrologyAsset.findMany({
        where: { organizationId, projectId },
        orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aMethodRevision.findMany({
        where: { organizationId, projectId },
        orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aQualityHold.findMany({
        where: { organizationId, projectId, state: 'OPEN' },
        orderBy: [{ openedAt: 'desc' }, { id: 'asc' }],
      }),
      db.mes2aAdapterObservation.findMany({
        where: { organizationId, projectId },
        orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
    ]);
    return {
      equipment: equipment.map(mapEquipment),
      guns: guns.map(mapGun),
      nozzles: nozzles.map(mapNozzle),
      tooling: tooling.map(mapTooling),
      fixtures: fixtures.map(mapFixture),
      metrology: metrology.map(mapMetrology),
      methods: methods.map(mapMethod),
      openHolds: openHolds.map(mapHold),
      adapterObservations: adapterObservations.map(mapObservation),
    };
  }

  async loadAsset(organizationId: string, assetId: string): Promise<Mes2aAssetDetail | null> {
    const db = mes2aDb(this.prisma);
    const equipment = await db.mes2aEquipmentAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (equipment) return { kind: 'EQUIPMENT', asset: mapEquipment(equipment) };
    const gun = await db.mes2aGunAsset.findFirst({ where: { organizationId, id: assetId } });
    if (gun) return { kind: 'GUN', asset: mapGun(gun) };
    const nozzle = await db.mes2aNozzleAsset.findFirst({ where: { organizationId, id: assetId } });
    if (nozzle) return { kind: 'NOZZLE', asset: mapNozzle(nozzle) };
    const tooling = await db.mes2aToolingAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (tooling) return { kind: 'TOOLING', asset: mapTooling(tooling) };
    const fixture = await db.mes2aFixtureAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (fixture) return { kind: 'FIXTURE', asset: mapFixture(fixture) };
    const metrology = await db.mes2aMetrologyAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (metrology) return { kind: 'METROLOGY', asset: mapMetrology(metrology) };
    return null;
  }

  async hasEquipmentMasters(organizationId: string, projectId: string): Promise<boolean> {
    const count = await mes2aDb(this.prisma).mes2aEquipmentAsset.count({
      where: { organizationId, projectId },
    });
    return count > 0;
  }

  async loadReadinessContext(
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
  ): Promise<Mes2aReadinessContext> {
    const db = mes2aDb(this.prisma);
    const hasMasters = await this.hasEquipmentMasters(organizationId, projectId);
    if (!hasMasters) {
      return {
        hasMasters: false,
        equipment: null,
        gun: null,
        nozzle: null,
        fixture: null,
        tooling: null,
        instrument: null,
        method: null,
        calibrationByDisplayId: {},
        qualificationByDisplayId: {},
        openHoldDisplayIds: [],
        maintenanceDueDisplayIds: [],
        setupVerifiedDisplayIds: [],
        adapterObservations: [],
        missingAdapterObservationIds: displayIds.adapterObservationIds ?? [],
      };
    }

    const [equipment, gun, nozzle, fixture, tooling, instrument, method] = await Promise.all([
      db.mes2aEquipmentAsset.findFirst({
        where: { organizationId, projectId, displayId: displayIds.equipmentDisplayId },
      }),
      displayIds.gunDisplayId
        ? db.mes2aGunAsset.findFirst({
            where: { organizationId, projectId, displayId: displayIds.gunDisplayId },
          })
        : Promise.resolve(null),
      displayIds.nozzleDisplayId
        ? db.mes2aNozzleAsset.findFirst({
            where: { organizationId, projectId, displayId: displayIds.nozzleDisplayId },
          })
        : Promise.resolve(null),
      db.mes2aFixtureAsset.findFirst({
        where: { organizationId, projectId, displayId: displayIds.fixtureDisplayId },
      }),
      displayIds.toolingDisplayId
        ? db.mes2aToolingAsset.findFirst({
            where: { organizationId, projectId, displayId: displayIds.toolingDisplayId },
          })
        : Promise.resolve(null),
      db.mes2aMetrologyAsset.findFirst({
        where: { organizationId, projectId, displayId: displayIds.instrumentDisplayId },
      }),
      db.mes2aMethodRevision.findFirst({
        where: { organizationId, projectId, displayId: displayIds.methodDisplayId },
      }),
    ]);

    const displayIdList = [
      displayIds.equipmentDisplayId,
      displayIds.fixtureDisplayId,
      displayIds.instrumentDisplayId,
      displayIds.gunDisplayId,
      displayIds.nozzleDisplayId,
      displayIds.toolingDisplayId,
    ].filter((id): id is string => Boolean(id));

    const [calibrations, qualifications, holds, maintenance, setups, adapters] = await Promise.all([
      db.mes2aCalibrationRecord.findMany({
        where: { organizationId, projectId, assetDisplayId: { in: displayIdList } },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aQualificationRecord.findMany({
        where: { organizationId, projectId, assetDisplayId: { in: displayIdList } },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aQualityHold.findMany({
        where: {
          organizationId,
          projectId,
          state: 'OPEN',
          assetDisplayId: { in: displayIdList },
        },
      }),
      db.mes2aMaintenanceRecord.findMany({
        where: { organizationId, projectId, assetDisplayId: { in: displayIdList } },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      }),
      db.mes2aSetupVerification.findMany({
        where: { organizationId, projectId, assetDisplayId: { in: displayIdList } },
      }),
      displayIds.adapterObservationIds && displayIds.adapterObservationIds.length > 0
        ? db.mes2aAdapterObservation.findMany({
            where: {
              organizationId,
              projectId,
              id: { in: [...displayIds.adapterObservationIds] },
            },
          })
        : Promise.resolve([]),
    ]);

    const latestCalibration = latestByDisplayId(
      calibrations.map((row) => ({
        assetDisplayId: String(row.assetDisplayId),
        commitTime: row.commitTime as Date | string,
        validity: row.validity as Mes2aCalibrationValidity,
        expiresAt: row.expiresAt as Date | string,
      })),
    );
    const latestQualification = latestByDisplayId(
      qualifications.map((row) => ({
        assetDisplayId: String(row.assetDisplayId),
        commitTime: row.commitTime as Date | string,
        status: row.status as Mes2aQualificationStatus,
        expiresAt: row.expiresAt as Date | string | null,
      })),
    );
    const latestMaintenance = latestByDisplayId(
      maintenance.map((row) => ({
        assetDisplayId: String(row.assetDisplayId),
        commitTime: row.commitTime as Date | string,
        maintenanceKind: row.maintenanceKind as 'PERFORMED' | 'DUE' | 'OVERDUE',
        dueAt: row.dueAt as Date | string | null,
      })),
    );
    const evaluatedAt = new Date(displayIds.evaluatedAt).getTime();

    const calibrationByDisplayId: Record<string, Mes2aCalibrationValidity> = {};
    for (const [displayId, row] of latestCalibration) {
      calibrationByDisplayId[displayId] =
        row.validity === 'VALID' && new Date(row.expiresAt).getTime() <= evaluatedAt
          ? 'EXPIRED'
          : row.validity;
    }
    const qualificationByDisplayId: Record<string, Mes2aQualificationStatus> = {};
    for (const [displayId, row] of latestQualification) {
      qualificationByDisplayId[displayId] =
        row.status === 'QUALIFIED' &&
        row.expiresAt !== null &&
        new Date(row.expiresAt).getTime() <= evaluatedAt
          ? 'EXPIRED'
          : row.status;
    }
    const maintenanceDueDisplayIds = [...latestMaintenance.values()]
      .filter(
        (row) =>
          row.maintenanceKind === 'OVERDUE' ||
          (row.maintenanceKind === 'DUE' &&
            (row.dueAt === null || new Date(row.dueAt).getTime() <= evaluatedAt)),
      )
      .map((row) => row.assetDisplayId);

    let methodPayload: Mes2aReadinessContext['method'] = null;
    if (method) {
      const mapped = mapMethod(method);
      let boundInstrumentDisplayId = displayIds.instrumentDisplayId;
      if (instrument && String(method.metrologyAssetId) === String(instrument.id)) {
        boundInstrumentDisplayId = String(instrument.displayId);
      } else {
        const boundInstrument = await db.mes2aMetrologyAsset.findFirst({
          where: {
            organizationId,
            projectId,
            id: String(method.metrologyAssetId),
          },
        });
        boundInstrumentDisplayId = boundInstrument
          ? String(boundInstrument.displayId)
          : '__unbound__';
      }
      methodPayload = {
        displayId: mapped.displayId,
        state: mapped.state,
        metrologyAssetDisplayId: boundInstrumentDisplayId,
        organizationId: mapped.organizationId,
        projectId: mapped.projectId,
      };
    }

    return {
      hasMasters: true,
      equipment: toResolved('EQUIPMENT', equipment),
      gun: toResolved('GUN', gun),
      nozzle: toResolved('NOZZLE', nozzle),
      fixture: toResolved('FIXTURE', fixture),
      tooling: toResolved('TOOLING', tooling),
      instrument: toResolved('METROLOGY', instrument),
      method: methodPayload,
      calibrationByDisplayId,
      qualificationByDisplayId,
      openHoldDisplayIds: holds.map((row) => String(row.assetDisplayId)),
      maintenanceDueDisplayIds,
      setupVerifiedDisplayIds: [...new Set(setups.map((row) => String(row.assetDisplayId)))],
      adapterObservations: adapters.map((row) => ({
        id: String(row.id),
        status: row.status as Mes2aAdapterObservation['status'],
        fallbackMode: row.fallbackMode as Mes2aAdapterObservation['fallbackMode'],
      })),
      missingAdapterObservationIds: (displayIds.adapterObservationIds ?? []).filter(
        (id) => !adapters.some((row) => String(row.id) === id),
      ),
    };
  }

  async createEquipmentAsset(
    params: MesEquipmentMutationContext & {
      projectId: string;
      assetId: string;
      configRevisionId: string;
      request: Mes2aCreateEquipmentAssetRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aEquipmentAsset | null> {
    const assetId = await this.withIdempotency(params, 'mes.equipment.asset.create', async (tx) => {
      const db = mes2aDb(tx);
      const project = await tx.project.findFirst({
        where: { organizationId: params.organizationId, id: params.projectId },
      });
      if (!project) return null;
      const conflict = await db.mes2aEquipmentAsset.findFirst({
        where: {
          organizationId: params.organizationId,
          projectId: params.projectId,
          displayId: params.request.displayId,
        },
      });
      if (conflict) {
        throwRefusal(
          'ASSET_DISPLAY_ID_CONFLICT',
          `Equipment display id ${params.request.displayId} already exists.`,
        );
      }
      const now = new Date();
      await db.mes2aEquipmentAsset.create({
        data: {
          id: params.assetId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          displayId: params.request.displayId,
          name: params.request.name,
          location: params.request.location,
          ownerPersonId: params.request.ownerPersonId ?? null,
          lifecycleState: params.request.lifecycleState,
          configurationRevision: params.request.configurationRevision,
          effectiveFrom: new Date(params.request.effectiveFrom),
          effectiveTo: params.request.effectiveTo ? new Date(params.request.effectiveTo) : null,
          visibilityJson: asJson(params.visibility),
          idempotencyKey: params.idempotencyKey,
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
          createdAt: now,
          updatedAt: now,
        },
      });
      await db.mes2aEquipmentConfigRevision.create({
        data: {
          id: params.configRevisionId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          equipmentAssetId: params.assetId,
          revision: params.request.configurationRevision,
          configurationJson: asJson({
            configurationRevision: params.request.configurationRevision,
            name: params.request.name,
            location: params.request.location,
          }),
          effectiveFrom: new Date(params.request.effectiveFrom),
          effectiveTo: params.request.effectiveTo ? new Date(params.request.effectiveTo) : null,
          visibilityJson: asJson(params.visibility),
          idempotencyKey: `${params.idempotencyKey}:config`,
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.equipment.manage',
        objectType: 'Mes2aEquipmentAsset',
        objectId: params.assetId,
        summary: `Created MES2A equipment asset ${params.request.displayId}.`,
        details: { displayId: params.request.displayId, projectId: params.projectId },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.equipment.manage',
        objectType: 'Mes2aEquipmentConfigRevision',
        objectId: params.configRevisionId,
        summary: `Created MES2A equipment configuration revision ${params.request.configurationRevision}.`,
        details: { equipmentAssetId: params.assetId, displayId: params.request.displayId },
      });
      return params.assetId;
    });
    const detail = await this.loadAsset(params.organizationId, assetId);
    return detail?.kind === 'EQUIPMENT' ? detail.asset : null;
  }

  async transitionLifecycle(
    params: MesEquipmentMutationContext & {
      assetId: string;
      eventId: string;
      request: Mes2aLifecycleTransitionRequest;
    },
  ): Promise<Mes2aAssetDetail | null> {
    const assetId = await this.withIdempotency(
      params,
      'mes.equipment.lifecycle.transition',
      async (tx) => {
        const current = await this.loadAssetInTx(tx, params.organizationId, params.assetId);
        if (!current) return null;
        const fromState = current.asset.lifecycleState;
        if (fromState === params.request.toState) {
          throwRefusal('LIFECYCLE_NOOP', 'Lifecycle transition must change state.');
        }
        if (fromState === 'RETIRED') {
          throwRefusal('LIFECYCLE_RETIRED', 'Retired assets cannot transition.');
        }
        const db = mes2aDb(tx);
        const now = new Date(params.request.effectiveTime);
        await tx.$executeRaw(
          Prisma.sql`SELECT set_config('forgeops.mes2a_projection', 'on', true)`,
        );
        const transitioned = await this.updateLifecycle(db, current, params.request.toState, now);
        if (!transitioned) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The MES2A asset lifecycle changed before this transition could commit.',
          );
        }
        await db.mes2aLifecycleEvent.create({
          data: {
            id: params.eventId,
            organizationId: params.organizationId,
            projectId: current.asset.projectId,
            assetKind: current.kind,
            assetId: params.assetId,
            assetDisplayId: current.asset.displayId,
            fromState,
            toState: params.request.toState,
            reason: params.request.reason,
            effectiveTime: now,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: now,
            visibilityJson: asJson(current.asset.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.manage',
          objectType: `Mes2a${current.kind === 'METROLOGY' ? 'Metrology' : current.kind.charAt(0) + current.kind.slice(1).toLowerCase()}Asset`,
          objectId: params.assetId,
          summary: `Transitioned MES2A ${current.kind.toLowerCase()} ${current.asset.displayId} to ${params.request.toState}.`,
          details: {
            fromState,
            toState: params.request.toState,
            reason: params.request.reason,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.manage',
          objectType: 'Mes2aLifecycleEvent',
          objectId: params.eventId,
          summary: `Recorded MES2A lifecycle event for ${current.asset.displayId}.`,
          details: { assetId: params.assetId, fromState, toState: params.request.toState },
        });
        return params.assetId;
      },
    );
    return this.loadAsset(params.organizationId, assetId);
  }

  async recordCalibration(
    params: MesEquipmentMutationContext & {
      projectId: string;
      recordId: string;
      request: Mes2aRecordCalibrationRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aCalibrationRecord | null> {
    const recordId = await this.withIdempotency(
      params,
      'mes.equipment.calibration.record',
      async (tx) => {
        const asset = await this.resolveAssetByDisplay(
          tx,
          params.organizationId,
          params.projectId,
          params.request.assetKind,
          params.request.assetDisplayId,
        );
        if (!asset) return null;
        await this.assertEvidenceExists(
          tx,
          params.organizationId,
          params.request.evidenceRecordIds,
        );
        const now = new Date();
        await mes2aDb(tx).mes2aCalibrationRecord.create({
          data: {
            id: params.recordId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            assetKind: params.request.assetKind,
            assetId: asset.assetId,
            assetDisplayId: asset.displayId,
            validity: params.request.validity,
            calibratedAt: new Date(params.request.calibratedAt),
            expiresAt: new Date(params.request.expiresAt),
            evidenceRecordIds: asJson(params.request.evidenceRecordIds),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: now,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.calibrate',
          objectType: 'Mes2aCalibrationRecord',
          objectId: params.recordId,
          summary: `Recorded MES2A calibration for ${asset.displayId}.`,
          details: { validity: params.request.validity, assetKind: params.request.assetKind },
        });
        return params.recordId;
      },
    );
    const row = await mes2aDb(this.prisma).mes2aCalibrationRecord.findFirst({
      where: { organizationId: params.organizationId, id: recordId },
    });
    return row ? mapCalibration(row) : null;
  }

  async recordMaintenance(
    params: MesEquipmentMutationContext & {
      projectId: string;
      recordId: string;
      request: Mes2aRecordMaintenanceRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aMaintenanceRecord | null> {
    const recordId = await this.withIdempotency(
      params,
      'mes.equipment.maintenance.record',
      async (tx) => {
        const asset = await this.resolveAssetByDisplay(
          tx,
          params.organizationId,
          params.projectId,
          params.request.assetKind,
          params.request.assetDisplayId,
        );
        if (!asset) return null;
        if (params.request.evidenceRecordIds.length > 0) {
          await this.assertEvidenceExists(
            tx,
            params.organizationId,
            params.request.evidenceRecordIds,
          );
        }
        const now = new Date();
        await mes2aDb(tx).mes2aMaintenanceRecord.create({
          data: {
            id: params.recordId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            assetKind: params.request.assetKind,
            assetId: asset.assetId,
            assetDisplayId: asset.displayId,
            maintenanceKind: params.request.maintenanceKind,
            dueAt: params.request.dueAt ? new Date(params.request.dueAt) : null,
            performedAt: params.request.performedAt ? new Date(params.request.performedAt) : null,
            evidenceRecordIds: asJson(params.request.evidenceRecordIds),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: now,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.maintain',
          objectType: 'Mes2aMaintenanceRecord',
          objectId: params.recordId,
          summary: `Recorded MES2A maintenance for ${asset.displayId}.`,
          details: { maintenanceKind: params.request.maintenanceKind },
        });
        return params.recordId;
      },
    );
    const row = await mes2aDb(this.prisma).mes2aMaintenanceRecord.findFirst({
      where: { organizationId: params.organizationId, id: recordId },
    });
    return row ? mapMaintenance(row) : null;
  }

  async recordQualification(
    params: MesEquipmentMutationContext & {
      projectId: string;
      recordId: string;
      request: Mes2aRecordQualificationRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aQualificationRecord | null> {
    const recordId = await this.withIdempotency(
      params,
      'mes.equipment.qualification.record',
      async (tx) => {
        const asset = await this.resolveAssetByDisplay(
          tx,
          params.organizationId,
          params.projectId,
          params.request.assetKind,
          params.request.assetDisplayId,
        );
        if (!asset) return null;
        await this.assertEvidenceExists(
          tx,
          params.organizationId,
          params.request.evidenceRecordIds,
        );
        const now = new Date();
        await mes2aDb(tx).mes2aQualificationRecord.create({
          data: {
            id: params.recordId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            assetKind: params.request.assetKind,
            assetId: asset.assetId,
            assetDisplayId: asset.displayId,
            status: params.request.status,
            qualifiedAt: new Date(params.request.qualifiedAt),
            expiresAt: params.request.expiresAt ? new Date(params.request.expiresAt) : null,
            evidenceRecordIds: asJson(params.request.evidenceRecordIds),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: now,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.qualify',
          objectType: 'Mes2aQualificationRecord',
          objectId: params.recordId,
          summary: `Recorded MES2A qualification for ${asset.displayId}.`,
          details: { status: params.request.status },
        });
        return params.recordId;
      },
    );
    const row = await mes2aDb(this.prisma).mes2aQualificationRecord.findFirst({
      where: { organizationId: params.organizationId, id: recordId },
    });
    return row ? mapQualification(row) : null;
  }

  async openHold(
    params: MesEquipmentMutationContext & {
      projectId: string;
      holdId: string;
      request: Mes2aOpenHoldRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aQualityHold | null> {
    const holdId = await this.withIdempotency(params, 'mes.equipment.hold.open', async (tx) => {
      const asset = await this.resolveAssetByDisplay(
        tx,
        params.organizationId,
        params.projectId,
        params.request.assetKind,
        params.request.assetDisplayId,
      );
      if (!asset) return null;
      const now = new Date();
      await mes2aDb(tx).mes2aQualityHold.create({
        data: {
          id: params.holdId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          assetKind: params.request.assetKind,
          assetId: asset.assetId,
          assetDisplayId: asset.displayId,
          state: 'OPEN',
          reason: params.request.reason,
          openedAt: now,
          releasedAt: null,
          openedByPersonId: params.actorPersonId,
          openedBySessionId: params.actorSessionId,
          releasedByPersonId: null,
          visibilityJson: asJson(params.visibility),
          idempotencyKey: params.idempotencyKey,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.equipment.hold',
        objectType: 'Mes2aQualityHold',
        objectId: params.holdId,
        summary: `Opened MES2A quality hold on ${asset.displayId}.`,
        details: { reason: params.request.reason },
      });
      return params.holdId;
    });
    const row = await mes2aDb(this.prisma).mes2aQualityHold.findFirst({
      where: { organizationId: params.organizationId, id: holdId },
    });
    return row ? mapHold(row) : null;
  }

  async releaseHold(
    params: MesEquipmentMutationContext & {
      holdId: string;
      request: Mes2aReleaseHoldRequest;
    },
  ): Promise<Mes2aQualityHold | null> {
    const holdId = await this.withIdempotency(params, 'mes.equipment.hold.release', async (tx) => {
      const db = mes2aDb(tx);
      const hold = await db.mes2aQualityHold.findFirst({
        where: { organizationId: params.organizationId, id: params.holdId },
      });
      if (!hold) return null;
      if (hold.state !== 'OPEN') {
        throwRefusal('HOLD_NOT_OPEN', 'Only an open quality hold can be released.');
      }
      const now = new Date();
      await tx.$executeRaw(Prisma.sql`SELECT set_config('forgeops.mes2a_projection', 'on', true)`);
      await db.mes2aQualityHold.update({
        where: { id: params.holdId },
        data: {
          state: 'RELEASED',
          releasedAt: now,
          releasedByPersonId: params.actorPersonId,
          updatedAt: now,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.equipment.hold',
        objectType: 'Mes2aQualityHold',
        objectId: params.holdId,
        summary: `Released MES2A quality hold on ${String(hold.assetDisplayId)}.`,
        details: { rationale: params.request.rationale },
      });
      return params.holdId;
    });
    const row = await mes2aDb(this.prisma).mes2aQualityHold.findFirst({
      where: { organizationId: params.organizationId, id: holdId },
    });
    return row ? mapHold(row) : null;
  }

  async createMethodRevision(
    params: MesEquipmentMutationContext & {
      projectId: string;
      methodId: string;
      request: Mes2aCreateMethodRevisionRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aMethodRevision | null> {
    const methodId = await this.withIdempotency(
      params,
      'mes.equipment.method.create',
      async (tx) => {
        const db = mes2aDb(tx);
        const instrument = await db.mes2aMetrologyAsset.findFirst({
          where: {
            organizationId: params.organizationId,
            projectId: params.projectId,
            displayId: params.request.metrologyDisplayId,
          },
        });
        if (!instrument) return null;
        const conflict = await db.mes2aMethodRevision.findFirst({
          where: {
            organizationId: params.organizationId,
            projectId: params.projectId,
            displayId: params.request.displayId,
          },
        });
        if (conflict) {
          throwRefusal(
            'METHOD_DISPLAY_ID_CONFLICT',
            `Method display id ${params.request.displayId} already exists.`,
          );
        }
        await db.mes2aMethodRevision.create({
          data: {
            id: params.methodId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            metrologyAssetId: instrument.id,
            displayId: params.request.displayId,
            methodName: params.request.methodName,
            revision: params.request.revision,
            state: params.request.state,
            requiredQualifiers: [...params.request.requiredQualifiers],
            units: params.request.units,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        if (params.request.state === 'RELEASED') {
          await tx.$executeRaw(
            Prisma.sql`SELECT set_config('forgeops.mes2a_projection', 'on', true)`,
          );
          await db.mes2aMetrologyAsset.update({
            where: { id: String(instrument.id) },
            data: { currentMethodRevisionId: params.methodId },
          });
        }
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.manage',
          objectType: 'Mes2aMethodRevision',
          objectId: params.methodId,
          summary: `Created MES2A method revision ${params.request.displayId}.`,
          details: { metrologyDisplayId: params.request.metrologyDisplayId },
        });
        if (params.request.state === 'RELEASED') {
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'mes.equipment.manage',
            objectType: 'Mes2aMetrologyAsset',
            objectId: String(instrument.id),
            summary: `Bound released method ${params.request.displayId} to ${params.request.metrologyDisplayId}.`,
            details: { methodRevisionId: params.methodId },
          });
        }
        return params.methodId;
      },
    );
    const row = await mes2aDb(this.prisma).mes2aMethodRevision.findFirst({
      where: { organizationId: params.organizationId, id: methodId },
    });
    return row ? mapMethod(row) : null;
  }

  async recordSetupVerification(
    params: MesEquipmentMutationContext & {
      projectId: string;
      verificationId: string;
      request: Mes2aRecordSetupVerificationRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aSetupVerification | null> {
    const verificationId = await this.withIdempotency(
      params,
      'mes.equipment.setup.record',
      async (tx) => {
        const asset = await this.resolveAssetByDisplay(
          tx,
          params.organizationId,
          params.projectId,
          params.request.assetKind,
          params.request.assetDisplayId,
        );
        if (!asset) return null;
        if (params.request.evidenceRecordIds.length > 0) {
          await this.assertEvidenceExists(
            tx,
            params.organizationId,
            params.request.evidenceRecordIds,
          );
        }
        const now = new Date();
        await mes2aDb(tx).mes2aSetupVerification.create({
          data: {
            id: params.verificationId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            fixtureOrToolingAssetId: asset.assetId,
            assetKind: params.request.assetKind,
            assetDisplayId: asset.displayId,
            operationInstanceId: params.request.operationInstanceId ?? null,
            torqueValue: params.request.torqueValue ?? null,
            orientationValue: params.request.orientationValue ?? null,
            measuredAt: new Date(params.request.measuredAt),
            evidenceRecordIds: asJson(params.request.evidenceRecordIds),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: now,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.readiness',
          objectType: 'Mes2aSetupVerification',
          objectId: params.verificationId,
          summary: `Recorded MES2A setup verification for ${asset.displayId}.`,
          details: { assetKind: params.request.assetKind },
        });
        return params.verificationId;
      },
    );
    const row = await mes2aDb(this.prisma).mes2aSetupVerification.findFirst({
      where: { organizationId: params.organizationId, id: verificationId },
    });
    return row ? mapSetup(row) : null;
  }

  async recordSubstitution(
    params: MesEquipmentMutationContext & {
      projectId: string;
      dispositionId: string;
      request: Mes2aRecordSubstitutionRequest;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aSubstitutionDisposition | null> {
    const dispositionId = await this.withIdempotency(
      params,
      'mes.equipment.substitution.record',
      async (tx) => {
        const original = await this.resolveAssetByDisplay(
          tx,
          params.organizationId,
          params.projectId,
          params.request.original.assetKind,
          params.request.original.displayId,
        );
        const replacement = await this.resolveAssetByDisplay(
          tx,
          params.organizationId,
          params.projectId,
          params.request.replacement.assetKind,
          params.request.replacement.displayId,
        );
        if (!original || !replacement) return null;
        if (
          original.assetId !== params.request.original.assetId ||
          replacement.assetId !== params.request.replacement.assetId
        ) {
          throwRefusal(
            'SUBSTITUTION_IDENTITY_MISMATCH',
            'Substitution asset ids must match resolved display identities.',
          );
        }
        if (
          original.assetKind !== replacement.assetKind ||
          original.assetId === replacement.assetId
        ) {
          throwRefusal(
            'SUBSTITUTION_IDENTITY_MISMATCH',
            'Substitution requires distinct original and replacement assets of the same kind.',
          );
        }
        if (!params.request.baselineImpactRef.trim()) {
          throwRefusal(
            'BASELINE_IMPACT_REQUIRED',
            'Substitution requires a baseline impact reference.',
          );
        }
        const now = new Date();
        await mes2aDb(tx).mes2aSubstitutionDisposition.create({
          data: {
            id: params.dispositionId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            originalAssetKind: params.request.original.assetKind,
            originalAssetId: params.request.original.assetId,
            originalDisplayId: params.request.original.displayId,
            replacementAssetKind: params.request.replacement.assetKind,
            replacementAssetId: params.request.replacement.assetId,
            replacementDisplayId: params.request.replacement.displayId,
            reason: params.request.reason,
            baselineImpactRef: params.request.baselineImpactRef,
            effectiveTime: new Date(params.request.effectiveTime),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: now,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.substitute',
          objectType: 'Mes2aSubstitutionDisposition',
          objectId: params.dispositionId,
          summary: `Recorded MES2A substitution ${original.displayId} -> ${replacement.displayId}.`,
          details: { baselineImpactRef: params.request.baselineImpactRef },
        });
        return params.dispositionId;
      },
    );
    const row = await mes2aDb(this.prisma).mes2aSubstitutionDisposition.findFirst({
      where: { organizationId: params.organizationId, id: dispositionId },
    });
    return row ? mapSubstitution(row) : null;
  }

  async observeAdapter(
    params: MesEquipmentMutationContext & {
      projectId: string;
      observationId: string;
      request: Mes2aObserveAdapterRequest;
      adapterContractVersion: string;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aAdapterObservation | null> {
    const observationId = await this.withIdempotency(
      params,
      'mes.equipment.adapter.observe',
      async (tx) => {
        const project = await tx.project.findFirst({
          where: { organizationId: params.organizationId, id: params.projectId },
        });
        if (!project) return null;
        const now = new Date();
        await mes2aDb(tx).mes2aAdapterObservation.create({
          data: {
            id: params.observationId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            adapterKind: params.request.adapterKind,
            sourceShape: params.request.sourceShape,
            adapterContractVersion: params.adapterContractVersion,
            status: params.request.status,
            fallbackMode: params.request.fallbackMode,
            externalId: params.request.externalId,
            externalSessionId: params.request.externalSessionId ?? null,
            equipmentDisplayId: params.request.equipmentDisplayId ?? null,
            travelerInstanceId: params.request.travelerInstanceId ?? null,
            operationInstanceId: params.request.operationInstanceId ?? null,
            observedAt: new Date(params.request.observedAt),
            snapshotDigestSha256: params.request.snapshotDigestSha256,
            erpInventoryMutated: false,
            controllerCommandIssued: false,
            provenanceJson: asJson(params.request.provenanceJson),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: now,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.observe_adapter',
          objectType: 'Mes2aAdapterObservation',
          objectId: params.observationId,
          summary: `Persisted MES2A ${params.request.adapterKind} adapter observation.`,
          details: {
            status: params.request.status,
            fallbackMode: params.request.fallbackMode,
            erpInventoryMutated: false,
            controllerCommandIssued: false,
          },
        });
        return params.observationId;
      },
    );
    return this.loadAdapterObservation(params.organizationId, observationId);
  }

  async loadAdapterObservation(
    organizationId: string,
    observationId: string,
  ): Promise<Mes2aAdapterObservation | null> {
    const row = await mes2aDb(this.prisma).mes2aAdapterObservation.findFirst({
      where: { organizationId, id: observationId },
    });
    return row ? mapObservation(row) : null;
  }

  async evaluateReadiness(
    params: MesEquipmentMutationContext & {
      projectId: string;
      readinessId: string;
      request: Mes2aEvaluateReadinessRequest;
      status: Mes2aOperationReadiness['status'];
      refusals: Mes2aOperationReadiness['refusals'];
      visibility: Mes0Visibility;
    },
  ): Promise<Mes2aOperationReadiness | null> {
    const readinessId = await this.withIdempotency(
      params,
      'mes.equipment.readiness.evaluate',
      async (tx) => {
        const project = await tx.project.findFirst({
          where: { organizationId: params.organizationId, id: params.projectId },
        });
        if (!project) return null;
        await mes2aDb(tx).mes2aOperationReadiness.create({
          data: {
            id: params.readinessId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            travelerInstanceId: params.request.travelerInstanceId ?? null,
            operationKind: params.request.operationKind,
            equipmentDisplayId: params.request.equipmentDisplayId,
            gunDisplayId: params.request.gunDisplayId ?? null,
            nozzleDisplayId: params.request.nozzleDisplayId ?? null,
            fixtureDisplayId: params.request.fixtureDisplayId,
            toolingDisplayId: params.request.toolingDisplayId ?? null,
            instrumentDisplayId: params.request.instrumentDisplayId,
            methodDisplayId: params.request.methodDisplayId,
            status: params.status,
            refusalsJson: asJson(params.refusals),
            adapterObservationIds: asJson(params.request.adapterObservationIds),
            evaluatedAt: new Date(params.request.evaluatedAt),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            visibilityJson: asJson(params.visibility),
            idempotencyKey: params.idempotencyKey,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.equipment.readiness',
          objectType: 'Mes2aOperationReadiness',
          objectId: params.readinessId,
          summary: `Evaluated MES2A operation readiness as ${params.status}.`,
          details: {
            status: params.status,
            refusalCount: params.refusals.length,
            operationKind: params.request.operationKind,
          },
        });
        return params.readinessId;
      },
    );
    return this.loadReadiness(params.organizationId, readinessId);
  }

  async loadReadiness(
    organizationId: string,
    readinessId: string,
  ): Promise<Mes2aOperationReadiness | null> {
    const row = await mes2aDb(this.prisma).mes2aOperationReadiness.findFirst({
      where: { organizationId, id: readinessId },
    });
    return row ? mapReadiness(row) : null;
  }

  async seedPumpCoverMasters(
    params: MesEquipmentMutationContext & { projectId: string },
  ): Promise<{ seeded: boolean; equipmentAssetId: string }> {
    const existing = await mes2aDb(this.prisma).mes2aEquipmentAsset.findFirst({
      where: {
        organizationId: params.organizationId,
        projectId: params.projectId,
        id: MES2A_IDS.equipment,
      },
    });
    if (existing) {
      return { seeded: false, equipmentAssetId: String(existing.id) };
    }

    const bundle = createMes2aPumpCoverMasterBundle();
    await this.prisma.$transaction(async (tx) => {
      const db = mes2aDb(tx);
      const now = new Date(bundle.equipment.effectiveFrom);

      for (const evidenceId of [
        MES2A_IDS.evidenceCalibrationEquipment,
        MES2A_IDS.evidenceCalibrationInstrument,
        MES2A_IDS.evidenceQualificationFixture,
        MES2A_IDS.evidenceQualificationTooling,
      ]) {
        const found = await db.evidenceRecord.findMany({
          where: { organizationId: params.organizationId, id: evidenceId },
        });
        if (found.length === 0) {
          await db.evidenceRecord.create({
            data: {
              id: evidenceId,
              organizationId: params.organizationId,
              kind: 'MES2A_SYNTHETIC_CALIBRATION_OR_QUALIFICATION',
              contentHash: 'a'.repeat(64),
              originatingSystem: 'FORGEOPS_MES2A_SEED',
              dataReference: `synthetic://mes2a/${evidenceId}`,
              validityConditions: 'SYNTHETIC_ONLY',
              capturedAt: now,
              capturedByPersonId: params.actorPersonId,
              capturedBySessionId: params.actorSessionId,
            },
          });
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'evidence.record.create',
            objectType: 'EvidenceRecord',
            objectId: evidenceId,
            summary: 'Seeded synthetic MES2A evidence record.',
            details: { seed: 'mes2a-pump-cover' },
          });
        }
      }

      const seedKey = (suffix: string) => `${params.idempotencyKey}:${suffix}`;
      const equipmentConfigRevisionId = uuidv7();

      await db.mes2aEquipmentAsset.create({
        data: {
          id: bundle.equipment.id,
          organizationId: bundle.equipment.organizationId,
          projectId: bundle.equipment.projectId,
          displayId: bundle.equipment.displayId,
          name: bundle.equipment.name,
          location: bundle.equipment.location,
          ownerPersonId: bundle.equipment.ownerPersonId,
          lifecycleState: bundle.equipment.lifecycleState,
          configurationRevision: bundle.equipment.configurationRevision,
          effectiveFrom: new Date(bundle.equipment.effectiveFrom),
          effectiveTo: null,
          visibilityJson: asJson(bundle.equipment.visibility),
          idempotencyKey: seedKey('equipment'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
          createdAt: now,
          updatedAt: now,
        },
      });
      await db.mes2aEquipmentConfigRevision.create({
        data: {
          id: equipmentConfigRevisionId,
          organizationId: bundle.equipment.organizationId,
          projectId: bundle.equipment.projectId,
          equipmentAssetId: bundle.equipment.id,
          revision: bundle.equipment.configurationRevision,
          configurationJson: asJson({
            configurationRevision: bundle.equipment.configurationRevision,
            name: bundle.equipment.name,
            location: bundle.equipment.location,
          }),
          effectiveFrom: new Date(bundle.equipment.effectiveFrom),
          effectiveTo: null,
          visibilityJson: asJson(bundle.equipment.visibility),
          idempotencyKey: seedKey('equipment-config'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await db.mes2aGunAsset.create({
        data: {
          id: bundle.gun.id,
          organizationId: bundle.gun.organizationId,
          projectId: bundle.gun.projectId,
          equipmentAssetId: bundle.gun.equipmentAssetId,
          displayId: bundle.gun.displayId,
          name: bundle.gun.name,
          lifecycleState: bundle.gun.lifecycleState,
          configurationRevision: bundle.gun.configurationRevision,
          visibilityJson: asJson(bundle.gun.visibility),
          idempotencyKey: seedKey('gun'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await db.mes2aNozzleAsset.create({
        data: {
          id: bundle.nozzle.id,
          organizationId: bundle.nozzle.organizationId,
          projectId: bundle.nozzle.projectId,
          gunAssetId: bundle.nozzle.gunAssetId,
          equipmentAssetId: bundle.nozzle.equipmentAssetId,
          displayId: bundle.nozzle.displayId,
          name: bundle.nozzle.name,
          lifecycleState: bundle.nozzle.lifecycleState,
          configurationRevision: bundle.nozzle.configurationRevision,
          visibilityJson: asJson(bundle.nozzle.visibility),
          idempotencyKey: seedKey('nozzle'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await db.mes2aFixtureAsset.create({
        data: {
          id: bundle.fixture.id,
          organizationId: bundle.fixture.organizationId,
          projectId: bundle.fixture.projectId,
          displayId: bundle.fixture.displayId,
          name: bundle.fixture.name,
          lifecycleState: bundle.fixture.lifecycleState,
          revision: bundle.fixture.revision,
          setupInstructions: bundle.fixture.setupInstructions,
          applicableOperationKinds: [...bundle.fixture.applicableOperationKinds],
          torqueOrientationSensitive: bundle.fixture.torqueOrientationSensitive,
          visibilityJson: asJson(bundle.fixture.visibility),
          idempotencyKey: seedKey('fixture'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await db.mes2aToolingAsset.create({
        data: {
          id: bundle.tooling.id,
          organizationId: bundle.tooling.organizationId,
          projectId: bundle.tooling.projectId,
          displayId: bundle.tooling.displayId,
          name: bundle.tooling.name,
          lifecycleState: bundle.tooling.lifecycleState,
          revision: bundle.tooling.revision,
          setupInstructions: bundle.tooling.setupInstructions,
          applicableOperationKinds: [...bundle.tooling.applicableOperationKinds],
          torqueOrientationSensitive: bundle.tooling.torqueOrientationSensitive,
          visibilityJson: asJson(bundle.tooling.visibility),
          idempotencyKey: seedKey('tooling'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await db.mes2aMetrologyAsset.create({
        data: {
          id: bundle.instrument.id,
          organizationId: bundle.instrument.organizationId,
          projectId: bundle.instrument.projectId,
          displayId: bundle.instrument.displayId,
          name: bundle.instrument.name,
          lifecycleState: bundle.instrument.lifecycleState,
          units: bundle.instrument.units,
          resolution: bundle.instrument.resolution,
          uncertainty: bundle.instrument.uncertainty,
          currentMethodRevisionId: null,
          visibilityJson: asJson(bundle.instrument.visibility),
          idempotencyKey: seedKey('metrology'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await db.mes2aMethodRevision.create({
        data: {
          id: bundle.method.id,
          organizationId: bundle.method.organizationId,
          projectId: bundle.method.projectId,
          metrologyAssetId: bundle.method.metrologyAssetId,
          displayId: bundle.method.displayId,
          methodName: bundle.method.methodName,
          revision: bundle.method.revision,
          state: bundle.method.state,
          requiredQualifiers: [...bundle.method.requiredQualifiers],
          units: bundle.method.units,
          visibilityJson: asJson(bundle.method.visibility),
          idempotencyKey: seedKey('method'),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await tx.$executeRaw(Prisma.sql`SELECT set_config('forgeops.mes2a_projection', 'on', true)`);
      await db.mes2aMetrologyAsset.update({
        where: { id: bundle.instrument.id },
        data: { currentMethodRevisionId: bundle.method.id },
      });

      for (const calibration of bundle.calibrations) {
        await db.mes2aCalibrationRecord.create({
          data: {
            id: calibration.id,
            organizationId: calibration.organizationId,
            projectId: calibration.projectId,
            assetKind: calibration.assetKind,
            assetId: calibration.assetId,
            assetDisplayId: calibration.assetDisplayId,
            validity: calibration.validity,
            calibratedAt: new Date(calibration.calibratedAt),
            expiresAt: new Date(calibration.expiresAt),
            evidenceRecordIds: asJson(calibration.evidenceRecordIds),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: new Date(calibration.commitTime),
            visibilityJson: asJson(calibration.visibility),
            idempotencyKey: seedKey(`calibration:${calibration.id}`),
          },
        });
      }
      for (const qualification of bundle.qualifications) {
        await db.mes2aQualificationRecord.create({
          data: {
            id: qualification.id,
            organizationId: qualification.organizationId,
            projectId: qualification.projectId,
            assetKind: qualification.assetKind,
            assetId: qualification.assetId,
            assetDisplayId: qualification.assetDisplayId,
            status: qualification.status,
            qualifiedAt: new Date(qualification.qualifiedAt),
            expiresAt: qualification.expiresAt ? new Date(qualification.expiresAt) : null,
            evidenceRecordIds: asJson(qualification.evidenceRecordIds),
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            commitTime: new Date(qualification.commitTime),
            visibilityJson: asJson(qualification.visibility),
            idempotencyKey: seedKey(`qualification:${qualification.id}`),
          },
        });
      }

      await db.mes2aSetupVerification.create({
        data: {
          id: MES2A_IDS.setupVerification,
          organizationId: bundle.fixture.organizationId,
          projectId: bundle.fixture.projectId,
          fixtureOrToolingAssetId: bundle.fixture.id,
          assetKind: 'FIXTURE',
          assetDisplayId: bundle.fixture.displayId,
          operationInstanceId: null,
          torqueValue: '12 N·m',
          orientationValue: 'A-forward',
          measuredAt: now,
          evidenceRecordIds: asJson([]),
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          commitTime: now,
          visibilityJson: asJson(MES2A_SYNTHETIC_VISIBILITY),
          idempotencyKey: seedKey('setup-fixture'),
        },
      });
      const toolingSetupId = uuidv7();
      await db.mes2aSetupVerification.create({
        data: {
          id: toolingSetupId,
          organizationId: bundle.tooling.organizationId,
          projectId: bundle.tooling.projectId,
          fixtureOrToolingAssetId: bundle.tooling.id,
          assetKind: 'TOOLING',
          assetDisplayId: bundle.tooling.displayId,
          operationInstanceId: null,
          torqueValue: '12 N·m',
          orientationValue: 'star-pattern',
          measuredAt: now,
          evidenceRecordIds: asJson([]),
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          commitTime: now,
          visibilityJson: asJson(MES2A_SYNTHETIC_VISIBILITY),
          idempotencyKey: seedKey('setup-tooling'),
        },
      });

      await db.mes2aAdapterObservation.create({
        data: {
          id: MES2A_IDS.epicorObservation,
          organizationId: bundle.equipment.organizationId,
          projectId: bundle.equipment.projectId,
          adapterKind: 'ERP_WORK_ORDER',
          sourceShape: 'EPICOR_SHAPED',
          adapterContractVersion: mes2aAdapterContractVersion('ERP_WORK_ORDER'),
          status: 'OK',
          fallbackMode: 'SIMULATED',
          externalId: MES2A_DISPLAY.workOrder,
          externalSessionId: null,
          equipmentDisplayId: MES2A_DISPLAY.equipment,
          travelerInstanceId: bundle.travelerInstanceId,
          operationInstanceId: null,
          observedAt: now,
          snapshotDigestSha256: 'b'.repeat(64),
          erpInventoryMutated: false,
          controllerCommandIssued: false,
          provenanceJson: asJson({ seed: 'mes2a-pump-cover', mode: 'SIMULATED' }),
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          commitTime: now,
          visibilityJson: asJson(MES2A_SYNTHETIC_VISIBILITY),
          idempotencyKey: seedKey('adapter-epicor'),
        },
      });
      await db.mes2aAdapterObservation.create({
        data: {
          id: MES2A_IDS.sprayObservation,
          organizationId: bundle.equipment.organizationId,
          projectId: bundle.equipment.projectId,
          adapterKind: 'PROCESS_CONTROLLER',
          sourceShape: 'SPRAYMANAGER_SHAPED',
          adapterContractVersion: mes2aAdapterContractVersion('PROCESS_CONTROLLER'),
          status: 'OK',
          fallbackMode: 'SIMULATED',
          externalId: MES2A_DISPLAY.run,
          externalSessionId: 'SESSION-SYN-HN-0001',
          equipmentDisplayId: MES2A_DISPLAY.equipment,
          travelerInstanceId: bundle.travelerInstanceId,
          operationInstanceId: null,
          observedAt: now,
          snapshotDigestSha256: 'c'.repeat(64),
          erpInventoryMutated: false,
          controllerCommandIssued: false,
          provenanceJson: asJson({ seed: 'mes2a-pump-cover', mode: 'SIMULATED' }),
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          commitTime: now,
          visibilityJson: asJson(MES2A_SYNTHETIC_VISIBILITY),
          idempotencyKey: seedKey('adapter-spray'),
        },
      });

      const seedAuditRows = [
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aEquipmentAsset',
          objectId: bundle.equipment.id,
        },
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aEquipmentConfigRevision',
          objectId: equipmentConfigRevisionId,
        },
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aGunAsset',
          objectId: bundle.gun.id,
        },
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aNozzleAsset',
          objectId: bundle.nozzle.id,
        },
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aFixtureAsset',
          objectId: bundle.fixture.id,
        },
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aToolingAsset',
          objectId: bundle.tooling.id,
        },
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aMetrologyAsset',
          objectId: bundle.instrument.id,
        },
        {
          action: 'mes.equipment.manage',
          objectType: 'Mes2aMethodRevision',
          objectId: bundle.method.id,
        },
        ...bundle.calibrations.map((calibration) => ({
          action: 'mes.equipment.calibrate',
          objectType: 'Mes2aCalibrationRecord',
          objectId: calibration.id,
        })),
        ...bundle.qualifications.map((qualification) => ({
          action: 'mes.equipment.qualify',
          objectType: 'Mes2aQualificationRecord',
          objectId: qualification.id,
        })),
        {
          action: 'mes.equipment.readiness',
          objectType: 'Mes2aSetupVerification',
          objectId: MES2A_IDS.setupVerification,
        },
        {
          action: 'mes.equipment.readiness',
          objectType: 'Mes2aSetupVerification',
          objectId: toolingSetupId,
        },
        {
          action: 'mes.equipment.observe_adapter',
          objectType: 'Mes2aAdapterObservation',
          objectId: MES2A_IDS.epicorObservation,
        },
        {
          action: 'mes.equipment.observe_adapter',
          objectType: 'Mes2aAdapterObservation',
          objectId: MES2A_IDS.sprayObservation,
        },
      ] as const;

      for (const row of seedAuditRows) {
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: row.action,
          objectType: row.objectType,
          objectId: row.objectId,
          summary: `Seeded synthetic MES2A ${row.objectType}.`,
          details: { seed: 'mes2a-pump-cover' },
        });
      }
    });

    return { seeded: true, equipmentAssetId: bundle.equipment.id };
  }

  private async loadAssetInTx(
    tx: TransactionClient,
    organizationId: string,
    assetId: string,
  ): Promise<Mes2aAssetDetail | null> {
    const db = mes2aDb(tx);
    const equipment = await db.mes2aEquipmentAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (equipment) return { kind: 'EQUIPMENT', asset: mapEquipment(equipment) };
    const gun = await db.mes2aGunAsset.findFirst({ where: { organizationId, id: assetId } });
    if (gun) return { kind: 'GUN', asset: mapGun(gun) };
    const nozzle = await db.mes2aNozzleAsset.findFirst({ where: { organizationId, id: assetId } });
    if (nozzle) return { kind: 'NOZZLE', asset: mapNozzle(nozzle) };
    const tooling = await db.mes2aToolingAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (tooling) return { kind: 'TOOLING', asset: mapTooling(tooling) };
    const fixture = await db.mes2aFixtureAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (fixture) return { kind: 'FIXTURE', asset: mapFixture(fixture) };
    const metrology = await db.mes2aMetrologyAsset.findFirst({
      where: { organizationId, id: assetId },
    });
    if (metrology) return { kind: 'METROLOGY', asset: mapMetrology(metrology) };
    return null;
  }

  private async updateLifecycle(
    db: Mes2aPrismaClient,
    current: Mes2aAssetDetail,
    toState: Mes2aLifecycleState,
    updatedAt: Date,
  ): Promise<boolean> {
    const where = {
      id: current.asset.id,
      organizationId: current.asset.organizationId,
      lifecycleState: current.asset.lifecycleState,
    };
    switch (current.kind) {
      case 'EQUIPMENT':
        return (
          (
            await db.mes2aEquipmentAsset.updateMany({
              where,
              data: { lifecycleState: toState, updatedAt },
            })
          ).count === 1
        );
      case 'GUN':
        return (
          (
            await db.mes2aGunAsset.updateMany({
              where,
              data: { lifecycleState: toState, updatedAt },
            })
          ).count === 1
        );
      case 'NOZZLE':
        return (
          (
            await db.mes2aNozzleAsset.updateMany({
              where,
              data: { lifecycleState: toState, updatedAt },
            })
          ).count === 1
        );
      case 'TOOLING':
        return (
          (
            await db.mes2aToolingAsset.updateMany({
              where,
              data: { lifecycleState: toState, updatedAt },
            })
          ).count === 1
        );
      case 'FIXTURE':
        return (
          (
            await db.mes2aFixtureAsset.updateMany({
              where,
              data: { lifecycleState: toState, updatedAt },
            })
          ).count === 1
        );
      case 'METROLOGY':
        return (
          (
            await db.mes2aMetrologyAsset.updateMany({
              where,
              data: { lifecycleState: toState, updatedAt },
            })
          ).count === 1
        );
    }
  }

  private async resolveAssetByDisplay(
    tx: TransactionClient,
    organizationId: string,
    projectId: string,
    assetKind: Mes2aAssetKind,
    displayId: string,
  ): Promise<Mes2aResolvedAssetRef | null> {
    const db = mes2aDb(tx);
    switch (assetKind) {
      case 'EQUIPMENT':
        return toResolved(
          'EQUIPMENT',
          await db.mes2aEquipmentAsset.findFirst({
            where: { organizationId, projectId, displayId },
          }),
        );
      case 'GUN':
        return toResolved(
          'GUN',
          await db.mes2aGunAsset.findFirst({ where: { organizationId, projectId, displayId } }),
        );
      case 'NOZZLE':
        return toResolved(
          'NOZZLE',
          await db.mes2aNozzleAsset.findFirst({ where: { organizationId, projectId, displayId } }),
        );
      case 'TOOLING':
        return toResolved(
          'TOOLING',
          await db.mes2aToolingAsset.findFirst({ where: { organizationId, projectId, displayId } }),
        );
      case 'FIXTURE':
        return toResolved(
          'FIXTURE',
          await db.mes2aFixtureAsset.findFirst({ where: { organizationId, projectId, displayId } }),
        );
      case 'METROLOGY':
        return toResolved(
          'METROLOGY',
          await db.mes2aMetrologyAsset.findFirst({
            where: { organizationId, projectId, displayId },
          }),
        );
    }
  }

  private async assertEvidenceExists(
    tx: TransactionClient,
    organizationId: string,
    evidenceRecordIds: readonly string[],
  ): Promise<void> {
    const rows = await mes2aDb(tx).evidenceRecord.findMany({
      where: { organizationId, id: { in: [...evidenceRecordIds] } },
    });
    if (rows.length !== evidenceRecordIds.length) {
      throwRefusal(
        'EVIDENCE_GAP',
        'One or more evidence records are missing for this MES2A write.',
      );
    }
  }

  private async withIdempotency(
    params: { organizationId: string; idempotencyKey: string; requestFingerprint: string },
    scope: string,
    execute: (tx: TransactionClient) => Promise<string | null>,
  ): Promise<string> {
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.idempotencyRecord.findFirst({
        where: {
          organizationId: params.organizationId,
          scope,
          key: params.idempotencyKey,
        },
      });
      if (existing) {
        if (existing.requestFingerprint !== params.requestFingerprint) {
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was reused for a different MES2A command.',
          );
        }
        if (existing.status === 'COMPLETED' && existing.resultRef) return existing.resultRef;
        throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent MES2A command is incomplete.');
      }
      await tx.idempotencyRecord.create({
        data: {
          id: uuidv7(),
          organizationId: params.organizationId,
          scope,
          key: params.idempotencyKey,
          requestFingerprint: params.requestFingerprint,
          status: 'IN_FLIGHT',
        },
      });
      const resultRef = await execute(tx);
      if (!resultRef) {
        throw new ForgeOpsError('NOT_FOUND', 'The MES2A resource was not found.');
      }
      await tx.idempotencyRecord.update({
        where: {
          organizationId_scope_key: {
            organizationId: params.organizationId,
            scope,
            key: params.idempotencyKey,
          },
        },
        data: { status: 'COMPLETED', resultRef, completedAt: new Date() },
      });
      return resultRef;
    });
    return result;
  }
}
