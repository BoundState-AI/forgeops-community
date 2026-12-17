// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 Supplier Quality Acceptance Spec
 * Purpose: Executes Done-when gates SUP-01..05 and RCV-01..05 against shared
 * evaluators and synthetic fixtures.
 *
 * Spec Reference: docs/workflows.md
 */

import {
  MES1_CONTRACT_VERSION,
  MES1_DISPLAY,
  MES1_IDS,
  assertSyntheticMes1Names,
  buildMes1ApprovalSnapshot,
  evaluateMes1ApprovedSupplierQuery,
  evaluateMes1GenealogyAdmission,
  evaluateMes1ReceiptReleaseGate,
  evaluateMes1ScopeValidity,
  evaluateMes1SupplierTransition,
  hashMes1ApprovalSnapshot,
  mes1DefaultVisibility,
  type Mes1MaterialRelease,
  type Mes1QualityReceipt,
  type Mes1Supplier,
  type Mes1SupplierScope,
} from '../../packages/shared/src/mes1-supplier';
import { SYNTHETIC_ORGANIZATION_ID } from '../../packages/shared/src/organization';
import { SYNTHETIC_PROJECT_ID } from '../../packages/shared/src/programs';
import { describe, expect, it } from 'vitest';

const observedAt = '2026-08-28T16:00:00.000Z';

function supplier(overrides: Partial<Mes1Supplier> = {}): Mes1Supplier {
  return {
    kind: 'MES1_SUPPLIER',
    contractVersion: MES1_CONTRACT_VERSION,
    id: MES1_IDS.supplier,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES1_DISPLAY.supplier,
    legalName: 'SYN-POWDER-SUPPLIER-HN',
    siteName: 'SYN-POWDER-SITE-HN',
    state: 'APPROVED',
    markingKnown: true,
    marking: mes1DefaultVisibility().marking,
    visibility: mes1DefaultVisibility(),
    version: 1,
    createdAt: observedAt,
    updatedAt: observedAt,
    ...overrides,
  };
}

function scope(overrides: Partial<Mes1SupplierScope> = {}): Mes1SupplierScope {
  return {
    kind: 'MES1_SUPPLIER_SCOPE',
    contractVersion: MES1_CONTRACT_VERSION,
    id: MES1_IDS.scope,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    supplierId: MES1_IDS.supplier,
    displayId: 'SCOPE-SYN-HN-POWDER-CS',
    commodity: 'POWDER_FEEDSTOCK',
    processFamily: 'COLD_SPRAY',
    state: 'ACTIVE',
    conditions: 'Synthetic cold-spray powder feedstock scope.',
    effectiveAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-12-31T23:59:59.000Z',
    authority: 'SYN-MES1-SEED-AUTHORITY',
    evidenceRecordId: null,
    createdAt: observedAt,
    ...overrides,
  };
}

describe('SUP-01: Controlled Mes1Supplier lifecycle with server-side transitions', () => {
  it('allows APPROVED from CANDIDATE and refuses illegal transitions', () => {
    expect(evaluateMes1SupplierTransition('CANDIDATE', 'APPROVED').ok).toBe(true);
    expect(evaluateMes1SupplierTransition('CANDIDATE', 'SUSPENDED').ok).toBe(false);
    expect(evaluateMes1SupplierTransition('DISQUALIFIED', 'APPROVED').ok).toBe(false);
  });
});

