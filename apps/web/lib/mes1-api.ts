// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 supplier-quality API
 * Purpose: Keeps MES1 supplier and receiving reads/writes server-only, typed,
 * and bound to the authenticated ForgeOps session.
 *
 * Spec Reference: docs/plans/MES1_SUPPLIER_QUALITY.md §4.5–§4.6
 */

import 'server-only';

import {
  Mes1CertificateReviewRequestSchema,
  Mes1CertificateReviewSchema,
  Mes1CreateReceiptRequestSchema,
  Mes1CreateScopeRequestSchema,
  Mes1CreateSupplierRequestSchema,
  Mes1HoldRequestSchema,
  Mes1IncomingInspectionSchema,
  Mes1InspectionRequestSchema,
  Mes1MaterialReleaseSchema,
  Mes1ObservePoRequestSchema,
  Mes1QualityPoRefSchema,
  Mes1QualityReceiptSchema,
  Mes1ReceiptDetailSchema,
  Mes1ReceiptHoldSchema,
  Mes1ReleaseRequestSchema,
  Mes1SupplierSchema,
  Mes1SupplierScopeSchema,
  Mes1SupplierStatusRowSchema,
  Mes1SupplierTransitionSchema,
  Mes1TransitionSupplierRequestSchema,
  type Mes1CertificateReviewRequest,
  type Mes1CreateReceiptRequest,
  type Mes1CreateScopeRequest,
  type Mes1CreateSupplierRequest,
  type Mes1HoldRequest,
  type Mes1InspectionRequest,
  type Mes1ObservePoRequest,
  type Mes1ReleaseRequest,
  type Mes1TransitionSupplierRequest,
} from '@forgeops/shared';
import { z } from 'zod';

import { apiRequest } from './forgeops-api';

function pathSegment(value: string): string {
  return encodeURIComponent(value);
}

function withProject(path: string, projectId?: string): string {
  return projectId === undefined ? path : `${path}?projectId=${pathSegment(projectId)}`;
}

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value.length > 0) {
      search.set(key, value);
    }
  }
  const encoded = search.toString();
  return encoded.length === 0 ? path : `${path}?${encoded}`;
}

export const Mes1SupplierDetailSchema = z.object({
  supplier: Mes1SupplierSchema,
  scopes: z.array(Mes1SupplierScopeSchema),
  transitions: z.array(Mes1SupplierTransitionSchema),
});
export type Mes1SupplierDetail = z.infer<typeof Mes1SupplierDetailSchema>;

export async function listSuppliers(sessionToken: string, projectId?: string) {
  return z
    .array(Mes1SupplierSchema)
    .parse(await apiRequest(withProject('/mes/suppliers', projectId), sessionToken));
}

export async function getSupplier(sessionToken: string, supplierId: string) {
  return Mes1SupplierDetailSchema.parse(
    await apiRequest(`/mes/suppliers/${pathSegment(supplierId)}`, sessionToken),
  );
}

export async function createSupplier(
  sessionToken: string,
  projectId: string,
  request: Mes1CreateSupplierRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1CreateSupplierRequestSchema.parse(request);
  return Mes1SupplierSchema.parse(
    await apiRequest(`/mes/projects/${pathSegment(projectId)}/suppliers`, sessionToken, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function transitionSupplier(
  sessionToken: string,
  supplierId: string,
  request: Mes1TransitionSupplierRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1TransitionSupplierRequestSchema.parse(request);
  return Mes1SupplierSchema.parse(
    await apiRequest(`/mes/suppliers/${pathSegment(supplierId)}/transitions`, sessionToken, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function createScope(
  sessionToken: string,
  supplierId: string,
  request: Mes1CreateScopeRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1CreateScopeRequestSchema.parse(request);
  return Mes1SupplierScopeSchema.parse(
    await apiRequest(`/mes/suppliers/${pathSegment(supplierId)}/scopes`, sessionToken, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function supplierStatus(
  sessionToken: string,
  projectId: string,
  query: {
    readonly commodity: 'POWDER_FEEDSTOCK' | 'WIRE_FEEDSTOCK' | 'HARDWARE';
    readonly processFamily: 'COLD_SPRAY' | 'MACHINING' | 'INSPECTION' | 'ASSEMBLY';
    readonly at?: string;
  },
) {
  return z.array(Mes1SupplierStatusRowSchema).parse(
    await apiRequest(
      withQuery(`/mes/projects/${pathSegment(projectId)}/suppliers/status`, {
        commodity: query.commodity,
        process: query.processFamily,
        at: query.at,
      }),
      sessionToken,
    ),
  );
}

export async function observePo(
  sessionToken: string,
  projectId: string,
  request: Mes1ObservePoRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1ObservePoRequestSchema.parse(request);
  return Mes1QualityPoRefSchema.parse(
    await apiRequest(`/mes/projects/${pathSegment(projectId)}/receiving/po-refs`, sessionToken, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function createReceipt(
  sessionToken: string,
  projectId: string,
  request: Mes1CreateReceiptRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1CreateReceiptRequestSchema.parse(request);
  return Mes1QualityReceiptSchema.parse(
    await apiRequest(`/mes/projects/${pathSegment(projectId)}/receiving/receipts`, sessionToken, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function reviewCertificate(
  sessionToken: string,
  receiptId: string,
  request: Mes1CertificateReviewRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1CertificateReviewRequestSchema.parse(request);
  return Mes1CertificateReviewSchema.parse(
    await apiRequest(
      `/mes/receiving/receipts/${pathSegment(receiptId)}/certificates`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'idempotency-key': idempotencyKey },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function recordInspection(
  sessionToken: string,
  receiptId: string,
  request: Mes1InspectionRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1InspectionRequestSchema.parse(request);
  return Mes1IncomingInspectionSchema.parse(
    await apiRequest(
      `/mes/receiving/receipts/${pathSegment(receiptId)}/inspections`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'idempotency-key': idempotencyKey },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function placeHold(
  sessionToken: string,
  receiptId: string,
  request: Mes1HoldRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1HoldRequestSchema.parse(request);
  return Mes1ReceiptHoldSchema.parse(
    await apiRequest(`/mes/receiving/receipts/${pathSegment(receiptId)}/holds`, sessionToken, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function releaseReceipt(
  sessionToken: string,
  receiptId: string,
  request: Mes1ReleaseRequest,
  idempotencyKey: string,
) {
  const parsed = Mes1ReleaseRequestSchema.parse(request);
  return Mes1MaterialReleaseSchema.parse(
    await apiRequest(`/mes/receiving/receipts/${pathSegment(receiptId)}/release`, sessionToken, {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function getReceipt(sessionToken: string, receiptId: string) {
  return Mes1ReceiptDetailSchema.parse(
    await apiRequest(`/mes/receiving/receipts/${pathSegment(receiptId)}`, sessionToken),
  );
}

export async function listReceipts(sessionToken: string, projectId: string) {
  return z
    .array(Mes1QualityReceiptSchema)
    .parse(
      await apiRequest(`/mes/projects/${pathSegment(projectId)}/receiving/receipts`, sessionToken),
    );
}
