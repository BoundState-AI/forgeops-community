// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 release readiness cue
 * Purpose: Pure, browser-safe helpers that turn supplier-status and receipt
 * projections into a read-only powder-admission cue for the traveler surface.
 *
 * Spec Reference: docs/plans/MES1_SUPPLIER_QUALITY.md §4.6
 */

import {
  MES1_DISPLAY,
  type Mes1QualityReceipt,
  type Mes1SupplierStatusRow,
} from '@forgeops/shared';

import type { Tone } from '../components/cockpit/tone';

export type Mes1ReleaseCue = {
  readonly tone: Tone;
  readonly label: string;
  readonly detail: string;
  readonly supplierDisplayId: string | null;
  readonly receiptDisplayId: string | null;
  readonly receiptState: string | null;
};

/**
 * Derives a fail-closed MES1 powder-admission cue. Unknown / empty inputs never
 * claim readiness — they surface as unavailable or blocked.
 */
export function deriveMes1PowderReleaseCue(input: {
  readonly statusRows: readonly Mes1SupplierStatusRow[] | null;
  readonly receipts: readonly Mes1QualityReceipt[] | null;
  readonly powderLotDisplayId?: string;
}): Mes1ReleaseCue {
  const powderLot = input.powderLotDisplayId ?? MES1_DISPLAY.powderLot;

  if (input.statusRows === null || input.receipts === null) {
    return {
      tone: 'neutral',
      label: 'MES1 READ UNAVAILABLE',
      detail:
        'Supplier-status or receipt projection could not be read. Powder admission is not inferred.',
      supplierDisplayId: null,
      receiptDisplayId: null,
      receiptState: null,
    };
  }

  const active = input.statusRows.filter((row) => row.active);
  const primary =
    active.find((row) => row.supplierDisplayId === MES1_DISPLAY.supplier) ?? active[0] ?? null;

  const powderReceipts = input.receipts.filter(
    (receipt) => receipt.commodity === 'POWDER_FEEDSTOCK' && receipt.processFamily === 'COLD_SPRAY',
  );
  const seeded =
    powderReceipts.find((receipt) => receipt.displayId === MES1_DISPLAY.receipt) ??
    powderReceipts[0] ??
    null;

  if (!primary) {
    return {
      tone: 'danger',
      label: 'NO ACTIVE SUPPLIER SCOPE',
      detail: `No active POWDER_FEEDSTOCK × COLD_SPRAY supplier scope for ${powderLot}. Genealogy issue/consume must fail closed.`,
      supplierDisplayId: null,
      receiptDisplayId: seeded?.displayId ?? null,
      receiptState: seeded?.state ?? null,
    };
  }

  if (!seeded) {
    return {
      tone: 'warn',
      label: 'SUPPLIER ACTIVE · NO RECEIPT',
      detail: `${primary.supplierDisplayId} is in scope, but no powder quality receipt is readable. Admission remains blocked until receipt release.`,
      supplierDisplayId: primary.supplierDisplayId,
      receiptDisplayId: null,
      receiptState: null,
    };
  }

  if (seeded.state === 'RELEASED') {
    return {
      tone: 'ok',
      label: 'POWDER ADMISSION READY',
      detail: `${seeded.displayId} is RELEASED under ${primary.supplierDisplayId}. Lot cue ${powderLot} may bind into MES5 when genealogy ISSUE is authorized.`,
      supplierDisplayId: primary.supplierDisplayId,
      receiptDisplayId: seeded.displayId,
      receiptState: seeded.state,
    };
  }

  if (seeded.state === 'REJECTED' || seeded.state === 'RETURNED') {
    return {
      tone: 'danger',
      label: `RECEIPT ${seeded.state}`,
      detail: `${seeded.displayId} is ${seeded.state}. Powder cannot enter genealogy.`,
      supplierDisplayId: primary.supplierDisplayId,
      receiptDisplayId: seeded.displayId,
      receiptState: seeded.state,
    };
  }

  return {
    tone: 'warn',
    label: `RECEIPT ${seeded.state}`,
    detail: `${seeded.displayId} is ${seeded.state} (cert ${seeded.certificateReviewState ?? 'none'} · II ${seeded.inspectionDisposition ?? 'none'} · hold ${seeded.recordHoldState} · quarantine ${seeded.physicalQuarantineState}). Release required before genealogy ISSUE.`,
    supplierDisplayId: primary.supplierDisplayId,
    receiptDisplayId: seeded.displayId,
    receiptState: seeded.state,
  };
}
