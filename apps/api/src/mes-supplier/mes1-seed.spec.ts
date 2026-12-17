// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 Seed Spec
 * Purpose: Verifies synthetic MES1 fixture names and idempotent seed helper shape.
 */

import {
  MES1_DISPLAY,
  MES1_IDS,
  assertSyntheticMes1Names,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { MesSupplierStore } from './mes-supplier.store';
import { seedMes1PumpCoverSupplierQuality } from './mes1-seed';

describe('MES1 synthetic seed helpers', () => {
  it('rejects realistic company strings in fixture names', () => {
    expect(() => assertSyntheticMes1Names(['NASA Materials Lab'])).toThrow(/fictional/i);
    expect(() => assertSyntheticMes1Names([MES1_DISPLAY.supplier])).not.toThrow();
  });

  it('returns existing seeded receipt release without re-creating', async () => {
    const supplier = {
      id: MES1_IDS.supplier,
      displayId: MES1_DISPLAY.supplier,
      state: 'APPROVED',
    };
    const negative = {
      id: MES1_IDS.supplierNegative,
      displayId: MES1_DISPLAY.supplierNegative,
      state: 'SUSPENDED',
    };
    const scope = {
      id: MES1_IDS.scope,
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
    };
    const receipt = {
      id: MES1_IDS.receipt,
      feedstockLotId: MES1_IDS.feedstockLotId,
      state: 'RELEASED',
    };
    const release = {
      id: MES1_IDS.release,
      disposition: 'AUTHORIZED_RELEASE',
    };
    const store: Pick<
      MesSupplierStore,
      | 'loadSupplier'
      | 'loadReceiptDetail'
      | 'createSupplier'
      | 'createScope'
      | 'observePo'
      | 'createReceipt'
      | 'recordCertificate'
      | 'recordInspection'
      | 'releaseReceipt'
      | 'listSupplierStatus'
      | 'transitionSupplier'
    > = {
      loadSupplier: vi
        .fn()
        .mockResolvedValueOnce({ supplier, scopes: [scope], transitions: [] })
        .mockResolvedValueOnce({ supplier: negative, scopes: [], transitions: [] }),
      loadReceiptDetail: vi.fn().mockResolvedValue({
        receipt,
        supplier,
        scope,
        purchaseOrder: { id: MES1_IDS.purchaseOrder },
        certificates: [{ id: MES1_IDS.certificate }],
        inspections: [{ id: MES1_IDS.inspection }],
        holds: [],
        releases: [release],
      }),
      createSupplier: vi.fn(),
      createScope: vi.fn(),
      observePo: vi.fn(),
      createReceipt: vi.fn(),
      recordCertificate: vi.fn(),
      recordInspection: vi.fn(),
      releaseReceipt: vi.fn(),
      listSupplierStatus: vi.fn(),
      transitionSupplier: vi.fn(),
    };

    const result = await seedMes1PumpCoverSupplierQuality({
      store: store as MesSupplierStore,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
    });

    expect(result.supplier.id).toBe(MES1_IDS.supplier);
    expect(result.negativeSupplier.state).toBe('SUSPENDED');
    expect(result.release.id).toBe(MES1_IDS.release);
    expect(result.receipt.feedstockLotId).toBe(MES1_IDS.feedstockLotId);
    expect(store.createSupplier).not.toHaveBeenCalled();
    expect(store.releaseReceipt).not.toHaveBeenCalled();
  });
});
