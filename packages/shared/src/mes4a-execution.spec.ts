// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4A Execution Contract Spec
 * Purpose: Locks the synthetic execution defaults and fail-closed adapter
 * metadata required by the MES4A golden thread.
 */

import { describe, expect, it } from 'vitest';

import {
  MES4A_CLOCK_SKEW_BOUND_MS,
  Mes4aCaptureActualRequestSchema,
  defaultMes4aOperationContract,
  evaluateMes4aCompletionGate,
  mes4aProcessControllerContractVersionIsValid,
} from './mes4a-execution';
import {
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  MES0_SYNTHETIC_VISIBILITY,
} from './mes0';

describe('MES4A execution contract', () => {
  it('pins the legacy synthetic cold-spray golden-thread requirement', () => {
    expect(defaultMes4aOperationContract('COLD_SPRAY')).toEqual({
      requiredBuyoffRoles: ['OPERATOR', 'INSPECTOR'],
      requiredActualNames: ['synthetic_process_pressure'],
      disagreementTolerance: { amount: 0.5, unit: 'kPa' },
    });
  });

  it('keeps the ForgeOps clock skew bound at five minutes', () => {
    expect(MES4A_CLOCK_SKEW_BOUND_MS).toBe(300_000);
  });

  it('requires a complete read-only controller observation shape', () => {
    const result = Mes4aCaptureActualRequestSchema.safeParse({
      name: 'synthetic_process_pressure',
      numericValue: '12.2',
      unit: 'kPa',
      qualifier: 'SYNTHETIC_CELL_GAS',
      valueRole: 'MEASURED_ACTUAL',
      captureSource: 'PROCESS_CONTROLLER',
      instrumentId: 'MET-SYN-HN-CMM-1',
      method: 'synthetic method',
      sampleTime: {
        value: '2026-08-27T15:00:01.000Z',
        source: 'CONTROLLER_LOCAL',
        role: 'OBSERVATION',
      },
      samplingBasis: 'single synthetic sample',
      externalRunId: 'RUN-SYN-HN-0001',
      externalSessionId: 'SESSION-SYN-HN-0001',
      adapterContractVersion: MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
      sourceSnapshotDigestSha256: 'a'.repeat(64),
    });
    expect(result.success).toBe(true);
    expect(
      mes4aProcessControllerContractVersionIsValid(
        MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
      ),
    ).toBe(true);
    expect(mes4aProcessControllerContractVersionIsValid('unknown')).toBe(false);
  });

  it('rejects measured actuals without MEX-10A capture metadata', () => {
    const result = Mes4aCaptureActualRequestSchema.safeParse({
      name: 'synthetic_process_pressure',
      numericValue: '12.2',
      unit: 'kPa',
      qualifier: 'SYNTHETIC_CELL_GAS',
      valueRole: 'MEASURED_ACTUAL',
      captureSource: 'OPERATOR_ENTERED',
      sampleTime: {
        value: '2026-08-27T15:00:01.000Z',
        source: 'OPERATOR_ENTERED',
        role: 'OBSERVATION',
      },
    });
    expect(result.success).toBe(false);
  });

  it('keeps commanded values and missing buyoffs outside the completion gate', () => {
    const contract = defaultMes4aOperationContract('COLD_SPRAY');
    const commanded = {
      id: '0190f0e5-0000-7000-a000-000000000041',
      organizationId: '0190f0e5-0000-7000-a000-000000000001',
      projectId: '0190f0e5-0000-7000-a000-000000000002',
      operationInstanceId: '0190f0e5-0000-7000-a000-000000000003',
      name: 'synthetic_process_pressure',
      numericValue: '12.0',
      unit: 'kPa',
      qualifier: 'SYNTHETIC_CELL_GAS',
      valueRole: 'COMMANDED_SETPOINT' as const,
      captureSource: 'OPERATOR_ENTERED' as const,
      instrumentId: null,
      method: null,
      sampleTime: {
        value: '2026-08-27T15:00:01.000Z',
        source: 'OPERATOR_ENTERED' as const,
        role: 'OBSERVATION' as const,
      },
      commitTime: {
        value: '2026-08-27T15:00:00.000Z',
        source: 'FORGEOPS_COMMIT' as const,
        role: 'COMMIT' as const,
      },
      captureStatus: 'COMPLETE' as const,
      inferred: false as const,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    };
    expect(
      evaluateMes4aCompletionGate({
        contract,
        actuals: [commanded],
        buyoffRoles: ['OPERATOR', 'INSPECTOR'],
      }),
    ).toMatchObject({ ok: false, code: 'COMMANDED_AS_ACTUAL' });
  });
});
