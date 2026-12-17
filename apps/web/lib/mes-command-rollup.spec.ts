// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  createMes2aPumpCoverMasterBundle,
  MES1_CONTRACT_VERSION,
  MES1_DISPLAY,
  MES1_IDS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  type Mes1QualityReceipt,
  type Mes1SupplierStatusRow,
} from '@forgeops/shared';

import {
  deriveMesCommandRollup,
  type MesCommandProjectRead,
  type MesCommandSettled,
} from './mes-command-rollup';

function fulfilled<T>(value: T): MesCommandSettled<T> {
  return { status: 'fulfilled', value };
}

function rejected(): MesCommandSettled<never> {
  return { status: 'rejected', reason: new Error('synthetic read failure') };
}

function statusRow(overrides: Partial<Mes1SupplierStatusRow> = {}): Mes1SupplierStatusRow {
  return {
    supplierId: MES1_IDS.supplier,
    supplierDisplayId: MES1_DISPLAY.supplier,
    supplierState: 'APPROVED',
    scopeId: MES1_IDS.scope,
    scopeDisplayId: 'SCP-SYN-HN-0001',
    commodity: 'POWDER_FEEDSTOCK',
    processFamily: 'COLD_SPRAY',
    conditions: null,
    effectiveAt: '2026-01-01T00:00:00.000Z',
    expiresAt: null,
    active: true,
    ...overrides,
  };
}

