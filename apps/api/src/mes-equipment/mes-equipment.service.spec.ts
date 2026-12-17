// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES2A_DISPLAY,
  MES2A_SYNTHETIC_VISIBILITY,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  createMes2aPumpCoverMasterBundle,
  type AuthenticatedPrincipal,
  type Mes2aAdapterObservation,
  type Mes2aOperationReadiness,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import { MesEquipmentService } from './mes-equipment.service';
import type { Mes2aReadinessContext, MesEquipmentStore } from './mes-equipment.store';

const sessionId = '0190f0e5-0000-7000-a000-000000000102';
const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: '0190f0e5-0000-7000-a000-0000000000a1',
  sessionId,
  displayName: 'Synthetic MES2A Quality Engineer',
  email: 'mes2a-quality@synthetic.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function readinessContext(overrides: Partial<Mes2aReadinessContext> = {}): Mes2aReadinessContext {
  const bundle = createMes2aPumpCoverMasterBundle();
  return {
    hasMasters: true,
    equipment: {
      assetKind: 'EQUIPMENT',
      assetId: bundle.equipment.id,
      displayId: bundle.equipment.displayId,
      lifecycleState: bundle.equipment.lifecycleState,
      organizationId: bundle.equipment.organizationId,
      projectId: bundle.equipment.projectId,
    },
    gun: {
      assetKind: 'GUN',
      assetId: bundle.gun.id,
      displayId: bundle.gun.displayId,
      lifecycleState: bundle.gun.lifecycleState,
      organizationId: bundle.gun.organizationId,
      projectId: bundle.gun.projectId,
    },
    nozzle: {
      assetKind: 'NOZZLE',
      assetId: bundle.nozzle.id,
      displayId: bundle.nozzle.displayId,
      lifecycleState: bundle.nozzle.lifecycleState,
      organizationId: bundle.nozzle.organizationId,
      projectId: bundle.nozzle.projectId,
    },
    fixture: {
      assetKind: 'FIXTURE',
      assetId: bundle.fixture.id,
      displayId: bundle.fixture.displayId,
      lifecycleState: bundle.fixture.lifecycleState,
      organizationId: bundle.fixture.organizationId,
      projectId: bundle.fixture.projectId,
      torqueOrientationSensitive: true,
    },
    tooling: {
      assetKind: 'TOOLING',
      assetId: bundle.tooling.id,
      displayId: bundle.tooling.displayId,
      lifecycleState: bundle.tooling.lifecycleState,
      organizationId: bundle.tooling.organizationId,
      projectId: bundle.tooling.projectId,
      torqueOrientationSensitive: true,
    },
    instrument: {
      assetKind: 'METROLOGY',
      assetId: bundle.instrument.id,
      displayId: bundle.instrument.displayId,
      lifecycleState: bundle.instrument.lifecycleState,
      organizationId: bundle.instrument.organizationId,
      projectId: bundle.instrument.projectId,
    },
    method: {
      displayId: bundle.method.displayId,
      state: bundle.method.state,
      metrologyAssetDisplayId: bundle.instrument.displayId,
      organizationId: bundle.method.organizationId,
      projectId: bundle.method.projectId,
    },
    calibrationByDisplayId: {
      [MES2A_DISPLAY.equipment]: 'VALID',
      [MES2A_DISPLAY.instrument]: 'VALID',
    },
    qualificationByDisplayId: {
      [MES2A_DISPLAY.fixture]: 'QUALIFIED',
      [MES2A_DISPLAY.tooling]: 'QUALIFIED',
    },
    openHoldDisplayIds: [],
    maintenanceDueDisplayIds: [],
    setupVerifiedDisplayIds: [MES2A_DISPLAY.fixture, MES2A_DISPLAY.tooling],
    adapterObservations: [],
    missingAdapterObservationIds: [],
    ...overrides,
  };
}

