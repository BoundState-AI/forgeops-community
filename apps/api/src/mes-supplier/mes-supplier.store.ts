// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 store contract
 * Purpose: Defines the atomic persistence boundary for supplier quality
 * admission and the quality receiving spine.
 */

import type {
  Mes1CertificateReviewRequest,
  Mes1CreateReceiptRequest,
  Mes1CreateScopeRequest,
  Mes1CreateSupplierRequest,
  Mes1HoldRequest,
  Mes1InspectionRequest,
  Mes1MaterialRelease,
  Mes1ObservePoRequest,
  Mes1QualityPoRef,
  Mes1QualityReceipt,
  Mes1ReceiptDetail,
  Mes1ReleaseRequest,
  Mes1Supplier,
  Mes1SupplierScope,
  Mes1SupplierStatusRow,
  Mes1SupplierTransition,
  Mes1TransitionSupplierRequest,
} from '@forgeops/shared';

export const MES_SUPPLIER_STORE = Symbol('MES_SUPPLIER_STORE');

export type MesSupplierMutationContext = {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
};

export type Mes1SupplierDetail = {
  supplier: Mes1Supplier;
  scopes: Mes1SupplierScope[];
  transitions: Mes1SupplierTransition[];
};

export interface MesSupplierStore {
  listSuppliers(organizationId: string, projectId?: string): Promise<Mes1Supplier[]>;
  loadSupplier(organizationId: string, supplierId: string): Promise<Mes1SupplierDetail | null>;
  listSupplierStatus(
    organizationId: string,
    projectId: string,
    commodity: Mes1SupplierScope['commodity'],
    processFamily: Mes1SupplierScope['processFamily'],
    at: string,
  ): Promise<Mes1SupplierStatusRow[]>;
  listReceipts(organizationId: string, projectId: string): Promise<Mes1QualityReceipt[]>;
  loadReceiptDetail(organizationId: string, receiptId: string): Promise<Mes1ReceiptDetail | null>;
  assertReleasedForLot(
    organizationId: string,
    feedstockLotId: string,
  ): Promise<Mes1MaterialRelease | null>;
  requiresReleasedReceiptForLot(organizationId: string, feedstockLotId: string): Promise<boolean>;

  createSupplier(
    params: MesSupplierMutationContext & {
      projectId: string;
      supplierId: string;
      request: Mes1CreateSupplierRequest;
    },
  ): Promise<Mes1Supplier | null>;

  transitionSupplier(
    params: MesSupplierMutationContext & {
      supplierId: string;
      transitionId: string;
      request: Mes1TransitionSupplierRequest;
    },
  ): Promise<{ supplier: Mes1Supplier; transition: Mes1SupplierTransition } | null>;

  createScope(
    params: MesSupplierMutationContext & {
      supplierId: string;
      scopeId: string;
      request: Mes1CreateScopeRequest;
    },
  ): Promise<Mes1SupplierScope | null>;

  observePo(
    params: MesSupplierMutationContext & {
      projectId: string;
      poRefId: string;
      request: Mes1ObservePoRequest;
    },
  ): Promise<Mes1QualityPoRef | null>;

  createReceipt(
    params: MesSupplierMutationContext & {
      projectId: string;
      receiptId: string;
      request: Mes1CreateReceiptRequest;
    },
  ): Promise<Mes1QualityReceipt | null>;

  recordCertificate(
    params: MesSupplierMutationContext & {
      receiptId: string;
      certificateId: string;
      request: Mes1CertificateReviewRequest;
    },
  ): Promise<Mes1ReceiptDetail | null>;

  recordInspection(
    params: MesSupplierMutationContext & {
      receiptId: string;
      inspectionId: string;
      request: Mes1InspectionRequest;
    },
  ): Promise<Mes1ReceiptDetail | null>;

  recordHold(
    params: MesSupplierMutationContext & {
      receiptId: string;
      holdId: string;
      request: Mes1HoldRequest;
    },
  ): Promise<Mes1ReceiptDetail | null>;

  releaseReceipt(
    params: MesSupplierMutationContext & {
      receiptId: string;
      releaseId: string;
      request: Mes1ReleaseRequest;
    },
  ): Promise<Mes1ReceiptDetail | null>;
}
