// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4B NCR service
 * Purpose: Authenticates and validates the NCR command surface before the
 * atomic Prisma store applies a governed mutation.
 */

import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { PolicyAction } from '@forgeops/policy';
import {
  MES0_ALLOWLIST,
  Mes4bBoardProposalRequestSchema,
  Mes4bBoardVoteRequestSchema,
  Mes4bClosureRequestSchema,
  Mes4bContainmentRequestSchema,
  Mes4bDispositionOperationRequestSchema,
  Mes4bEscapeRequestSchema,
  Mes4bNcrStateSchema,
  Mes4bReopenVoidRequestSchema,
  Mes4bRaiseRequestSchema,
  Mes4bScopeRequestSchema,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type Mes4bBoardProposalRequest,
  type Mes4bBoardVoteRequest,
  type Mes4bClosureRequest,
  type Mes4bContainmentRequest,
  type Mes4bDispositionOperationRequest,
  type Mes4bEscapeRequest,
  type Mes4bReopenVoidRequest,
  type Mes4bRaiseRequest,
  type Mes4bScopeRequest,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { MesCompetencyService } from '../mes-competency/mes-competency.service';
import { MES_EXECUTION_STORE, type MesExecutionStore } from '../mes-execution/mes-execution.store';
import { PolicyService } from '../policy/policy.service';
import { MES_NCR_STORE, type MesNcrStore } from './mes-ncr.store';

const transitionRequestSchema = z.object({
  toState: Mes4bNcrStateSchema,
  authority: z.string().trim().min(1).max(500).nullable().optional(),
  rationale: z.string().trim().min(1).max(2000).nullable().optional(),
});

const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 200;

@Injectable()
export class MesNcrService {
  constructor(
    @Inject(MES_NCR_STORE) private readonly store: MesNcrStore,
    @Inject(MES_EXECUTION_STORE) private readonly execution: MesExecutionStore,
    @Inject(MesCompetencyService) private readonly competency: MesCompetencyService,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async list(principal: AuthenticatedPrincipal, projectId?: string) {
    this.authorize(principal, 'mes.ncr.read');
    return this.store.listNcrs(principal.organizationId, projectId);
  }

  async get(principal: AuthenticatedPrincipal, ncrId: string) {
    this.authorize(principal, 'mes.ncr.read');
    const ncr = await this.store.loadNcr(principal.organizationId, ncrId);
    if (!ncr) throw new ForgeOpsError('NOT_FOUND', 'The MES4B NCR was not found.');
    return ncr;
  }

  async raise(
    principal: AuthenticatedPrincipal,
    operationInstanceId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.ncr.raise');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes4bRaiseRequestSchema, request) as Mes4bRaiseRequest;
    if (parsed.sourceOperationInstanceId !== operationInstanceId) {
      throw new ForgeOpsError(
        'CONFLICT',
        'The NCR trigger operation must match the route operation.',
      );
    }
    const ncrId = uuidv7();
    const displayId = `NCR-${ncrId.slice(-12).toUpperCase()}`;
    const result = await this.store.raise({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ operationInstanceId, request: parsed }),
      ncrId,
      displayId,
      request: parsed,
    });
    if (!result) throw new ForgeOpsError('NOT_FOUND', 'The MES4A trigger operation was not found.');
    return result;
  }

  async containment(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.containment',
      idempotencyKey,
      Mes4bContainmentRequestSchema,
      request,
      (parsed: Mes4bContainmentRequest) =>
        this.store.recordContainment({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
          ncrId,
          request: parsed,
        }),
    );
  }

  async scope(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.scope',
      idempotencyKey,
      Mes4bScopeRequestSchema,
      request,
      (parsed: Mes4bScopeRequest) =>
        this.store.recordScope({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
          ncrId,
          request: parsed,
        }),
    );
  }

  async decision(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.decision',
      idempotencyKey,
      Mes4bBoardProposalRequestSchema,
      request,
      (parsed: Mes4bBoardProposalRequest) =>
        this.store.recordDecision({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
          ncrId,
          decisionId: uuidv7(),
          request: parsed,
        }),
    );
  }

  async vote(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    proposalId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.decision',
      idempotencyKey,
      Mes4bBoardVoteRequestSchema,
      request,
      (parsed: Mes4bBoardVoteRequest) =>
        this.store.recordVote({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, proposalId, request: parsed }),
          ncrId,
          proposalId,
          request: parsed,
        }),
    );
  }

  async appendDispositionOperation(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.ncr.disposition_operation');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes4bDispositionOperationRequestSchema,
      request,
    ) as Mes4bDispositionOperationRequest;
    const operationId = parsed.operationInstanceId ?? uuidv7();
    const authorizationContext = await this.store.loadDispositionOperationAuthorizationContext(
      principal.organizationId,
      ncrId,
    );
    if (!authorizationContext) {
      throw new ForgeOpsError('NOT_FOUND', 'The MES4B NCR or source operation was not found.');
    }
    const competencyBoundary = await this.competency.authorizeForExecution({
      organizationId: principal.organizationId,
      projectId: authorizationContext.projectId,
      personId: principal.personId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      purpose: 'EXECUTION_START',
      operationKind: authorizationContext.operationKind,
      travelerRevisionOperationId: authorizationContext.travelerRevisionOperationId,
      idempotencyKey: `${idempotencyKey}:mes2-start`.slice(0, IDEMPOTENCY_KEY_MAX),
    });
    let competencyAuthorizationDecisionId: string | null = null;
    if (competencyBoundary.mode === 'MES0_FALLBACK') {
      if (!MES0_ALLOWLIST.personIds.some((id) => id === principal.personId)) {
        throw new ForgeOpsError(
          'CONFLICT',
          'The executing person is not on the MES0 synthetic allowlist.',
          { code: 'START_CHECK_FAILED' },
        );
      }
    } else {
      if (!competencyBoundary.decision.authorized) {
        throw new ForgeOpsError(
          'CONFLICT',
          competencyBoundary.decision.refusalMessage ??
            'MES2 competency authorization refused this disposition operation.',
          { code: competencyBoundary.decision.refusalCode ?? 'NOT_AUTHORIZED' },
        );
      }
      competencyAuthorizationDecisionId = competencyBoundary.decision.id;
    }
    const operationInstance = await this.store.appendDispositionOperation({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
      ncrId,
      linkId: uuidv7(),
      operationInstanceId: operationId,
      competencyAuthorizationDecisionId,
      startCheckId: uuidv7(),
      firstTransitionId: uuidv7(),
      secondTransitionId: uuidv7(),
      request: parsed,
    });
    if (!operationInstance) throw new ForgeOpsError('NOT_FOUND', 'The MES4B NCR was not found.');
    const [updatedNcr, operation] = await Promise.all([
      this.get(principal, ncrId),
      this.execution.loadOperation(principal.organizationId, operationInstance),
    ]);
    return { ncr: updatedNcr, operation };
  }

  async transition(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.ncr.transition');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(transitionRequestSchema, request);
    if (
      parsed.toState === 'CLOSED' ||
      parsed.toState === 'REOPENED' ||
      parsed.toState === 'VOIDED'
    ) {
      throw new ForgeOpsError(
        'CONFLICT',
        'Use the dedicated gated NCR command for closure, reopen, or void.',
      );
    }
    const current = await this.get(principal, ncrId);
    return this.store.transition({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
      ncrId,
      transitionId: uuidv7(),
      fromState: current.state,
      toState: parsed.toState,
      authority: parsed.authority ?? null,
      rationale: parsed.rationale ?? null,
    });
  }

  async close(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.closure',
      idempotencyKey,
      Mes4bClosureRequestSchema,
      request,
      (parsed: Mes4bClosureRequest) =>
        this.store.close({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
          ncrId,
          transitionId: uuidv7(),
          effectivenessEventId: uuidv7(),
          packageId: uuidv7(),
          request: parsed,
        }),
    );
  }

  async reopen(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.reopen',
      idempotencyKey,
      Mes4bReopenVoidRequestSchema,
      request,
      (parsed: Mes4bReopenVoidRequest) =>
        this.store.reopen({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
          ncrId,
          transitionId: uuidv7(),
          request: parsed,
        }),
    );
  }

  async void(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.void',
      idempotencyKey,
      Mes4bReopenVoidRequestSchema,
      request,
      (parsed: Mes4bReopenVoidRequest) =>
        this.store.void({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
          ncrId,
          transitionId: uuidv7(),
          request: parsed,
        }),
    );
  }

  async escape(
    principal: AuthenticatedPrincipal,
    ncrId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    return this.mutate(
      principal,
      'mes.ncr.escape',
      idempotencyKey,
      Mes4bEscapeRequestSchema,
      request,
      (parsed: Mes4bEscapeRequest) =>
        this.store.recordEscape({
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: this.requireSession(principal),
          idempotencyKey,
          requestFingerprint: hashCanonicalJson({ ncrId, request: parsed }),
          ncrId,
          escapeId: uuidv7(),
          request: parsed,
        }),
    );
  }

  async issuePackage(principal: AuthenticatedPrincipal, ncrId: string, idempotencyKey: string) {
    this.authorize(principal, 'mes.ncr.package.export');
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    return this.store.issuePackage({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ ncrId, export: true }),
      ncrId,
      packageId: uuidv7(),
    });
  }

  async getPackage(principal: AuthenticatedPrincipal, ncrId: string) {
    this.authorize(principal, 'mes.ncr.package.export');
    const artifact = await this.store.loadPackage(principal.organizationId, ncrId);
    if (!artifact)
      throw new ForgeOpsError('NOT_FOUND', 'The NCR disposition package was not found.');
    return { ...artifact, content: Buffer.from(artifact.content).toString('base64') };
  }

  async acceptance(principal: AuthenticatedPrincipal, travelerInstanceId: string) {
    this.authorize(principal, 'mes.ncr.read');
    return this.store.evaluateAcceptance(principal.organizationId, travelerInstanceId);
  }

  private async mutate<TRequest, TResult>(
    principal: AuthenticatedPrincipal,
    action: PolicyAction,
    idempotencyKey: string,
    schema: { safeParse(input: unknown): { success: true; data: TRequest } | { success: false } },
    request: unknown,
    execute: (parsed: TRequest) => Promise<TResult>,
  ): Promise<TResult> {
    this.authorize(principal, action);
    this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    return execute(parseRequest(schema, request));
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
    if (decision.effect !== 'ALLOW')
      throw new ForgeOpsError('FORBIDDEN', decision.reason ?? 'forbidden');
  }

  private requireSession(principal: AuthenticatedPrincipal): string {
    if (!principal.sessionId)
      throw new ForgeOpsError('UNAUTHENTICATED', 'A bound session is required for MES4B actions.');
    return principal.sessionId;
  }

  private requireIdempotencyKey(key: string): void {
    if (key.trim().length < IDEMPOTENCY_KEY_MIN || key.trim().length > IDEMPOTENCY_KEY_MAX) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'MES4B mutations require an Idempotency-Key.',
      );
    }
  }
}
