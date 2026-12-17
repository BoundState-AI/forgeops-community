// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  evaluateMes2aOperationReadiness,
  Mes2aRecordSubstitutionRequestSchema,
  Mes2aRefusalCodeSchema,
  refuseMes2aControllerMutation,
  refuseMes2aErpMutation,
  type Mes2aReadinessEvaluationInput,
} from '../../packages/shared/src/mes2a-equipment';
import {
  createMes2aPumpCoverMasterBundle,
  MES2A_DISPLAY,
  MES2A_IDS,
} from '../../packages/shared/src/mes2a-fixtures';
import { SYNTHETIC_ORGANIZATION_ID } from '../../packages/shared/src/organization';
import { SYNTHETIC_PROJECT_ID } from '../../packages/shared/src/programs';

function baseInput(
  overrides: Partial<Mes2aReadinessEvaluationInput> = {},
): Mes2aReadinessEvaluationInput {
  const bundle = createMes2aPumpCoverMasterBundle();
  return {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    operationKind: 'COLD_SPRAY',
    evaluatedAt: '2026-08-29T12:00:00.000Z',
    equipment: bundle.equipment,
    gun: bundle.gun,
    nozzle: bundle.nozzle,
    fixture: bundle.fixture,
    tooling: bundle.tooling,
    instrument: bundle.instrument,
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
    evidenceGapDisplayIds: [],
    adapterObservations: [],
    requireSetupVerification: true,
    requireAdapterObservation: false,
    expectedEquipmentDisplayId: MES2A_DISPLAY.equipment,
    expectedFixtureDisplayId: MES2A_DISPLAY.fixture,
    expectedInstrumentDisplayId: MES2A_DISPLAY.instrument,
    expectedMethodDisplayId: MES2A_DISPLAY.method,
    expectedGunDisplayId: MES2A_DISPLAY.gun,
    expectedNozzleDisplayId: MES2A_DISPLAY.nozzle,
    expectedToolingDisplayId: MES2A_DISPLAY.tooling,
    ...overrides,
  };
}

describe('MES2A: EQP-01 unknown or unapproved equipment configuration fails closed', () => {
  it('refuses unknown equipment identity', () => {
    const result = evaluateMes2aOperationReadiness(baseInput({ equipment: null }));
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'UNKNOWN_IDENTITY')).toBe(true);
  });

  it('refuses unapproved/suspended equipment lifecycle', () => {
    const bundle = createMes2aPumpCoverMasterBundle();
    const result = evaluateMes2aOperationReadiness(
      baseInput({
        equipment: { ...bundle.equipment, lifecycleState: 'CANDIDATE' },
      }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'LIFECYCLE_NOT_IN_SERVICE')).toBe(true);
  });
});

describe('MES2A: EQP-02 expired or missing calibration blocks readiness', () => {
  it('refuses expired equipment calibration', () => {
    const result = evaluateMes2aOperationReadiness(
      baseInput({
        calibrationByDisplayId: {
          [MES2A_DISPLAY.equipment]: 'EXPIRED',
          [MES2A_DISPLAY.instrument]: 'VALID',
        },
      }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'CALIBRATION_EXPIRED')).toBe(true);
  });

  it('refuses missing instrument calibration', () => {
    const result = evaluateMes2aOperationReadiness(
      baseInput({
        calibrationByDisplayId: {
          [MES2A_DISPLAY.equipment]: 'VALID',
        },
      }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'CALIBRATION_MISSING')).toBe(true);
  });
});