function receipt(overrides: Partial<Mes1QualityReceipt> = {}): Mes1QualityReceipt {
  return {
    kind: 'MES1_QUALITY_RECEIPT',
    contractVersion: MES1_CONTRACT_VERSION,
    id: MES1_IDS.receipt,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES1_DISPLAY.receipt,
    supplierId: MES1_IDS.supplier,
    scopeId: MES1_IDS.scope,
    purchaseOrderRefId: MES1_IDS.purchaseOrder,
    feedstockLotId: MES1_IDS.feedstockLotId,
    feedstockContainerId: MES1_IDS.feedstockContainerId,
    travelerInstanceId: null,
    operationInstanceId: null,
    commodity: 'POWDER_FEEDSTOCK',
    processFamily: 'COLD_SPRAY',
    state: 'RELEASED',
    receivedQuantity: 25,
    quantityUnit: 'kg',
    receivedAt: '2026-01-02T00:00:00.000Z',
    recordHoldState: 'RELEASED',
    physicalQuarantineState: 'RELEASED',
    certificateReviewState: 'ACCEPTED',
    inspectionDisposition: 'PASS',
    markingKnown: true,
    marking: { synthetic: true },
    visibility: { labels: ['SYNTHETIC'] },
    erpInventoryMutation: false,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

function greenEquipment() {
  const bundle = createMes2aPumpCoverMasterBundle();
  return {
    equipment: [bundle.equipment],
    guns: [bundle.gun],
    nozzles: [bundle.nozzle],
    fixtures: [bundle.fixture],
    tooling: [bundle.tooling],
    metrology: [bundle.instrument],
    methods: [bundle.method],
    openHolds: [],
    adapterObservations: [
      {
        id: 'adapter-observation-old-fallback',
        adapterKind: 'PROCESS_CONTROLLER',
        externalId: 'RUN-SYN-HN-0000',
        sourceShape: 'SPRAYMANAGER_SHAPED',
        status: 'OK',
        fallbackMode: 'SIMULATED',
        observedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'adapter-observation-green',
        adapterKind: 'PROCESS_CONTROLLER',
        externalId: 'RUN-SYN-HN-0001',
        sourceShape: 'SPRAYMANAGER_SHAPED',
        status: 'OK',
        fallbackMode: 'NONE',
        observedAt: '2026-01-02T00:00:00.000Z',
      },
    ],
  };
}

function greenProject(overrides: Partial<MesCommandProjectRead> = {}): MesCommandProjectRead {
  return {
    projectId: SYNTHETIC_PROJECT_ID,
    projectLabel: 'Synthetic Industrial PumpCover',
    supplierStatus: fulfilled([statusRow()]),
    receipts: fulfilled([receipt()]),
    competency: fulfilled({
      rows: [
        {
          personId: '0190f0e5-0000-7000-a000-000000000001',
          scopeRevisionId: '0190f0e5-0000-7000-a000-000000000002',
          status: 'ACTIVE',
          blocked: false,
          blockReason: null,
        },
      ],
    }),
    equipment: fulfilled(greenEquipment()),
    ...overrides,
  };
}

function blockedProject(projectId = SYNTHETIC_PROJECT_ID): MesCommandProjectRead {
  const equipment = greenEquipment();
  return greenProject({
    projectId,
    projectLabel: `Blocked project ${projectId}`,
    receipts: fulfilled([]),
    competency: fulfilled({
      rows: [
        {
          personId: '0190f0e5-0000-7000-a000-000000000003',
          scopeRevisionId: '0190f0e5-0000-7000-a000-000000000004',
          status: 'EXPIRED',
          blocked: true,
          blockReason: 'STALE_QUALIFICATION',
        },
      ],
    }),
    equipment: fulfilled({
      ...equipment,
      equipment: [{ ...equipment.equipment[0]!, lifecycleState: 'OUT_OF_SERVICE' }],
      methods: [],
      openHolds: [
        {
          id: 'hold-open',
          assetId: equipment.fixtures[0]!.id,
          assetDisplayId: equipment.fixtures[0]!.displayId,
          state: 'OPEN',
          reason: 'Synthetic workholding verification failure.',
        },
      ],
      adapterObservations: [
        {
          id: 'adapter-observation-fallback',
          adapterKind: 'PROCESS_CONTROLLER',
          externalId: 'RUN-SYN-HN-0002',
          sourceShape: 'SPRAYMANAGER_SHAPED',
          status: 'OK',
          fallbackMode: 'SIMULATED',
          observedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
    }),
  });
}

function metric(rollup: ReturnType<typeof deriveMesCommandRollup>, key: string) {
  return rollup.metrics.find((candidate) => candidate.key === key)!;
}

describe('MES command rollup', () => {
  it('distinguishes no active traveler scope from a successful zero', () => {
    const rollup = deriveMesCommandRollup([]);

    expect(rollup.projectCount).toBe(0);
    expect(rollup.metrics).toHaveLength(3);
    expect(rollup.metrics.every((candidate) => candidate.state === 'NO_SCOPE')).toBe(true);
    expect(rollup.metrics.every((candidate) => candidate.count === 0)).toBe(true);
    expect(rollup.attention).toEqual([]);
  });

  it('reports ready only when every pack has affirmative project-scoped evidence', () => {
    const rollup = deriveMesCommandRollup([greenProject()]);

    expect(rollup.metrics.map(({ key, count, state }) => ({ key, count, state }))).toEqual([
      { key: 'supplier', count: 0, state: 'READY' },
      { key: 'competency', count: 0, state: 'READY' },
      { key: 'equipment', count: 0, state: 'READY' },
    ]);
    expect(rollup.attention).toEqual([]);
  });

  it('surfaces supplier, stale-qualification, lifecycle, hold, method, and adapter blockers', () => {
    const rollup = deriveMesCommandRollup([blockedProject()]);

    expect(metric(rollup, 'supplier')).toMatchObject({ count: 1, state: 'BLOCKED' });
    expect(metric(rollup, 'competency')).toMatchObject({ count: 1, state: 'BLOCKED' });
    expect(metric(rollup, 'equipment')).toMatchObject({ count: 4, state: 'BLOCKED' });
    expect(rollup.attention.map((row) => row.state)).toEqual(
      expect.arrayContaining([
        'SUPPLIER ACTIVE · NO RECEIPT',
        'STALE_QUALIFICATION',
        'OUT_OF_SERVICE',
        'OPEN HOLD',
        'METHOD UNRELEASED',
        'SIMULATED',
      ]),
    );
  });

  it('withholds only the unavailable pack while preserving known blockers elsewhere', () => {
    const read = blockedProject();
    const rollup = deriveMesCommandRollup([
      { ...read, supplierStatus: rejected(), equipment: fulfilled(greenEquipment()) },
    ]);

    expect(metric(rollup, 'supplier')).toMatchObject({ count: null, state: 'UNAVAILABLE' });
    expect(metric(rollup, 'competency')).toMatchObject({ count: 1, state: 'BLOCKED' });
    expect(metric(rollup, 'equipment')).toMatchObject({ count: 0, state: 'READY' });
  });

  it('aggregates multiple traveler projects deterministically', () => {
    const secondProjectId = '0190f0e5-0000-7000-a000-000000000099';
    const rollup = deriveMesCommandRollup([greenProject(), blockedProject(secondProjectId)]);

    expect(rollup.projectCount).toBe(2);
    expect(metric(rollup, 'supplier').count).toBe(1);
    expect(metric(rollup, 'competency').count).toBe(1);
    expect(metric(rollup, 'equipment').count).toBe(4);
    expect(rollup.attention.every((row) => row.href.includes('projectId='))).toBe(true);
  });
});
