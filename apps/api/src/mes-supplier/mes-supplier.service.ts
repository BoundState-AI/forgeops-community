// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 service
 * Purpose: Authorizes and validates the supplier-quality command surface
 * before delegating to the atomic store.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  Mes1CertificateReviewRequestSchema,
  Mes1CreateReceiptRequestSchema,
  Mes1CreateScopeRequestSchema,
  Mes1CreateSupplierRequestSchema,
  Mes1HoldRequestSchema,
  Mes1InspectionRequestSchema,
  Mes1ObservePoRequestSchema,
  Mes1ReleaseRequestSchema,
  Mes1SupplierStatusQuerySchema,
  Mes1TransitionSupplierRequestSchema,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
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
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { PolicyService } from '../policy/policy.service';
import { MES_SUPPLIER_STORE, type MesSupplierStore } from './mes-supplier.store';

const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 200;

@Injectable()
export class MesSupplierService {
  constructor(
    @Inject(MES_SUPPLIER_STORE) private readonly store: MesSupplierStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async listSuppliers(principal: AuthenticatedPrincipal, projectId?: string) {
    this.authorize(principal, 'mes.supplier.read');
    return this.store.listSuppliers(
      principal.organizationId,
      projectId ? this.requireUuid(projectId, 'Project') : undefined,
    );
  }

  async getSupplier(principal: AuthenticatedPrincipal, supplierId: string) {
    this.authorize(principal, 'mes.supplier.read');
    const supplier = await this.store.loadSupplier(
      principal.organizationId,
      this.requireUuid(supplierId, 'Supplier'),
    );
    if (!supplier) throw new ForgeOpsError('NOT_FOUND', 'The MES1 supplier was not found.');
    return supplier;
  }

  async createSupplier(
    principal: AuthenticatedPrincipal,
    projectId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.supplier.manage');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes1CreateSupplierRequestSchema,
      request,
    ) as Mes1CreateSupplierRequest;
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    const result = await this.store.createSupplier({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      supplierId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES1 project was not found.');
    return result;
  }

  async transitionSupplier(
    principal: AuthenticatedPrincipal,
    supplierId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.supplier.transition');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes1TransitionSupplierRequestSchema,
      request,
    ) as Mes1TransitionSupplierRequest;
    const scopedSupplierId = this.requireUuid(supplierId, 'Supplier');
    const result = await this.store.transitionSupplier({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      supplierId: scopedSupplierId,
      transitionId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ supplierId: scopedSupplierId, request: parsed }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES1 supplier was not found.');
    return result;
  }

  async createScope(
    principal: AuthenticatedPrincipal,
    supplierId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.supplier.scope');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes1CreateScopeRequestSchema, request) as Mes1CreateScopeRequest;
    const scopedSupplierId = this.requireUuid(supplierId, 'Supplier');
    const result = await this.store.createScope({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      supplierId: scopedSupplierId,
      scopeId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ supplierId: scopedSupplierId, request: parsed }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES1 supplier was not found.');
    return result;
  }

  async supplierStatus(
    principal: AuthenticatedPrincipal,
    projectId: string,
    query: { commodity?: string; processFamily?: string; at?: string },
  ) {
    this.authorize(principal, 'mes.supplier.read');
    const parsed = parseRequest(Mes1SupplierStatusQuerySchema, {
      commodity: query.commodity,
      processFamily: query.processFamily,
      at: query.at,
    });
    return this.store.listSupplierStatus(
      principal.organizationId,
      this.requireUuid(projectId, 'Project'),
      parsed.commodity,
      parsed.processFamily,
      parsed.at ?? new Date().toISOString(),
    );
  }

  async observePo(
    principal: AuthenticatedPrincipal,
    projectId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.receiving.observe_po');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes1ObservePoRequestSchema, request) as Mes1ObservePoRequest;
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    const result = await this.store.observePo({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      poRefId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!result)
      throw new ForgeOpsError('NOT_FOUND', 'The MES1 project or supplier was not found.');
    return result;
  }

  async createReceipt(
    principal: AuthenticatedPrincipal,
    projectId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.receiving.receipt');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes1CreateReceiptRequestSchema,
      request,
    ) as Mes1CreateReceiptRequest;
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    const result = await this.store.createReceipt({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      receiptId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!result)
      throw new ForgeOpsError('NOT_FOUND', 'The MES1 project, supplier, or scope was not found.');
    return result;
  }

  async listReceipts(principal: AuthenticatedPrincipal, projectId: string) {
    this.authorize(principal, 'mes.receiving.read');
    return this.store.listReceipts(
      principal.organizationId,
      this.requireUuid(projectId, 'Project'),
    );
  }

  async getReceipt(principal: AuthenticatedPrincipal, receiptId: string) {
    this.authorize(principal, 'mes.receiving.read');
    const detail = await this.store.loadReceiptDetail(
      principal.organizationId,
      this.requireUuid(receiptId, 'Receipt'),
    );
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The MES1 quality receipt was not found.');
    return detail;
  }

  async recordCertificate(
    principal: AuthenticatedPrincipal,
    receiptId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.receiving.certificate');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes1CertificateReviewRequestSchema,
      request,
    ) as Mes1CertificateReviewRequest;
    const scopedReceiptId = this.requireUuid(receiptId, 'Receipt');
    const result = await this.store.recordCertificate({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      receiptId: scopedReceiptId,
      certificateId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ receiptId: scopedReceiptId, request: parsed }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES1 quality receipt was not found.');
    return result;
  }

  async recordInspection(
    principal: AuthenticatedPrincipal,
    receiptId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.receiving.inspect');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes1InspectionRequestSchema, request) as Mes1InspectionRequest;
    const scopedReceiptId = this.requireUuid(receiptId, 'Receipt');
    const result = await this.store.recordInspection({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      receiptId: scopedReceiptId,
      inspectionId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ receiptId: scopedReceiptId, request: parsed }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES1 quality receipt was not found.');
    return result;
  }

  async recordHold(
    principal: AuthenticatedPrincipal,
    receiptId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.receiving.hold');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes1HoldRequestSchema, request) as Mes1HoldRequest;
    const scopedReceiptId = this.requireUuid(receiptId, 'Receipt');
    const result = await this.store.recordHold({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      receiptId: scopedReceiptId,
      holdId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ receiptId: scopedReceiptId, request: parsed }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES1 quality receipt was not found.');
    return result;
  }

  async releaseReceipt(
    principal: AuthenticatedPrincipal,
    receiptId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.receiving.release');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes1ReleaseRequestSchema, request) as Mes1ReleaseRequest;
    const scopedReceiptId = this.requireUuid(receiptId, 'Receipt');
    const result = await this.store.releaseReceipt({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      receiptId: scopedReceiptId,
      releaseId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ receiptId: scopedReceiptId, request: parsed }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES1 quality receipt was not found.');
    return result;
  }

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    const decision = this.policy.decide({
      principal: {
        organizationId: principal.organizationId,
        personId: principal.personId,
        roleKeys: principal.roleKeys,
      },
      action,
      resource: { organizationId: principal.organizationId },
    });
    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError('FORBIDDEN', decision.reason ?? 'forbidden');
    }
  }

  private requireSession(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId) {
      throw new ForgeOpsError('UNAUTHENTICATED', 'A bound session is required for MES1 mutations.');
    }
    return principal.sessionId;
  }

  private requireIdempotencyKey(key: string): void {
    if (key.trim().length < IDEMPOTENCY_KEY_MIN || key.trim().length > IDEMPOTENCY_KEY_MAX) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'MES1 mutations require an Idempotency-Key between 8 and 200 characters.',
      );
    }
  }

  private requireUuid(value: string, label: string): string {
    if (!z.uuid().safeParse(value).success) {
      throw new ForgeOpsError('BAD_REQUEST', `${label} must be a UUID.`);
    }
    return value;
  }
}
