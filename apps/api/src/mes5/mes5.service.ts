// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES5 service
 * Purpose: Authorizes and validates the MEX-12..16/MEX-12A command surface
 * before delegating to the atomic genealogy and as-built store.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  Mes5AcceptanceRequestSchema,
  Mes5AsBuiltExportRequestSchema,
  Mes5GenealogyCommandSchema,
  Mes5IdentityCreateRequestSchema,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type Mes5AcceptanceRequest,
  type Mes5AsBuiltExportRequest,
  type Mes5GenealogyCommand,
  type Mes5IdentityCreateRequest,
} from '@forgeops/shared';
import { z } from 'zod';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { PolicyService } from '../policy/policy.service';
import { MES_SUPPLIER_STORE, type MesSupplierStore } from '../mes-supplier/mes-supplier.store';
import { MES5_STORE, type Mes5Store } from './mes5.store';

const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 200;

@Injectable()
export class Mes5Service {
  constructor(
    @Inject(MES5_STORE) private readonly store: Mes5Store,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(MES_SUPPLIER_STORE) private readonly supplierStore: MesSupplierStore,
  ) {}

  async listGenealogy(principal: AuthenticatedPrincipal, travelerInstanceId: string) {
    this.authorize(principal, 'mes.genealogy.read');
    const detail = await this.store.listInstanceGenealogy(
      principal.organizationId,
      this.requireUuid(travelerInstanceId, 'Traveler instance'),
    );
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return detail;
  }

  async registerIdentity(
    principal: AuthenticatedPrincipal,
    projectId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.genealogy.write');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes5IdentityCreateRequestSchema,
      request,
    ) as Mes5IdentityCreateRequest;
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    if (
      parsed.identityKind === 'LOT_CONTROLLED' &&
      parsed.issuedQuantity > 0 &&
      parsed.feedstockLotId &&
      (await this.supplierStore.requiresReleasedReceiptForLot(
        principal.organizationId,
        parsed.feedstockLotId,
      )) &&
      !(await this.supplierStore.assertReleasedForLot(
        principal.organizationId,
        parsed.feedstockLotId,
      ))
    ) {
      throw new ForgeOpsError(
        'CONFLICT',
        'A MES1-controlled feedstock lot requires an authorized material release before MES5 registration.',
        { code: 'RECEIPT_NOT_RELEASED' },
      );
    }
    const result = await this.store.registerIdentity({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      identityId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!result)
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The requested MES5 project or source identity was not found.',
      );
    return result;
  }

  async appendGenealogy(
    principal: AuthenticatedPrincipal,
    projectId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.genealogy.write');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes5GenealogyCommandSchema, request) as Mes5GenealogyCommand;
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    const result = await this.store.appendGenealogy({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      operationId: uuidv7(),
      edgeId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
    });
    if (!result)
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The requested MES5 project or genealogy identity was not found.',
      );
    return result;
  }

  async evaluateAcceptance(
    principal: AuthenticatedPrincipal,
    travelerInstanceId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.acceptance.evaluate');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes5AcceptanceRequestSchema, request) as Mes5AcceptanceRequest;
    const scopedInstanceId = this.requireUuid(travelerInstanceId, 'Traveler instance');
    const result = await this.store.evaluateAcceptance({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      travelerInstanceId: scopedInstanceId,
      evaluationId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        travelerInstanceId: scopedInstanceId,
        request: parsed,
      }),
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return result;
  }

  async exportAsBuilt(
    principal: AuthenticatedPrincipal,
    travelerInstanceId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.as-built.export');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes5AsBuiltExportRequestSchema,
      request,
    ) as Mes5AsBuiltExportRequest;
    const scopedInstanceId = this.requireUuid(travelerInstanceId, 'Traveler instance');
    const artifact = await this.store.issueAsBuilt({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      travelerInstanceId: scopedInstanceId,
      artifactId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        travelerInstanceId: scopedInstanceId,
        request: parsed,
      }),
    });
    if (!artifact) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return this.presentArtifact(artifact);
  }

  async getLatestAsBuilt(principal: AuthenticatedPrincipal, travelerInstanceId: string) {
    this.authorize(principal, 'mes.as-built.read');
    const artifact = await this.store.loadLatestArtifact(
      principal.organizationId,
      this.requireUuid(travelerInstanceId, 'Traveler instance'),
    );
    if (!artifact)
      throw new ForgeOpsError('NOT_FOUND', 'The MES5 as-built artifact was not found.');
    return this.presentArtifact(artifact);
  }

  async getAsBuilt(principal: AuthenticatedPrincipal, artifactId: string) {
    this.authorize(principal, 'mes.as-built.read');
    const artifact = await this.store.loadArtifact(
      principal.organizationId,
      this.requireUuid(artifactId, 'Artifact'),
    );
    if (!artifact)
      throw new ForgeOpsError('NOT_FOUND', 'The MES5 as-built artifact was not found.');
    return this.presentArtifact(artifact);
  }

  private presentArtifact(
    artifact: Awaited<ReturnType<Mes5Store['loadArtifact']>> extends infer T
      ? Exclude<T, null>
      : never,
  ) {
    return { ...artifact, content: Buffer.from(artifact.content).toString('base64') };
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
      throw new ForgeOpsError('UNAUTHENTICATED', 'A bound session is required for MES5 mutations.');
    }
    return principal.sessionId;
  }

  private requireIdempotencyKey(key: string): void {
    if (key.trim().length < IDEMPOTENCY_KEY_MIN || key.trim().length > IDEMPOTENCY_KEY_MAX) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'MES5 mutations require an Idempotency-Key.',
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