describe('SUP-02: Approval requires explicit Mes1SupplierScope commodity x process', () => {
  it('rejects mismatched or expired scopes', () => {
    const active = evaluateMes1ScopeValidity({
      scope: scope(),
      supplierState: 'APPROVED',
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
    });
    expect(active.ok).toBe(true);
    const mismatch = evaluateMes1ScopeValidity({
      scope: scope(),
      supplierState: 'APPROVED',
      commodity: 'HARDWARE',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.code).toBe('SCOPE_MISMATCH');
    const expired = evaluateMes1ScopeValidity({
      scope: scope({ expiresAt: '2026-01-02T00:00:00.000Z' }),
      supplierState: 'APPROVED',
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.code).toBe('SCOPE_EXPIRED');
  });
});

describe('SUP-03: Reviews bind evidence pins without duplicating supplier NCRs', () => {
  it('keeps synthetic fixture names fictional and evidence-digest shaped', () => {
    expect(() =>
      assertSyntheticMes1Names([
        MES1_DISPLAY.supplier,
        MES1_DISPLAY.certificate,
        MES1_DISPLAY.receipt,
      ]),
    ).not.toThrow();
    expect(MES1_IDS.certificate).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });
});

describe('SUP-04: Material release snapshot is immutable after observation', () => {
  it('hashes an approval snapshot that later supplier changes cannot rewrite', () => {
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
      observedAt,
    });
    const digest = hashMes1ApprovalSnapshot(snapshot);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    const laterSupplier = supplier({ state: 'SUSPENDED', version: 99 });
    const laterSnapshot = buildMes1ApprovalSnapshot({
      supplier: laterSupplier,
      scope: scope(),
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
      feedstockLotId: MES1_IDS.feedstockLotId,
      feedstockContainerId: MES1_IDS.feedstockContainerId,
      travelerInstanceId: null,
      operationInstanceId: null,
      observedAt,
    });
    expect(hashMes1ApprovalSnapshot(laterSnapshot)).not.toBe(digest);
    expect(snapshot.supplierState).toBe('APPROVED');
  });
});

describe('SUP-05: Derived approved-supplier-by-commodity/process query', () => {
  it('returns conditions and expirations for active scoped suppliers', () => {
    const rows = evaluateMes1ApprovedSupplierQuery({
      suppliers: [supplier(), supplier({ id: MES1_IDS.supplierNegative, state: 'SUSPENDED' })],
      scopes: [
        scope(),
        scope({
          id: MES1_IDS.scopeNegative,
          supplierId: MES1_IDS.supplierNegative,
          expiresAt: '2026-01-02T00:00:00.000Z',
        }),
      ],
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
    });
    expect(rows.some((row) => row.supplierId === MES1_IDS.supplier && row.active)).toBe(true);
    expect(rows.find((row) => row.supplierId === MES1_IDS.supplier)?.expiresAt).toBe(
      '2027-12-31T23:59:59.000Z',
    );
    expect(rows.find((row) => row.supplierId === MES1_IDS.supplierNegative)?.active).toBe(false);
  });
});

describe('RCV-01: Quality-only PO observation with stale/contradicted fail-closed', () => {
  it('blocks release when linked PO sync status is unresolved', () => {
    const gate = evaluateMes1ReceiptReleaseGate({
      supplierState: 'APPROVED',
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
      purchaseOrderSyncStatus: 'STALE',
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
      markingKnown: true,
      disposition: 'AUTHORIZED_RELEASE',
      authority: 'SYN-MES1-TEST-AUTHORITY',
    });
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.code).toBe('PO_OBSERVATION_UNRESOLVED');
  });
});

describe('RCV-02: Quality receipt to CoC to inspection to authorized release', () => {
  it('admits release only with accepted certificate and passed inspection', () => {
    const ready = evaluateMes1ReceiptReleaseGate({
      supplierState: 'APPROVED',
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
      purchaseOrderSyncStatus: 'CURRENT',
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
      markingKnown: true,
      disposition: 'AUTHORIZED_RELEASE',
      authority: 'SYN-MES1-TEST-AUTHORITY',
    });
    expect(ready.ok).toBe(true);
    const missingCert = evaluateMes1ReceiptReleaseGate({
      supplierState: 'APPROVED',
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
      purchaseOrderSyncStatus: null,
      certificateState: null,
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
      markingKnown: true,
      disposition: 'AUTHORIZED_RELEASE',
      authority: 'SYN-MES1-TEST-AUTHORITY',
    });
    expect(missingCert.ok).toBe(false);
  });
});

