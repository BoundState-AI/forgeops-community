// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 Supplier Quality contract tests
 * Purpose: Property and unit coverage for supplier transitions, scope
 * validity, release gates, hold separation, and approved-status queries.
 */

import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';

import {
  MES1_COMMODITIES,
  MES1_DISPLAY,
  MES1_IDS,
  MES1_PROCESS_FAMILIES,
  assertSyntheticMes1Names,
  applyMes1HoldAction,
  buildMes1ApprovalSnapshot,
  evaluateMes1ApprovedSupplierQuery,
  evaluateMes1CertificateGate,
  evaluateMes1GenealogyAdmission,
  evaluateMes1InspectionGate,
  evaluateMes1PoObservation,
  evaluateMes1ReceiptReleaseGate,
  evaluateMes1ScopeValidity,
  evaluateMes1SupplierTransition,
  hashMes1ApprovalSnapshot,
  mes1DefaultVisibility,
  type Mes1FailureCode,
  type Mes1MaterialRelease,
  type Mes1Result,
  type Mes1Supplier,
  type Mes1SupplierScope,
  type Mes1SupplierState,
} from './mes1-supplier';

const AT = '2026-08-29T12:00:00.000Z';

function failureCode<T>(result: Mes1Result<T>): Mes1FailureCode {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('Expected the MES1 evaluator to fail closed.');
  return result.code;
}

function scope(overrides: Partial<Mes1SupplierScope> = {}): Mes1SupplierScope {
  return {
    kind: 'MES1_SUPPLIER_SCOPE',
    contractVersion: 'forgeops-mes1-supplier-quality/1.0.0',
    id: MES1_IDS.scope,
    organizationId: '0190f0e5-0000-7000-a000-000000000001',
    projectId: '0190f0e5-0000-7000-a000-000000000090',
    supplierId: MES1_IDS.supplier,
    displayId: 'SCOPE-SYN-HN-POWDER-CS',
    commodity: 'POWDER_FEEDSTOCK',
    processFamily: 'COLD_SPRAY',
    state: 'ACTIVE',
    conditions: 'Synthetic industrial pump-cover powder only.',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    authority: 'QUALITY_ENGINEER',
    evidenceRecordId: null,
    createdAt: AT,
    ...overrides,
  };
}

function supplier(state: Mes1SupplierState = 'APPROVED'): Mes1Supplier {
  return {
    kind: 'MES1_SUPPLIER',
    contractVersion: 'forgeops-mes1-supplier-quality/1.0.0',
    id: MES1_IDS.supplier,
    organizationId: '0190f0e5-0000-7000-a000-000000000001',
    projectId: '0190f0e5-0000-7000-a000-000000000090',
    displayId: MES1_DISPLAY.supplier,
    legalName: 'Synthetic Industrial Powder Supplier',
    siteName: 'SYN-SITE-HN-01',
    state,
    markingKnown: true,
    marking: { taxonomyVersion: 'synthetic/1' },
    visibility: { productionReleaseState: 'NOT_AUTHORIZED' },
    version: 1,
    createdAt: AT,
    updatedAt: AT,
  };
}

function materialRelease(): Mes1MaterialRelease {
  return {
    kind: 'MES1_MATERIAL_RELEASE',
    contractVersion: 'forgeops-mes1-supplier-quality/1.0.0',
    id: MES1_IDS.release,
    organizationId: supplier().organizationId,
    projectId: supplier().projectId,
    receiptId: MES1_IDS.receipt,
    displayId: MES1_DISPLAY.release,
    disposition: 'AUTHORIZED_RELEASE',
    approvalSnapshot: buildMes1ApprovalSnapshot({
      supplier: supplier(),
      scope: scope(),
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
      feedstockLotId: MES1_IDS.feedstockLotId,
      feedstockContainerId: MES1_IDS.feedstockContainerId,
      travelerInstanceId: null,
      operationInstanceId: null,
      observedAt: AT,
    }),
    approvalSnapshotSha256: 'a'.repeat(64),
    authority: 'QUALITY_ENGINEER',
    rationale: 'Synthetic release for pump-cover powder.',
    actorPersonId: '0190f0e5-0000-7000-a000-000000000101',
    actorSessionId: '0190f0e5-0000-7000-a000-000000000102',
    createdAt: AT,
  };
}

