// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 Seed
 * Purpose: Idempotent synthetic pump-cover supplier-quality admission seed.
 */

import {
  MES1_DISPLAY,
  MES1_IDS,
  MES1_CONTRACT_VERSION,
  assertSyntheticMes1Names,
  hashCanonicalJson,
  mes1DefaultVisibility,
  type Mes1MaterialRelease,
  type Mes1QualityReceipt,
  type Mes1Supplier,
  type Mes1SupplierScope,
} from '@forgeops/shared';

import type { MesSupplierStore } from './mes-supplier.store';

export const MES1_SEED_ACTOR = Object.freeze({
  personId: '0190f0e5-0000-7000-a000-0000000000a1',
  sessionId: '0190f0e5-0000-7000-a000-0000000000a2',
});

const SEED_OBSERVED_AT = '2026-08-28T16:00:00.000Z';
const SEED_EFFECTIVE_AT = '2026-01-01T00:00:00.000Z';
const SEED_EXPIRES_AT = '2027-12-31T23:59:59.000Z';
const SEED_DIGEST = 'a'.repeat(64);

export type Mes1SeedResult = {
  supplier: Mes1Supplier;
  scope: Mes1SupplierScope;
  negativeSupplier: Mes1Supplier;
  receipt: Mes1QualityReceipt;
  release: Mes1MaterialRelease;
};

