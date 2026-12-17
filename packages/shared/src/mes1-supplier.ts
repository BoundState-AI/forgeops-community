// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 Supplier Quality contracts
 * Purpose: Defines controlled supplier masters, scoped approvals, quality-only
 * PO/receipt references, certificate review, incoming inspection, separate
 * record hold vs physical quarantine, and authorized release/rejection gates.
 *
 * MES1 admits material into quality genealogy. It never mutates ERP inventory.
 * Powder pedigree remains CS2; quantity conservation remains MES5.
 *
 * Spec Reference: docs/plans/MES1_SUPPLIER_QUALITY.md; MES-DES-SPEC-001 Rev 0.1 §5.2
 */

import { z } from 'zod';

import { MES0_SYNTHETIC_VISIBILITY } from './mes0';
import { hashCanonicalJson } from './process-assurance';

export const MES1_CONTRACT_VERSION = 'forgeops-mes1-supplier-quality/1.0.0' as const;

const UUID = z.uuid();
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);
const NON_BLANK = (max: number) => z.string().trim().min(1).max(max);

export const Mes1SupplierStateSchema = z.enum([
  'CANDIDATE',
  'APPROVED',
  'CONDITIONAL',
  'SUSPENDED',
  'DISQUALIFIED',
]);
export type Mes1SupplierState = z.infer<typeof Mes1SupplierStateSchema>;

export const Mes1ScopeStateSchema = z.enum(['DRAFT', 'ACTIVE', 'EXPIRED', 'REVOKED', 'SUPERSEDED']);
export type Mes1ScopeState = z.infer<typeof Mes1ScopeStateSchema>;

export const Mes1PoSyncStatusSchema = z.enum([
  'CURRENT',
  'STALE',
  'CONTRADICTED',
  'UNRESOLVED',
  'RESOLVED',
]);
export type Mes1PoSyncStatus = z.infer<typeof Mes1PoSyncStatusSchema>;

export const Mes1ReceiptStateSchema = z.enum([
  'DRAFT',
  'RECEIVED',
  'UNDER_REVIEW',
  'HOLD',
  'QUARANTINED',
  'RELEASED',
  'REJECTED',
  'RETURNED',
]);
export type Mes1ReceiptState = z.infer<typeof Mes1ReceiptStateSchema>;

export const Mes1CertificateReviewStateSchema = z.enum([
  'SUBMITTED',
  'IN_REVIEW',
  'ACCEPTED',
  'REJECTED',
  'WAIVED_WITH_AUTHORITY',
]);
export type Mes1CertificateReviewState = z.infer<typeof Mes1CertificateReviewStateSchema>;

export const Mes1InspectionDispositionSchema = z.enum([
  'PLANNED',
  'IN_PROGRESS',
  'PASS',
  'FAIL',
  'INCOMPLETE',
]);
export type Mes1InspectionDisposition = z.infer<typeof Mes1InspectionDispositionSchema>;

export const Mes1HoldKindSchema = z.enum(['RECORD_HOLD', 'PHYSICAL_QUARANTINE']);
export type Mes1HoldKind = z.infer<typeof Mes1HoldKindSchema>;

export const Mes1HoldActionSchema = z.enum(['PLACE', 'RELEASE']);
export type Mes1HoldAction = z.infer<typeof Mes1HoldActionSchema>;

export const Mes1HoldStateSchema = z.enum(['OPEN', 'RELEASED']);
export type Mes1HoldState = z.infer<typeof Mes1HoldStateSchema>;

export const Mes1ReleaseDispositionSchema = z.enum([
  'AUTHORIZED_RELEASE',
  'AUTHORIZED_REJECT',
  'AUTHORIZED_RETURN',
]);
export type Mes1ReleaseDisposition = z.infer<typeof Mes1ReleaseDispositionSchema>;

export const Mes1FailureCodeSchema = z.enum([
  'SUPPLIER_UNKNOWN',
  'SUPPLIER_NOT_APPROVED',
  'SUPPLIER_SUSPENDED',
  'SUPPLIER_DISQUALIFIED',
  'SCOPE_MISSING',
  'SCOPE_EXPIRED',
  'SCOPE_MISMATCH',
  'SCOPE_INACTIVE',
  'INVALID_TRANSITION',
  'PO_OBSERVATION_UNRESOLVED',
  'RECEIPT_NOT_RELEASED',
  'RECEIPT_REJECTED',
  'CERTIFICATE_INCOMPLETE',
  'CERTIFICATE_REJECTED',
  'INCOMING_INSPECTION_INCOMPLETE',
  'INCOMING_INSPECTION_FAIL',
  'RECORD_HOLD_OPEN',
  'PHYSICAL_QUARANTINE_OPEN',
  'RELEASE_AUTHORITY_MISSING',
  'STALE_EVIDENCE',
  'UNKNOWN_IDENTITY',
  'UNKNOWN_MARKING',
  'ERP_WRITE_FORBIDDEN',
  'IDEMPOTENCY_KEY_REUSED',
  'CROSS_TENANT',
  'UNAUTHORIZED_ACTOR',
]);
export type Mes1FailureCode = z.infer<typeof Mes1FailureCodeSchema>;

