// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  createMes2aPumpCoverMasterBundle,
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  MES2A_DISPLAY,
  MES2A_IDS,
  MES2A_COMMIT_TIME,
  MES2A_CONTRACT_VERSION,
  MES2A_SYNTHETIC_VISIBILITY,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type Mes2aAdapterObservation,
} from '@forgeops/shared';

import {
  findMes2aRosterRowByDisplayId,
  flattenMes2aAssetRoster,
  summarizeMes2aAdapterHealth,
  type Mes2aRosterProjection,
} from './mes2a-roster';

function emptyRoster(overrides: Partial<Mes2aRosterProjection> = {}): Mes2aRosterProjection {
  const bundle = createMes2aPumpCoverMasterBundle();
  return {
    equipment: [bundle.equipment],
    guns: [bundle.gun],
    nozzles: [bundle.nozzle],
    fixtures: [bundle.fixture],
    tooling: [bundle.tooling],
    metrology: [bundle.instrument],
    adapterObservations: [],
    ...overrides,
  };
}

describe('MES2A roster helpers', () => {
  it('flattens governed assets without promoting method display ids into asset rows', () => {
    const roster = emptyRoster();
    const rows = flattenMes2aAssetRoster(roster);

    expect(rows.map((row) => row.displayId)).toEqual([
      MES2A_DISPLAY.equipment,
      MES2A_DISPLAY.gun,
      MES2A_DISPLAY.nozzle,
      MES2A_DISPLAY.fixture,
      MES2A_DISPLAY.tooling,
      MES2A_DISPLAY.instrument,
    ]);
    expect(rows.some((row) => row.displayId === MES2A_DISPLAY.method)).toBe(false);
    expect(findMes2aRosterRowByDisplayId(roster, MES2A_DISPLAY.fixture)?.kind).toBe('FIXTURE');
  });

  it('summarizes adapter health without treating simulated fallback as authoritative OK', () => {
    const observation: Mes2aAdapterObservation = {
      kind: 'MES2A_ADAPTER_OBSERVATION',
      contractVersion: MES2A_CONTRACT_VERSION,
      id: MES2A_IDS.sprayObservation,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      adapterKind: 'PROCESS_CONTROLLER',
      sourceShape: 'SPRAYMANAGER_SHAPED',
      adapterContractVersion: MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
      status: 'OK',
      fallbackMode: 'SIMULATED',
      externalId: 'RUN-SYN-HN-0001',
      externalSessionId: 'SESSION-SYN-HN-0001',
      equipmentDisplayId: MES2A_DISPLAY.equipment,
      travelerInstanceId: null,
      operationInstanceId: null,
      observedAt: MES2A_COMMIT_TIME,
      snapshotDigestSha256: 'a'.repeat(64),
      erpInventoryMutated: false,
      controllerCommandIssued: false,
      provenanceJson: { synthetic: true },
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      actorSessionId: '0190f0e5-0000-7000-a000-000000000102',
      commitTime: MES2A_COMMIT_TIME,
      visibility: MES2A_SYNTHETIC_VISIBILITY,
    };

    expect(
      summarizeMes2aAdapterHealth(emptyRoster({ adapterObservations: [observation] })),
    ).toEqual({
      total: 1,
      ok: 0,
      nonAuthoritative: 1,
    });
  });
});