function createService(store: Partial<MesEquipmentStore>, effect: 'ALLOW' | 'DENY' = 'ALLOW') {
  const policy = {
    decide: vi.fn().mockReturnValue({ effect, reason: effect === 'DENY' ? 'denied' : undefined }),
  } as unknown as PolicyService;
  const programs = {
    assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProgramsService;
  return new MesEquipmentService(store as MesEquipmentStore, policy, programs);
}

describe('MES2A equipment service', () => {
  it('refuses readiness evaluation when equipment identity is unknown', async () => {
    const evaluateReadiness = vi.fn();
    const service = createService({
      loadReadinessContext: vi.fn().mockResolvedValue(
        readinessContext({
          equipment: null,
        }),
      ),
      evaluateReadiness,
    });

    evaluateReadiness.mockImplementation(async (params) => ({
      kind: 'MES2A_OPERATION_READINESS',
      contractVersion: 'forgeops-mes2a-equipment/1.0.0',
      id: params.readinessId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      travelerInstanceId: null,
      operationKind: params.request.operationKind,
      equipmentDisplayId: params.request.equipmentDisplayId,
      gunDisplayId: params.request.gunDisplayId ?? null,
      nozzleDisplayId: params.request.nozzleDisplayId ?? null,
      fixtureDisplayId: params.request.fixtureDisplayId,
      toolingDisplayId: params.request.toolingDisplayId ?? null,
      instrumentDisplayId: params.request.instrumentDisplayId,
      methodDisplayId: params.request.methodDisplayId,
      status: params.status,
      refusals: params.refusals,
      adapterObservationIds: params.request.adapterObservationIds,
      evaluatedAt: params.request.evaluatedAt,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
    }));

    const result = (await service.evaluateReadiness(
      principal,
      SYNTHETIC_PROJECT_ID,
      {
        operationKind: 'COLD_SPRAY',
        equipmentDisplayId: 'EQ-SYN-UNKNOWN-1',
        fixtureDisplayId: MES2A_DISPLAY.fixture,
        instrumentDisplayId: MES2A_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        evaluatedAt: '2026-08-29T12:00:00.000Z',
      },
      'mes2a-readiness-unknown',
    )) as Mes2aOperationReadiness;

    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'UNKNOWN_IDENTITY')).toBe(true);
    expect(evaluateReadiness).toHaveBeenCalled();
  });

  it('refuses readiness when calibration is expired', async () => {
    const evaluateReadiness = vi.fn().mockImplementation(async (params) => ({
      id: params.readinessId,
      status: params.status,
      refusals: params.refusals,
    }));
    const service = createService({
      loadReadinessContext: vi.fn().mockResolvedValue(
        readinessContext({
          calibrationByDisplayId: {
            [MES2A_DISPLAY.equipment]: 'EXPIRED',
            [MES2A_DISPLAY.instrument]: 'VALID',
          },
        }),
      ),
      evaluateReadiness,
    });

    const result = await service.evaluateReadiness(
      principal,
      SYNTHETIC_PROJECT_ID,
      {
        operationKind: 'COLD_SPRAY',
        equipmentDisplayId: MES2A_DISPLAY.equipment,
        gunDisplayId: MES2A_DISPLAY.gun,
        nozzleDisplayId: MES2A_DISPLAY.nozzle,
        fixtureDisplayId: MES2A_DISPLAY.fixture,
        toolingDisplayId: MES2A_DISPLAY.tooling,
        instrumentDisplayId: MES2A_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        evaluatedAt: '2026-08-29T12:00:00.000Z',
      },
      'mes2a-readiness-expired-cal',
    );

    expect(result).toMatchObject({
      status: 'REFUSED',
      refusals: expect.arrayContaining([expect.objectContaining({ code: 'CALIBRATION_EXPIRED' })]),
    });
  });

  it('refuses readiness when a quality hold is open', async () => {
    const evaluateReadiness = vi.fn().mockImplementation(async (params) => ({
      id: params.readinessId,
      status: params.status,
      refusals: params.refusals,
    }));
    const service = createService({
      loadReadinessContext: vi.fn().mockResolvedValue(
        readinessContext({
          openHoldDisplayIds: [MES2A_DISPLAY.equipment],
        }),
      ),
      evaluateReadiness,
    });

    const result = await service.evaluateReadiness(
      principal,
      SYNTHETIC_PROJECT_ID,
      {
        operationKind: 'COLD_SPRAY',
        equipmentDisplayId: MES2A_DISPLAY.equipment,
        gunDisplayId: MES2A_DISPLAY.gun,
        nozzleDisplayId: MES2A_DISPLAY.nozzle,
        fixtureDisplayId: MES2A_DISPLAY.fixture,
        toolingDisplayId: MES2A_DISPLAY.tooling,
        instrumentDisplayId: MES2A_DISPLAY.instrument,
        methodDisplayId: MES2A_DISPLAY.method,
        evaluatedAt: '2026-08-29T12:00:00.000Z',
      },
      'mes2a-readiness-open-hold',
    );

    expect(result).toMatchObject({
      status: 'REFUSED',
      refusals: expect.arrayContaining([expect.objectContaining({ code: 'OPEN_QUALITY_HOLD' })]),
    });
  });

  it('refuses adapter observations that claim ERP mutation or controller commands', async () => {
    const observeAdapter = vi.fn();
    const service = createService({ observeAdapter });

    await expect(
      service.observeAdapter(
        principal,
        SYNTHETIC_PROJECT_ID,
        {
          adapterKind: 'ERP_WORK_ORDER',
          sourceShape: 'EPICOR_SHAPED',
          externalId: MES2A_DISPLAY.workOrder,
          observedAt: '2026-08-29T12:00:00.000Z',
          status: 'OK',
          fallbackMode: 'SIMULATED',
          snapshotDigestSha256: 'd'.repeat(64),
          erpInventoryMutated: true,
        },
        'mes2a-adapter-erp-mutate',
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { code: 'ERP_WRITE_FORBIDDEN' } });

    await expect(
      service.observeAdapter(
        principal,
        SYNTHETIC_PROJECT_ID,
        {
          adapterKind: 'PROCESS_CONTROLLER',
          sourceShape: 'SPRAYMANAGER_SHAPED',
          externalId: MES2A_DISPLAY.run,
          observedAt: '2026-08-29T12:00:00.000Z',
          status: 'STALE',
          fallbackMode: 'MANUAL',
          snapshotDigestSha256: 'e'.repeat(64),
          controllerCommandIssued: true,
        },
        'mes2a-adapter-controller-command',
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'CONTROLLER_MUTATION_FORBIDDEN' },
    });
    expect(observeAdapter).not.toHaveBeenCalled();
  });

  it('persists failed adapter statuses and returns the same id on idempotent replay', async () => {
    let storedId: string | undefined;
    const observeAdapter = vi.fn().mockImplementation(async (params: { observationId: string }) => {
      storedId ??= params.observationId;
      return {
        kind: 'MES2A_ADAPTER_OBSERVATION',
        id: storedId,
        status: 'STALE',
        erpInventoryMutated: false,
        controllerCommandIssued: false,
      } as Mes2aAdapterObservation;
    });
    const service = createService({ observeAdapter });

    const first = await service.observeAdapter(
      principal,
      SYNTHETIC_PROJECT_ID,
      {
        adapterKind: 'PROCESS_CONTROLLER',
        sourceShape: 'SPRAYMANAGER_SHAPED',
        externalId: MES2A_DISPLAY.run,
        observedAt: '2026-08-29T12:00:00.000Z',
        status: 'STALE',
        fallbackMode: 'SIMULATED',
        snapshotDigestSha256: 'f'.repeat(64),
      },
      'mes2a-adapter-stale-replay',
    );
    const second = await service.observeAdapter(
      principal,
      SYNTHETIC_PROJECT_ID,
      {
        adapterKind: 'PROCESS_CONTROLLER',
        sourceShape: 'SPRAYMANAGER_SHAPED',
        externalId: MES2A_DISPLAY.run,
        observedAt: '2026-08-29T12:00:00.000Z',
        status: 'STALE',
        fallbackMode: 'SIMULATED',
        snapshotDigestSha256: 'f'.repeat(64),
      },
      'mes2a-adapter-stale-replay',
    );

    expect(first.id).toBe(storedId);
    expect(second.id).toBe(first.id);
    expect(first).toMatchObject({
      status: 'STALE',
      erpInventoryMutated: false,
      controllerCommandIssued: false,
    });
  });
});
