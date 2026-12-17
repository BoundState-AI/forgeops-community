// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps Prisma MES1 store
 * Purpose: Implements atomic supplier-quality and receiving persistence with
 * same-transaction ActivityEvent and projection GUC guards.
 */

import { Inject, Injectable } from '@nestjs/common';
import {
  MES1_CONTRACT_VERSION,
  Mes1CertificateReviewSchema,
  Mes1IncomingInspectionSchema,
  Mes1MaterialReleaseSchema,
  Mes1QualityPoRefSchema,
  Mes1QualityReceiptSchema,
  Mes1ReceiptDetailSchema,
  Mes1ReceiptHoldSchema,
  Mes1SupplierSchema,
  Mes1SupplierScopeSchema,
  Mes1SupplierTransitionSchema,
  applyMes1HoldAction,
  buildMes1ApprovalSnapshot,
  evaluateMes1ApprovedSupplierQuery,
  evaluateMes1GenealogyAdmission,
  evaluateMes1PoObservation,
  evaluateMes1ReceiptReleaseGate,
  evaluateMes1ScopeValidity,
  evaluateMes1SupplierTransition,
  hashCanonicalJson,
  hashMes1ApprovalSnapshot,
  mes1DefaultVisibility,
  type Mes1CertificateReview,
  type Mes1CertificateReviewRequest,
  type Mes1CreateReceiptRequest,
  type Mes1CreateScopeRequest,
  type Mes1CreateSupplierRequest,
  type Mes1HoldRequest,
  type Mes1IncomingInspection,
  type Mes1InspectionRequest,
  type Mes1MaterialRelease,
  type Mes1ObservePoRequest,
  type Mes1QualityPoRef,
  type Mes1QualityReceipt,
  type Mes1ReceiptDetail,
  type Mes1ReceiptHold,
  type Mes1ReleaseRequest,
  type Mes1Supplier,
  type Mes1SupplierScope,
  type Mes1SupplierStatusRow,
  type Mes1SupplierTransition,
  type Mes1TransitionSupplierRequest,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { MesSupplierMutationContext, MesSupplierStore } from './mes-supplier.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value, (_key, candidate: unknown) =>
      typeof candidate === 'bigint' ? String(candidate) : candidate,
    ),
  ) as Prisma.InputJsonValue;
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

function refusal(code: string, message: string): never {
  throw new ForgeOpsError('CONFLICT', message, { code });
}

function decimal(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed))
    throw new ForgeOpsError('INTERNAL', 'MES1 returned a non-numeric quantity.');
  return parsed;
}