export async function seedMes1PumpCoverSupplierQuality(input: {
  store: MesSupplierStore;
  organizationId: string;
  projectId: string;
  actorPersonId?: string;
  actorSessionId?: string;
}): Promise<Mes1SeedResult> {
  assertSyntheticMes1Names([
    MES1_DISPLAY.supplier,
    MES1_DISPLAY.supplierNegative,
    MES1_DISPLAY.purchaseOrder,
    MES1_DISPLAY.receipt,
    MES1_DISPLAY.certificate,
    MES1_DISPLAY.inspection,
    MES1_DISPLAY.release,
    MES1_DISPLAY.powderLot,
    MES1_DISPLAY.feedstockLotDisplay,
    'SYN-POWDER-SUPPLIER-HN',
    'SYN-POWDER-SITE-HN',
    'SYN-SUSPENDED-SUPPLIER-HN',
    'SYN-SUSPENDED-SITE-HN',
  ]);

  const actorPersonId = input.actorPersonId ?? MES1_SEED_ACTOR.personId;
  const actorSessionId = input.actorSessionId ?? MES1_SEED_ACTOR.sessionId;
  const visibility = mes1DefaultVisibility();

  const existingPositiveDetail = await input.store.loadSupplier(
    input.organizationId,
    MES1_IDS.supplier,
  );
  const existingNegativeDetail = await input.store.loadSupplier(
    input.organizationId,
    MES1_IDS.supplierNegative,
  );
  const existingPositive = existingPositiveDetail?.supplier ?? null;
  const existingNegative = existingNegativeDetail?.supplier ?? null;
  const existingDetail = await input.store.loadReceiptDetail(
    input.organizationId,
    MES1_IDS.receipt,
  );
  if (existingPositive && existingNegative && existingDetail?.releases[0]) {
    const scope = existingDetail.scope;
    return {
      supplier: existingPositive,
      scope,
      negativeSupplier: existingNegative,
      receipt: existingDetail.receipt,
      release: existingDetail.releases[0],
    };
  }

  const supplier =
    existingPositive ??
    (await input.store.createSupplier({
      organizationId: input.organizationId,
      projectId: input.projectId,
      supplierId: MES1_IDS.supplier,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-supplier-positive',
      requestFingerprint: hashCanonicalJson({
        displayId: MES1_DISPLAY.supplier,
        state: 'APPROVED',
      }),
      request: {
        displayId: MES1_DISPLAY.supplier,
        legalName: 'SYN-POWDER-SUPPLIER-HN',
        siteName: 'SYN-POWDER-SITE-HN',
        initialState: 'APPROVED',
        markingKnown: true,
        marking: visibility.marking,
      },
    }));
  if (!supplier) throw new Error('MES1 seed failed to create approved supplier.');

  let negativeSupplier = existingNegative;
  if (!negativeSupplier) {
    negativeSupplier = await input.store.createSupplier({
      organizationId: input.organizationId,
      projectId: input.projectId,
      supplierId: MES1_IDS.supplierNegative,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-supplier-negative',
      requestFingerprint: hashCanonicalJson({
        displayId: MES1_DISPLAY.supplierNegative,
        state: 'APPROVED',
      }),
      request: {
        displayId: MES1_DISPLAY.supplierNegative,
        legalName: 'SYN-SUSPENDED-SUPPLIER-HN',
        siteName: 'SYN-SUSPENDED-SITE-HN',
        initialState: 'APPROVED',
        markingKnown: true,
        marking: visibility.marking,
      },
    });
    if (!negativeSupplier) throw new Error('MES1 seed failed to create negative supplier.');
  }
  if (negativeSupplier.state !== 'SUSPENDED') {
    const suspended = await input.store.transitionSupplier({
      organizationId: input.organizationId,
      supplierId: negativeSupplier.id,
      transitionId: '0190f0e5-0000-7000-a000-000000000203',
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-supplier-negative-suspend',
      requestFingerprint: hashCanonicalJson({
        supplierId: negativeSupplier.id,
        toState: 'SUSPENDED',
      }),
      request: {
        toState: 'SUSPENDED',
        rationale: 'Synthetic suspended supplier for fail-closed MES1 proofs.',
        authority: 'SYN-MES1-SEED-AUTHORITY',
      },
    });
    if (!suspended) throw new Error('MES1 seed failed to suspend negative supplier.');
    negativeSupplier = suspended.supplier;
  }

  const scope =
    (await input.store.createScope({
      organizationId: input.organizationId,
      supplierId: supplier.id,
      scopeId: MES1_IDS.scope,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-scope-positive',
      requestFingerprint: hashCanonicalJson({
        supplierId: supplier.id,
        commodity: MES1_DISPLAY.commodity,
        processFamily: MES1_DISPLAY.processFamily,
      }),
      request: {
        displayId: 'SCOPE-SYN-HN-POWDER-CS',
        commodity: 'POWDER_FEEDSTOCK',
        processFamily: 'COLD_SPRAY',
        conditions: 'Synthetic cold-spray powder feedstock scope for pump-cover fixture.',
        effectiveAt: SEED_EFFECTIVE_AT,
        expiresAt: SEED_EXPIRES_AT,
        authority: 'SYN-MES1-SEED-AUTHORITY',
        activate: true,
      },
    })) ?? existingDetail?.scope;
  if (!scope) throw new Error('MES1 seed failed to create supplier scope.');

  await input.store.createScope({
    organizationId: input.organizationId,
    supplierId: negativeSupplier.id,
    scopeId: MES1_IDS.scopeNegative,
    actorPersonId,
    actorSessionId,
    idempotencyKey: 'mes1-seed-scope-negative',
    requestFingerprint: hashCanonicalJson({
      supplierId: negativeSupplier.id,
      commodity: MES1_DISPLAY.commodity,
    }),
    request: {
      displayId: 'SCOPE-SYN-HN-NEG-POWDER-CS',
      commodity: 'POWDER_FEEDSTOCK',
      processFamily: 'COLD_SPRAY',
      conditions: 'Synthetic expired/inactive negative scope.',
      effectiveAt: SEED_EFFECTIVE_AT,
      expiresAt: '2026-01-02T00:00:00.000Z',
      authority: 'SYN-MES1-SEED-AUTHORITY',
      activate: true,
    },
  });

  const po =
    (await input.store.observePo({
      organizationId: input.organizationId,
      projectId: input.projectId,
      poRefId: MES1_IDS.purchaseOrder,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-po-ref',
      requestFingerprint: hashCanonicalJson({
        displayId: MES1_DISPLAY.purchaseOrder,
        supplierId: supplier.id,
      }),
      request: {
        displayId: MES1_DISPLAY.purchaseOrder,
        sourceSystem: 'SYNTHETIC_FAKE_ERP',
        externalPoId: 'EXT-PO-SYN-HN-Q-0001',
        externalRevision: 'A',
        supplierId: supplier.id,
        commodity: 'POWDER_FEEDSTOCK',
        processFamily: 'COLD_SPRAY',
        syncStatus: 'CURRENT',
        observedAt: SEED_OBSERVED_AT,
        adapterContractVersion: MES1_CONTRACT_VERSION,
        markingKnown: true,
        marking: visibility.marking,
        erpInventoryMutation: false,
      },
    })) ?? existingDetail?.purchaseOrder;
  if (!po) throw new Error('MES1 seed failed to observe quality PO.');

  const receipt =
    existingDetail?.receipt ??
    (await input.store.createReceipt({
      organizationId: input.organizationId,
      projectId: input.projectId,
      receiptId: MES1_IDS.receipt,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-receipt',
      requestFingerprint: hashCanonicalJson({
        displayId: MES1_DISPLAY.receipt,
        feedstockLotId: MES1_IDS.feedstockLotId,
      }),
      request: {
        displayId: MES1_DISPLAY.receipt,
        supplierId: supplier.id,
        scopeId: scope.id,
        purchaseOrderRefId: po.id,
        feedstockLotId: MES1_IDS.feedstockLotId,
        feedstockContainerId: MES1_IDS.feedstockContainerId,
        travelerInstanceId: null,
        commodity: 'POWDER_FEEDSTOCK',
        processFamily: 'COLD_SPRAY',
        receivedQuantity: 500,
        quantityUnit: 'g',
        receivedAt: SEED_OBSERVED_AT,
        markingKnown: true,
        marking: visibility.marking,
        erpInventoryMutation: false,
      },
    }));
  if (!receipt) throw new Error('MES1 seed failed to create quality receipt.');

  let detail = await input.store.loadReceiptDetail(input.organizationId, receipt.id);
  if (!detail) throw new Error('MES1 seed receipt detail missing after create.');

  if (detail.certificates.length === 0) {
    detail = await input.store.recordCertificate({
      organizationId: input.organizationId,
      receiptId: receipt.id,
      certificateId: MES1_IDS.certificate,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-certificate',
      requestFingerprint: hashCanonicalJson({
        displayId: MES1_DISPLAY.certificate,
        state: 'ACCEPTED',
      }),
      request: {
        displayId: MES1_DISPLAY.certificate,
        certificateType: 'COC',
        state: 'ACCEPTED',
        evidenceDigestSha256: SEED_DIGEST,
        rationale: 'Synthetic CoC accepted for pump-cover powder admission.',
        authority: 'SYN-MES1-SEED-AUTHORITY',
      },
    });
    if (!detail) throw new Error('MES1 seed certificate review failed.');
  }

  if (detail.inspections.length === 0) {
    detail = await input.store.recordInspection({
      organizationId: input.organizationId,
      receiptId: receipt.id,
      inspectionId: MES1_IDS.inspection,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-inspection',
      requestFingerprint: hashCanonicalJson({
        displayId: MES1_DISPLAY.inspection,
        disposition: 'PASS',
      }),
      request: {
        displayId: MES1_DISPLAY.inspection,
        disposition: 'PASS',
        methodId: 'SYN-II-METHOD-001',
        instrumentId: 'SYN-II-INSTRUMENT-001',
        evidenceDigestSha256: SEED_DIGEST,
        resultsSummary: 'Synthetic incoming inspection passed for HN powder lot.',
      },
    });
    if (!detail) throw new Error('MES1 seed inspection failed.');
  }

  if (detail.releases.length === 0) {
    detail = await input.store.releaseReceipt({
      organizationId: input.organizationId,
      receiptId: receipt.id,
      releaseId: MES1_IDS.release,
      actorPersonId,
      actorSessionId,
      idempotencyKey: 'mes1-seed-release',
      requestFingerprint: hashCanonicalJson({
        displayId: MES1_DISPLAY.release,
        disposition: 'AUTHORIZED_RELEASE',
      }),
      request: {
        displayId: MES1_DISPLAY.release,
        disposition: 'AUTHORIZED_RELEASE',
        authority: 'SYN-MES1-SEED-AUTHORITY',
        rationale: 'Synthetic authorized release bound to CS2 SAE 4340 feedstock lot.',
        observedAt: SEED_OBSERVED_AT,
      },
    });
    if (!detail?.releases[0]) throw new Error('MES1 seed material release failed.');
  }

  const release = detail.releases[0];
  if (!release) throw new Error('MES1 seed material release missing after admission.');

  return {
    supplier,
    scope,
    negativeSupplier,
    receipt: detail.receipt,
    release,
  };
}