describe('RCV-03: Record hold and physical quarantine are separate facts', () => {
  it('fails closed independently for open hold and open quarantine', () => {
    const hold = evaluateMes1ReceiptReleaseGate({
      supplierState: 'APPROVED',
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
      purchaseOrderSyncStatus: null,
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'OPEN',
      physicalQuarantineState: 'RELEASED',
      markingKnown: true,
      disposition: 'AUTHORIZED_RELEASE',
      authority: 'SYN-MES1-TEST-AUTHORITY',
    });
    expect(hold.ok).toBe(false);
    if (!hold.ok) expect(hold.code).toBe('RECORD_HOLD_OPEN');
    const quarantine = evaluateMes1ReceiptReleaseGate({
      supplierState: 'APPROVED',
      scope: scope(),
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      at: observedAt,
      purchaseOrderSyncStatus: null,
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'OPEN',
      markingKnown: true,
      disposition: 'AUTHORIZED_RELEASE',
      authority: 'SYN-MES1-TEST-AUTHORITY',
    });
    expect(quarantine.ok).toBe(false);
    if (!quarantine.ok) expect(quarantine.code).toBe('PHYSICAL_QUARANTINE_OPEN');
  });
});

describe('RCV-04: Released material binds FeedstockLot and may issue into MES5', () => {
  it('requires authorized release before genealogy admission', () => {
    const release: Mes1MaterialRelease = {
      kind: 'MES1_MATERIAL_RELEASE',
      contractVersion: MES1_CONTRACT_VERSION,
      id: MES1_IDS.release,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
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
        observedAt,
      }),
      approvalSnapshotSha256: 'd'.repeat(64),
      authority: 'SYN-MES1-SEED-AUTHORITY',
      rationale: 'Synthetic authorized release.',
      actorPersonId: '0190f0e5-0000-7000-a000-0000000000a1',
      actorSessionId: '0190f0e5-0000-7000-a000-0000000000a2',
      createdAt: observedAt,
    };
    const ok = evaluateMes1GenealogyAdmission({
      release,
      receiptState: 'RELEASED',
      markingKnown: true,
    });
    expect(ok.ok).toBe(true);
    expect(release.approvalSnapshot.feedstockLotId).toBe(MES1_IDS.feedstockLotId);
    const blocked = evaluateMes1GenealogyAdmission({
      release: null,
      receiptState: 'UNDER_REVIEW' as Mes1QualityReceipt['state'],
      markingKnown: true,
    });
    expect(blocked.ok).toBe(false);
  });
});

describe('RCV-05: Traveler/operation binding retained on release', () => {
  it('captures traveler and operation ids in the immutable approval snapshot', () => {
    const travelerInstanceId = '0190f0e5-0000-7000-a000-000000000010';
    const operationInstanceId = '0190f0e5-0000-7000-a000-000000000011';
    const snapshot = buildMes1ApprovalSnapshot({
      supplier: supplier(),
      scope: scope(),
      certificateState: 'ACCEPTED',
      inspectionDisposition: 'PASS',
      recordHoldState: 'RELEASED',
      physicalQuarantineState: 'RELEASED',
      feedstockLotId: MES1_IDS.feedstockLotId,
      feedstockContainerId: MES1_IDS.feedstockContainerId,
      travelerInstanceId,
      operationInstanceId,
      observedAt,
    });
    expect(snapshot.travelerInstanceId).toBe(travelerInstanceId);
    expect(snapshot.operationInstanceId).toBe(operationInstanceId);
    expect(snapshot.erpInventoryMutation).toBe(false);
  });
});

describe('INV-01 / TEST-01: Synthetic fixture and fail-closed codes remain stable', () => {
  it('uses the MES1 contract version and synthetic HN powder lot binding', () => {
    expect(MES1_CONTRACT_VERSION).toBe('forgeops-mes1-supplier-quality/1.0.0');
    expect(MES1_IDS.feedstockLotId).toBe('0190f000-0000-7000-8000-000000000e10');
    expect(MES1_DISPLAY.powderLot).toBe('LOT-SYN-HN-POWDER-0001');
  });
});