export type Mes1Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: Mes1FailureCode; readonly message: string };

function ok<T>(value: T): Mes1Result<T> {
  return { ok: true, value };
}

function fail<T>(code: Mes1FailureCode, message: string): Mes1Result<T> {
  return { ok: false, code, message };
}

export const MES1_DISPLAY = Object.freeze({
  supplier: 'SUP-SYN-HN-0001',
  supplierNegative: 'SUP-SYN-HN-0002',
  commodity: 'POWDER_FEEDSTOCK',
  processFamily: 'COLD_SPRAY',
  purchaseOrder: 'PO-SYN-HN-Q-0001',
  receipt: 'RCV-SYN-HN-0001',
  certificate: 'COC-SYN-HN-0001',
  inspection: 'II-SYN-HN-0001',
  release: 'REL-SYN-HN-0001',
  powderLot: 'LOT-SYN-HN-POWDER-0001',
  feedstockLotDisplay: 'SYN-LOT-4340',
  feedstockContainerDisplay: 'SYN-LOT-4340-C1',
});

export const MES1_IDS = Object.freeze({
  supplier: '0190f0e5-0000-7000-a000-000000000201',
  supplierNegative: '0190f0e5-0000-7000-a000-000000000202',
  scope: '0190f0e5-0000-7000-a000-000000000211',
  scopeNegative: '0190f0e5-0000-7000-a000-000000000212',
  purchaseOrder: '0190f0e5-0000-7000-a000-000000000221',
  receipt: '0190f0e5-0000-7000-a000-000000000231',
  certificate: '0190f0e5-0000-7000-a000-000000000241',
  inspection: '0190f0e5-0000-7000-a000-000000000251',
  release: '0190f0e5-0000-7000-a000-000000000261',
  /** Existing CS2 SAE 4340 feedstock lot used by MES5 bind. */
  feedstockLotId: '0190f000-0000-7000-8000-000000000e10',
  feedstockContainerId: '0190f000-0000-7000-8000-000000000e20',
});

export const MES1_COMMODITIES = Object.freeze(['POWDER_FEEDSTOCK', 'WIRE_FEEDSTOCK', 'HARDWARE']);
export const MES1_PROCESS_FAMILIES = Object.freeze([
  'COLD_SPRAY',
  'MACHINING',
  'INSPECTION',
  'ASSEMBLY',
]);

const Mes1CommoditySchema = z.enum(['POWDER_FEEDSTOCK', 'WIRE_FEEDSTOCK', 'HARDWARE']);
const Mes1ProcessFamilySchema = z.enum(['COLD_SPRAY', 'MACHINING', 'INSPECTION', 'ASSEMBLY']);

