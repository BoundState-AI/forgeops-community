// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps Prisma MES4A Execution Store
 * Purpose: Persists MES4A execution with atomic same-transaction audit and
 * append-only actual, transition, start-check, and buyoff history.
 */

import { Inject, Injectable } from '@nestjs/common';
import {
  MES0_OPERATION_TRANSITION_CONTRACT_VERSION,
  Mes0BuyoffRecordSchema,
  Mes0MetrologySnapshotSchema,
  Mes0OperationInstanceSchema,
  Mes0OperationTransitionSchema,
  Mes0SessionBindingSchema,
  Mes0VisibilitySchema,
  Mes4aOperationContractSchema,
  Mes4aProcessValueSchema,
  Mes4aStartCheckSchema,
  evaluateMes0Independence,
  evaluateMes0OperationTransition,
  evaluateMes4aCompletionGate,
  type Mes0BuyoffRecord,
  type Mes0OperationInstance,
  type Mes0OperationState,
  type Mes0OperationTransition,
  type Mes0Visibility,
  type Mes4aProcessValue,
  type Mes4aStartCheck,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { MesExecutionDetail, MesExecutionStore } from './mes-execution.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function asVisibility(value: unknown): Mes0Visibility {
  return Mes0VisibilitySchema.parse(value);
}

function throwRefusal(code: string, message: string): never {
  throw new ForgeOpsError('CONFLICT', message, { code });
}

