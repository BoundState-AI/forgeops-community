// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4A Execution Service
 * Purpose: Authorizes and validates the bounded MEX-06..11 command surface
 * before delegating each mutation to the atomic execution store.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  MES0_ALLOWLIST,
  MES0_INSPECTOR_PERSON_ID,
  MES0_OPERATOR_PERSON_ID,
  MES4A_SYNTHETIC_VISIBILITY,
  Mes0ProcessValueSchema,
  Mes4aCaptureActualRequestSchema,
  Mes4aRecordBuyoffRequestSchema,
  Mes4aStartOperationRequestSchema,
  Mes4aTransitionOperationRequestSchema,
  evaluateMes0Clock,
  evaluateMes0CommitTime,
  evaluateMes0Cs3Composition,
  evaluateMes0Visibility,
  hashCanonicalJson,
  mes4aProcessControllerContractVersionIsValid,
  resolveMes4aOperationContract,
  type AuthenticatedPrincipal,
  type Mes0OperationKind,
  type Mes0OperationState,
  type Mes4aCaptureActualRequest,
  type Mes4aRecordBuyoffRequest,
  type Mes4aStartOperationRequest,
  type Mes4aTransitionOperationRequest,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { MesCompetencyService } from '../mes-competency/mes-competency.service';
import { MesEquipmentService } from '../mes-equipment/mes-equipment.service';
import { PolicyService } from '../policy/policy.service';
import {
  MES_TRAVELER_STORE,
  type MesTravelerInstanceDetail,
  type MesTravelerStore,
} from '../mes-traveler/mes-traveler.store';
import {
  MES_EXECUTION_STORE,
  type MesExecutionDetail,
  type MesExecutionStore,
} from './mes-execution.store';

const IDEMPOTENCY_KEY_MIN = 8;
const IDEMPOTENCY_KEY_MAX = 200;

function refusalToError(code: string, message: string): ForgeOpsError {
  return new ForgeOpsError('CONFLICT', message, { code });
}

function numberParam(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ForgeOpsError('BAD_REQUEST', 'Operation sequence must be a positive integer.');
  }
  return parsed;
}