function mapSupplier(row: {
  id: string;
  organizationId: string;
  projectId: string;
  displayId: string;
  legalName: string;
  siteName: string;
  state: string;
  markingJson: unknown;
  markingKnown: boolean;
  visibilityJson: unknown;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}): Mes1Supplier {
  return Mes1SupplierSchema.parse({
    kind: 'MES1_SUPPLIER',
    contractVersion: MES1_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    legalName: row.legalName,
    siteName: row.siteName,
    state: row.state,
    markingKnown: row.markingKnown,
    marking: row.markingJson,
    visibility: row.visibilityJson,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapScope(row: {
  id: string;
  organizationId: string;
  projectId: string;
  supplierId: string;
  displayId: string;
  commodity: string;
  processFamily: string;
  state: string;
  conditions: string | null;
  effectiveAt: Date;
  expiresAt: Date | null;
  authority: string;
  evidenceRecordId: string | null;
  createdAt: Date;
}): Mes1SupplierScope {
  return Mes1SupplierScopeSchema.parse({
    kind: 'MES1_SUPPLIER_SCOPE',
    contractVersion: MES1_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    supplierId: row.supplierId,
    displayId: row.displayId,
    commodity: row.commodity,
    processFamily: row.processFamily,
    state: row.state,
    conditions: row.conditions,
    effectiveAt: row.effectiveAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    authority: row.authority,
    evidenceRecordId: row.evidenceRecordId,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapTransition(row: {
  id: string;
  organizationId: string;
  projectId: string;
  supplierId: string;
  fromState: string;
  toState: string;
  rationale: string;
  authority: string;
  actorPersonId: string;
  actorSessionId: string;
  evidenceDigestSha256: string | null;
  createdAt: Date;
}): Mes1SupplierTransition {
  return Mes1SupplierTransitionSchema.parse({
    kind: 'MES1_SUPPLIER_TRANSITION',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    supplierId: row.supplierId,
    fromState: row.fromState,
    toState: row.toState,
    rationale: row.rationale,
    authority: row.authority,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    evidenceDigestSha256: row.evidenceDigestSha256,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapPoRef(row: {
  id: string;
  organizationId: string;
  projectId: string;
  displayId: string;
  sourceSystem: string;
  externalPoId: string;
  externalRevision: string;
  supplierId: string;
  commodity: string;
  processFamily: string;
  syncStatus: string;
  observedAt: Date;
  observationDigestSha256: string;
  adapterContractVersion: string;
  markingJson: unknown;
  markingKnown: boolean;
  erpInventoryMutation: boolean;
  createdAt: Date;
}): Mes1QualityPoRef {
  return Mes1QualityPoRefSchema.parse({
    kind: 'MES1_QUALITY_PO_REF',
    contractVersion: MES1_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    sourceSystem: row.sourceSystem,
    externalPoId: row.externalPoId,
    externalRevision: row.externalRevision,
    supplierId: row.supplierId,
    commodity: row.commodity,
    processFamily: row.processFamily,
    syncStatus: row.syncStatus,
    observedAt: row.observedAt.toISOString(),
    observationDigestSha256: row.observationDigestSha256,
    adapterContractVersion: row.adapterContractVersion,
    markingKnown: row.markingKnown,
    marking: row.markingJson,
    erpInventoryMutation: false,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapReceipt(row: {
  id: string;
  organizationId: string;
  projectId: string;
  displayId: string;
  supplierId: string;
  scopeId: string;
  purchaseOrderRefId: string | null;
  feedstockLotId: string | null;
  feedstockContainerId: string | null;
  travelerInstanceId: string | null;
  operationInstanceId: string | null;
  commodity: string;
  processFamily: string;
  state: string;
  receivedQuantity: unknown;
  quantityUnit: string;
  receivedAt: Date;
  recordHoldState: string;
  physicalQuarantineState: string;
  certificateReviewState: string | null;
  inspectionDisposition: string | null;
  markingJson: unknown;
  markingKnown: boolean;
  visibilityJson: unknown;
  erpInventoryMutation: boolean;
  createdAt: Date;
  updatedAt: Date;
}): Mes1QualityReceipt {
  return Mes1QualityReceiptSchema.parse({
    kind: 'MES1_QUALITY_RECEIPT',
    contractVersion: MES1_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    supplierId: row.supplierId,
    scopeId: row.scopeId,
    purchaseOrderRefId: row.purchaseOrderRefId,
    feedstockLotId: row.feedstockLotId,
    feedstockContainerId: row.feedstockContainerId,
    travelerInstanceId: row.travelerInstanceId,
    operationInstanceId: row.operationInstanceId,
    commodity: row.commodity,
    processFamily: row.processFamily,
    state: row.state,
    receivedQuantity: decimal(row.receivedQuantity),
    quantityUnit: row.quantityUnit,
    receivedAt: row.receivedAt.toISOString(),
    recordHoldState: row.recordHoldState,
    physicalQuarantineState: row.physicalQuarantineState,
    certificateReviewState: row.certificateReviewState,
    inspectionDisposition: row.inspectionDisposition,
    markingKnown: row.markingKnown,
    marking: row.markingJson,
    visibility: row.visibilityJson,
    erpInventoryMutation: false,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapCertificate(row: {
  id: string;
  organizationId: string;
  projectId: string;
  receiptId: string;
  displayId: string;
  certificateType: string;
  state: string;
  evidenceRecordId: string | null;
  documentRevisionId: string | null;
  evidenceDigestSha256: string;
  rationale: string;
  authority: string | null;
  actorPersonId: string;
  actorSessionId: string;
  createdAt: Date;
}): Mes1CertificateReview {
  return Mes1CertificateReviewSchema.parse({
    kind: 'MES1_CERTIFICATE_REVIEW',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    receiptId: row.receiptId,
    displayId: row.displayId,
    certificateType: row.certificateType,
    state: row.state,
    evidenceRecordId: row.evidenceRecordId,
    documentRevisionId: row.documentRevisionId,
    evidenceDigestSha256: row.evidenceDigestSha256,
    rationale: row.rationale,
    authority: row.authority,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapInspection(row: {
  id: string;
  organizationId: string;
  projectId: string;
  receiptId: string;
  displayId: string;
  disposition: string;
  methodId: string | null;
  instrumentId: string | null;
  evidenceRecordId: string | null;
  evidenceDigestSha256: string | null;
  resultsSummary: string;
  actorPersonId: string;
  actorSessionId: string;
  createdAt: Date;
}): Mes1IncomingInspection {
  return Mes1IncomingInspectionSchema.parse({
    kind: 'MES1_INCOMING_INSPECTION',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    receiptId: row.receiptId,
    displayId: row.displayId,
    disposition: row.disposition,
    methodId: row.methodId,
    instrumentId: row.instrumentId,
    evidenceRecordId: row.evidenceRecordId,
    evidenceDigestSha256: row.evidenceDigestSha256,
    resultsSummary: row.resultsSummary,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapHold(row: {
  id: string;
  organizationId: string;
  projectId: string;
  receiptId: string;
  holdKind: string;
  action: string;
  rationale: string;
  actorPersonId: string;
  actorSessionId: string;
  createdAt: Date;
}): Mes1ReceiptHold {
  return Mes1ReceiptHoldSchema.parse({
    kind: 'MES1_RECEIPT_HOLD',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    receiptId: row.receiptId,
    holdKind: row.holdKind,
    action: row.action,
    rationale: row.rationale,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    createdAt: row.createdAt.toISOString(),
  });
}

function mapRelease(row: {
  id: string;
  organizationId: string;
  projectId: string;
  receiptId: string;
  displayId: string;
  disposition: string;
  approvalSnapshot: unknown;
  approvalSnapshotSha256: string;
  authority: string;
  rationale: string;
  actorPersonId: string;
  actorSessionId: string;
  createdAt: Date;
}): Mes1MaterialRelease {
  return Mes1MaterialReleaseSchema.parse({
    kind: 'MES1_MATERIAL_RELEASE',
    contractVersion: MES1_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    receiptId: row.receiptId,
    displayId: row.displayId,
    disposition: row.disposition,
    approvalSnapshot: row.approvalSnapshot,
    approvalSnapshotSha256: row.approvalSnapshotSha256,
    authority: row.authority,
    rationale: row.rationale,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    createdAt: row.createdAt.toISOString(),
  });
}

@Injectable()
export class PrismaMesSupplierStore implements MesSupplierStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listSuppliers(organizationId: string, projectId?: string): Promise<Mes1Supplier[]> {
    const rows = await this.prisma.mes1Supplier.findMany({
      where: { organizationId, ...(projectId ? { projectId } : {}) },
      orderBy: [{ displayId: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mapSupplier);
  }

  async loadSupplier(
    organizationId: string,
    supplierId: string,
  ): Promise<{
    supplier: Mes1Supplier;
    scopes: Mes1SupplierScope[];
    transitions: Mes1SupplierTransition[];
  } | null> {
    const row = await this.prisma.mes1Supplier.findFirst({
      where: { organizationId, id: supplierId },
    });
    if (!row) return null;
    const [scopes, transitions] = await Promise.all([
      this.prisma.mes1SupplierScope.findMany({
        where: { organizationId, supplierId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.mes1SupplierTransition.findMany({
        where: { organizationId, supplierId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return {
      supplier: mapSupplier(row),
      scopes: scopes.map(mapScope),
      transitions: transitions.map(mapTransition),
    };
  }

  async listSupplierStatus(
    organizationId: string,
    projectId: string,
    commodity: Mes1SupplierScope['commodity'],
    processFamily: Mes1SupplierScope['processFamily'],
    at: string,
  ): Promise<Mes1SupplierStatusRow[]> {
    const [suppliers, scopes] = await Promise.all([
      this.prisma.mes1Supplier.findMany({ where: { organizationId, projectId } }),
      this.prisma.mes1SupplierScope.findMany({ where: { organizationId, projectId } }),
    ]);
    return [
      ...evaluateMes1ApprovedSupplierQuery({
        suppliers: suppliers.map(mapSupplier),
        scopes: scopes.map(mapScope),
        commodity,
        processFamily,
        at,
      }),
    ];
  }

  async listReceipts(organizationId: string, projectId: string): Promise<Mes1QualityReceipt[]> {
    const rows = await this.prisma.mes1QualityReceipt.findMany({
      where: { organizationId, projectId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(mapReceipt);
  }

  async loadReceiptDetail(
    organizationId: string,
    receiptId: string,
  ): Promise<Mes1ReceiptDetail | null> {
    return this.loadDetail(this.prisma, organizationId, receiptId);
  }

  async assertReleasedForLot(
    organizationId: string,
    feedstockLotId: string,
  ): Promise<Mes1MaterialRelease | null> {
    const receipt = await this.prisma.mes1QualityReceipt.findFirst({
      where: { organizationId, feedstockLotId, state: 'RELEASED' },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
    if (!receipt) return null;
    const release = await this.prisma.mes1MaterialRelease.findFirst({
      where: {
        organizationId,
        receiptId: receipt.id,
        disposition: 'AUTHORIZED_RELEASE',
      },
    });
    if (!release) return null;
    const admission = evaluateMes1GenealogyAdmission({
      release: mapRelease(release),
      receiptState: mapReceipt(receipt).state,
      markingKnown: receipt.markingKnown,
    });
    if (!admission.ok) return null;
    return mapRelease(release);
  }

  async requiresReleasedReceiptForLot(
    organizationId: string,
    feedstockLotId: string,
  ): Promise<boolean> {
    return (
      (await this.prisma.mes1QualityReceipt.count({
        where: { organizationId, feedstockLotId },
      })) > 0
    );
  }

  async createSupplier(
    params: MesSupplierMutationContext & {
      projectId: string;
      supplierId: string;
      request: Mes1CreateSupplierRequest;
    },
  ): Promise<Mes1Supplier | null> {
    const existing = await this.prisma.mes1Supplier.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 supplier idempotency key was reused for different content.',
        );
      return mapSupplier(existing);
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { organizationId: params.organizationId, id: params.projectId },
        });
        if (!project) return null;
        if (!params.request.markingKnown) {
          refusal('UNKNOWN_MARKING', 'Supplier marking must be known at create time.');
        }
        const visibility = mes1DefaultVisibility();
        const marking = params.request.marking ?? visibility.marking;
        const created = await tx.mes1Supplier.create({
          data: {
            id: params.supplierId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            displayId: params.request.displayId,
            legalName: params.request.legalName,
            siteName: params.request.siteName,
            state: params.request.initialState,
            markingJson: asJson(marking),
            markingKnown: params.request.markingKnown,
            visibilityJson: asJson(visibility),
            version: 1,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.supplier.manage',
          objectType: 'Mes1Supplier',
          objectId: params.supplierId,
          summary: 'Created a MES1 supplier master.',
          details: { displayId: params.request.displayId, state: params.request.initialState },
        });
        return created;
      });
      return row ? mapSupplier(row) : null;
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes1Supplier.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced)
        throw new ForgeOpsError('CONFLICT', 'MES1 supplier create raced without idempotent row.');
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 supplier idempotency key was reused for different content.',
        );
      return mapSupplier(raced);
    }
  }

  async transitionSupplier(
    params: MesSupplierMutationContext & {
      supplierId: string;
      transitionId: string;
      request: Mes1TransitionSupplierRequest;
    },
  ): Promise<{ supplier: Mes1Supplier; transition: Mes1SupplierTransition } | null> {
    const existing = await this.prisma.mes1SupplierTransition.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 supplier transition idempotency key was reused for different content.',
        );
      const supplier = await this.prisma.mes1Supplier.findFirst({
        where: { organizationId: params.organizationId, id: existing.supplierId },
      });
      if (!supplier) return null;
      return { supplier: mapSupplier(supplier), transition: mapTransition(existing) };
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mes1-supplier:${params.supplierId}`}, 0))`,
        );
        const supplier = await tx.mes1Supplier.findFirst({
          where: { organizationId: params.organizationId, id: params.supplierId },
        });
        if (!supplier) return null;
        const gate = evaluateMes1SupplierTransition(supplier.state, params.request.toState);
        if (!gate.ok) refusal(gate.code, gate.message);
        const transition = await tx.mes1SupplierTransition.create({
          data: {
            id: params.transitionId,
            organizationId: params.organizationId,
            projectId: supplier.projectId,
            supplierId: supplier.id,
            fromState: supplier.state,
            toState: params.request.toState,
            rationale: params.request.rationale,
            authority: params.request.authority,
            evidenceDigestSha256: params.request.evidenceDigestSha256 ?? null,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.supplier.transition',
          objectType: 'Mes1SupplierTransition',
          objectId: params.transitionId,
          summary: `Transitioned MES1 supplier ${supplier.displayId} to ${params.request.toState}.`,
          details: { fromState: supplier.state, toState: params.request.toState },
        });
        await tx.$executeRaw(Prisma.sql`SELECT set_config('forgeops.mes1_projection', 'on', true)`);
        const updated = await tx.mes1Supplier.update({
          where: { id: supplier.id },
          data: {
            state: params.request.toState,
            version: { increment: 1 },
            updatedAt: new Date(),
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.supplier.transition',
          objectType: 'Mes1Supplier',
          objectId: supplier.id,
          summary: 'Advanced MES1 supplier projection after transition.',
          details: { transitionId: params.transitionId, toState: params.request.toState },
        });
        return { supplier: mapSupplier(updated), transition: mapTransition(transition) };
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes1SupplierTransition.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced)
        throw new ForgeOpsError(
          'CONFLICT',
          'MES1 supplier transition raced without idempotent row.',
        );
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 supplier transition idempotency key was reused for different content.',
        );
      const supplier = await this.prisma.mes1Supplier.findFirst({
        where: { organizationId: params.organizationId, id: raced.supplierId },
      });
      if (!supplier) return null;
      return { supplier: mapSupplier(supplier), transition: mapTransition(raced) };
    }
  }

  async createScope(
    params: MesSupplierMutationContext & {
      supplierId: string;
      scopeId: string;
      request: Mes1CreateScopeRequest;
    },
  ): Promise<Mes1SupplierScope | null> {
    const existing = await this.prisma.mes1SupplierScope.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 scope idempotency key was reused for different content.',
        );
      return mapScope(existing);
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const supplier = await tx.mes1Supplier.findFirst({
          where: { organizationId: params.organizationId, id: params.supplierId },
        });
        if (!supplier) return null;
        const created = await tx.mes1SupplierScope.create({
          data: {
            id: params.scopeId,
            organizationId: params.organizationId,
            projectId: supplier.projectId,
            supplierId: supplier.id,
            displayId: params.request.displayId,
            commodity: params.request.commodity,
            processFamily: params.request.processFamily,
            state: params.request.activate ? 'ACTIVE' : 'DRAFT',
            conditions: params.request.conditions ?? null,
            effectiveAt: new Date(params.request.effectiveAt),
            expiresAt: params.request.expiresAt ? new Date(params.request.expiresAt) : null,
            authority: params.request.authority,
            evidenceRecordId: params.request.evidenceRecordId ?? null,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.supplier.scope',
          objectType: 'Mes1SupplierScope',
          objectId: params.scopeId,
          summary: 'Recorded a MES1 supplier commodity/process scope.',
          details: {
            supplierId: supplier.id,
            commodity: params.request.commodity,
            processFamily: params.request.processFamily,
          },
        });
        return created;
      });
      return row ? mapScope(row) : null;
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes1SupplierScope.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced)
        throw new ForgeOpsError('CONFLICT', 'MES1 scope create raced without idempotent row.');
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 scope idempotency key was reused for different content.',
        );
      return mapScope(raced);
    }
  }

  async observePo(
    params: MesSupplierMutationContext & {
      projectId: string;
      poRefId: string;
      request: Mes1ObservePoRequest;
    },
  ): Promise<Mes1QualityPoRef | null> {
    const existing = await this.prisma.mes1QualityPoRef.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 PO observation idempotency key was reused for different content.',
        );
      return mapPoRef(existing);
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { organizationId: params.organizationId, id: params.projectId },
        });
        if (!project) return null;
        const supplier = await tx.mes1Supplier.findFirst({
          where: {
            organizationId: params.organizationId,
            projectId: params.projectId,
            id: params.request.supplierId,
          },
        });
        if (!supplier) return null;
        const gate = evaluateMes1PoObservation(
          params.request.syncStatus,
          params.request.erpInventoryMutation,
        );
        if (!gate.ok) refusal(gate.code, gate.message);
        if (!params.request.markingKnown) {
          refusal('UNKNOWN_MARKING', 'Quality PO observation marking must be known.');
        }
        const visibility = mes1DefaultVisibility();
        const observationDigestSha256 = hashCanonicalJson({
          displayId: params.request.displayId,
          externalPoId: params.request.externalPoId,
          externalRevision: params.request.externalRevision,
          observedAt: params.request.observedAt,
          syncStatus: params.request.syncStatus,
        });
        const created = await tx.mes1QualityPoRef.create({
          data: {
            id: params.poRefId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            displayId: params.request.displayId,
            sourceSystem: params.request.sourceSystem,
            externalPoId: params.request.externalPoId,
            externalRevision: params.request.externalRevision,
            supplierId: supplier.id,
            commodity: params.request.commodity,
            processFamily: params.request.processFamily,
            syncStatus: params.request.syncStatus,
            observedAt: new Date(params.request.observedAt),
            observationDigestSha256,
            adapterContractVersion: params.request.adapterContractVersion,
            markingJson: asJson(params.request.marking ?? visibility.marking),
            markingKnown: params.request.markingKnown,
            erpInventoryMutation: false,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.receiving.observe_po',
          objectType: 'Mes1QualityPoRef',
          objectId: params.poRefId,
          summary: 'Observed a quality-only purchase order reference.',
          details: {
            displayId: params.request.displayId,
            syncStatus: params.request.syncStatus,
            observationDigestSha256,
          },
        });
        return created;
      });
      return row ? mapPoRef(row) : null;
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes1QualityPoRef.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced)
        throw new ForgeOpsError('CONFLICT', 'MES1 PO observation raced without idempotent row.');
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 PO observation idempotency key was reused for different content.',
        );
      return mapPoRef(raced);
    }
  }

  async createReceipt(
    params: MesSupplierMutationContext & {
      projectId: string;
      receiptId: string;
      request: Mes1CreateReceiptRequest;
    },
  ): Promise<Mes1QualityReceipt | null> {
    const existing = await this.prisma.mes1QualityReceipt.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 receipt idempotency key was reused for different content.',
        );
      return mapReceipt(existing);
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { organizationId: params.organizationId, id: params.projectId },
        });
        if (!project) return null;
        const supplier = await tx.mes1Supplier.findFirst({
          where: {
            organizationId: params.organizationId,
            projectId: params.projectId,
            id: params.request.supplierId,
          },
        });
        const scope = await tx.mes1SupplierScope.findFirst({
          where: {
            organizationId: params.organizationId,
            projectId: params.projectId,
            id: params.request.scopeId,
            supplierId: params.request.supplierId,
          },
        });
        if (!supplier || !scope) return null;
        if (params.request.erpInventoryMutation) {
          refusal('ERP_WRITE_FORBIDDEN', 'MES1 receipts cannot mutate ERP inventory.');
        }
        if (!params.request.markingKnown) {
          refusal('UNKNOWN_MARKING', 'Receipt marking must be known.');
        }
        const scopeGate = evaluateMes1ScopeValidity({
          scope: mapScope(scope),
          supplierState: supplier.state,
          commodity: params.request.commodity,
          processFamily: params.request.processFamily,
          at: params.request.receivedAt,
        });
        if (!scopeGate.ok) refusal(scopeGate.code, scopeGate.message);

        const purchaseOrderRefId: string | null = params.request.purchaseOrderRefId ?? null;
        if (purchaseOrderRefId) {
          const po = await tx.mes1QualityPoRef.findFirst({
            where: {
              organizationId: params.organizationId,
              projectId: params.projectId,
              id: purchaseOrderRefId,
              supplierId: supplier.id,
            },
          });
          if (!po) return null;
          const poGate = evaluateMes1PoObservation(po.syncStatus, po.erpInventoryMutation);
          if (!poGate.ok) refusal(poGate.code, poGate.message);
        }

        await this.assertOptionalBindings(
          tx,
          params.organizationId,
          params.projectId,
          params.request,
        );

        const visibility = mes1DefaultVisibility();
        const created = await tx.mes1QualityReceipt.create({
          data: {
            id: params.receiptId,
            organizationId: params.organizationId,
            projectId: params.projectId,
            displayId: params.request.displayId,
            supplierId: supplier.id,
            scopeId: scope.id,
            purchaseOrderRefId,
            feedstockLotId: params.request.feedstockLotId ?? null,
            feedstockContainerId: params.request.feedstockContainerId ?? null,
            travelerInstanceId: params.request.travelerInstanceId ?? null,
            operationInstanceId: params.request.operationInstanceId ?? null,
            commodity: params.request.commodity,
            processFamily: params.request.processFamily,
            state: 'RECEIVED',
            receivedQuantity: String(params.request.receivedQuantity),
            quantityUnit: params.request.quantityUnit,
            receivedAt: new Date(params.request.receivedAt),
            recordHoldState: 'RELEASED',
            physicalQuarantineState: 'RELEASED',
            markingJson: asJson(params.request.marking ?? visibility.marking),
            markingKnown: params.request.markingKnown,
            visibilityJson: asJson(visibility),
            erpInventoryMutation: false,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
            createdByPersonId: params.actorPersonId,
            createdBySessionId: params.actorSessionId,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.receiving.receipt',
          objectType: 'Mes1QualityReceipt',
          objectId: params.receiptId,
          summary: 'Recorded a MES1 quality receipt.',
          details: { displayId: params.request.displayId, supplierId: supplier.id },
        });
        return created;
      });
      return row ? mapReceipt(row) : null;
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes1QualityReceipt.findFirst({
        where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
      });
      if (!raced)
        throw new ForgeOpsError('CONFLICT', 'MES1 receipt create raced without idempotent row.');
      if (raced.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 receipt idempotency key was reused for different content.',
        );
      return mapReceipt(raced);
    }
  }

  async recordCertificate(
    params: MesSupplierMutationContext & {
      receiptId: string;
      certificateId: string;
      request: Mes1CertificateReviewRequest;
    },
  ): Promise<Mes1ReceiptDetail | null> {
    return this.mutateReceiptChild({
      params,
      findExisting: () =>
        this.prisma.mes1CertificateReview.findFirst({
          where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
        }),
      fingerprintOf: (row) => row.requestFingerprint,
      write: async (tx, receipt) => {
        if (['RELEASED', 'REJECTED', 'RETURNED'].includes(receipt.state)) {
          refusal('INVALID_TRANSITION', 'Terminal receipts cannot accept new certificate reviews.');
        }
        const created = await tx.mes1CertificateReview.create({
          data: {
            id: params.certificateId,
            organizationId: params.organizationId,
            projectId: receipt.projectId,
            receiptId: receipt.id,
            displayId: params.request.displayId,
            certificateType: params.request.certificateType,
            state: params.request.state,
            evidenceRecordId: params.request.evidenceRecordId ?? null,
            documentRevisionId: params.request.documentRevisionId ?? null,
            evidenceDigestSha256: params.request.evidenceDigestSha256,
            rationale: params.request.rationale,
            authority: params.request.authority ?? null,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.receiving.certificate',
          objectType: 'Mes1CertificateReview',
          objectId: params.certificateId,
          summary: `Recorded MES1 certificate review ${params.request.state}.`,
          details: { receiptId: receipt.id, state: params.request.state },
        });
        if (params.request.evidenceRecordId) {
          const linkId = uuidv7();
          await tx.mes1ReceiptEvidenceLink.create({
            data: {
              id: linkId,
              organizationId: params.organizationId,
              projectId: receipt.projectId,
              receiptId: receipt.id,
              linkKind: 'EVIDENCE_RECORD',
              evidenceRecordId: params.request.evidenceRecordId,
              actorPersonId: params.actorPersonId,
              actorSessionId: params.actorSessionId,
              idempotencyKey: `${params.idempotencyKey}:evidence`,
              requestFingerprint: hashCanonicalJson({
                receiptId: receipt.id,
                evidenceRecordId: params.request.evidenceRecordId,
              }),
            },
          });
          await this.audit.record(tx, {
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            action: 'mes.receiving.certificate',
            objectType: 'Mes1ReceiptEvidenceLink',
            objectId: linkId,
            summary: 'Pinned certificate evidence to a MES1 receipt.',
            details: { evidenceRecordId: params.request.evidenceRecordId },
          });
        }
        const currentState = Mes1QualityReceiptSchema.shape.state.parse(receipt.state);
        await this.projectReceipt(tx, params, receipt.id, {
          certificateReviewState: params.request.state,
          state: currentState === 'RECEIVED' ? 'UNDER_REVIEW' : currentState,
        });
        return created.id;
      },
    });
  }

  async recordInspection(
    params: MesSupplierMutationContext & {
      receiptId: string;
      inspectionId: string;
      request: Mes1InspectionRequest;
    },
  ): Promise<Mes1ReceiptDetail | null> {
    return this.mutateReceiptChild({
      params,
      findExisting: () =>
        this.prisma.mes1IncomingInspection.findFirst({
          where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
        }),
      fingerprintOf: (row) => row.requestFingerprint,
      write: async (tx, receipt) => {
        if (['RELEASED', 'REJECTED', 'RETURNED'].includes(receipt.state)) {
          refusal('INVALID_TRANSITION', 'Terminal receipts cannot accept new inspections.');
        }
        const created = await tx.mes1IncomingInspection.create({
          data: {
            id: params.inspectionId,
            organizationId: params.organizationId,
            projectId: receipt.projectId,
            receiptId: receipt.id,
            displayId: params.request.displayId,
            disposition: params.request.disposition,
            methodId: params.request.methodId ?? null,
            instrumentId: params.request.instrumentId ?? null,
            evidenceRecordId: params.request.evidenceRecordId ?? null,
            evidenceDigestSha256: params.request.evidenceDigestSha256 ?? null,
            resultsSummary: params.request.resultsSummary,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.receiving.inspect',
          objectType: 'Mes1IncomingInspection',
          objectId: params.inspectionId,
          summary: `Recorded MES1 incoming inspection ${params.request.disposition}.`,
          details: { receiptId: receipt.id, disposition: params.request.disposition },
        });
        const currentState = Mes1QualityReceiptSchema.shape.state.parse(receipt.state);
        await this.projectReceipt(tx, params, receipt.id, {
          inspectionDisposition: params.request.disposition,
          state: currentState === 'RECEIVED' ? 'UNDER_REVIEW' : currentState,
        });
        return created.id;
      },
    });
  }

  async recordHold(
    params: MesSupplierMutationContext & {
      receiptId: string;
      holdId: string;
      request: Mes1HoldRequest;
    },
  ): Promise<Mes1ReceiptDetail | null> {
    return this.mutateReceiptChild({
      params,
      findExisting: () =>
        this.prisma.mes1ReceiptHold.findFirst({
          where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
        }),
      fingerprintOf: (row) => row.requestFingerprint,
      write: async (tx, receipt) => {
        if (['RELEASED', 'REJECTED', 'RETURNED'].includes(receipt.state)) {
          refusal('INVALID_TRANSITION', 'Terminal receipts cannot accept hold mutations.');
        }
        const next = applyMes1HoldAction({
          holdKind: params.request.holdKind,
          action: params.request.action,
          recordHoldState: receipt.recordHoldState,
          physicalQuarantineState: receipt.physicalQuarantineState,
        });
        if (!next.ok) refusal(next.code, next.message);
        const created = await tx.mes1ReceiptHold.create({
          data: {
            id: params.holdId,
            organizationId: params.organizationId,
            projectId: receipt.projectId,
            receiptId: receipt.id,
            holdKind: params.request.holdKind,
            action: params.request.action,
            rationale: params.request.rationale,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.receiving.hold',
          objectType: 'Mes1ReceiptHold',
          objectId: params.holdId,
          summary: `Recorded MES1 ${params.request.action} ${params.request.holdKind}.`,
          details: { receiptId: receipt.id },
        });
        const currentState = Mes1QualityReceiptSchema.shape.state.parse(receipt.state);
        const nextState: Mes1QualityReceipt['state'] =
          next.value.physicalQuarantineState === 'OPEN'
            ? 'QUARANTINED'
            : next.value.recordHoldState === 'OPEN'
              ? 'HOLD'
              : currentState === 'HOLD' || currentState === 'QUARANTINED'
                ? 'UNDER_REVIEW'
                : currentState;
        await this.projectReceipt(tx, params, receipt.id, {
          recordHoldState: next.value.recordHoldState,
          physicalQuarantineState: next.value.physicalQuarantineState,
          state: nextState,
        });
        return created.id;
      },
    });
  }

  async releaseReceipt(
    params: MesSupplierMutationContext & {
      receiptId: string;
      releaseId: string;
      request: Mes1ReleaseRequest;
    },
  ): Promise<Mes1ReceiptDetail | null> {
    const existing = await this.prisma.mes1MaterialRelease.findFirst({
      where: { organizationId: params.organizationId, idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (existing.requestFingerprint !== params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 release idempotency key was reused for different content.',
        );
      return this.loadDetail(this.prisma, params.organizationId, existing.receiptId);
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mes1-receipt:${params.receiptId}`}, 0))`,
        );
        const receipt = await tx.mes1QualityReceipt.findFirst({
          where: { organizationId: params.organizationId, id: params.receiptId },
        });
        if (!receipt) return null;
        if (['RELEASED', 'REJECTED', 'RETURNED'].includes(receipt.state)) {
          refusal('INVALID_TRANSITION', 'Receipt already has a terminal release disposition.');
        }
        const supplier = await tx.mes1Supplier.findFirst({
          where: { organizationId: params.organizationId, id: receipt.supplierId },
        });
        const scope = await tx.mes1SupplierScope.findFirst({
          where: { organizationId: params.organizationId, id: receipt.scopeId },
        });
        if (!supplier || !scope) return null;
        let purchaseOrderSyncStatus: Mes1QualityPoRef['syncStatus'] | null = null;
        if (receipt.purchaseOrderRefId) {
          const po = await tx.mes1QualityPoRef.findFirst({
            where: { organizationId: params.organizationId, id: receipt.purchaseOrderRefId },
          });
          if (!po)
            refusal('PO_OBSERVATION_UNRESOLVED', 'Linked quality PO observation is missing.');
          purchaseOrderSyncStatus = po.syncStatus;
        }
        const gate = evaluateMes1ReceiptReleaseGate({
          supplierState: supplier.state,
          scope: mapScope(scope),
          commodity: receipt.commodity,
          processFamily: receipt.processFamily,
          at: params.request.observedAt,
          purchaseOrderSyncStatus,
          certificateState: receipt.certificateReviewState,
          inspectionDisposition: receipt.inspectionDisposition,
          recordHoldState: receipt.recordHoldState,
          physicalQuarantineState: receipt.physicalQuarantineState,
          markingKnown: receipt.markingKnown,
          disposition: params.request.disposition,
          authority: params.request.authority,
          erpInventoryMutation: false,
        });
        if (!gate.ok) refusal(gate.code, gate.message);

        const snapshot = buildMes1ApprovalSnapshot({
          supplier: mapSupplier(supplier),
          scope: mapScope(scope),
          certificateState: receipt.certificateReviewState ?? 'SUBMITTED',
          inspectionDisposition: receipt.inspectionDisposition ?? 'PLANNED',
          recordHoldState: receipt.recordHoldState,
          physicalQuarantineState: receipt.physicalQuarantineState,
          feedstockLotId: receipt.feedstockLotId,
          feedstockContainerId: receipt.feedstockContainerId,
          travelerInstanceId: receipt.travelerInstanceId,
          operationInstanceId: receipt.operationInstanceId,
          observedAt: params.request.observedAt,
        });
        const approvalSnapshotSha256 = hashMes1ApprovalSnapshot(snapshot);
        await tx.mes1MaterialRelease.create({
          data: {
            id: params.releaseId,
            organizationId: params.organizationId,
            projectId: receipt.projectId,
            receiptId: receipt.id,
            displayId: params.request.displayId,
            disposition: params.request.disposition,
            approvalSnapshot: asJson(snapshot),
            approvalSnapshotSha256,
            authority: params.request.authority,
            rationale: params.request.rationale,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            idempotencyKey: params.idempotencyKey,
            requestFingerprint: params.requestFingerprint,
          },
        });
        await this.audit.record(tx, {
          organizationId: params.organizationId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          action: 'mes.receiving.release',
          objectType: 'Mes1MaterialRelease',
          objectId: params.releaseId,
          summary: `Recorded MES1 ${params.request.disposition}.`,
          details: { receiptId: receipt.id, approvalSnapshotSha256 },
        });
        const nextState =
          params.request.disposition === 'AUTHORIZED_RELEASE'
            ? 'RELEASED'
            : params.request.disposition === 'AUTHORIZED_REJECT'
              ? 'REJECTED'
              : 'RETURNED';
        await this.projectReceipt(tx, params, receipt.id, { state: nextState });
        return this.loadDetail(tx, params.organizationId, receipt.id);
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.mes1MaterialRelease.findFirst({
        where: {
          organizationId: params.organizationId,
          OR: [{ idempotencyKey: params.idempotencyKey }, { receiptId: params.receiptId }],
        },
      });
      if (!raced)
        throw new ForgeOpsError('CONFLICT', 'MES1 release raced without a durable winner.');
      if (
        raced.idempotencyKey === params.idempotencyKey &&
        raced.requestFingerprint !== params.requestFingerprint
      ) {
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 release idempotency key was reused for different content.',
        );
      }
      if (raced.idempotencyKey !== params.idempotencyKey) {
        refusal('INVALID_TRANSITION', 'Another release already won the race for this receipt.');
      }
      return this.loadDetail(this.prisma, params.organizationId, raced.receiptId);
    }
  }

  private async mutateReceiptChild(input: {
    params: MesSupplierMutationContext & { receiptId: string };
    findExisting: () => Promise<{ requestFingerprint: string; receiptId: string } | null>;
    fingerprintOf: (row: { requestFingerprint: string }) => string;
    write: (
      tx: TransactionClient,
      receipt: {
        id: string;
        projectId: string;
        state: string;
        recordHoldState: 'OPEN' | 'RELEASED';
        physicalQuarantineState: 'OPEN' | 'RELEASED';
      },
    ) => Promise<string>;
  }): Promise<Mes1ReceiptDetail | null> {
    const existing = await input.findExisting();
    if (existing) {
      if (input.fingerprintOf(existing) !== input.params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 receiving idempotency key was reused for different content.',
        );
      return this.loadDetail(this.prisma, input.params.organizationId, existing.receiptId);
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(
          Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`mes1-receipt:${input.params.receiptId}`}, 0))`,
        );
        const receipt = await tx.mes1QualityReceipt.findFirst({
          where: { organizationId: input.params.organizationId, id: input.params.receiptId },
        });
        if (!receipt) return null;
        await input.write(tx, receipt);
        return this.loadDetail(tx, input.params.organizationId, receipt.id);
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await input.findExisting();
      if (!raced)
        throw new ForgeOpsError('CONFLICT', 'MES1 receiving mutation raced without durable row.');
      if (input.fingerprintOf(raced) !== input.params.requestFingerprint)
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'MES1 receiving idempotency key was reused for different content.',
        );
      return this.loadDetail(this.prisma, input.params.organizationId, raced.receiptId);
    }
  }

  private async projectReceipt(
    tx: TransactionClient,
    params: MesSupplierMutationContext,
    receiptId: string,
    data: Prisma.Mes1QualityReceiptUpdateInput,
  ): Promise<void> {
    await tx.$executeRaw(Prisma.sql`SELECT set_config('forgeops.mes1_projection', 'on', true)`);
    await tx.mes1QualityReceipt.update({
      where: { id: receiptId },
      data: { ...data, updatedAt: new Date() },
    });
    await this.audit.record(tx, {
      organizationId: params.organizationId,
      actorPersonId: params.actorPersonId,
      actorSessionId: params.actorSessionId,
      action: 'mes.receiving.receipt',
      objectType: 'Mes1QualityReceipt',
      objectId: receiptId,
      summary: 'Advanced MES1 receipt projection in the same transaction.',
      details: { projection: true },
    });
  }

  private async assertOptionalBindings(
    tx: TransactionClient,
    organizationId: string,
    projectId: string,
    request: Mes1CreateReceiptRequest,
  ): Promise<void> {
    if (request.feedstockLotId) {
      const lot = await tx.feedstockLot.findFirst({
        where: { organizationId, projectId, id: request.feedstockLotId },
      });
      if (!lot) refusal('UNKNOWN_IDENTITY', 'Feedstock lot is not registered in this project.');
    }
    if (request.feedstockContainerId) {
      const container = await tx.feedstockContainer.findFirst({
        where: { organizationId, id: request.feedstockContainerId },
      });
      if (!container)
        refusal('UNKNOWN_IDENTITY', 'Feedstock container is not registered in this organization.');
    }
    if (request.travelerInstanceId) {
      const instance = await tx.travelerInstance.findFirst({
        where: { organizationId, projectId, id: request.travelerInstanceId },
      });
      if (!instance)
        refusal('UNKNOWN_IDENTITY', 'Traveler instance is not registered in this project.');
    }
    if (request.operationInstanceId) {
      const operation = await tx.mesOperationInstance.findFirst({
        where: { organizationId, projectId, id: request.operationInstanceId },
      });
      if (!operation)
        refusal('UNKNOWN_IDENTITY', 'Operation instance is not registered in this project.');
    }
  }

  private async loadDetail(
    client: PrismaService | TransactionClient,
    organizationId: string,
    receiptId: string,
  ): Promise<Mes1ReceiptDetail | null> {
    const receipt = await client.mes1QualityReceipt.findFirst({
      where: { organizationId, id: receiptId },
    });
    if (!receipt) return null;
    const [supplier, scope, purchaseOrder, certificates, inspections, holds, releases] =
      await Promise.all([
        client.mes1Supplier.findFirst({
          where: { organizationId, id: receipt.supplierId },
        }),
        client.mes1SupplierScope.findFirst({
          where: { organizationId, id: receipt.scopeId },
        }),
        receipt.purchaseOrderRefId
          ? client.mes1QualityPoRef.findFirst({
              where: { organizationId, id: receipt.purchaseOrderRefId },
            })
          : Promise.resolve(null),
        client.mes1CertificateReview.findMany({
          where: { organizationId, receiptId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        client.mes1IncomingInspection.findMany({
          where: { organizationId, receiptId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        client.mes1ReceiptHold.findMany({
          where: { organizationId, receiptId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        client.mes1MaterialRelease.findMany({
          where: { organizationId, receiptId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);
    if (!supplier || !scope) return null;
    return Mes1ReceiptDetailSchema.parse({
      receipt: mapReceipt(receipt),
      supplier: mapSupplier(supplier),
      scope: mapScope(scope),
      purchaseOrder: purchaseOrder ? mapPoRef(purchaseOrder) : null,
      certificates: certificates.map(mapCertificate),
      inspections: inspections.map(mapInspection),
      holds: holds.map(mapHold),
      releases: releases.map(mapRelease),
    });
  }
}
