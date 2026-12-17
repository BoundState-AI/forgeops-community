// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  Mes2AttainQualificationRequestSchema,
  Mes2AuthorizeRequestSchema,
  Mes2BindEvidenceRequestSchema,
  Mes2CreateCertificationRequestSchema,
  Mes2CreateDelegationRequestSchema,
  Mes2CreateScopeRequestSchema,
  Mes2CreateScopeRevisionRequestSchema,
  Mes2CreateSkillRequestSchema,
  Mes2EligibilityRequestSchema,
  Mes2LifecycleRequestSchema,
  Mes2PinOperationRequirementRequestSchema,
  Mes2RevokeDelegationRequestSchema,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type Mes0BuyoffRole,
  type Mes0OperationKind,
  type Mes2AuthorizationDecision,
  type Mes2AuthorizationPurpose,
  type Mes2AttainQualificationRequest,
  type Mes2AuthorizeRequest,
  type Mes2BindEvidenceRequest,
  type Mes2CreateCertificationRequest,
  type Mes2CreateDelegationRequest,
  type Mes2CreateScopeRequest,
  type Mes2CreateScopeRevisionRequest,
  type Mes2CreateSkillRequest,
  type Mes2EligibilityRequest,
  type Mes2LifecycleRequest,
  type Mes2PinOperationRequirementRequest,
  type Mes2RevokeDelegationRequest,
} from '@forgeops/shared';
import { z } from 'zod';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { PolicyService } from '../policy/policy.service';
import {
  MES_COMPETENCY_STORE,
  type Mes2ExecutionBoundaryResult,
  type MesCompetencyStore,
} from './mes-competency.store';

const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 200;

export type MesCompetencyAuthorizationPort = {
  authorizeForExecution(input: {
    organizationId: string;
    projectId: string;
    personId: string;
    actorPersonId: string;
    actorSessionId: string;
    purpose: Extract<Mes2AuthorizationPurpose, 'EXECUTION_START' | 'BUYOFF'>;
    operationKind: Mes0OperationKind;
    travelerRevisionOperationId: string;
    operationInstanceId?: string;
    buyoffRole?: Mes0BuyoffRole | null;
    priorBuyoffPersonIds?: string[];
    asOf?: string;
    actingAsDeputyForPersonId?: string;
    idempotencyKey: string;
  }): Promise<Mes2ExecutionBoundaryResult>;
};

@Injectable()
export class MesCompetencyService implements MesCompetencyAuthorizationPort {
  constructor(
    @Inject(MES_COMPETENCY_STORE) private readonly store: MesCompetencyStore,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async listSkills(principal: AuthenticatedPrincipal) {
    this.requirePolicy(principal, 'mes.competency.read');
    return this.store.listSkills(principal.organizationId);
  }

  async listCertifications(principal: AuthenticatedPrincipal) {
    this.requirePolicy(principal, 'mes.competency.read');
    return this.store.listCertifications(principal.organizationId);
  }

  async getMatrix(principal: AuthenticatedPrincipal, projectId: string, asOf?: string) {
    this.requirePolicy(principal, 'mes.competency.read');
    return this.store.loadMatrix(
      principal.organizationId,
      this.requireUuid(projectId, 'Project'),
      asOf ?? new Date().toISOString(),
    );
  }

  async getPerson(principal: AuthenticatedPrincipal, personId: string) {
    this.requirePolicy(principal, 'mes.competency.read');
    const detail = await this.store.loadPersonDetail(
      principal.organizationId,
      this.requireUuid(personId, 'Person'),
    );
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The person was not found.');
    return detail;
  }

  async createSkill(principal: AuthenticatedPrincipal, request: unknown, idempotencyKey: string) {
    this.requirePolicy(principal, 'mes.competency.manage');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes2CreateSkillRequestSchema, request) as Mes2CreateSkillRequest;
    return this.store.createSkill({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      skillId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
    });
  }