@Injectable()
export class MesExecutionService {
  constructor(
    @Inject(MES_EXECUTION_STORE) private readonly store: MesExecutionStore,
    @Inject(MES_TRAVELER_STORE) private readonly travelerStore: MesTravelerStore,
    @Inject(MesCompetencyService) private readonly competency: MesCompetencyService,
    @Inject(MesEquipmentService) private readonly equipment: MesEquipmentService,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async getOperation(
    principal: AuthenticatedPrincipal,
    operationInstanceId: string,
  ): Promise<MesExecutionDetail> {
    this.authorize(principal, 'mes.execution.read');
    const detail = await this.store.loadOperation(principal.organizationId, operationInstanceId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The MES4A operation was not found.');
    return detail;
  }

  async getInstanceExecution(
    principal: AuthenticatedPrincipal,
    travelerInstanceId: string,
  ): Promise<MesExecutionDetail[]> {
    this.authorize(principal, 'mes.execution.read');
    await this.requireTravelerInstance(principal, travelerInstanceId);
    return this.store.listInstanceOperations(principal.organizationId, travelerInstanceId);
  }

  async startOperation(
    principal: AuthenticatedPrincipal,
    travelerInstanceId: string,
    sequenceParam: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.execution.start');
    this.requireIdempotencyKey(idempotencyKey);
    this.requireSession(principal);
    const parsed = parseRequest(
      Mes4aStartOperationRequestSchema,
      request,
    ) as Mes4aStartOperationRequest;
    const sequence = numberParam(sequenceParam);
    const detail = await this.requireTravelerInstance(principal, travelerInstanceId);
    if (
      !detail.erpAssociation ||
      detail.currentBinding.travelerRevisionId !== parsed.expectedRevisionId
    ) {
      throw refusalToError(
        'REVISION_OR_ASSOCIATION_INVALID',
        'Start requires the current ERP-associated released traveler revision.',
      );
    }
    const operation = detail.boundRevision.operations.find(
      (candidate) => candidate.sequence === sequence,
    );
    if (!operation) throw new ForgeOpsError('NOT_FOUND', 'The traveler operation was not found.');
    await this.validateStartSnapshots(
      principal.organizationId,
      detail.instance.projectId,
      operation.operationKind,
      parsed,
    );
    const cs3 = evaluateMes0Cs3Composition(operation.operationKind, operation.processBaseline);
    if (!cs3.ok) throw refusalToError(cs3.code, cs3.message);
    const competencyAuthorizationDecisionId = await this.requireCompetencyOrAllowlist({
      principal,
      projectId: detail.instance.projectId,
      purpose: 'EXECUTION_START',
      operationKind: operation.operationKind,
      travelerRevisionOperationId: operation.id,
      idempotencyKey: `${idempotencyKey}:mes2-start`.slice(0, IDEMPOTENCY_KEY_MAX),
    });
    const contract = resolveMes4aOperationContract({
      operationKind: operation.operationKind,
      ...(operation.executionContract ? { executionContract: operation.executionContract } : {}),
    });
    const fingerprint = hashCanonicalJson({ travelerInstanceId, sequence, ...parsed });
    const started = await this.store.startOperation({
      organizationId: principal.organizationId,
      projectId: detail.instance.projectId,
      travelerInstanceId,
      definitionId: detail.boundRevision.definitionId,
      sequence,
      operationInstanceId: uuidv7(),
      competencyAuthorizationDecisionId,
      startCheckId: uuidv7(),
      firstTransitionId: uuidv7(),
      secondTransitionId: uuidv7(),
      expectedRevisionId: parsed.expectedRevisionId,
      terminalId: parsed.terminalId,
      equipment: parsed.equipment,
      fixture: parsed.fixture,
      metrology: parsed.metrology,
      executionContract: contract,
      processBaseline: operation.processBaseline,
      operation,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!started) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return this.getOperation(principal, started.id);
  }

  async transitionOperation(
    principal: AuthenticatedPrincipal,
    operationInstanceId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.execution.transition');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes4aTransitionOperationRequestSchema,
      request,
    ) as Mes4aTransitionOperationRequest;
    const detail = await this.getOperation(principal, operationInstanceId);
    const toState = parsed.toState as Mes0OperationState;
    const mandatorySkip = toState === 'SKIPPED';
    if (mandatorySkip && !this.hasSkipAuthority(principal)) {
      throw refusalToError(
        'MANDATORY_SKIP_UNAUTHORIZED',
        'Only a manufacturing or quality authority may skip an operation.',
      );
    }
    const fingerprint = hashCanonicalJson({ operationInstanceId, ...parsed });
    const transition = await this.store.transitionOperation({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: detail.operation.projectId,
      operationInstanceId,
      transitionId: uuidv7(),
      expectedFromState: detail.operation.state,
      toState,
      terminalId: parsed.terminalId,
      skipRationale: parsed.skipRationale ?? null,
      skipAuthorityPersonId: mandatorySkip ? principal.personId : null,
      baselineImpactRef: parsed.baselineImpactRef ?? null,
      supersedesId: parsed.supersedesId ?? null,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!transition) throw new ForgeOpsError('NOT_FOUND', 'The MES4A operation was not found.');
    return this.getOperation(principal, operationInstanceId);
  }

  async captureActual(
    principal: AuthenticatedPrincipal,
    operationInstanceId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.execution.actual');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes4aCaptureActualRequestSchema,
      request,
    ) as Mes4aCaptureActualRequest;
    const detail = await this.getOperation(principal, operationInstanceId);
    if (!['IN_PROGRESS', 'COMPLETE'].includes(detail.operation.state)) {
      throw refusalToError(
        'OPERATION_NOT_EXECUTING',
        'Actuals can only be captured for an executing operation.',
      );
    }
    if (
      parsed.captureSource === 'PROCESS_CONTROLLER' &&
      (!parsed.externalRunId ||
        !parsed.externalSessionId ||
        !mes4aProcessControllerContractVersionIsValid(parsed.adapterContractVersion) ||
        !parsed.sourceSnapshotDigestSha256)
    ) {
      throw refusalToError(
        'ADAPTER_INCOMPLETE',
        'Process-controller actuals require a complete read-only adapter observation.',
      );
    }
    if (
      parsed.valueRole === 'MEASURED_ACTUAL' &&
      (!parsed.instrumentId || !parsed.method || !parsed.samplingBasis)
    ) {
      throw refusalToError(
        'INCOMPLETE_ACTUAL',
        'Measured actuals require instrument identity, method, and sampling basis.',
      );
    }
    const commitTime = {
      value: new Date().toISOString(),
      source: 'FORGEOPS_COMMIT' as const,
      role: 'COMMIT' as const,
    };
    const value = Mes0ProcessValueSchema.parse({
      id: uuidv7(),
      organizationId: principal.organizationId,
      projectId: detail.operation.projectId,
      operationInstanceId,
      name: parsed.name,
      numericValue: parsed.numericValue,
      unit: parsed.unit,
      qualifier: parsed.qualifier,
      valueRole: parsed.valueRole,
      captureSource: parsed.captureSource,
      instrumentId: parsed.instrumentId ?? null,
      method: parsed.method ?? null,
      sampleTime: parsed.sampleTime,
      commitTime,
      captureStatus: parsed.captureStatus,
      inferred: false,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
    });
    const commit = evaluateMes0CommitTime(value.commitTime);
    if (!commit.ok) throw refusalToError(commit.code, commit.message);
    const clock = evaluateMes0Clock(value.commitTime, value.sampleTime);
    if (!clock.ok) throw refusalToError(clock.code, clock.message);
    if (parsed.supersedesId && !parsed.correctionRationale) {
      throw refusalToError('CORRECTION_INVALID', 'An append-only correction requires rationale.');
    }
    const fingerprint = hashCanonicalJson({ operationInstanceId, ...parsed });
    const recorded = await this.store.captureActual({
      organizationId: principal.organizationId,
      projectId: detail.operation.projectId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      operationInstanceId,
      valueId: value.id,
      value,
      externalRunId: parsed.externalRunId ?? null,
      externalSessionId: parsed.externalSessionId ?? null,
      adapterContractVersion: parsed.adapterContractVersion ?? null,
      sourceSnapshotDigestSha256: parsed.sourceSnapshotDigestSha256 ?? null,
      samplingBasis: parsed.samplingBasis ?? null,
      supersedesId: parsed.supersedesId ?? null,
      correctionRationale: parsed.correctionRationale ?? null,
      effectiveTime: parsed.effectiveTime ?? null,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!recorded) throw new ForgeOpsError('NOT_FOUND', 'The MES4A operation was not found.');
    return this.getOperation(principal, operationInstanceId);
  }

  async recordBuyoff(
    principal: AuthenticatedPrincipal,
    operationInstanceId: string,
    request: unknown,
    idempotencyKey: string,
  ) {
    this.authorize(principal, 'mes.execution.buyoff');
    this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(
      Mes4aRecordBuyoffRequestSchema,
      request,
    ) as Mes4aRecordBuyoffRequest;
    const detail = await this.getOperation(principal, operationInstanceId);
    const traveler = await this.requireTravelerInstance(
      principal,
      detail.operation.travelerInstanceId,
    );
    const revisionOperation = traveler.boundRevision.operations.find(
      (candidate) => candidate.sequence === detail.operation.sequence,
    );
    if (!revisionOperation) {
      throw new ForgeOpsError('NOT_FOUND', 'The traveler revision operation was not found.');
    }
    const competencyAuthorizationDecisionId = await this.requireCompetencyOrAllowlist({
      principal,
      projectId: detail.operation.projectId,
      purpose: 'BUYOFF',
      operationKind: detail.operation.operationKind,
      travelerRevisionOperationId: revisionOperation.id,
      operationInstanceId,
      buyoffRole: parsed.role,
      priorBuyoffPersonIds: detail.buyoffs.map((buyoff) => buyoff.actorPersonId),
      idempotencyKey: `${idempotencyKey}:mes2-buyoff`.slice(0, IDEMPOTENCY_KEY_MAX),
      allowlistFallback: () => {
        if (parsed.role === 'OPERATOR' && principal.personId !== MES0_OPERATOR_PERSON_ID) {
          throw refusalToError(
            'BUYOFF_IDENTITY_NOT_ALLOWLISTED',
            'The operator buyoff must be recorded by the synthetic operator identity.',
          );
        }
        if (parsed.role !== 'OPERATOR' && principal.personId !== MES0_INSPECTOR_PERSON_ID) {
          throw refusalToError(
            'BUYOFF_IDENTITY_NOT_ALLOWLISTED',
            'The inspection/quality buyoff must be recorded by the synthetic quality identity.',
          );
        }
      },
    });
    const fingerprint = hashCanonicalJson({ operationInstanceId, ...parsed });
    const recorded = await this.store.recordBuyoff({
      organizationId: principal.organizationId,
      projectId: detail.operation.projectId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      operationInstanceId,
      competencyAuthorizationDecisionId,
      buyoffId: uuidv7(),
      approvalEventId: parsed.approvalEventId ?? uuidv7(),
      role: parsed.role,
      terminalId: parsed.terminalId,
      contentDigestSha256: parsed.contentDigestSha256,
      visibility: MES4A_SYNTHETIC_VISIBILITY,
      idempotencyKey,
      requestFingerprint: fingerprint,
    });
    if (!recorded) throw new ForgeOpsError('NOT_FOUND', 'The MES4A operation was not found.');
    return this.getOperation(principal, operationInstanceId);
  }

  private async requireTravelerInstance(
    principal: AuthenticatedPrincipal,
    instanceId: string,
  ): Promise<MesTravelerInstanceDetail> {
    const detail = await this.travelerStore.loadInstance(principal.organizationId, instanceId);
    if (!detail) throw new ForgeOpsError('NOT_FOUND', 'The traveler instance was not found.');
    return detail;
  }

  private async validateStartSnapshots(
    organizationId: string,
    projectId: string,
    operationKind: string,
    request: Mes4aStartOperationRequest,
  ): Promise<void> {
    for (const visibility of [
      request.equipment.visibility,
      request.fixture.visibility,
      request.metrology.visibility,
    ]) {
      const result = evaluateMes0Visibility(visibility);
      if (!result.ok) throw refusalToError(result.code, result.message);
    }
    if (request.metrology.validity !== 'VALID') {
      throw refusalToError(
        'START_CHECK_FAILED',
        'Expired or unknown metrology fails the MES4A start check.',
      );
    }

    const hasMasters = await this.equipment.hasMasters(organizationId, projectId);
    if (!hasMasters) {
      if (
        !MES0_ALLOWLIST.equipmentIds.some((id) => id === request.equipment.equipmentId) ||
        !MES0_ALLOWLIST.fixtureIds.some((id) => id === request.fixture.fixtureId) ||
        !MES0_ALLOWLIST.instrumentIds.some((id) => id === request.metrology.instrumentId)
      ) {
        throw refusalToError(
          'START_CHECK_FAILED',
          'Unknown equipment, fixture, or instrument fails the MES4A start check.',
        );
      }
      return;
    }

    const readiness = await this.equipment.evaluateStartReadiness({
      organizationId,
      projectId,
      operationKind,
      equipment: request.equipment,
      fixture: request.fixture,
      metrology: request.metrology,
    });
    if (readiness.status === 'REFUSED') {
      const first = readiness.refusals[0];
      throw refusalToError(
        first?.code ?? 'START_CHECK_FAILED',
        first?.message ?? 'MES2A readiness refused the MES4A start check.',
      );
    }
  }

  private requireAllowlistedPerson(principal: AuthenticatedPrincipal): void {
    if (!MES0_ALLOWLIST.personIds.some((id) => id === principal.personId)) {
      throw refusalToError(
        'START_CHECK_FAILED',
        'The executing person is not on the MES0 synthetic allowlist.',
      );
    }
  }

  private async requireCompetencyOrAllowlist(input: {
    principal: AuthenticatedPrincipal;
    projectId: string;
    purpose: 'EXECUTION_START' | 'BUYOFF';
    operationKind: Mes0OperationKind;
    travelerRevisionOperationId: string;
    operationInstanceId?: string;
    buyoffRole?: Mes4aRecordBuyoffRequest['role'];
    priorBuyoffPersonIds?: string[];
    idempotencyKey: string;
    allowlistFallback?: () => void;
  }): Promise<string | null> {
    const sessionId = this.requireSession(input.principal);
    const boundary = await this.competency.authorizeForExecution({
      organizationId: input.principal.organizationId,
      projectId: input.projectId,
      personId: input.principal.personId,
      actorPersonId: input.principal.personId,
      actorSessionId: sessionId,
      purpose: input.purpose,
      operationKind: input.operationKind,
      travelerRevisionOperationId: input.travelerRevisionOperationId,
      priorBuyoffPersonIds: input.priorBuyoffPersonIds ?? [],
      idempotencyKey: input.idempotencyKey,
      ...(input.operationInstanceId !== undefined
        ? { operationInstanceId: input.operationInstanceId }
        : {}),
      ...(input.buyoffRole !== undefined ? { buyoffRole: input.buyoffRole } : {}),
    });
    if (boundary.mode === 'MES0_FALLBACK') {
      if (input.allowlistFallback) input.allowlistFallback();
      else this.requireAllowlistedPerson(input.principal);
      return null;
    }
    if (!boundary.decision.authorized) {
      throw refusalToError(
        boundary.decision.refusalCode ?? 'NOT_AUTHORIZED',
        boundary.decision.refusalMessage ??
          'MES2 competency authorization refused this governed boundary.',
      );
    }
    return boundary.decision.id;
  }

  private hasSkipAuthority(principal: AuthenticatedPrincipal): boolean {
    return (
      principal.roleKeys.includes('MANUFACTURING_ENGINEER') ||
      principal.roleKeys.includes('QUALITY_ENGINEER')
    );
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
      throw new ForgeOpsError('UNAUTHENTICATED', 'A bound session is required for MES4A actions.');
    return principal.sessionId;
  }

  private requireIdempotencyKey(key: string): void {
    if (key.trim().length < IDEMPOTENCY_KEY_MIN || key.trim().length > IDEMPOTENCY_KEY_MAX) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'MES4A mutations require an Idempotency-Key.',
      );
    }
  }
}
