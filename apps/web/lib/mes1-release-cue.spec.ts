// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 release cue unit tests
 * Purpose: Covers fail-closed powder admission cue derivation for traveler UX.
 */

import { describe, expect, it } from 'vitest';
import {
  MES1_CONTRACT_VERSION,
  MES1_DISPLAY,
  MES1_IDS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  type Mes1QualityReceipt,
  type Mes1SupplierStatusRow,
} from '@forgeops/shared';

import { deriveMes1PowderReleaseCue } from './mes1-release-cue';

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

describe('MES1: powder release cue', () => {
  it('never claims readiness when reads are unavailable', () => {
    const cue = deriveMes1PowderReleaseCue({ statusRows: null, receipts: null });
    expect(cue.tone).toBe('neutral');
    expect(cue.label).toBe('MES1 READ UNAVAILABLE');
  });

  it('blocks when no active supplier scope exists', () => {
    const cue = deriveMes1PowderReleaseCue({ statusRows: [], receipts: [] });
    expect(cue.tone).toBe('danger');
    expect(cue.label).toBe('NO ACTIVE SUPPLIER SCOPE');
  });

  it('warns when supplier is active but receipt is missing', () => {
    const cue = deriveMes1PowderReleaseCue({
      statusRows: [statusRow()],
      receipts: [],
    });
    expect(cue.tone).toBe('warn');
    expect(cue.supplierDisplayId).toBe(MES1_DISPLAY.supplier);
  });

  it('reports ready only for a released powder receipt', () => {
    const cue = deriveMes1PowderReleaseCue({
      statusRows: [statusRow()],
      receipts: [receipt()],
    });
    expect(cue.tone).toBe('ok');
    expect(cue.label).toBe('POWDER ADMISSION READY');
    expect(cue.receiptDisplayId).toBe(MES1_DISPLAY.receipt);
  });

  it('treats rejected receipts as danger', () => {
    const cue = deriveMes1PowderReleaseCue({
      statusRows: [statusRow()],
      receipts: [receipt({ state: 'REJECTED' })],
    });
    expect(cue.tone).toBe('danger');
    expect(cue.receiptState).toBe('REJECTED');
  });
});