  async createCertification(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.manage');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes2CreateCertificationRequestSchema,
      request,
    ) as Mes2CreateCertificationRequest;
    return this.store.createCertification({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      certificationId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
    });
  }

  async createScope(principal: AuthenticatedPrincipal, request: unknown, idempotencyKey: string) {
    this.requirePolicy(principal, 'mes.competency.manage');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes2CreateScopeRequestSchema, request) as Mes2CreateScopeRequest;
    return this.store.createScope({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      scopeId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
    });
  }

  async createScopeRevision(
    principal: AuthenticatedPrincipal,
    scopeId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.manage');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes2CreateScopeRevisionRequestSchema,
      request,
    ) as Mes2CreateScopeRevisionRequest;
    const scopedScopeId = this.requireUuid(scopeId, 'Scope');
    return this.store.createScopeRevision({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      scopeId: scopedScopeId,
      revisionId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ scopeId: scopedScopeId, request: parsed }),
    });
  }

  async attainQualification(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.attain');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes2AttainQualificationRequestSchema,
      request,
    ) as Mes2AttainQualificationRequest;
    return this.store.attainQualification({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      qualificationId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
    });
  }

  async applyLifecycle(
    principal: AuthenticatedPrincipal,
    qualificationId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.lifecycle');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes2LifecycleRequestSchema, request) as Mes2LifecycleRequest;
    this.requireObservedInstant(parsed.effectiveAt, 'Lifecycle effective time');
    const scopedQualificationId = this.requireUuid(qualificationId, 'Qualification');
    return this.store.applyLifecycle({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      qualificationId: scopedQualificationId,
      eventId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        qualificationId: scopedQualificationId,
        request: parsed,
      }),
    });
  }

  async bindEvidence(
    principal: AuthenticatedPrincipal,
    qualificationId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.attain');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes2BindEvidenceRequestSchema, request) as Mes2BindEvidenceRequest;
    const scopedQualificationId = this.requireUuid(qualificationId, 'Qualification');
    return this.store.bindEvidence({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      qualificationId: scopedQualificationId,
      evidenceId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        qualificationId: scopedQualificationId,
        request: parsed,
      }),
    });
  }

  async createDelegation(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.delegate');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes2CreateDelegationRequestSchema,
      request,
    ) as Mes2CreateDelegationRequest;
    return this.store.createDelegation({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      delegationId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
    });
  }

  async revokeDelegation(
    principal: AuthenticatedPrincipal,
    delegationId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.delegate');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes2RevokeDelegationRequestSchema,
      request,
    ) as Mes2RevokeDelegationRequest;
    this.requireObservedInstant(parsed.revokedAt, 'Delegation revocation time');
    const scopedDelegationId = this.requireUuid(delegationId, 'Delegation');
    return this.store.revokeDelegation({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      delegationId: scopedDelegationId,
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        delegationId: scopedDelegationId,
        request: parsed,
      }),
    });
  }

  async pinOperationRequirement(
    principal: AuthenticatedPrincipal,
    revisionOperationId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.assign');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes2PinOperationRequirementRequestSchema,
      request,
    ) as Mes2PinOperationRequirementRequest;
    const travelerRevisionOperationId = this.requireUuid(
      revisionOperationId,
      'Traveler revision operation',
    );
    return this.store.pinOperationRequirement({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      requirementId: uuidv7(),
      travelerRevisionOperationId,
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        travelerRevisionOperationId,
        request: parsed,
      }),
    });
  }

  async recordEligibility(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.requirePolicy(principal, 'mes.competency.assign');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes2EligibilityRequestSchema, request) as Mes2EligibilityRequest;
    return this.store.recordEligibility({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      snapshotId: uuidv7(),
      request: parsed,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
    });
  }

  async authorize(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ): Promise<Mes2AuthorizationDecision> {
    this.requirePolicy(principal, 'mes.competency.authorize');
    const sessionId = this.requireSession(principal);
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(Mes2AuthorizeRequestSchema, request) as Mes2AuthorizeRequest;
    const mayEvaluateAnotherPerson = principal.roleKeys.some((role) =>
      ['ENGINEER', 'MANUFACTURING_ENGINEER', 'QUALITY_ENGINEER'].includes(role),
    );
    if (parsed.personId !== principal.personId && !mayEvaluateAnotherPerson) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'Operators may evaluate only their own current competency.',
      );
    }
    const observedAt = new Date().toISOString();
    return this.store.authorize({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: sessionId,
      decisionId: uuidv7(),
      projectId: parsed.projectId,
      personId: parsed.personId,
      purpose: parsed.purpose,
      operationKind: parsed.operationKind,
      priorBuyoffPersonIds: parsed.priorBuyoffPersonIds,
      asOf: observedAt,
      idempotencyKey,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
      ...(parsed.travelerRevisionOperationId !== undefined
        ? { travelerRevisionOperationId: parsed.travelerRevisionOperationId }
        : {}),
      ...(parsed.operationInstanceId !== undefined
        ? { operationInstanceId: parsed.operationInstanceId }
        : {}),
      ...(parsed.buyoffRole !== undefined ? { buyoffRole: parsed.buyoffRole } : {}),
      ...(parsed.requiredScopeRevisionIds !== undefined
        ? { requiredScopeRevisionIds: parsed.requiredScopeRevisionIds }
        : {}),
      ...(parsed.allowDeputy !== undefined ? { allowDeputy: parsed.allowDeputy } : {}),
      ...(parsed.independenceRequired !== undefined
        ? { independenceRequired: parsed.independenceRequired }
        : {}),
      ...(parsed.actingAsDeputyForPersonId !== undefined
        ? { actingAsDeputyForPersonId: parsed.actingAsDeputyForPersonId }
        : {}),
    });
  }

  async authorizeForExecution(input: {
    organizationId: string;
    projectId: string;
    personId: string;
    actorPersonId: string;
    actorSessionId: string;
    purpose: Extract<Mes2AuthorizationPurpose, 'EXECUTION_START' | 'BUYOFF'>;
    operationKind: Mes0OperationKind;
    travelerRevisionOperationId: string;
    operationInstanceId?: string;
    buyoffRole?: Mes0BuyoffRole | null;
    priorBuyoffPersonIds?: string[];
    asOf?: string;
    actingAsDeputyForPersonId?: string;
    idempotencyKey: string;
  }): Promise<Mes2ExecutionBoundaryResult> {
    this.requireIdempotencyKey(input.idempotencyKey);
    return this.store.authorizeExecutionBoundary({
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      projectId: input.projectId,
      personId: input.personId,
      purpose: input.purpose,
      operationKind: input.operationKind,
      travelerRevisionOperationId: input.travelerRevisionOperationId,
      decisionId: uuidv7(),
      idempotencyKey: input.idempotencyKey,
      requestFingerprint: hashCanonicalJson({
        purpose: input.purpose,
        travelerRevisionOperationId: input.travelerRevisionOperationId,
        personId: input.personId,
        buyoffRole: input.buyoffRole ?? null,
        priorBuyoffPersonIds: input.priorBuyoffPersonIds ?? [],
        asOf: input.asOf ?? null,
      }),
      ...(input.operationInstanceId !== undefined
        ? { operationInstanceId: input.operationInstanceId }
        : {}),
      ...(input.buyoffRole !== undefined ? { buyoffRole: input.buyoffRole } : {}),
      ...(input.priorBuyoffPersonIds !== undefined
        ? { priorBuyoffPersonIds: input.priorBuyoffPersonIds }
        : {}),
      ...(input.asOf !== undefined ? { asOf: input.asOf } : {}),
      ...(input.actingAsDeputyForPersonId !== undefined
        ? { actingAsDeputyForPersonId: input.actingAsDeputyForPersonId }
        : {}),
    });
  }

  private requirePolicy(principal: AuthenticatedPrincipal, action: PolicyAction): void {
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
      throw new ForgeOpsError(
        'UNAUTHENTICATED',
        'A bound session is required for MES2 competency mutations.',
      );
    }
    return principal.sessionId;
  }

  private requireIdempotencyKey(key: string): void {
    if (key.trim().length < IDEMPOTENCY_KEY_MIN || key.trim().length > IDEMPOTENCY_KEY_MAX) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'MES2 competency mutations require an Idempotency-Key.',
      );
    }
  }

  private requireUuid(value: string, label: string): string {
    if (!z.uuid().safeParse(value).success) {
      throw new ForgeOpsError('BAD_REQUEST', `${label} must be a UUID.`);
    }
    return value;
  }

  private requireObservedInstant(value: string, label: string): void {
    const instant = Date.parse(value);
    if (!Number.isFinite(instant) || instant > Date.now() + 60_000) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        `${label} cannot be in the future; lifecycle projections are effective when observed.`,
      );
    }
  }
}