describe('MES2A: EQP-03 unqualified fixture or missing setup verification blocks readiness', () => {
  it('refuses missing setup verification on torque-sensitive fixture', () => {
    const result = evaluateMes2aOperationReadiness(
      baseInput({ setupVerifiedDisplayIds: [MES2A_DISPLAY.tooling] }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'SETUP_VERIFICATION_MISSING')).toBe(true);
  });

  it('refuses expired fixture qualification', () => {
    const result = evaluateMes2aOperationReadiness(
      baseInput({
        qualificationByDisplayId: {
          [MES2A_DISPLAY.fixture]: 'EXPIRED',
          [MES2A_DISPLAY.tooling]: 'QUALIFIED',
        },
      }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'QUALIFICATION_EXPIRED')).toBe(true);
  });
});

describe('MES2A: EQP-04 method/revision mismatch leaves measurement unqualified', () => {
  it('refuses method bound to a different instrument', () => {
    const bundle = createMes2aPumpCoverMasterBundle();
    const result = evaluateMes2aOperationReadiness(
      baseInput({
        method: {
          displayId: bundle.method.displayId,
          state: 'RELEASED',
          metrologyAssetDisplayId: 'MET-SYN-OTHER-1',
          organizationId: bundle.method.organizationId,
          projectId: bundle.method.projectId,
        },
      }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'METHOD_REVISION_MISMATCH')).toBe(true);
  });

  it('refuses missing method revision', () => {
    const result = evaluateMes2aOperationReadiness(baseInput({ method: null }));
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'METHOD_REVISION_MISSING')).toBe(true);
  });
});

describe('MES2A: EQP-05 substitution without disposition is rejected', () => {
  it('rejects substitution requests that omit baseline impact disposition', () => {
    const parsed = Mes2aRecordSubstitutionRequestSchema.safeParse({
      original: {
        assetKind: 'NOZZLE',
        assetId: MES2A_IDS.nozzle,
        displayId: MES2A_DISPLAY.nozzle,
      },
      replacement: {
        assetKind: 'NOZZLE',
        assetId: '0190f0e5-0000-7000-a000-00000000e099',
        displayId: 'NOZ-SYN-HN-02',
      },
      reason: 'Synthetic substitution attempt without disposition',
      effectiveTime: '2026-08-29T12:00:00.000Z',
    });

    expect(parsed.success).toBe(false);
    expect(Mes2aRefusalCodeSchema.options).toContain('SUBSTITUTION_DISPOSITION_REQUIRED');
    expect(Mes2aRefusalCodeSchema.options).toContain('BASELINE_IMPACT_REQUIRED');
  });
});

describe('MES2A: EXT-02/03 SprayManager-shaped observation is read-only and fail-closed', () => {
  it('refuses stale SprayManager-shaped observations when required', () => {
    const result = evaluateMes2aOperationReadiness(
      baseInput({
        requireAdapterObservation: true,
        adapterObservations: [
          { id: MES2A_IDS.sprayObservation, status: 'STALE', fallbackMode: 'NONE' },
        ],
      }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'ADAPTER_STALE')).toBe(true);
  });

  it('refuses simulated fallback as non-authoritative when observation is required', () => {
    const result = evaluateMes2aOperationReadiness(
      baseInput({
        requireAdapterObservation: true,
        adapterObservations: [
          { id: MES2A_IDS.sprayObservation, status: 'OK', fallbackMode: 'SIMULATED' },
        ],
      }),
    );
    expect(result.status).toBe('REFUSED');
    expect(result.refusals.some((row) => row.code === 'ADAPTER_FALLBACK_NOT_AUTHORITATIVE')).toBe(
      true,
    );
  });
});

describe('MES2A: EXT-04/05 adapters cannot command equipment or mutate ERP inventory', () => {
  it('forbids ERP inventory mutation and controller command paths', () => {
    const erp = refuseMes2aErpMutation();
    const controller = refuseMes2aControllerMutation();

    expect(erp.ok).toBe(false);
    if (!erp.ok) expect(erp.code).toBe('ERP_WRITE_FORBIDDEN');

    expect(controller.ok).toBe(false);
    if (!controller.ok) expect(controller.code).toBe('CONTROLLER_MUTATION_FORBIDDEN');
  });
});