describe('M1: MES1 supplier transitions', () => {
  it('allows approved paths and rejects illegal edges', () => {
    expect(evaluateMes1SupplierTransition('CANDIDATE', 'APPROVED').ok).toBe(true);
    expect(evaluateMes1SupplierTransition('APPROVED', 'SUSPENDED').ok).toBe(true);
    expect(evaluateMes1SupplierTransition('DISQUALIFIED', 'APPROVED').ok).toBe(false);
    expect(evaluateMes1SupplierTransition('APPROVED', 'APPROVED').ok).toBe(false);
  });

  it('property: disqualified never leaves the terminal set', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          'CANDIDATE',
          'APPROVED',
          'CONDITIONAL',
          'SUSPENDED',
          'DISQUALIFIED',
        ) as fc.Arbitrary<Mes1SupplierState>,
        (to) => {
          const result = evaluateMes1SupplierTransition('DISQUALIFIED', to);
          expect(result.ok).toBe(false);
        },
      ),
    );
  });
});

describe('M1: MES1 scope and release gates', () => {
  it('fails closed on suspended, expired, mismatched, and missing cert/inspection/hold', () => {
    expect(
      failureCode(
        evaluateMes1ScopeValidity({
          scope: scope(),
          supplierState: 'SUSPENDED',
          commodity: 'POWDER_FEEDSTOCK',
          processFamily: 'COLD_SPRAY',
          at: AT,
        }),
      ),
    ).toBe('SUPPLIER_SUSPENDED');

    expect(
      failureCode(
        evaluateMes1ScopeValidity({
          scope: scope({ expiresAt: '2026-01-02T00:00:00.000Z' }),
          supplierState: 'APPROVED',
          commodity: 'POWDER_FEEDSTOCK',
          processFamily: 'COLD_SPRAY',
          at: AT,
        }),
      ),
    ).toBe('SCOPE_EXPIRED');

    expect(
      failureCode(
        evaluateMes1ScopeValidity({
          scope: scope(),
          supplierState: 'APPROVED',
          commodity: 'HARDWARE',
          processFamily: 'COLD_SPRAY',
          at: AT,
        }),
      ),
    ).toBe('SCOPE_MISMATCH');

    const base = {
      supplierState: 'APPROVED' as const,
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK' as const,
      processFamily: 'COLD_SPRAY' as const,
      at: AT,
      purchaseOrderSyncStatus: 'CURRENT' as const,
      certificateState: 'ACCEPTED' as const,
      inspectionDisposition: 'PASS' as const,
      recordHoldState: 'RELEASED' as const,
      physicalQuarantineState: 'RELEASED' as const,
      markingKnown: true,
      disposition: 'AUTHORIZED_RELEASE' as const,
      authority: 'QUALITY_ENGINEER',
    };

    expect(evaluateMes1ReceiptReleaseGate(base).ok).toBe(true);
    expect(failureCode(evaluateMes1ReceiptReleaseGate({ ...base, certificateState: null }))).toBe(
      'CERTIFICATE_INCOMPLETE',
    );
    expect(
      failureCode(evaluateMes1ReceiptReleaseGate({ ...base, inspectionDisposition: 'FAIL' })),
    ).toBe('INCOMING_INSPECTION_FAIL');
    expect(failureCode(evaluateMes1ReceiptReleaseGate({ ...base, recordHoldState: 'OPEN' }))).toBe(
      'RECORD_HOLD_OPEN',
    );
    expect(
      failureCode(evaluateMes1ReceiptReleaseGate({ ...base, physicalQuarantineState: 'OPEN' })),
    ).toBe('PHYSICAL_QUARANTINE_OPEN');
    expect(
      failureCode(evaluateMes1ReceiptReleaseGate({ ...base, purchaseOrderSyncStatus: 'STALE' })),
    ).toBe('PO_OBSERVATION_UNRESOLVED');
    expect(failureCode(evaluateMes1ReceiptReleaseGate({ ...base, markingKnown: false }))).toBe(
      'UNKNOWN_MARKING',
    );
  });

  it('classifies every supplier, scope-time, PO, certificate, and inspection failure', () => {
    const validityInput = {
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK' as const,
      processFamily: 'COLD_SPRAY' as const,
      at: AT,
    };

    expect(
      failureCode(evaluateMes1ScopeValidity({ ...validityInput, supplierState: 'CANDIDATE' })),
    ).toBe('SUPPLIER_NOT_APPROVED');
    expect(
      failureCode(evaluateMes1ScopeValidity({ ...validityInput, supplierState: 'DISQUALIFIED' })),
    ).toBe('SUPPLIER_DISQUALIFIED');
    expect(
      failureCode(
        evaluateMes1ScopeValidity({
          ...validityInput,
          supplierState: 'APPROVED',
          scope: scope({ state: 'REVOKED' }),
        }),
      ),
    ).toBe('SCOPE_INACTIVE');
    expect(
      failureCode(
        evaluateMes1ScopeValidity({ ...validityInput, supplierState: 'APPROVED', at: 'unknown' }),
      ),
    ).toBe('UNKNOWN_IDENTITY');
    expect(
      failureCode(
        evaluateMes1ScopeValidity({
          ...validityInput,
          supplierState: 'APPROVED',
          scope: scope({ effectiveAt: '2026-09-01T00:00:00.000Z' }),
        }),
      ),
    ).toBe('SCOPE_INACTIVE');
    expect(
      evaluateMes1ScopeValidity({
        ...validityInput,
        supplierState: 'CONDITIONAL',
        scope: scope({ expiresAt: null }),
      }).ok,
    ).toBe(true);

    expect(failureCode(evaluateMes1PoObservation('CURRENT', true))).toBe('ERP_WRITE_FORBIDDEN');
    expect(evaluateMes1PoObservation('RESOLVED', false).ok).toBe(true);
    expect(failureCode(evaluateMes1CertificateGate('REJECTED'))).toBe('CERTIFICATE_REJECTED');
    expect(failureCode(evaluateMes1InspectionGate('INCOMPLETE'))).toBe(
      'INCOMING_INSPECTION_INCOMPLETE',
    );
  });

  it('keeps record hold and physical quarantine independent', () => {
    const placedHold = applyMes1HoldAction({
      holdKind: 'RECORD_HOLD',
      action: 'PLACE',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
    });
    expect(placedHold.ok && placedHold.value).toEqual({
      recordHoldState: 'OPEN',
      physicalQuarantineState: 'RELEASED',
    });

    const placedQuarantine = applyMes1HoldAction({
      holdKind: 'PHYSICAL_QUARANTINE',
      action: 'PLACE',
      recordHoldState: 'OPEN',
      physicalQuarantineState: 'RELEASED',
    });
    expect(placedQuarantine.ok && placedQuarantine.value).toEqual({
      recordHoldState: 'OPEN',
      physicalQuarantineState: 'OPEN',
    });

    expect(
      failureCode(
        applyMes1HoldAction({
          holdKind: 'RECORD_HOLD',
          action: 'PLACE',
          recordHoldState: 'OPEN',
          physicalQuarantineState: 'RELEASED',
        }),
      ),
    ).toBe('INVALID_TRANSITION');
    expect(
      failureCode(
        applyMes1HoldAction({
          holdKind: 'RECORD_HOLD',
          action: 'RELEASE',
          recordHoldState: 'RELEASED',
          physicalQuarantineState: 'OPEN',
        }),
      ),
    ).toBe('INVALID_TRANSITION');
    expect(
      failureCode(
        applyMes1HoldAction({
          holdKind: 'PHYSICAL_QUARANTINE',
          action: 'PLACE',
          recordHoldState: 'RELEASED',
          physicalQuarantineState: 'OPEN',
        }),
      ),
    ).toBe('INVALID_TRANSITION');
    expect(
      failureCode(
        applyMes1HoldAction({
          holdKind: 'PHYSICAL_QUARANTINE',
          action: 'RELEASE',
          recordHoldState: 'OPEN',
          physicalQuarantineState: 'RELEASED',
        }),
      ),
    ).toBe('INVALID_TRANSITION');

    expect(
      applyMes1HoldAction({
        holdKind: 'RECORD_HOLD',
        action: 'RELEASE',
        recordHoldState: 'OPEN',
        physicalQuarantineState: 'OPEN',
      }),
    ).toMatchObject({
      ok: true,
      value: { recordHoldState: 'RELEASED', physicalQuarantineState: 'OPEN' },
    });
    expect(
      applyMes1HoldAction({
        holdKind: 'PHYSICAL_QUARANTINE',
        action: 'RELEASE',
        recordHoldState: 'OPEN',
        physicalQuarantineState: 'OPEN',
      }),
    ).toMatchObject({
      ok: true,
      value: { recordHoldState: 'OPEN', physicalQuarantineState: 'RELEASED' },
    });
  });

  it('rejects release authority, ERP mutation, and invalid scope before downstream gates', () => {
    const base = {
      supplierState: 'APPROVED' as const,
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK' as const,
      processFamily: 'COLD_SPRAY' as const,
      at: AT,
      purchaseOrderSyncStatus: null,
      certificateState: null,
      inspectionDisposition: null,
      recordHoldState: 'OPEN' as const,
      physicalQuarantineState: 'OPEN' as const,
      markingKnown: true,
      disposition: 'AUTHORIZED_REJECT' as const,
      authority: 'QUALITY_ENGINEER',
    };

    expect(
      failureCode(evaluateMes1ReceiptReleaseGate({ ...base, erpInventoryMutation: true })),
    ).toBe('ERP_WRITE_FORBIDDEN');
    expect(failureCode(evaluateMes1ReceiptReleaseGate({ ...base, authority: '  ' }))).toBe(
      'RELEASE_AUTHORITY_MISSING',
    );
    expect(
      failureCode(
        evaluateMes1ReceiptReleaseGate({
          ...base,
          scope: scope({ state: 'EXPIRED' }),
        }),
      ),
    ).toBe('SCOPE_INACTIVE');
    expect(evaluateMes1ReceiptReleaseGate(base).ok).toBe(true);
  });

  it('hashes approval snapshots stably', () => {
    const snapshot = buildMes1ApprovalSnapshot({
      supplier: supplier(),
      scope: scope(),
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
      feedstockLotId: MES1_IDS.feedstockLotId,
      feedstockContainerId: MES1_IDS.feedstockContainerId,
      travelerInstanceId: null,
      operationInstanceId: null,
      observedAt: AT,
    });
    expect(hashMes1ApprovalSnapshot(snapshot)).toBe(hashMes1ApprovalSnapshot(snapshot));
    expect(hashMes1ApprovalSnapshot(snapshot)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('M1: MES1 approved supplier query and genealogy admission', () => {
  it('returns active approved scopes for commodity/process', () => {
    const secondSupplier = {
      ...supplier('CONDITIONAL'),
      id: MES1_IDS.supplierNegative,
      displayId: 'SUP-SYN-A-SECOND',
    };
    const rows = evaluateMes1ApprovedSupplierQuery({
      suppliers: [supplier('APPROVED'), secondSupplier],
      scopes: [
        scope(),
        scope({ id: MES1_IDS.scopeNegative, supplierId: MES1_IDS.supplierNegative }),
        scope({ id: MES1_IDS.receipt, commodity: 'HARDWARE' }),
        scope({
          id: '0190f0e5-0000-7000-a000-000000000213',
          supplierId: '0190f0e5-0000-7000-a000-000000000203',
          displayId: 'SCOPE-SYN-HN-ORPHAN',
        }),
      ],
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: AT,
    });
    expect(rows.some((row) => row.supplierDisplayId === MES1_DISPLAY.supplier && row.active)).toBe(
      true,
    );
    expect(rows.map((row) => row.supplierDisplayId)).toEqual([
      secondSupplier.displayId,
      MES1_DISPLAY.supplier,
    ]);
    expect(rows.map((row) => row.scopeId)).not.toContain('0190f0e5-0000-7000-a000-000000000213');
  });

  it('blocks genealogy without authorized release', () => {
    expect(
      failureCode(
        evaluateMes1GenealogyAdmission({
          release: null,
          receiptState: 'UNDER_REVIEW',
          markingKnown: true,
        }),
      ),
    ).toBe('RECEIPT_NOT_RELEASED');

    const release = materialRelease();

    expect(
      evaluateMes1GenealogyAdmission({
        release,
        receiptState: 'RELEASED',
        markingKnown: true,
      }).ok,
    ).toBe(true);
  });

  it('fails genealogy closed for unknown marking, rejected state, and ERP mutation', () => {
    const release = materialRelease();
    expect(
      failureCode(
        evaluateMes1GenealogyAdmission({
          release,
          receiptState: 'RELEASED',
          markingKnown: false,
        }),
      ),
    ).toBe('UNKNOWN_MARKING');
    for (const receiptState of ['REJECTED', 'RETURNED'] as const) {
      expect(
        failureCode(evaluateMes1GenealogyAdmission({ release, receiptState, markingKnown: true })),
      ).toBe('RECEIPT_REJECTED');
    }
    const mutationRelease = {
      ...release,
      approvalSnapshot: { ...release.approvalSnapshot, erpInventoryMutation: true },
    } as unknown as Mes1MaterialRelease;
    expect(
      failureCode(
        evaluateMes1GenealogyAdmission({
          release: mutationRelease,
          receiptState: 'RELEASED',
          markingKnown: true,
        }),
      ),
    ).toBe('ERP_WRITE_FORBIDDEN');
  });

  it('rejects realistic company strings in fixtures', () => {
    expect(() => assertSyntheticMes1Names([MES1_DISPLAY.supplier, 'SYN-SITE-HN-01'])).not.toThrow();
    expect(() => assertSyntheticMes1Names(['NASA Powder Works'])).toThrow(/fictional/);
    expect(() => assertSyntheticMes1Names(['Unmarked Powder Works'])).toThrow(/synthetic marker/);
    expect(() => assertSyntheticMes1Names(['POWDER_FEEDSTOCK', 'COLD_SPRAY'])).not.toThrow();
    expect(mes1DefaultVisibility()).toMatchObject({ productionReleaseState: 'NOT_AUTHORIZED' });
  });

  it('property: commodity/process vocabulary stays closed', () => {
    expect(MES1_COMMODITIES).toContain('POWDER_FEEDSTOCK');
    expect(MES1_PROCESS_FAMILIES).toContain('COLD_SPRAY');
    fc.assert(
      fc.property(fc.constantFrom(...MES1_COMMODITIES), (commodity) => {
        expect(commodity.length).toBeGreaterThan(0);
      }),
    );
  });
});