function mapOperation(row: {
  id: string;
  organizationId: string;
  projectId: string;
  travelerInstanceId: string;
  definitionId: string;
  revisionId: string;
  displayId: string;
  sequence: number;
  operationKind: string;
  state: string;
  executionCycle: number;
  reworkOfOperationInstanceId: string | null;
  repairOfOperationInstanceId: string | null;
  ncrId: string | null;
  equipmentJson: unknown;
  fixtureJson: unknown;
  metrologyJson: unknown;
  processBaselineJson: unknown;
  visibilityJson: unknown;
}): Mes0OperationInstance {
  return Mes0OperationInstanceSchema.parse({
    kind: 'MES0_OPERATION_INSTANCE',
    contractVersion: 'forgeops-mes0/1.0.0',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    travelerInstanceId: row.travelerInstanceId,
    definitionId: row.definitionId,
    sequence: row.sequence,
    operationKind: row.operationKind,
    state: row.state,
    executionCycle: row.executionCycle,
    reworkOfOperationInstanceId: row.reworkOfOperationInstanceId,
    repairOfOperationInstanceId: row.repairOfOperationInstanceId,
    ncrId: row.ncrId,
    equipment: row.equipmentJson ?? null,
    fixture: row.fixtureJson ?? null,
    metrology: row.metrologyJson ?? null,
    processBaseline: row.processBaselineJson ?? null,
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapStartCheck(row: {
  id: string;
  organizationId: string;
  projectId: string;
  operationInstanceId: string;
  competencyAuthorizationDecisionId: string | null;
  personId: string;
  sessionId: string;
  terminalId: string;
  expectedRevisionId: string;
  travelerRevisionCurrent: boolean;
  markingKnown: boolean;
  equipmentJson: unknown;
  fixtureJson: unknown;
  metrologyJson: unknown;
  status: string;
  commitTime: Date;
  visibilityJson: unknown;
}): Mes4aStartCheck {
  return Mes4aStartCheckSchema.parse({
    kind: 'MES4A_START_CHECK',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    operationInstanceId: row.operationInstanceId,
    competencyAuthorizationDecisionId: row.competencyAuthorizationDecisionId,
    personId: row.personId,
    sessionId: row.sessionId,
    terminalId: row.terminalId,
    expectedRevisionId: row.expectedRevisionId,
    travelerRevisionCurrent: row.travelerRevisionCurrent,
    markingKnown: row.markingKnown,
    equipment: row.equipmentJson,
    fixture: row.fixtureJson,
    metrology: row.metrologyJson,
    status: row.status,
    commitTime: { value: row.commitTime.toISOString(), source: 'FORGEOPS_COMMIT', role: 'COMMIT' },
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapTransition(row: {
  id: string;
  organizationId: string;
  projectId: string;
  operationInstanceId: string;
  fromState: string;
  toState: string;
  contractVersion: string;
  terminalId: string;
  sessionId: string;
  personId: string;
  captureMode: string;
  overrideKind: string;
  skipRationale: string | null;
  skipAuthorityPersonId: string | null;
  baselineImpactRef: string | null;
  commitTime: Date;
  supersedesId: string | null;
}): Mes0OperationTransition {
  return Mes0OperationTransitionSchema.parse({
    kind: 'MES0_OPERATION_TRANSITION',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    operationInstanceId: row.operationInstanceId,
    fromState: row.fromState,
    toState: row.toState,
    contractVersion: row.contractVersion,
    session: Mes0SessionBindingSchema.parse({
      terminalId: row.terminalId,
      sessionId: row.sessionId,
      personId: row.personId,
      captureMode: row.captureMode,
      overrideKind: row.overrideKind,
    }),
    skipRationale: row.skipRationale,
    skipAuthorityPersonId: row.skipAuthorityPersonId,
    baselineImpactRef: row.baselineImpactRef,
    commitTime: { value: row.commitTime.toISOString(), source: 'FORGEOPS_COMMIT', role: 'COMMIT' },
    supersedesId: row.supersedesId,
  });
}

function mapValue(row: {
  id: string;
  organizationId: string;
  projectId: string;
  operationInstanceId: string;
  name: string;
  numericValue: string;
  unit: string;
  qualifier: string;
  valueRole: string;
  captureSource: string;
  instrumentId: string | null;
  method: string | null;
  actorPersonId: string;
  actorSessionId: string;
  sampleTime: Date;
  sampleTimeSource: string;
  commitTime: Date;
  captureStatus: string;
  inferred: boolean;
  externalRunId: string | null;
  externalSessionId: string | null;
  adapterContractVersion: string | null;
  sourceSnapshotDigestSha256: string | null;
  samplingBasis: string | null;
  supersedesId: string | null;
  correctionRationale: string | null;
  effectiveTimeJson: unknown;
  visibilityJson: unknown;
}): Mes4aProcessValue {
  return Mes4aProcessValueSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    operationInstanceId: row.operationInstanceId,
    name: row.name,
    numericValue: row.numericValue,
    unit: row.unit,
    qualifier: row.qualifier,
    valueRole: row.valueRole,
    captureSource: row.captureSource,
    instrumentId: row.instrumentId,
    method: row.method,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    sampleTime: {
      value: row.sampleTime.toISOString(),
      source: row.sampleTimeSource,
      role: 'OBSERVATION',
    },
    commitTime: { value: row.commitTime.toISOString(), source: 'FORGEOPS_COMMIT', role: 'COMMIT' },
    captureStatus: row.captureStatus,
    inferred: row.inferred,
    externalRunId: row.externalRunId,
    externalSessionId: row.externalSessionId,
    adapterContractVersion: row.adapterContractVersion,
    sourceSnapshotDigestSha256: row.sourceSnapshotDigestSha256,
    samplingBasis: row.samplingBasis,
    supersedesId: row.supersedesId,
    correctionRationale: row.correctionRationale,
    effectiveTime: row.effectiveTimeJson ?? null,
    visibility: asVisibility(row.visibilityJson),
  });
}

function mapBuyoff(row: {
  id: string;
  organizationId: string;
  projectId: string;
  operationInstanceId: string;
  competencyAuthorizationDecisionId: string | null;
  role: string;
  approvalEventId: string;
  actorPersonId: string;
  actorSessionId: string;
  terminalId: string;
  captureMode: string;
  overrideKind: string;
  contentDigestSha256: string;
  commitTime: Date;
  visibilityJson: unknown;
}): Mes0BuyoffRecord {
  return Mes0BuyoffRecordSchema.parse({
    kind: 'MES0_BUYOFF',
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    operationInstanceId: row.operationInstanceId,
    competencyAuthorizationDecisionId: row.competencyAuthorizationDecisionId,
    role: row.role,
    approvalEventId: row.approvalEventId,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    session: Mes0SessionBindingSchema.parse({
      terminalId: row.terminalId,
      sessionId: row.actorSessionId,
      personId: row.actorPersonId,
      captureMode: row.captureMode,
      overrideKind: row.overrideKind,
    }),
    contentDigestSha256: row.contentDigestSha256,
    commitTime: { value: row.commitTime.toISOString(), source: 'FORGEOPS_COMMIT', role: 'COMMIT' },
    visibility: asVisibility(row.visibilityJson),
  });
}

@Injectable()
export class PrismaMesExecutionStore implements MesExecutionStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async loadOperation(
    organizationId: string,
    operationInstanceId: string,
  ): Promise<MesExecutionDetail | null> {
    const operation = await this.prisma.mesOperationInstance.findFirst({
      where: { organizationId, id: operationInstanceId },
    });
    if (!operation) return null;
    const [startChecks, transitions, values, buyoffs] = await Promise.all([
      this.prisma.mesOperationStartCheck.findMany({
        where: { organizationId, operationInstanceId },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.mesOperationTransition.findMany({
        where: { organizationId, operationInstanceId },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.mesProcessValue.findMany({
        where: { organizationId, operationInstanceId },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.mesOperationBuyoff.findMany({
        where: { organizationId, operationInstanceId },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return {
      executionContract: Mes4aOperationContractSchema.parse(operation.executionContractJson),
      operation: mapOperation(operation),
      startChecks: startChecks.map(mapStartCheck),
      transitions: transitions.map(mapTransition),
      actuals: values.map(mapValue),
      buyoffs: buyoffs.map(mapBuyoff),
    };
  }

  async listInstanceOperations(
    organizationId: string,
    travelerInstanceId: string,
  ): Promise<MesExecutionDetail[]> {
    const operations = await this.prisma.mesOperationInstance.findMany({
      where: { organizationId, travelerInstanceId },
      orderBy: [{ sequence: 'asc' }, { executionCycle: 'asc' }, { id: 'asc' }],
    });
    const details: MesExecutionDetail[] = [];
    for (const operation of operations) {
      const detail = await this.loadOperation(organizationId, operation.id);
      if (detail) details.push(detail);
    }
    return details;
  }

  async startOperation(
    params: Parameters<MesExecutionStore['startOperation']>[0],
  ): Promise<Mes0OperationInstance | null> {
    const operationId = await this.withIdempotency(params, 'mes.execution.start', async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT 1 FROM "traveler_instances" WHERE "organization_id" = ${params.organizationId}::uuid AND "traveler_instance_id" = ${params.travelerInstanceId}::uuid FOR UPDATE`,
      );
      const instance = await tx.travelerInstance.findFirst({
        where: { organizationId: params.organizationId, id: params.travelerInstanceId },
      });
      if (!instance) return null;
      const association = await tx.travelerErpWorkOrderAssociation.findFirst({
        where: {
          organizationId: params.organizationId,
          travelerInstanceId: params.travelerInstanceId,
        },
      });
      const binding = await tx.travelerInstanceRevisionBinding.findFirst({
        where: {
          organizationId: params.organizationId,
          travelerInstanceId: params.travelerInstanceId,
        },
        orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
      });
      if (
        instance.projectId !== params.projectId ||
        instance.definitionId !== params.definitionId ||
        !association ||
        !binding ||
        binding.revisionId !== params.expectedRevisionId ||
        params.operation.organizationId !== params.organizationId ||
        params.operation.revisionId !== binding.revisionId ||
        params.operation.sequence !== params.sequence
      ) {
        throwRefusal(
          'REVISION_OR_ASSOCIATION_INVALID',
          'Start requires the current ERP-associated traveler revision.',
        );
      }
      const revision = await tx.travelerRevision.findFirst({
        where: { organizationId: params.organizationId, id: binding.revisionId },
      });
      if (!revision || revision.state !== 'RELEASED') {
        throwRefusal('REVISION_NOT_RELEASED', 'Start requires a released traveler revision.');
      }
      for (const predecessor of params.operation.predecessorSequences) {
        const predecessorInstance = await tx.mesOperationInstance.findFirst({
          where: {
            organizationId: params.organizationId,
            travelerInstanceId: params.travelerInstanceId,
            sequence: predecessor,
            executionCycle: 1,
          },
        });
        if (!predecessorInstance || !['COMPLETE', 'SKIPPED'].includes(predecessorInstance.state)) {
          throwRefusal(
            'PREDECESSOR_INCOMPLETE',
            `Predecessor operation ${predecessor} is not complete.`,
          );
        }
      }
      const existing = await tx.mesOperationInstance.findFirst({
        where: {
          organizationId: params.organizationId,
          travelerInstanceId: params.travelerInstanceId,
          sequence: params.sequence,
          executionCycle: 1,
        },
      });
      if (existing) {
        throwRefusal(
          'OPERATION_ALREADY_EXISTS',
          'The operation already has an execution instance.',
        );
      }
      const now = new Date();
      await tx.mesOperationInstance.create({
        data: {
          id: params.operationInstanceId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          travelerInstanceId: params.travelerInstanceId,
          definitionId: params.definitionId,
          revisionId: binding.revisionId,
          revisionOperationId: params.operation.id,
          displayId: params.operation.displayId,
          sequence: params.operation.sequence,
          operationKind: params.operation.operationKind,
          executionCycle: 1,
          executionContractJson: asJson(params.executionContract),
          equipmentJson: asJson(params.equipment),
          fixtureJson: asJson(params.fixture),
          metrologyJson: asJson(params.metrology),
          processBaselineJson:
            params.processBaseline === null ? Prisma.DbNull : asJson(params.processBaseline),
          visibilityJson: asJson(params.visibility),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.execution.start',
        objectType: 'MesOperationInstance',
        objectId: params.operationInstanceId,
        summary: 'Started a synthetic MES4A operation execution.',
        details: { travelerInstanceId: params.travelerInstanceId, sequence: params.sequence },
      });
      await tx.mesOperationStartCheck.create({
        data: {
          id: params.startCheckId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          operationInstanceId: params.operationInstanceId,
          competencyAuthorizationDecisionId: params.competencyAuthorizationDecisionId,
          personId: params.actorPersonId,
          sessionId: params.actorSessionId,
          terminalId: params.terminalId,
          expectedRevisionId: params.expectedRevisionId,
          travelerRevisionCurrent: true,
          markingKnown: true,
          equipmentJson: asJson(params.equipment),
          fixtureJson: asJson(params.fixture),
          metrologyJson: asJson(params.metrology),
          status: 'PASS',
          commitTime: now,
          visibilityJson: asJson(params.visibility),
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.execution.start',
        objectType: 'MesOperationStartCheck',
        objectId: params.startCheckId,
        summary: 'Recorded a passing MES4A start check.',
        details: {
          operationInstanceId: params.operationInstanceId,
          expectedRevisionId: params.expectedRevisionId,
          competencyAuthorizationDecisionId: params.competencyAuthorizationDecisionId,
        },
      });
      await this.insertTransition(tx, {
        id: params.firstTransitionId,
        organizationId: params.organizationId,
        projectId: params.projectId,
        operationInstanceId: params.operationInstanceId,
        fromState: 'PLANNED',
        toState: 'READY',
        terminalId: params.terminalId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        commitTime: now,
        visibility: params.visibility,
        skipRationale: null,
        skipAuthorityPersonId: null,
        baselineImpactRef: null,
        supersedesId: null,
      });
      await tx.mesOperationInstance.update({
        where: { id: params.operationInstanceId },
        data: { state: 'READY', updatedAt: now },
      });
      await this.insertTransition(tx, {
        id: params.secondTransitionId,
        organizationId: params.organizationId,
        projectId: params.projectId,
        operationInstanceId: params.operationInstanceId,
        fromState: 'READY',
        toState: 'IN_PROGRESS',
        terminalId: params.terminalId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        commitTime: now,
        visibility: params.visibility,
        skipRationale: null,
        skipAuthorityPersonId: null,
        baselineImpactRef: null,
        supersedesId: null,
      });
      await tx.mesOperationInstance.update({
        where: { id: params.operationInstanceId },
        data: { state: 'IN_PROGRESS', startedAt: now, updatedAt: now },
      });
      return params.operationInstanceId;
    });
    const detail = await this.loadOperation(params.organizationId, operationId);
    return detail?.operation ?? null;
  }

  async transitionOperation(
    params: Parameters<MesExecutionStore['transitionOperation']>[0],
  ): Promise<Mes0OperationTransition | null> {
    const transitionId = await this.withIdempotency(
      params,
      'mes.execution.transition',
      async (tx) => {
        await this.lockOperation(tx, params.organizationId, params.operationInstanceId);
        const operation = await tx.mesOperationInstance.findFirst({
          where: { organizationId: params.organizationId, id: params.operationInstanceId },
        });
        if (!operation) return null;
        if (operation.state !== params.expectedFromState) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The operation state changed; refresh before transitioning.',
          );
        }
        const revisionOperation = await tx.travelerRevisionOperation.findFirst({
          where: { organizationId: params.organizationId, id: operation.revisionOperationId },
        });
        if (!revisionOperation)
          throw new ForgeOpsError('INTERNAL', 'The traveler operation definition is missing.');
        const legality = evaluateMes0OperationTransition(
          operation.state as Mes0OperationState,
          params.toState,
          {
            mandatory: revisionOperation.mandatory,
            skipRationale: params.skipRationale,
            skipAuthorityPersonId: params.skipAuthorityPersonId,
            baselineImpactRef: params.baselineImpactRef,
          },
        );
        if (!legality.ok) throwRefusal(legality.code, legality.message);
        if (params.toState === 'COMPLETE') {
          const contract = Mes4aOperationContractSchema.parse(operation.executionContractJson);
          const values = await tx.mesProcessValue.findMany({
            where: { organizationId: params.organizationId, operationInstanceId: operation.id },
          });
          const superseded = new Set(
            values.flatMap((value) => (value.supersedesId ? [value.supersedesId] : [])),
          );
          const activeValues = values.filter((value) => !superseded.has(value.id)).map(mapValue);
          const buyoffs = await tx.mesOperationBuyoff.findMany({
            where: { organizationId: params.organizationId, operationInstanceId: operation.id },
          });
          const completion = evaluateMes4aCompletionGate({
            contract,
            actuals: activeValues,
            buyoffRoles: buyoffs.map((buyoff) => buyoff.role as Mes0BuyoffRecord['role']),
          });
          if (!completion.ok) throwRefusal(completion.code, completion.message);
        }
        const now = new Date();
        await this.insertTransition(tx, {
          id: params.transitionId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          operationInstanceId: operation.id,
          fromState: operation.state,
          toState: params.toState,
          terminalId: params.terminalId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          commitTime: now,
          visibility: params.visibility,
          skipRationale: params.skipRationale,
          skipAuthorityPersonId: params.skipAuthorityPersonId,
          baselineImpactRef: params.baselineImpactRef,
          supersedesId: params.supersedesId,
        });
        const lifecycle: { state: Mes0OperationState; completedAt?: Date; startedAt?: Date } = {
          state: params.toState,
        };
        if (params.toState === 'IN_PROGRESS' && operation.startedAt === null)
          lifecycle.startedAt = now;
        if (params.toState === 'COMPLETE') lifecycle.completedAt = now;
        await tx.mesOperationInstance.update({
          where: { id: operation.id },
          data: { ...lifecycle, updatedAt: now },
        });
        return params.transitionId;
      },
    );
    const detail = await this.loadOperation(params.organizationId, params.operationInstanceId);
    const transition = detail?.transitions.find((candidate) => candidate.id === transitionId);
    return transition ?? null;
  }

  async captureActual(
    params: Parameters<MesExecutionStore['captureActual']>[0],
  ): Promise<Mes4aProcessValue | null> {
    const valueId = await this.withIdempotency(params, 'mes.execution.actual', async (tx) => {
      await this.lockOperation(tx, params.organizationId, params.operationInstanceId);
      const operation = await tx.mesOperationInstance.findFirst({
        where: { organizationId: params.organizationId, id: params.operationInstanceId },
      });
      if (!operation) return null;
      if (!['IN_PROGRESS', 'COMPLETE'].includes(operation.state)) {
        throwRefusal(
          'OPERATION_NOT_EXECUTING',
          'Actuals can only be captured for an executing operation.',
        );
      }
      if (params.value.valueRole === 'MEASURED_ACTUAL') {
        const metrology = Mes0MetrologySnapshotSchema.safeParse(operation.metrologyJson);
        if (
          !metrology.success ||
          params.value.instrumentId !== metrology.data.instrumentId ||
          params.value.method !== metrology.data.method
        ) {
          throwRefusal(
            'METROLOGY_MISMATCH',
            'Measured actuals must use the immutable metrology snapshot recorded at start.',
          );
        }
      }
      if (params.supersedesId) {
        const original = await tx.mesProcessValue.findFirst({
          where: {
            organizationId: params.organizationId,
            id: params.supersedesId,
            operationInstanceId: params.operationInstanceId,
          },
        });
        if (!original || !params.correctionRationale) {
          throwRefusal(
            'CORRECTION_INVALID',
            'A correction must supersede an actual in this operation and include rationale.',
          );
        }
      }
      if (
        params.value.captureSource === 'PROCESS_CONTROLLER' &&
        (!params.externalRunId ||
          !params.externalSessionId ||
          params.adapterContractVersion !== 'forgeops-mes0-process-controller/1.0.0' ||
          !params.sourceSnapshotDigestSha256)
      ) {
        throwRefusal(
          'ADAPTER_INCOMPLETE',
          'Process-controller actuals require a bound read-only adapter observation.',
        );
      }
      await tx.mesProcessValue.create({
        data: {
          id: params.valueId,
          organizationId: params.organizationId,
          projectId: params.value.projectId,
          operationInstanceId: params.operationInstanceId,
          name: params.value.name,
          numericValue: params.value.numericValue,
          unit: params.value.unit,
          qualifier: params.value.qualifier,
          valueRole: params.value.valueRole,
          captureSource: params.value.captureSource,
          instrumentId: params.value.instrumentId,
          method: params.value.method,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          sampleTime: new Date(params.value.sampleTime.value),
          sampleTimeSource: params.value.sampleTime.source,
          commitTime: new Date(params.value.commitTime.value),
          captureStatus: params.value.captureStatus,
          inferred: false,
          externalRunId: params.externalRunId,
          externalSessionId: params.externalSessionId,
          adapterContractVersion: params.adapterContractVersion,
          sourceSnapshotDigestSha256: params.sourceSnapshotDigestSha256,
          samplingBasis: params.samplingBasis,
          supersedesId: params.supersedesId,
          correctionRationale: params.correctionRationale,
          effectiveTimeJson: params.effectiveTime ? asJson(params.effectiveTime) : Prisma.DbNull,
          visibilityJson: asJson(params.visibility),
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.execution.actual',
        objectType: 'MesProcessValue',
        objectId: params.valueId,
        summary: params.supersedesId
          ? 'Recorded an append-only MES4A actual correction.'
          : 'Recorded an append-only MES4A process value.',
        details: {
          operationInstanceId: params.operationInstanceId,
          name: params.value.name,
          valueRole: params.value.valueRole,
          captureSource: params.value.captureSource,
          supersedesId: params.supersedesId,
          impactReview:
            operation.state === 'COMPLETE' && params.supersedesId ? 'REQUIRED' : 'NOT_REQUIRED',
        },
      });
      return params.valueId;
    });
    const detail = await this.loadOperation(params.organizationId, params.operationInstanceId);
    return detail?.actuals.find((candidate) => candidate.id === valueId) ?? null;
  }

  async recordBuyoff(
    params: Parameters<MesExecutionStore['recordBuyoff']>[0],
  ): Promise<Mes0BuyoffRecord | null> {
    const buyoffId = await this.withIdempotency(params, 'mes.execution.buyoff', async (tx) => {
      await this.lockOperation(tx, params.organizationId, params.operationInstanceId);
      const operation = await tx.mesOperationInstance.findFirst({
        where: { organizationId: params.organizationId, id: params.operationInstanceId },
      });
      if (!operation) return null;
      if (!['IN_PROGRESS', 'COMPLETE'].includes(operation.state)) {
        throwRefusal(
          'OPERATION_NOT_EXECUTING',
          'Buyoffs can only be recorded for an executing operation.',
        );
      }
      const contract = Mes4aOperationContractSchema.parse(operation.executionContractJson);
      if (!contract.requiredBuyoffRoles.includes(params.role)) {
        throwRefusal(
          'BUYOFF_ROLE_NOT_REQUIRED',
          'Buyoff role is not required by the pinned operation contract.',
        );
      }
      const existingBuyoffs = await tx.mesOperationBuyoff.findMany({
        where: { organizationId: params.organizationId, operationInstanceId: operation.id },
      });
      if (existingBuyoffs.some((candidate) => candidate.role === params.role)) {
        throwRefusal('BUYOFF_ALREADY_RECORDED', 'The operation already has this buyoff role.');
      }
      const now = new Date();
      const candidate = Mes0BuyoffRecordSchema.parse({
        kind: 'MES0_BUYOFF',
        id: params.buyoffId,
        organizationId: params.organizationId,
        projectId: params.projectId,
        operationInstanceId: operation.id,
        competencyAuthorizationDecisionId: params.competencyAuthorizationDecisionId,
        role: params.role,
        approvalEventId: params.approvalEventId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        session: {
          terminalId: params.terminalId,
          sessionId: params.actorSessionId,
          personId: params.actorPersonId,
          captureMode: 'ONLINE',
          overrideKind: 'NONE',
        },
        contentDigestSha256: params.contentDigestSha256,
        commitTime: { value: now.toISOString(), source: 'FORGEOPS_COMMIT', role: 'COMMIT' },
        visibility: params.visibility,
      });
      const independence = evaluateMes0Independence(existingBuyoffs.map(mapBuyoff), candidate);
      if (!independence.ok) throwRefusal(independence.code, independence.message);
      const existingApproval = await tx.approvalEvent.findFirst({
        where: { organizationId: params.organizationId, id: params.approvalEventId },
      });
      if (existingApproval) {
        if (
          existingApproval.actorPersonId !== params.actorPersonId ||
          existingApproval.actorSessionId !== params.actorSessionId ||
          existingApproval.targetType !== 'MES0_OPERATION_INSTANCE' ||
          existingApproval.targetId !== operation.id ||
          existingApproval.targetRevision !== operation.executionCycle ||
          existingApproval.decision !== 'APPROVE'
        ) {
          throwRefusal(
            'APPROVAL_PRIMITIVE_MISMATCH',
            'The approval event is not bound to this authenticated operation execution.',
          );
        }
      } else {
        await tx.approvalEvent.create({
          data: {
            id: params.approvalEventId,
            organizationId: params.organizationId,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            seat: params.role === 'OPERATOR' ? 'PROCESS' : 'QUALITY',
            roleContext: `MES4A.${params.role}`,
            authenticationContext: asJson({ authenticated: true, terminalId: params.terminalId }),
            targetType: 'MES0_OPERATION_INSTANCE',
            targetId: operation.id,
            targetRevision: operation.executionCycle,
            decision: 'APPROVE',
          },
        });
      }
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.execution.buyoff',
        objectType: 'ApprovalEvent',
        objectId: params.approvalEventId,
        summary: 'Recorded the generic approval primitive for a MES4A buyoff.',
        details: { operationInstanceId: operation.id, role: params.role },
      });
      await tx.mesOperationBuyoff.create({
        data: {
          id: params.buyoffId,
          organizationId: params.organizationId,
          projectId: params.projectId,
          operationInstanceId: operation.id,
          competencyAuthorizationDecisionId: params.competencyAuthorizationDecisionId,
          role: params.role,
          approvalEventId: params.approvalEventId,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          terminalId: params.terminalId,
          captureMode: 'ONLINE',
          overrideKind: 'NONE',
          contentDigestSha256: params.contentDigestSha256,
          commitTime: now,
          visibilityJson: asJson(params.visibility),
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.execution.buyoff',
        objectType: 'MesOperationBuyoff',
        objectId: params.buyoffId,
        summary: 'Recorded an authenticated MES4A buyoff.',
        details: {
          operationInstanceId: operation.id,
          role: params.role,
          approvalEventId: params.approvalEventId,
        },
      });
      return params.buyoffId;
    });
    const detail = await this.loadOperation(params.organizationId, params.operationInstanceId);
    return detail?.buyoffs.find((candidate) => candidate.id === buyoffId) ?? null;
  }

  private async insertTransition(
    tx: TransactionClient,
    input: {
      id: string;
      organizationId: string;
      projectId: string;
      operationInstanceId: string;
      fromState: string;
      toState: string;
      terminalId: string;
      actorPersonId: string;
      actorSessionId: string;
      commitTime: Date;
      visibility: Mes0Visibility;
      skipRationale: string | null;
      skipAuthorityPersonId: string | null;
      baselineImpactRef: string | null;
      supersedesId: string | null;
    },
  ): Promise<void> {
    await tx.mesOperationTransition.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        projectId: input.projectId,
        operationInstanceId: input.operationInstanceId,
        fromState: input.fromState as Mes0OperationState,
        toState: input.toState as Mes0OperationState,
        contractVersion: MES0_OPERATION_TRANSITION_CONTRACT_VERSION,
        terminalId: input.terminalId,
        sessionId: input.actorSessionId,
        personId: input.actorPersonId,
        captureMode: 'ONLINE',
        overrideKind: 'NONE',
        skipRationale: input.skipRationale,
        skipAuthorityPersonId: input.skipAuthorityPersonId,
        baselineImpactRef: input.baselineImpactRef,
        commitTime: input.commitTime,
        supersedesId: input.supersedesId,
        visibilityJson: asJson(input.visibility),
      },
    });
    await this.audit.record(tx, {
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      action: 'mes.execution.transition',
      objectType: 'MesOperationTransition',
      objectId: input.id,
      summary: `Recorded MES4A operation transition ${input.fromState} -> ${input.toState}.`,
      details: {
        operationInstanceId: input.operationInstanceId,
        skipRationale: input.skipRationale,
        baselineImpactRef: input.baselineImpactRef,
        supersedesId: input.supersedesId,
      },
    });
    // The operation projection is updated immediately after this helper. The
    // deferred database guard for that update requires an audit event whose
    // object is the projection, while the append-only row above is audited as
    // the transition itself.
    await this.audit.record(tx, {
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      action: 'mes.execution.transition',
      objectType: 'MesOperationInstance',
      objectId: input.operationInstanceId,
      summary: `Advanced MES4A operation ${input.fromState} -> ${input.toState}.`,
      details: {
        transitionId: input.id,
        fromState: input.fromState,
        toState: input.toState,
      },
    });
  }

  private async lockOperation(
    tx: TransactionClient,
    organizationId: string,
    operationInstanceId: string,
  ): Promise<void> {
    await tx.$executeRaw(
      Prisma.sql`SELECT 1 FROM "mes_operation_instances" WHERE "organization_id" = ${organizationId}::uuid AND "mes_operation_instance_id" = ${operationInstanceId}::uuid FOR UPDATE`,
    );
  }

  private async withIdempotency(
    params: { organizationId: string; idempotencyKey: string; requestFingerprint: string },
    scope: string,
    execute: (tx: TransactionClient) => Promise<string | null>,
  ): Promise<string> {
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.idempotencyRecord.findFirst({
        where: {
          organizationId: params.organizationId,
          scope,
          key: params.idempotencyKey,
        },
      });
      if (existing) {
        if (existing.requestFingerprint !== params.requestFingerprint) {
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was reused for a different MES4A command.',
          );
        }
        if (existing.status === 'COMPLETED' && existing.resultRef) return existing.resultRef;
        throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent MES4A command is incomplete.');
      }
      await tx.idempotencyRecord.create({
        data: {
          id: uuidv7(),
          organizationId: params.organizationId,
          scope,
          key: params.idempotencyKey,
          requestFingerprint: params.requestFingerprint,
          status: 'IN_FLIGHT',
        },
      });
      const resultRef = await execute(tx);
      if (!resultRef)
        throw new ForgeOpsError('NOT_FOUND', 'The MES4A execution resource was not found.');
      await tx.idempotencyRecord.update({
        where: {
          organizationId_scope_key: {
            organizationId: params.organizationId,
            scope,
            key: params.idempotencyKey,
          },
        },
        data: { status: 'COMPLETED', resultRef, completedAt: new Date() },
      });
      return resultRef;
    });
    return result;
  }
}