export const Mes1SupplierSchema = z.object({
  kind: z.literal('MES1_SUPPLIER'),
  contractVersion: z.literal(MES1_CONTRACT_VERSION),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  displayId: NON_BLANK(80),
  legalName: NON_BLANK(160),
  siteName: NON_BLANK(160),
  state: Mes1SupplierStateSchema,
  markingKnown: z.boolean(),
  marking: z.unknown(),
  visibility: z.unknown(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Mes1Supplier = z.infer<typeof Mes1SupplierSchema>;

export const Mes1SupplierScopeSchema = z.object({
  kind: z.literal('MES1_SUPPLIER_SCOPE'),
  contractVersion: z.literal(MES1_CONTRACT_VERSION),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  supplierId: UUID,
  displayId: NON_BLANK(80),
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  state: Mes1ScopeStateSchema,
  conditions: NON_BLANK(2000).nullable(),
  effectiveAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  authority: NON_BLANK(500),
  evidenceRecordId: UUID.nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type Mes1SupplierScope = z.infer<typeof Mes1SupplierScopeSchema>;

export const Mes1SupplierTransitionSchema = z.object({
  kind: z.literal('MES1_SUPPLIER_TRANSITION'),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  supplierId: UUID,
  fromState: Mes1SupplierStateSchema,
  toState: Mes1SupplierStateSchema,
  rationale: NON_BLANK(2000),
  authority: NON_BLANK(500),
  actorPersonId: UUID,
  actorSessionId: UUID,
  evidenceDigestSha256: SHA256.nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type Mes1SupplierTransition = z.infer<typeof Mes1SupplierTransitionSchema>;

export const Mes1QualityPoRefSchema = z.object({
  kind: z.literal('MES1_QUALITY_PO_REF'),
  contractVersion: z.literal(MES1_CONTRACT_VERSION),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  displayId: NON_BLANK(80),
  sourceSystem: NON_BLANK(80),
  externalPoId: NON_BLANK(120),
  externalRevision: NON_BLANK(40),
  supplierId: UUID,
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  syncStatus: Mes1PoSyncStatusSchema,
  observedAt: z.iso.datetime({ offset: true }),
  observationDigestSha256: SHA256,
  adapterContractVersion: NON_BLANK(80),
  markingKnown: z.boolean(),
  marking: z.unknown(),
  erpInventoryMutation: z.literal(false),
  createdAt: z.iso.datetime({ offset: true }),
});
export type Mes1QualityPoRef = z.infer<typeof Mes1QualityPoRefSchema>;

export const Mes1QualityReceiptSchema = z.object({
  kind: z.literal('MES1_QUALITY_RECEIPT'),
  contractVersion: z.literal(MES1_CONTRACT_VERSION),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  displayId: NON_BLANK(80),
  supplierId: UUID,
  scopeId: UUID,
  purchaseOrderRefId: UUID.nullable(),
  feedstockLotId: UUID.nullable(),
  feedstockContainerId: UUID.nullable(),
  travelerInstanceId: UUID.nullable(),
  operationInstanceId: UUID.nullable(),
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  state: Mes1ReceiptStateSchema,
  receivedQuantity: z.number().finite().positive(),
  quantityUnit: NON_BLANK(20),
  receivedAt: z.iso.datetime({ offset: true }),
  recordHoldState: Mes1HoldStateSchema,
  physicalQuarantineState: Mes1HoldStateSchema,
  certificateReviewState: Mes1CertificateReviewStateSchema.nullable(),
  inspectionDisposition: Mes1InspectionDispositionSchema.nullable(),
  markingKnown: z.boolean(),
  marking: z.unknown(),
  visibility: z.unknown(),
  erpInventoryMutation: z.literal(false),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Mes1QualityReceipt = z.infer<typeof Mes1QualityReceiptSchema>;

export const Mes1CertificateReviewSchema = z.object({
  kind: z.literal('MES1_CERTIFICATE_REVIEW'),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  receiptId: UUID,
  displayId: NON_BLANK(80),
  certificateType: z.enum(['COC', 'COA', 'OTHER']),
  state: Mes1CertificateReviewStateSchema,
  evidenceRecordId: UUID.nullable(),
  documentRevisionId: UUID.nullable(),
  evidenceDigestSha256: SHA256,
  rationale: NON_BLANK(2000),
  authority: NON_BLANK(500).nullable(),
  actorPersonId: UUID,
  actorSessionId: UUID,
  createdAt: z.iso.datetime({ offset: true }),
});
export type Mes1CertificateReview = z.infer<typeof Mes1CertificateReviewSchema>;

export const Mes1IncomingInspectionSchema = z.object({
  kind: z.literal('MES1_INCOMING_INSPECTION'),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  receiptId: UUID,
  displayId: NON_BLANK(80),
  disposition: Mes1InspectionDispositionSchema,
  methodId: NON_BLANK(120).nullable(),
  instrumentId: NON_BLANK(120).nullable(),
  evidenceRecordId: UUID.nullable(),
  evidenceDigestSha256: SHA256.nullable(),
  resultsSummary: NON_BLANK(2000),
  actorPersonId: UUID,
  actorSessionId: UUID,
  createdAt: z.iso.datetime({ offset: true }),
});
export type Mes1IncomingInspection = z.infer<typeof Mes1IncomingInspectionSchema>;

export const Mes1ReceiptHoldSchema = z.object({
  kind: z.literal('MES1_RECEIPT_HOLD'),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  receiptId: UUID,
  holdKind: Mes1HoldKindSchema,
  action: Mes1HoldActionSchema,
  rationale: NON_BLANK(2000),
  actorPersonId: UUID,
  actorSessionId: UUID,
  createdAt: z.iso.datetime({ offset: true }),
});
export type Mes1ReceiptHold = z.infer<typeof Mes1ReceiptHoldSchema>;

export const Mes1ApprovalSnapshotSchema = z.object({
  kind: z.literal('MES1_APPROVAL_SNAPSHOT'),
  contractVersion: z.literal(MES1_CONTRACT_VERSION),
  supplierId: UUID,
  supplierDisplayId: NON_BLANK(80),
  supplierState: Mes1SupplierStateSchema,
  scopeId: UUID,
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  scopeExpiresAt: z.iso.datetime({ offset: true }).nullable(),
  observedAt: z.iso.datetime({ offset: true }),
  certificateState: Mes1CertificateReviewStateSchema,
  inspectionDisposition: Mes1InspectionDispositionSchema,
  recordHoldState: Mes1HoldStateSchema,
  physicalQuarantineState: Mes1HoldStateSchema,
  feedstockLotId: UUID.nullable(),
  feedstockContainerId: UUID.nullable(),
  travelerInstanceId: UUID.nullable(),
  operationInstanceId: UUID.nullable(),
  erpInventoryMutation: z.literal(false),
});
export type Mes1ApprovalSnapshot = z.infer<typeof Mes1ApprovalSnapshotSchema>;

export const Mes1MaterialReleaseSchema = z.object({
  kind: z.literal('MES1_MATERIAL_RELEASE'),
  contractVersion: z.literal(MES1_CONTRACT_VERSION),
  id: UUID,
  organizationId: UUID,
  projectId: UUID,
  receiptId: UUID,
  displayId: NON_BLANK(80),
  disposition: Mes1ReleaseDispositionSchema,
  approvalSnapshot: Mes1ApprovalSnapshotSchema,
  approvalSnapshotSha256: SHA256,
  authority: NON_BLANK(500),
  rationale: NON_BLANK(2000),
  actorPersonId: UUID,
  actorSessionId: UUID,
  createdAt: z.iso.datetime({ offset: true }),
});
export type Mes1MaterialRelease = z.infer<typeof Mes1MaterialReleaseSchema>;

export const Mes1CreateSupplierRequestSchema = z.object({
  displayId: NON_BLANK(80),
  legalName: NON_BLANK(160),
  siteName: NON_BLANK(160),
  initialState: z.enum(['CANDIDATE', 'APPROVED', 'CONDITIONAL']).default('CANDIDATE'),
  marking: z.unknown().optional(),
  markingKnown: z.boolean().default(true),
});
export type Mes1CreateSupplierRequest = z.infer<typeof Mes1CreateSupplierRequestSchema>;

export const Mes1TransitionSupplierRequestSchema = z.object({
  toState: Mes1SupplierStateSchema,
  rationale: NON_BLANK(2000),
  authority: NON_BLANK(500),
  evidenceDigestSha256: SHA256.nullable().optional(),
});
export type Mes1TransitionSupplierRequest = z.infer<typeof Mes1TransitionSupplierRequestSchema>;

export const Mes1CreateScopeRequestSchema = z.object({
  displayId: NON_BLANK(80),
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  conditions: NON_BLANK(2000).nullable().optional(),
  effectiveAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
  authority: NON_BLANK(500),
  evidenceRecordId: UUID.nullable().optional(),
  activate: z.boolean().default(true),
});
export type Mes1CreateScopeRequest = z.infer<typeof Mes1CreateScopeRequestSchema>;

export const Mes1ObservePoRequestSchema = z.object({
  displayId: NON_BLANK(80),
  sourceSystem: NON_BLANK(80),
  externalPoId: NON_BLANK(120),
  externalRevision: NON_BLANK(40),
  supplierId: UUID,
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  syncStatus: Mes1PoSyncStatusSchema.default('CURRENT'),
  observedAt: z.iso.datetime({ offset: true }),
  adapterContractVersion: NON_BLANK(80).default(MES1_CONTRACT_VERSION),
  marking: z.unknown().optional(),
  markingKnown: z.boolean().default(true),
  erpInventoryMutation: z.literal(false).default(false),
});
export type Mes1ObservePoRequest = z.infer<typeof Mes1ObservePoRequestSchema>;

export const Mes1CreateReceiptRequestSchema = z.object({
  displayId: NON_BLANK(80),
  supplierId: UUID,
  scopeId: UUID,
  purchaseOrderRefId: UUID.nullable().optional(),
  feedstockLotId: UUID.nullable().optional(),
  feedstockContainerId: UUID.nullable().optional(),
  travelerInstanceId: UUID.nullable().optional(),
  operationInstanceId: UUID.nullable().optional(),
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  receivedQuantity: z.number().finite().positive(),
  quantityUnit: NON_BLANK(20),
  receivedAt: z.iso.datetime({ offset: true }),
  marking: z.unknown().optional(),
  markingKnown: z.boolean().default(true),
  erpInventoryMutation: z.literal(false).default(false),
});
export type Mes1CreateReceiptRequest = z.infer<typeof Mes1CreateReceiptRequestSchema>;

export const Mes1CertificateReviewRequestSchema = z.object({
  displayId: NON_BLANK(80),
  certificateType: z.enum(['COC', 'COA', 'OTHER']).default('COC'),
  state: z.enum(['ACCEPTED', 'REJECTED', 'WAIVED_WITH_AUTHORITY', 'IN_REVIEW', 'SUBMITTED']),
  evidenceRecordId: UUID.nullable().optional(),
  documentRevisionId: UUID.nullable().optional(),
  evidenceDigestSha256: SHA256,
  rationale: NON_BLANK(2000),
  authority: NON_BLANK(500).nullable().optional(),
});
export type Mes1CertificateReviewRequest = z.infer<typeof Mes1CertificateReviewRequestSchema>;

export const Mes1InspectionRequestSchema = z.object({
  displayId: NON_BLANK(80),
  disposition: Mes1InspectionDispositionSchema,
  methodId: NON_BLANK(120).nullable().optional(),
  instrumentId: NON_BLANK(120).nullable().optional(),
  evidenceRecordId: UUID.nullable().optional(),
  evidenceDigestSha256: SHA256.nullable().optional(),
  resultsSummary: NON_BLANK(2000),
});
export type Mes1InspectionRequest = z.infer<typeof Mes1InspectionRequestSchema>;

export const Mes1HoldRequestSchema = z.object({
  holdKind: Mes1HoldKindSchema,
  action: Mes1HoldActionSchema,
  rationale: NON_BLANK(2000),
});
export type Mes1HoldRequest = z.infer<typeof Mes1HoldRequestSchema>;

export const Mes1ReleaseRequestSchema = z.object({
  displayId: NON_BLANK(80),
  disposition: Mes1ReleaseDispositionSchema,
  authority: NON_BLANK(500),
  rationale: NON_BLANK(2000),
  observedAt: z.iso.datetime({ offset: true }),
});
export type Mes1ReleaseRequest = z.infer<typeof Mes1ReleaseRequestSchema>;

export const Mes1SupplierStatusQuerySchema = z.object({
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  at: z.iso.datetime({ offset: true }).optional(),
});
export type Mes1SupplierStatusQuery = z.infer<typeof Mes1SupplierStatusQuerySchema>;

export const Mes1SupplierStatusRowSchema = z.object({
  supplierId: UUID,
  supplierDisplayId: NON_BLANK(80),
  supplierState: Mes1SupplierStateSchema,
  scopeId: UUID,
  scopeDisplayId: NON_BLANK(80),
  commodity: Mes1CommoditySchema,
  processFamily: Mes1ProcessFamilySchema,
  conditions: NON_BLANK(2000).nullable(),
  effectiveAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  active: z.boolean(),
});
export type Mes1SupplierStatusRow = z.infer<typeof Mes1SupplierStatusRowSchema>;

export const Mes1ReceiptDetailSchema = z.object({
  receipt: Mes1QualityReceiptSchema,
  supplier: Mes1SupplierSchema,
  scope: Mes1SupplierScopeSchema,
  purchaseOrder: Mes1QualityPoRefSchema.nullable(),
  certificates: z.array(Mes1CertificateReviewSchema),
  inspections: z.array(Mes1IncomingInspectionSchema),
  holds: z.array(Mes1ReceiptHoldSchema),
  releases: z.array(Mes1MaterialReleaseSchema),
});
export type Mes1ReceiptDetail = z.infer<typeof Mes1ReceiptDetailSchema>;

const ALLOWED_SUPPLIER_TRANSITIONS: Readonly<
  Record<Mes1SupplierState, readonly Mes1SupplierState[]>
> = {
  CANDIDATE: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  APPROVED: ['CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'],
  CONDITIONAL: ['APPROVED', 'SUSPENDED', 'DISQUALIFIED'],
  SUSPENDED: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  DISQUALIFIED: [],
};

export function evaluateMes1SupplierTransition(
  from: Mes1SupplierState,
  to: Mes1SupplierState,
): Mes1Result<Mes1SupplierState> {
  if (from === to) {
    return fail('INVALID_TRANSITION', `Supplier is already ${from}.`);
  }
  if (!ALLOWED_SUPPLIER_TRANSITIONS[from].includes(to)) {
    return fail('INVALID_TRANSITION', `Cannot transition supplier from ${from} to ${to}.`);
  }
  return ok(to);
}

export function evaluateMes1ScopeValidity(input: {
  readonly scope: Pick<
    Mes1SupplierScope,
    'state' | 'commodity' | 'processFamily' | 'effectiveAt' | 'expiresAt'
  >;
  readonly supplierState: Mes1SupplierState;
  readonly commodity: Mes1SupplierScope['commodity'];
  readonly processFamily: Mes1SupplierScope['processFamily'];
  readonly at: string;
}): Mes1Result<true> {
  if (!['APPROVED', 'CONDITIONAL'].includes(input.supplierState)) {
    if (input.supplierState === 'CANDIDATE') {
      return fail('SUPPLIER_NOT_APPROVED', 'Candidate suppliers cannot admit material.');
    }
    if (input.supplierState === 'SUSPENDED') {
      return fail('SUPPLIER_SUSPENDED', 'Suspended suppliers cannot admit material.');
    }
    return fail('SUPPLIER_DISQUALIFIED', 'Disqualified suppliers cannot admit material.');
  }
  if (input.scope.state !== 'ACTIVE') {
    return fail('SCOPE_INACTIVE', `Supplier scope is ${input.scope.state}, not ACTIVE.`);
  }
  if (
    input.scope.commodity !== input.commodity ||
    input.scope.processFamily !== input.processFamily
  ) {
    return fail(
      'SCOPE_MISMATCH',
      'Supplier scope commodity/process does not match the requested receipt.',
    );
  }
  const atMs = Date.parse(input.at);
  if (!Number.isFinite(atMs)) {
    return fail('UNKNOWN_IDENTITY', 'Observation time is indeterminate.');
  }
  if (Date.parse(input.scope.effectiveAt) > atMs) {
    return fail('SCOPE_INACTIVE', 'Supplier scope is not yet effective.');
  }
  if (input.scope.expiresAt !== null && Date.parse(input.scope.expiresAt) <= atMs) {
    return fail('SCOPE_EXPIRED', 'Supplier scope is expired at the observation time.');
  }
  return ok(true);
}

export function evaluateMes1PoObservation(
  syncStatus: Mes1PoSyncStatus,
  erpInventoryMutation: boolean,
): Mes1Result<true> {
  if (erpInventoryMutation) {
    return fail('ERP_WRITE_FORBIDDEN', 'MES1 quality PO refs cannot mutate ERP inventory.');
  }
  if (syncStatus !== 'CURRENT' && syncStatus !== 'RESOLVED') {
    return fail(
      'PO_OBSERVATION_UNRESOLVED',
      `Quality PO observation sync status ${syncStatus} blocks receipt association.`,
    );
  }
  return ok(true);
}

export function evaluateMes1CertificateGate(
  state: Mes1CertificateReviewState | null,
): Mes1Result<true> {
  if (state === null || state === 'SUBMITTED' || state === 'IN_REVIEW') {
    return fail('CERTIFICATE_INCOMPLETE', 'Certificate review is missing or incomplete.');
  }
  if (state === 'REJECTED') {
    return fail('CERTIFICATE_REJECTED', 'Certificate review was rejected.');
  }
  return ok(true);
}

export function evaluateMes1InspectionGate(
  disposition: Mes1InspectionDisposition | null,
): Mes1Result<true> {
  if (
    disposition === null ||
    disposition === 'PLANNED' ||
    disposition === 'IN_PROGRESS' ||
    disposition === 'INCOMPLETE'
  ) {
    return fail('INCOMING_INSPECTION_INCOMPLETE', 'Incoming inspection is missing or incomplete.');
  }
  if (disposition === 'FAIL') {
    return fail('INCOMING_INSPECTION_FAIL', 'Incoming inspection failed.');
  }
  return ok(true);
}

export function evaluateMes1HoldGate(input: {
  readonly recordHoldState: Mes1HoldState;
  readonly physicalQuarantineState: Mes1HoldState;
}): Mes1Result<true> {
  if (input.recordHoldState === 'OPEN') {
    return fail('RECORD_HOLD_OPEN', 'Record hold is open on the receipt.');
  }
  if (input.physicalQuarantineState === 'OPEN') {
    return fail('PHYSICAL_QUARANTINE_OPEN', 'Physical quarantine is open on the receipt.');
  }
  return ok(true);
}

export function applyMes1HoldAction(input: {
  readonly holdKind: Mes1HoldKind;
  readonly action: Mes1HoldAction;
  readonly recordHoldState: Mes1HoldState;
  readonly physicalQuarantineState: Mes1HoldState;
}): Mes1Result<{ recordHoldState: Mes1HoldState; physicalQuarantineState: Mes1HoldState }> {
  if (input.holdKind === 'RECORD_HOLD') {
    if (input.action === 'PLACE' && input.recordHoldState === 'OPEN') {
      return fail('INVALID_TRANSITION', 'Record hold is already open.');
    }
    if (input.action === 'RELEASE' && input.recordHoldState === 'RELEASED') {
      return fail('INVALID_TRANSITION', 'Record hold is already released.');
    }
    return ok({
      recordHoldState: input.action === 'PLACE' ? 'OPEN' : 'RELEASED',
      physicalQuarantineState: input.physicalQuarantineState,
    });
  }
  if (input.action === 'PLACE' && input.physicalQuarantineState === 'OPEN') {
    return fail('INVALID_TRANSITION', 'Physical quarantine is already open.');
  }
  if (input.action === 'RELEASE' && input.physicalQuarantineState === 'RELEASED') {
    return fail('INVALID_TRANSITION', 'Physical quarantine is already released.');
  }
  return ok({
    recordHoldState: input.recordHoldState,
    physicalQuarantineState: input.action === 'PLACE' ? 'OPEN' : 'RELEASED',
  });
}

export function evaluateMes1ReceiptReleaseGate(input: {
  readonly supplierState: Mes1SupplierState;
  readonly scope: Pick<
    Mes1SupplierScope,
    'state' | 'commodity' | 'processFamily' | 'effectiveAt' | 'expiresAt'
  >;
  readonly commodity: Mes1SupplierScope['commodity'];
  readonly processFamily: Mes1SupplierScope['processFamily'];
  readonly at: string;
  readonly purchaseOrderSyncStatus: Mes1PoSyncStatus | null;
  readonly certificateState: Mes1CertificateReviewState | null;
  readonly inspectionDisposition: Mes1InspectionDisposition | null;
  readonly recordHoldState: Mes1HoldState;
  readonly physicalQuarantineState: Mes1HoldState;
  readonly markingKnown: boolean;
  readonly disposition: Mes1ReleaseDisposition;
  readonly authority: string | null | undefined;
  readonly erpInventoryMutation?: boolean;
}): Mes1Result<true> {
  if (input.erpInventoryMutation === true) {
    return fail('ERP_WRITE_FORBIDDEN', 'MES1 release cannot mutate ERP inventory.');
  }
  if (!input.markingKnown) {
    return fail('UNKNOWN_MARKING', 'Receipt marking is unknown; release fails closed.');
  }
  if (!input.authority || input.authority.trim().length === 0) {
    return fail('RELEASE_AUTHORITY_MISSING', 'Release requires recorded authority.');
  }

  const scopeGate = evaluateMes1ScopeValidity({
    scope: input.scope,
    supplierState: input.supplierState,
    commodity: input.commodity,
    processFamily: input.processFamily,
    at: input.at,
  });
  if (!scopeGate.ok) return scopeGate;

  if (input.purchaseOrderSyncStatus !== null) {
    const poGate = evaluateMes1PoObservation(input.purchaseOrderSyncStatus, false);
    if (!poGate.ok) return poGate;
  }

  if (input.disposition === 'AUTHORIZED_RELEASE') {
    const certGate = evaluateMes1CertificateGate(input.certificateState);
    if (!certGate.ok) return certGate;
    const inspectionGate = evaluateMes1InspectionGate(input.inspectionDisposition);
    if (!inspectionGate.ok) return inspectionGate;
    const holdGate = evaluateMes1HoldGate({
      recordHoldState: input.recordHoldState,
      physicalQuarantineState: input.physicalQuarantineState,
    });
    if (!holdGate.ok) return holdGate;
  }

  return ok(true);
}

export function buildMes1ApprovalSnapshot(input: {
  readonly supplier: Pick<Mes1Supplier, 'id' | 'displayId' | 'state'>;
  readonly scope: Pick<Mes1SupplierScope, 'id' | 'commodity' | 'processFamily' | 'expiresAt'>;
  readonly certificateState: Mes1CertificateReviewState;
  readonly inspectionDisposition: Mes1InspectionDisposition;
  readonly recordHoldState: Mes1HoldState;
  readonly physicalQuarantineState: Mes1HoldState;
  readonly feedstockLotId: string | null;
  readonly feedstockContainerId: string | null;
  readonly travelerInstanceId: string | null;
  readonly operationInstanceId: string | null;
  readonly observedAt: string;
}): Mes1ApprovalSnapshot {
  return {
    kind: 'MES1_APPROVAL_SNAPSHOT',
    contractVersion: MES1_CONTRACT_VERSION,
    supplierId: input.supplier.id,
    supplierDisplayId: input.supplier.displayId,
    supplierState: input.supplier.state,
    scopeId: input.scope.id,
    commodity: input.scope.commodity,
    processFamily: input.scope.processFamily,
    scopeExpiresAt: input.scope.expiresAt,
    observedAt: input.observedAt,
    certificateState: input.certificateState,
    inspectionDisposition: input.inspectionDisposition,
    recordHoldState: input.recordHoldState,
    physicalQuarantineState: input.physicalQuarantineState,
    feedstockLotId: input.feedstockLotId,
    feedstockContainerId: input.feedstockContainerId,
    travelerInstanceId: input.travelerInstanceId,
    operationInstanceId: input.operationInstanceId,
    erpInventoryMutation: false,
  };
}

export function hashMes1ApprovalSnapshot(snapshot: Mes1ApprovalSnapshot): string {
  return hashCanonicalJson(snapshot);
}

export function evaluateMes1ApprovedSupplierQuery(input: {
  readonly suppliers: readonly Mes1Supplier[];
  readonly scopes: readonly Mes1SupplierScope[];
  readonly commodity: Mes1SupplierScope['commodity'];
  readonly processFamily: Mes1SupplierScope['processFamily'];
  readonly at: string;
}): readonly Mes1SupplierStatusRow[] {
  const atMs = Date.parse(input.at);
  const rows: Mes1SupplierStatusRow[] = [];
  for (const scope of input.scopes) {
    if (scope.commodity !== input.commodity || scope.processFamily !== input.processFamily) {
      continue;
    }
    const supplier = input.suppliers.find((item) => item.id === scope.supplierId);
    if (!supplier) continue;
    const validity = evaluateMes1ScopeValidity({
      scope,
      supplierState: supplier.state,
      commodity: input.commodity,
      processFamily: input.processFamily,
      at: input.at,
    });
    rows.push({
      supplierId: supplier.id,
      supplierDisplayId: supplier.displayId,
      supplierState: supplier.state,
      scopeId: scope.id,
      scopeDisplayId: scope.displayId,
      commodity: scope.commodity,
      processFamily: scope.processFamily,
      conditions: scope.conditions,
      effectiveAt: scope.effectiveAt,
      expiresAt: scope.expiresAt,
      active: validity.ok && Number.isFinite(atMs),
    });
  }
  return rows.sort((a, b) => a.supplierDisplayId.localeCompare(b.supplierDisplayId));
}

export function evaluateMes1GenealogyAdmission(input: {
  readonly release: Mes1MaterialRelease | null;
  readonly receiptState: Mes1ReceiptState | null;
  readonly markingKnown: boolean;
}): Mes1Result<true> {
  if (!input.markingKnown) {
    return fail('UNKNOWN_MARKING', 'Unknown marking blocks genealogy admission.');
  }
  if (input.receiptState === 'REJECTED' || input.receiptState === 'RETURNED') {
    return fail('RECEIPT_REJECTED', 'Rejected or returned receipts cannot enter genealogy.');
  }
  if (!input.release || input.release.disposition !== 'AUTHORIZED_RELEASE') {
    return fail(
      'RECEIPT_NOT_RELEASED',
      'Material must have an authorized MES1 release before genealogy issue/consume.',
    );
  }
  if (input.release.approvalSnapshot.erpInventoryMutation !== false) {
    return fail('ERP_WRITE_FORBIDDEN', 'Genealogy admission forbids ERP inventory mutation.');
  }
  return ok(true);
}

export function mes1DefaultVisibility(): typeof MES0_SYNTHETIC_VISIBILITY {
  return MES0_SYNTHETIC_VISIBILITY;
}

export function assertSyntheticMes1Names(names: readonly string[]): void {
  const forbidden =
    /\b(nasa|raytheon|lockheed|boeing|spacex|northrop|aerojet|honeywell|ge aerospace)\b/i;
  for (const name of names) {
    if (forbidden.test(name)) {
      throw new Error(`MES1 fixture name must remain obviously fictional: ${name}`);
    }
    if (
      !/SYN|synthetic|SYNTH/i.test(name) &&
      !name.startsWith('SUP-SYN') &&
      !name.startsWith('PO-SYN') &&
      !name.startsWith('RCV-SYN') &&
      !name.startsWith('COC-SYN') &&
      !name.startsWith('II-SYN') &&
      !name.startsWith('REL-SYN') &&
      !name.startsWith('LOT-SYN') &&
      !name.startsWith('SYN-')
    ) {
      // Allow controlled commodity/process vocabulary without SYN prefix.
      if (
        !MES1_COMMODITIES.includes(name as (typeof MES1_COMMODITIES)[number]) &&
        !MES1_PROCESS_FAMILIES.includes(name as (typeof MES1_PROCESS_FAMILIES)[number])
      ) {
        throw new Error(`MES1 fixture name must carry a synthetic marker: ${name}`);
      }
    }
  }
}
