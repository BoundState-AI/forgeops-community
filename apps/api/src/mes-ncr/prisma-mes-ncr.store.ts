// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps Prisma MES4B NCR store
 * Purpose: Owns atomic NCR commands, server-side snapshots, board authority,
 * disposition operations, CAPA closure, escape records, and issued packages.
 */

import { Inject, Injectable } from '@nestjs/common';
import {
  MES0_OPERATION_TRANSITION_CONTRACT_VERSION,
  MES4A_SYNTHETIC_VISIBILITY,
  MES4B_CONTRACT_VERSION,
  Mes0EquipmentSnapshotSchema,
  Mes0FixtureSnapshotSchema,
  Mes0MetrologySnapshotSchema,
  Mes0OperationKindSchema,
  Mes0VisibilitySchema,
  Mes4aOperationContractSchema,
  Mes4bNcrAffectedItemSchema,
  Mes4bNcrDetailSchema,
  Mes4bNcrSnapshotSchema,
  evaluateMes4aCompletionGate,
  Mes4bBoardProposalRequestSchema,
  evaluateMes4bNcrTransition,
  hashCanonicalJson,
  canonicalizeJson,
  type Mes0BuyoffRecord,
  type Mes0OperationState,
  type Mes0Visibility,
  type Mes4bNcrAffectedItem,
  type Mes4bNcrDisposition,
  type Mes4bNcrState,
  type Mes4bBoardProposalRequest,
  type Mes4bBoardVoteRequest,
  type Mes4bBoardProposal,
  type Mes4bNcrDetail,
  type Mes4bClosureRequest,
  type Mes4bContainmentRequest,
  type Mes4bDispositionOperationRequest,
  type Mes4bEscapeRequest,
  type Mes4bRaiseRequest,
  type Mes4bReopenVoidRequest,
  type Mes4bScopeRequest,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaWorkStore } from '../work/prisma-work.store';
import type { MesNcrMutationContext, MesNcrStore } from './mes-ncr.store';
import {
  createNcrBoardProposal,
  loadNcrBoardProposal,
  loadNcrBoardProposals,
  loadNcrBoardReviewers,
  lockNcrBoardActor,
  recordNcrBoardVote,
} from './mes-ncr-board.persistence';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
type NcrRow = NonNullable<Awaited<ReturnType<PrismaService['mesNcr']['findFirst']>>>;
type NcrTransitionRow = Awaited<ReturnType<PrismaService['mesNcrTransition']['findMany']>>[number];

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function jsonSafe(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify(value, (_key, candidate: unknown) =>
      typeof candidate === 'bigint' ? String(candidate) : candidate,
    ),
  ) as Prisma.InputJsonValue;
}

function throwRefusal(code: string, message: string): never {
  throw new ForgeOpsError('CONFLICT', message, { code });
}

function requireNonEmpty(value: string | null | undefined, code: string, message: string): string {
  if (!value || value.trim().length === 0) throwRefusal(code, message);
  return value;
}

function currentVisibility(value: unknown): { visibility: Mes0Visibility; markingKnown: boolean } {
  const parsed = Mes0VisibilitySchema.safeParse(value);
  if (!parsed.success) {
    return { visibility: MES4A_SYNTHETIC_VISIBILITY, markingKnown: false };
  }
  return { visibility: parsed.data, markingKnown: true };
}

function mapTransition(row: NcrTransitionRow) {
  return {
    fromState: row.fromState,
    toState: row.toState,
    rationale: row.rationale,
    authority: row.authority,
    actorPersonId: row.actorPersonId,
    actorSessionId: row.actorSessionId,
    observedAt: row.observedAt.toISOString(),
  };
}

function mapNcr(
  row: NcrRow,
  transitions: readonly NcrTransitionRow[],
  packageId: string | null,
  boardProposals: Mes4bBoardProposal[],
  boardReviewers: Mes4bNcrDetail['boardReviewers'],
) {
  const snapshot = Mes4bNcrSnapshotSchema.parse(row.snapshot);
  const accepted = zodAffectedItems(row.acceptedAffectedItems);
  return Mes4bNcrDetailSchema.parse({
    contractVersion: MES4B_CONTRACT_VERSION,
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    displayId: row.displayId,
    state: row.state,
    version: row.version,
    boardProposals,
    boardReviewers,
    sourceOperationInstanceId: row.sourceOperationInstanceId,
    sourceTravelerInstanceId: row.sourceTravelerInstanceId,
    sourceIdentityId: row.sourceIdentityId,
    triggerKind: row.triggerKind,
    exceptionCode: row.exceptionCode,
    boardType: row.boardType,
    snapshot,
    snapshotSha256: row.snapshotSha256,
    recordHoldState: row.recordHoldState,
    physicalQuarantineState: row.physicalQuarantineState,
    disposition: row.disposition,
    acceptanceBlocked: row.acceptanceBlocked,
    genealogyRevision: row.genealogyRevision,
    acceptedAffectedItems: accepted,
    closureWorkItemId: row.closureWorkItemId,
    packageId,
    escaped: row.escaped,
    transitions: transitions.map(mapTransition),
  });
}

function zodAffectedItems(value: unknown): Mes4bNcrAffectedItem[] {
  const parsed = Mes4bNcrAffectedItemSchema.array().safeParse(value);
  return parsed.success ? parsed.data : [];
}

function plainActual(value: {
  id: string;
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
  sourceSnapshotDigestSha256: string | null;
  samplingBasis: string | null;
}) {
  return {
    id: value.id,
    name: value.name,
    numericValue: value.numericValue,
    unit: value.unit,
    qualifier: value.qualifier,
    valueRole: value.valueRole,
    captureSource: value.captureSource,
    instrumentId: value.instrumentId,
    method: value.method,
    actorPersonId: value.actorPersonId,
    actorSessionId: value.actorSessionId,
    sampleTime: value.sampleTime.toISOString(),
    sampleTimeSource: value.sampleTimeSource,
    commitTime: value.commitTime.toISOString(),
    captureStatus: value.captureStatus,
    sourceSnapshotDigestSha256: value.sourceSnapshotDigestSha256,
    samplingBasis: value.samplingBasis,
  };
}

@Injectable()
export class PrismaMesNcrStore implements MesNcrStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PrismaWorkStore) private readonly work: PrismaWorkStore,
  ) {}

  async loadNcr(organizationId: string, ncrId: string) {
    const row = await this.prisma.mesNcr.findFirst({
      where: { organizationId, id: ncrId },
    });
    if (!row) return null;
    return this.mapLoaded(row);
  }

  async loadDispositionOperationAuthorizationContext(organizationId: string, ncrId: string) {
    const ncr = await this.prisma.mesNcr.findFirst({
      where: { organizationId, id: ncrId },
      select: { projectId: true, sourceOperationInstanceId: true },
    });
    if (!ncr) return null;
    const source = await this.prisma.mesOperationInstance.findFirst({
      where: {
        organizationId,
        projectId: ncr.projectId,
        id: ncr.sourceOperationInstanceId,
      },
      select: { projectId: true, operationKind: true, revisionOperationId: true },
    });
    if (!source) return null;
    return {
      projectId: source.projectId,
      operationKind: Mes0OperationKindSchema.parse(source.operationKind),
      travelerRevisionOperationId: source.revisionOperationId,
    };
  }

  async listNcrs(organizationId: string, projectId?: string) {
    const rows = await this.prisma.mesNcr.findMany({
      where: { organizationId, ...(projectId ? { projectId } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const result = [];
    for (const row of rows) result.push(await this.mapLoaded(row));
    return result;
  }

  async loadPackage(organizationId: string, ncrId: string) {
    const row = await this.prisma.mesNcrDispositionPackage.findFirst({
      where: { organizationId, ncrId },
    });
    if (!row) return null;
    return {
      id: row.id,
      ncrId: row.ncrId,
      generatorVersion: row.generatorVersion,
      content: row.content,
      contentSha256: row.contentSha256,
      inputSnapshot: (row.inputSnapshot ?? {}) as Record<string, unknown>,
      inputSnapshotSha256: row.inputSnapshotSha256,
      approvalState: row.approvalState,
    };
  }

  async evaluateAcceptance(organizationId: string, travelerInstanceId: string) {
    const rows = await this.prisma.mesNcr.findMany({
      where: { organizationId, sourceTravelerInstanceId: travelerInstanceId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    for (const row of rows) {
      if (row.state !== 'CLOSED') {
        return {
          accepted: false as const,
          code: 'GATE_OPEN_ITEM',
          message: 'An NCR is not closed.',
        };
      }
      if (row.acceptanceBlocked || row.disposition === 'SCRAP' || !row.markingKnown) {
        return {
          accepted: false as const,
          code: 'GATE_OPEN_ITEM',
          message: 'An NCR blocks traveler acceptance.',
        };
      }
      if (row.recordHoldState === 'OPEN' || row.physicalQuarantineState === 'OPEN') {
        return {
          accepted: false as const,
          code: 'CONTAINMENT_OPEN',
          message: 'Open NCR containment blocks acceptance.',
        };
      }
    }
    return { accepted: true as const };
  }

  async raise(
    params: MesNcrMutationContext & {
      ncrId: string;
      displayId: string;
      request: Mes4bRaiseRequest;
    },
  ) {
    const id = await this.withIdempotency(params, 'mes.ncr.raise', async (tx) => {
      await this.lockOperation(tx, params.organizationId, params.request.sourceOperationInstanceId);
      const operation = await tx.mesOperationInstance.findFirst({
        where: {
          organizationId: params.organizationId,
          id: params.request.sourceOperationInstanceId,
        },
      });
      if (!operation) return null;
      const actualIds = [...new Set(params.request.sourceActualIds)];
      if (actualIds.length !== params.request.sourceActualIds.length) {
        throwRefusal(
          'SOURCE_ACTUAL_DUPLICATE',
          'An NCR trigger may not list the same actual twice.',
        );
      }
      const actuals = await tx.mesProcessValue.findMany({
        where: {
          organizationId: params.organizationId,
          projectId: operation.projectId,
          operationInstanceId: operation.id,
          id: { in: actualIds },
        },
        orderBy: [{ commitTime: 'asc' }, { id: 'asc' }],
      });
      if (
        actuals.length !== actualIds.length ||
        actuals.some((actual) => actual.captureStatus !== 'COMPLETE')
      ) {
        throwRefusal(
          'TRIGGER_ACTUAL_MISMATCH',
          'An NCR must reference complete actual-value records from its exact trigger operation.',
        );
      }
      this.validateTrigger(
        params.request.triggerKind,
        params.request.exceptionCode,
        actuals,
        operation.executionContractJson,
      );

      const instance = await tx.travelerInstance.findFirst({
        where: {
          organizationId: params.organizationId,
          projectId: operation.projectId,
          id: operation.travelerInstanceId,
        },
      });
      const revision = await tx.travelerRevision.findFirst({
        where: {
          organizationId: params.organizationId,
          projectId: operation.projectId,
          id: operation.revisionId,
        },
      });
      const person = await tx.person.findFirst({
        where: { organizationId: params.organizationId, id: params.actorPersonId },
        select: { id: true, displayName: true, email: true, title: true, department: true },
      });
      const session = await tx.authSession.findFirst({
        where: {
          organizationId: params.organizationId,
          personId: params.actorPersonId,
          id: params.actorSessionId,
        },
        select: { id: true, identityId: true, createdAt: true, expiresAt: true, revokedAt: true },
      });
      if (!instance || !revision || !person || !session) {
        throwRefusal(
          'SOURCE_SNAPSHOT_INCOMPLETE',
          'The NCR snapshot source records are incomplete.',
        );
      }
      const visibility = currentVisibility(operation.visibilityJson);
      const actualSnapshot = actuals.map(plainActual);
      const sourceDigests = actualSnapshot.map(
        (actual) => actual.sourceSnapshotDigestSha256 ?? hashCanonicalJson(actual),
      );
      const snapshot = Mes4bNcrSnapshotSchema.parse({
        unit: {
          identityId: instance.serializedUnitIdentityId,
          displayId: instance.serializedUnitDisplayId,
          travelerInstanceId: instance.id,
        },
        operation: {
          id: operation.id,
          displayId: operation.displayId,
          sequence: operation.sequence,
          executionCycle: operation.executionCycle,
          operationKind: operation.operationKind,
          state: operation.state,
          executionContract: operation.executionContractJson,
          processBaseline: operation.processBaselineJson,
        },
        travelerRevision: {
          id: revision.id,
          definitionId: revision.definitionId,
          revisionNumber: revision.revisionNumber,
          state: revision.state,
          contentDigestSha256: revision.contentDigestSha256,
        },
        actuals: actualSnapshot,
        person: {
          id: person.id,
          displayName: person.displayName,
          email: person.email,
          title: person.title,
          department: person.department,
        },
        session: {
          id: session.id,
          identityId: session.identityId,
          createdAt: session.createdAt.toISOString(),
          expiresAt: session.expiresAt.toISOString(),
          revokedAt: session.revokedAt?.toISOString() ?? null,
        },
        equipment: operation.equipmentJson ?? null,
        workholdingTooling: operation.fixtureJson ?? null,
        instrument: operation.metrologyJson ?? null,
        marking: visibility.visibility.marking,
        sourceDigests,
        capturedAt: new Date().toISOString(),
      });
      const snapshotSha256 = hashCanonicalJson(snapshot);
      const proposalItems = [
        {
          identityId: instance.serializedUnitIdentityId,
          identityDisplayId: instance.serializedUnitDisplayId,
          unitRevision: null,
          source: 'GENEALOGY_PROPOSAL' as const,
        },
      ];
      const now = new Date();
      await tx.mesNcr.create({
        data: {
          id: params.ncrId,
          organizationId: params.organizationId,
          projectId: operation.projectId,
          displayId: params.displayId,
          state: 'OPEN',
          sourceOperationInstanceId: operation.id,
          sourceTravelerInstanceId: operation.travelerInstanceId,
          sourceIdentityId: instance.serializedUnitIdentityId,
          sourceRevisionId: operation.revisionId,
          triggerKind: params.request.triggerKind,
          exceptionCode: params.request.exceptionCode,
          boardType: ['DELIVERED', 'FLIGHT', 'BOARD_DEFINED'].includes(params.request.boardClass)
            ? 'FRB'
            : 'MRB',
          sourceActualIds: asJson(actualIds),
          snapshot: asJson(snapshot),
          snapshotSha256,
          markingJson: asJson(snapshot.marking),
          markingKnown: visibility.markingKnown,
          recordHoldState: 'OPEN',
          physicalQuarantineState: 'RELEASED',
          disposition: null,
          acceptanceBlocked: true,
          genealogyRevision: 1,
          acceptedAffectedItems: asJson([]),
          closureWaiver: Prisma.DbNull,
          escaped: false,
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
          createdAt: now,
          updatedAt: now,
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.ncr.raise',
        objectType: 'MesNcr',
        objectId: params.ncrId,
        summary: `Raised NCR ${params.displayId} from an exact MES4A trigger.`,
        details: {
          sourceOperationInstanceId: operation.id,
          sourceActualIds: actualIds,
          triggerKind: params.request.triggerKind,
          exceptionCode: params.request.exceptionCode,
        },
      });
      await this.insertNcrTransition(tx, {
        id: uuidv7(),
        organizationId: params.organizationId,
        projectId: operation.projectId,
        ncrId: params.ncrId,
        fromState: null,
        toState: 'OPEN',
        authority: null,
        rationale: params.request.rationale,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        observedAt: new Date(params.request.observationTime),
      });
      await tx.mesNcrGenealogyProposal.create({
        data: {
          id: uuidv7(),
          organizationId: params.organizationId,
          projectId: operation.projectId,
          ncrId: params.ncrId,
          genealogyRevision: 1,
          proposedItems: asJson(proposalItems),
          sourceDigest: hashCanonicalJson(proposalItems),
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          observedAt: new Date(params.request.observationTime),
        },
      });
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.ncr.scope',
        objectType: 'MesNcrGenealogyProposal',
        objectId: await this.lastInsertedGenealogyId(tx, params.ncrId),
        summary: 'Recorded a server-generated genealogy affected-scope proposal.',
        details: { ncrId: params.ncrId, genealogyRevision: 1 },
      });
      return params.ncrId;
    });
    return this.loadNcr(params.organizationId, id);
  }

  async recordContainment(
    params: MesNcrMutationContext & {
      ncrId: string;
      request: Mes4bContainmentRequest;
    },
  ) {
    const id = await this.withIdempotency(params, 'mes.ncr.containment', async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      if (ncr.state === 'VOIDED' || ncr.state === 'CLOSED') {
        throwRefusal('NCR_TERMINAL', 'Containment cannot change a voided or closed NCR.');
      }
      const containmentId = uuidv7();
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.ncr.containment',
        objectType: 'MesNcrContainment',
        objectId: containmentId,
        summary: `Recorded ${params.request.action} ${params.request.kind} containment.`,
        details: { ncrId: ncr.id, kind: params.request.kind, action: params.request.action },
      });
      await tx.mesNcrContainment.create({
        data: {
          id: containmentId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          ncrId: ncr.id,
          kind: params.request.kind,
          action: params.request.action,
          location: params.request.location,
          rationale: params.request.rationale,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          observedAt: new Date(params.request.observedAt),
        },
      });
      const scopeAccepted = await this.hasAcceptedScope(tx, ncr);
      const contained =
        scopeAccepted &&
        (await this.currentContainment(tx, ncr, 'RECORD_HOLD')) === 'PLACE' &&
        (await this.currentContainment(tx, ncr, 'PHYSICAL_QUARANTINE')) === 'PLACE';
      const nextState: Mes4bNcrState =
        contained && ['OPEN', 'REOPENED'].includes(ncr.state) ? 'CONTAINED' : ncr.state;
      const nextRecordHoldState: 'OPEN' | 'RELEASED' =
        params.request.kind === 'RECORD_HOLD'
          ? params.request.action === 'PLACE'
            ? 'OPEN'
            : 'RELEASED'
          : (ncr.recordHoldState as 'OPEN' | 'RELEASED');
      const nextPhysicalQuarantineState: 'OPEN' | 'RELEASED' =
        params.request.kind === 'PHYSICAL_QUARANTINE'
          ? params.request.action === 'PLACE'
            ? 'OPEN'
            : 'RELEASED'
          : (ncr.physicalQuarantineState as 'OPEN' | 'RELEASED');
      await this.applyNcrProjection(tx, ncr, {
        recordHoldState: nextRecordHoldState,
        physicalQuarantineState: nextPhysicalQuarantineState,
        state: nextState,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        ...(nextState !== ncr.state
          ? {
              transition: {
                id: uuidv7(),
                fromState: ncr.state,
                toState: nextState,
                authority: null,
                rationale: 'Affected scope and both containment records are present.',
                observedAt: new Date(params.request.observedAt),
              },
            }
          : {}),
      });
      return ncr.id;
    });
    return this.loadNcr(params.organizationId, id);
  }

  async recordScope(
    params: MesNcrMutationContext & {
      ncrId: string;
      request: Mes4bScopeRequest;
    },
  ) {
    const id = await this.withIdempotency(params, 'mes.ncr.scope', async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      if (ncr.state === 'VOIDED' || ncr.state === 'CLOSED') {
        throwRefusal('NCR_TERMINAL', 'Affected scope cannot change a voided or closed NCR.');
      }
      const proposal = await tx.mesNcrGenealogyProposal.findFirst({
        where: { organizationId: ncr.organizationId, projectId: ncr.projectId, ncrId: ncr.id },
        orderBy: [{ genealogyRevision: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      });
      if (!proposal || proposal.genealogyRevision !== params.request.genealogyRevision) {
        throwRefusal(
          'STALE_EVIDENCE',
          'The genealogy proposal is stale; refresh before human disposition.',
        );
      }
      if (params.request.decision === 'REJECT' && params.request.acceptedItems.length > 0) {
        throwRefusal(
          'SCOPE_REJECT_INVALID',
          'A rejected genealogy proposal cannot carry an accepted set.',
        );
      }
      if (params.request.decision !== 'REJECT' && params.request.acceptedItems.length === 0) {
        throwRefusal(
          'AFFECTED_SCOPE_REQUIRED',
          'A human confirmation or edit must accept at least one affected item.',
        );
      }
      const scopeId = uuidv7();
      await this.audit.record(tx, {
        organizationId: params.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.ncr.scope',
        objectType: 'MesNcrAffectedScope',
        objectId: scopeId,
        summary: `Human ${params.request.decision.toLowerCase()}ed the NCR affected scope.`,
        details: { ncrId: ncr.id, genealogyRevision: params.request.genealogyRevision },
      });
      await tx.mesNcrAffectedScope.create({
        data: {
          id: scopeId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          ncrId: ncr.id,
          genealogyRevision: params.request.genealogyRevision,
          decision: params.request.decision,
          acceptedItems: asJson(params.request.acceptedItems),
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          rationale: params.request.rationale,
          observedAt: new Date(params.request.observationTime),
        },
      });
      const nextItems = params.request.decision === 'REJECT' ? [] : params.request.acceptedItems;
      const scopeAccepted = nextItems.length > 0;
      const contained =
        scopeAccepted &&
        (await this.currentContainment(tx, ncr, 'RECORD_HOLD')) === 'PLACE' &&
        (await this.currentContainment(tx, ncr, 'PHYSICAL_QUARANTINE')) === 'PLACE';
      const nextState =
        contained && ['OPEN', 'REOPENED'].includes(ncr.state) ? 'CONTAINED' : ncr.state;
      await this.applyNcrProjection(tx, ncr, {
        acceptedAffectedItems: nextItems,
        genealogyRevision: params.request.genealogyRevision,
        state: nextState,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        ...(nextState !== ncr.state
          ? {
              transition: {
                id: uuidv7(),
                fromState: ncr.state,
                toState: nextState,
                authority: null,
                rationale: 'Human accepted affected scope and containment is recorded.',
                observedAt: new Date(params.request.observationTime),
              },
            }
          : {}),
      });
      return ncr.id;
    });
    return this.loadNcr(params.organizationId, id);
  }

  async recordDecision(
    params: MesNcrMutationContext & {
      ncrId: string;
      decisionId: string;
      request: Mes4bBoardProposalRequest;
    },
  ) {
    const id = await this.withIdempotency(
      params,
      'mes.ncr.proposal',
      async (tx) => {
        const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
        if (!ncr) return null;
        await createNcrBoardProposal(tx, this.audit, ncr, params);
        return ncr.id;
      },
      async (tx) => {
        const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
        if (!ncr) throw new ForgeOpsError('NOT_FOUND', 'The NCR was not found.');
        await lockNcrBoardActor(tx, ncr, params);
      },
    );
    return this.loadNcr(params.organizationId, id);
  }

  async recordVote(
    params: MesNcrMutationContext & {
      ncrId: string;
      proposalId: string;
      request: Mes4bBoardVoteRequest;
    },
  ) {
    const id = await this.withIdempotency(
      params,
      'mes.ncr.vote',
      async (tx) => {
        const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
        if (!ncr) return null;
        const proposal = await loadNcrBoardProposal(tx, ncr, params.proposalId);
        const approved = await recordNcrBoardVote(tx, this.audit, ncr, proposal, params);
        if (approved) {
          if (approved.request.disposition === 'SCRAP')
            await this.terminateRemainingOperations(
              tx,
              ncr,
              params.actorPersonId,
              params.actorSessionId,
            );
          await this.applyNcrProjection(tx, ncr, {
            disposition: approved.request.disposition,
            state: 'DISPOSITIONED',
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
            transition: {
              id: uuidv7(),
              fromState: ncr.state,
              toState: 'DISPOSITIONED',
              authority: `${approved.request.boardType} approval revision ${approved.revision}`,
              rationale: approved.request.rationale,
              observedAt: new Date(),
            },
          });
        }
        return ncr.id;
      },
      async (tx) => {
        const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
        if (!ncr) throw new ForgeOpsError('NOT_FOUND', 'The NCR was not found.');
        const proposal = await loadNcrBoardProposal(tx, ncr, params.proposalId);
        const request = Mes4bBoardProposalRequestSchema.parse(proposal.request);
        const member = request.boardMembers.find(
          (candidate) => candidate.personId === params.actorPersonId,
        );
        if (!member) throwRefusal('BOARD_ACTOR_NOT_MEMBER', 'Only a declared reviewer can vote.');
        await lockNcrBoardActor(tx, ncr, params, member.role);
      },
    );
    return this.loadNcr(params.organizationId, id);
  }

  async appendDispositionOperation(
    params: MesNcrMutationContext & {
      ncrId: string;
      linkId: string;
      operationInstanceId: string;
      competencyAuthorizationDecisionId: string | null;
      startCheckId: string;
      firstTransitionId: string;
      secondTransitionId: string;
      request: Mes4bDispositionOperationRequest;
    },
  ) {
    return this.withIdempotency(params, 'mes.ncr.disposition_operation', async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      if (
        ncr.state !== 'DISPOSITIONED' ||
        !ncr.disposition ||
        !['REWORK', 'REPAIR'].includes(ncr.disposition)
      ) {
        throwRefusal(
          'DISPOSITION_INVALID',
          'An append operation requires an approved REWORK or REPAIR disposition.',
        );
      }
      if (ncr.disposition !== params.request.kind) {
        throwRefusal(
          'DISPOSITION_MISMATCH',
          'The appended operation kind must match the NCR disposition.',
        );
      }
      const snapshot = Mes4bNcrSnapshotSchema.parse(ncr.snapshot);
      if (params.request.expectedRevisionId !== snapshot.travelerRevision.id) {
        throwRefusal(
          'STALE_EVIDENCE',
          'The appended operation must use the NCR traveler revision snapshot.',
        );
      }
      const source = await tx.mesOperationInstance.findFirst({
        where: {
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          id: ncr.sourceOperationInstanceId,
        },
      });
      if (!source || source.state !== 'COMPLETE') {
        throwRefusal(
          'SOURCE_OPERATION_INCOMPLETE',
          'Rework or repair must be based on a completed source operation.',
        );
      }
      const equipment = Mes0EquipmentSnapshotSchema.parse(params.request.equipment);
      const fixture = Mes0FixtureSnapshotSchema.parse(params.request.fixture);
      const metrology = Mes0MetrologySnapshotSchema.parse(params.request.metrology);
      const visibility = currentVisibility(source.visibilityJson);
      if (!visibility.markingKnown)
        throwRefusal('UNKNOWN_MARKING', 'Unknown marking fails closed for disposition operations.');
      const currentCycle = await tx.mesOperationInstance.findFirst({
        where: {
          organizationId: ncr.organizationId,
          travelerInstanceId: source.travelerInstanceId,
          sequence: source.sequence,
        },
        orderBy: [{ executionCycle: 'desc' }, { id: 'desc' }],
        select: { executionCycle: true },
      });
      const executionCycle = (currentCycle?.executionCycle ?? source.executionCycle) + 1;
      const operationId = params.operationInstanceId;
      const now = new Date();
      await this.audit.record(tx, {
        organizationId: ncr.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.execution.start',
        objectType: 'MesOperationInstance',
        objectId: operationId,
        summary: `Started a ${params.request.kind.toLowerCase()} operation bound to ${ncr.displayId}.`,
        details: { ncrId: ncr.id, sourceOperationId: source.id, executionCycle },
      });
      await tx.mesOperationInstance.create({
        data: {
          id: operationId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          travelerInstanceId: source.travelerInstanceId,
          definitionId: source.definitionId,
          revisionId: source.revisionId,
          revisionOperationId: source.revisionOperationId,
          displayId: `${source.displayId}-${params.request.kind}`,
          sequence: source.sequence,
          operationKind: source.operationKind,
          state: 'PLANNED',
          executionCycle,
          reworkOfOperationInstanceId: params.request.kind === 'REWORK' ? source.id : null,
          repairOfOperationInstanceId: params.request.kind === 'REPAIR' ? source.id : null,
          ncrId: ncr.id,
          executionContractJson: asJson(source.executionContractJson),
          equipmentJson: asJson(equipment),
          fixtureJson: asJson(fixture),
          metrologyJson: asJson(metrology),
          processBaselineJson:
            source.processBaselineJson === null
              ? Prisma.DbNull
              : asJson(source.processBaselineJson),
          visibilityJson: asJson(visibility.visibility),
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
          createdAt: now,
          updatedAt: now,
        },
      });
      await this.audit.record(tx, {
        organizationId: ncr.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.execution.start',
        objectType: 'MesOperationStartCheck',
        objectId: params.startCheckId,
        summary: 'Recorded the passing start check for a controlled NCR disposition operation.',
        details: {
          operationInstanceId: operationId,
          ncrId: ncr.id,
          competencyAuthorizationDecisionId: params.competencyAuthorizationDecisionId,
        },
      });
      await tx.mesOperationStartCheck.create({
        data: {
          id: params.startCheckId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          operationInstanceId: operationId,
          competencyAuthorizationDecisionId: params.competencyAuthorizationDecisionId,
          personId: params.actorPersonId,
          sessionId: params.actorSessionId,
          terminalId: params.request.terminalId,
          expectedRevisionId: params.request.expectedRevisionId,
          travelerRevisionCurrent: true,
          markingKnown: true,
          equipmentJson: asJson(equipment),
          fixtureJson: asJson(fixture),
          metrologyJson: asJson(metrology),
          status: 'PASS',
          commitTime: now,
          visibilityJson: asJson(visibility.visibility),
        },
      });
      await this.insertMesOperationTransition(tx, {
        id: params.firstTransitionId,
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        operationInstanceId: operationId,
        fromState: 'PLANNED',
        toState: 'READY',
        terminalId: params.request.terminalId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        commitTime: now,
        visibility: visibility.visibility,
        skipRationale: null,
        skipAuthorityPersonId: null,
        baselineImpactRef: 'MES4B_DISPOSITION',
        supersedesId: null,
      });
      await tx.mesOperationInstance.update({
        where: { id: operationId },
        data: { state: 'READY', updatedAt: now },
      });
      await this.insertMesOperationTransition(tx, {
        id: params.secondTransitionId,
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        operationInstanceId: operationId,
        fromState: 'READY',
        toState: 'IN_PROGRESS',
        terminalId: params.request.terminalId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        commitTime: now,
        visibility: visibility.visibility,
        skipRationale: null,
        skipAuthorityPersonId: null,
        baselineImpactRef: 'MES4B_DISPOSITION',
        supersedesId: null,
      });
      await tx.mesOperationInstance.update({
        where: { id: operationId },
        data: { state: 'IN_PROGRESS', startedAt: now, updatedAt: now },
      });
      await this.audit.record(tx, {
        organizationId: ncr.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.ncr.disposition_operation',
        objectType: 'MesNcrDispositionOperation',
        objectId: params.linkId,
        summary: `Bound ${params.request.kind.toLowerCase()} operation history to ${ncr.displayId}.`,
        details: {
          operationInstanceId: operationId,
          sourceOperationId: source.id,
          requiredRebuyoff: true,
        },
      });
      await tx.mesNcrDispositionOperation.create({
        data: {
          id: params.linkId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          ncrId: ncr.id,
          operationInstanceId: operationId,
          sourceOperationId: source.id,
          dispositionKind: params.request.kind,
          requiredRebuyoff: true,
          createdByPersonId: params.actorPersonId,
          createdBySessionId: params.actorSessionId,
        },
      });
      return operationId;
    });
  }

  async transition(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      fromState: Mes4bNcrState;
      toState: Mes4bNcrState;
      authority: string | null;
      rationale: string | null;
    },
  ) {
    const id = await this.withIdempotency(params, 'mes.ncr.transition', async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      if (ncr.state !== params.fromState)
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The NCR state changed; refresh before transitioning.',
        );
      await this.assertNcrTransitionGates(
        tx,
        ncr,
        params.toState,
        params.authority,
        params.rationale,
      );
      await this.applyNcrProjection(tx, ncr, {
        state: params.toState,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        transition: {
          id: params.transitionId,
          fromState: params.fromState,
          toState: params.toState,
          authority: params.authority,
          rationale: params.rationale,
          observedAt: new Date(),
        },
      });
      return ncr.id;
    });
    return this.loadNcr(params.organizationId, id);
  }

  async close(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      effectivenessEventId: string;
      packageId: string;
      request: Mes4bClosureRequest;
    },
  ) {
    const id = await this.withIdempotency(params, 'mes.ncr.closure', async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      if (ncr.state !== 'VERIFIED')
        throwRefusal('NCR_STATE_INVALID', 'Only a verified NCR may be closed.');
      const workItemId = params.request.closingWorkItemId ?? null;
      const waiver = params.request.waiver ?? null;
      if (!workItemId && !waiver)
        throwRefusal(
          'CORRECTIVE_ACTION_INCOMPLETE',
          'Closure requires a completed corrective action or scoped waiver.',
        );
      if (workItemId && waiver)
        throwRefusal(
          'CLOSURE_INPUT_AMBIGUOUS',
          'Closure accepts a work item or a waiver, not both.',
        );
      await this.assertNcrTransitionGates(
        tx,
        ncr,
        'CLOSED',
        waiver?.authority ?? 'CORRECTIVE_ACTION_OWNER',
        waiver?.reason ?? 'Verified disposition and completed corrective action.',
      );
      if (workItemId) {
        const workItem = await tx.workItem.findFirst({
          where: { organizationId: ncr.organizationId, projectId: ncr.projectId, id: workItemId },
          select: { id: true, type: true, state: true },
        });
        if (
          !workItem ||
          workItem.type !== 'CORRECTIVE_ACTION' ||
          !['COMPLETE', 'VERIFIED', 'CLOSED'].includes(workItem.state)
        ) {
          throwRefusal(
            'CORRECTIVE_ACTION_INCOMPLETE',
            'The closing WorkItem must be an organization/project-scoped completed corrective action.',
          );
        }
      }
      const effectivenessEvidence = params.request.effectivenessEvidence;
      if (effectivenessEvidence.length === 0 && !waiver) {
        throwRefusal(
          'EFFECTIVENESS_EVIDENCE_REQUIRED',
          'CAPA effectiveness requires a dated evidence event.',
        );
      }
      const eventEvidence =
        effectivenessEvidence.length > 0 ? effectivenessEvidence : (waiver?.evidence ?? []);
      const now = new Date();
      await this.audit.record(tx, {
        organizationId: ncr.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.ncr.closure',
        objectType: 'MesNcrEffectivenessEvent',
        objectId: params.effectivenessEventId,
        summary: `Recorded dated CAPA effectiveness for ${ncr.displayId}.`,
        details: { ncrId: ncr.id, workItemId, waiver: Boolean(waiver) },
      });
      await tx.mesNcrEffectivenessEvent.create({
        data: {
          id: params.effectivenessEventId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          ncrId: ncr.id,
          workItemId,
          verifiedAt: now,
          evidence: asJson(eventEvidence),
          waiver: waiver ? asJson(waiver) : Prisma.DbNull,
          contentDigestSha256: hashCanonicalJson({
            ncrId: ncr.id,
            workItemId,
            waiver,
            evidence: eventEvidence,
            verifiedAt: now.toISOString(),
          }),
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
        },
      });
      await this.applyNcrProjection(tx, ncr, {
        state: 'CLOSED',
        acceptanceBlocked: ncr.disposition === 'SCRAP',
        closureWorkItemId: workItemId,
        closureWaiver: waiver,
        closedAt: now,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        transition: {
          id: params.transitionId,
          fromState: 'VERIFIED',
          toState: 'CLOSED',
          authority: waiver?.authority ?? 'CORRECTIVE_ACTION_OWNER',
          rationale: waiver?.reason ?? 'Verified disposition and CAPA effectiveness.',
          observedAt: now,
        },
      });
      await this.issuePackageInTx(
        tx,
        ncr,
        params.packageId,
        params.actorPersonId,
        params.actorSessionId,
      );
      return ncr.id;
    });
    return this.loadNcr(params.organizationId, id);
  }

  async reopen(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      request: Mes4bReopenVoidRequest;
    },
  ) {
    return this.reopenOrVoid(params, false);
  }

  async void(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      request: Mes4bReopenVoidRequest;
    },
  ) {
    return this.reopenOrVoid(params, true);
  }

  async recordEscape(
    params: MesNcrMutationContext & {
      ncrId: string;
      escapeId: string;
      request: Mes4bEscapeRequest;
    },
  ) {
    const id = await this.withIdempotency(params, 'mes.ncr.escape', async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      if (ncr.state === 'VOIDED')
        throwRefusal('NCR_TERMINAL', 'A voided NCR cannot receive an escape record.');
      const acceptedItems = zodAffectedItems(ncr.acceptedAffectedItems);
      if (
        params.request.identityId !== ncr.sourceIdentityId &&
        !acceptedItems.some((item) => item.identityId === params.request.identityId)
      ) {
        throwRefusal(
          'IDENTITY_NOT_AFFECTED',
          'The escaped identity is not in the human-accepted affected set.',
        );
      }
      const workItem = await this.work.createLinkedClosureAction(tx, {
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        requesterPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        title: `Contain escaped identity for ${ncr.displayId}`,
        description: `Contain and assess escaped identity ${params.request.identityId} under NCR ${ncr.displayId}.`,
        type: 'CORRECTIVE_ACTION',
        accountableOwnerPersonId: params.actorPersonId,
        nextAction: 'Contain the escaped identity and document affected scope.',
        acceptanceCriteria:
          'Escape scope is contained, authority is recorded, and affected identities are assessed.',
        linkedObjectType: 'MesNcr',
        linkedObjectId: ncr.id,
      });
      await this.audit.record(tx, {
        organizationId: ncr.organizationId,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        action: 'mes.ncr.escape',
        objectType: 'MesNcrEscapeRecord',
        objectId: params.escapeId,
        summary: `Recorded controlled-boundary escape for ${ncr.displayId}.`,
        details: {
          ncrId: ncr.id,
          identityId: params.request.identityId,
          ownedWorkItemId: workItem.id,
          notifiedExternally: false,
        },
      });
      await tx.mesNcrEscapeRecord.create({
        data: {
          id: params.escapeId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          ncrId: ncr.id,
          identityId: params.request.identityId,
          notifiedScope: asJson(params.request.notifiedScope),
          authorityRecord: params.request.authorityRecord,
          ownedWorkItemId: workItem.id,
          actorPersonId: params.actorPersonId,
          actorSessionId: params.actorSessionId,
          rationale: params.request.rationale,
          observedAt: new Date(),
        },
      });
      await this.applyNcrProjection(tx, ncr, {
        escaped: true,
        acceptanceBlocked: true,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
      });
      return ncr.id;
    });
    return this.loadNcr(params.organizationId, id);
  }

  async issuePackage(params: MesNcrMutationContext & { ncrId: string; packageId: string }) {
    const id = await this.withIdempotency(params, 'mes.ncr.package.export', async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      if (ncr.state !== 'CLOSED')
        throwRefusal('PACKAGE_NOT_ELIGIBLE', 'Only a closed NCR can issue a disposition package.');
      await this.issuePackageInTx(
        tx,
        ncr,
        params.packageId,
        params.actorPersonId,
        params.actorSessionId,
      );
      return ncr.id;
    });
    return this.loadNcr(params.organizationId, id);
  }

  private async reopenOrVoid(
    params: MesNcrMutationContext & {
      ncrId: string;
      transitionId: string;
      request: Mes4bReopenVoidRequest;
    },
    voidNcr: boolean,
  ) {
    const scope = voidNcr ? 'mes.ncr.void' : 'mes.ncr.reopen';
    const id = await this.withIdempotency(params, scope, async (tx) => {
      const ncr = await this.lockNcr(tx, params.organizationId, params.ncrId);
      if (!ncr) return null;
      requireNonEmpty(params.request.authority, 'AUTHORITY_REQUIRED', 'Authority is required.');
      requireNonEmpty(params.request.rationale, 'RATIONALE_REQUIRED', 'A rationale is required.');
      const toState = voidNcr ? 'VOIDED' : 'REOPENED';
      if (!voidNcr && ncr.state !== 'CLOSED')
        throwRefusal('NCR_STATE_INVALID', 'Only a closed NCR may be reopened.');
      if (voidNcr && ncr.state === 'CLOSED')
        throwRefusal('NCR_REOPEN_REQUIRED', 'Reopen a closed NCR before voiding it.');
      await this.applyNcrProjection(tx, ncr, {
        state: toState,
        acceptanceBlocked: true,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        transition: {
          id: params.transitionId,
          fromState: ncr.state,
          toState,
          authority: params.request.authority,
          rationale: params.request.rationale,
          observedAt: new Date(),
        },
      });
      return ncr.id;
    });
    return this.loadNcr(params.organizationId, id);
  }

  private async mapLoaded(row: NcrRow) {
    const [transitions, packageRow, boardProposals, boardReviewers] = await Promise.all([
      this.prisma.mesNcrTransition.findMany({
        where: { organizationId: row.organizationId, projectId: row.projectId, ncrId: row.id },
        orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.mesNcrDispositionPackage.findFirst({
        where: { organizationId: row.organizationId, projectId: row.projectId, ncrId: row.id },
        select: { id: true },
      }),
      loadNcrBoardProposals(this.prisma, row),
      loadNcrBoardReviewers(this.prisma, row),
    ]);
    return mapNcr(row, transitions, packageRow?.id ?? null, boardProposals, boardReviewers);
  }

  private validateTrigger(
    triggerKind: string,
    exceptionCode: string,
    actuals: readonly { name: string; numericValue: string; unit: string; valueRole: string }[],
    contractJson: unknown,
  ): void {
    if (triggerKind === 'DISAGREEMENT') {
      const contract = Mes4aOperationContractSchema.safeParse(contractJson);
      const tolerance = contract.success
        ? contract.data.disagreementTolerance
        : { amount: 0, unit: '' };
      const measured = actuals.filter(
        (actual) => actual.valueRole === 'MEASURED_ACTUAL' && actual.unit === tolerance.unit,
      );
      const disagreement = measured.some((left, index) =>
        measured
          .slice(index + 1)
          .some(
            (right) =>
              Math.abs(Number(left.numericValue) - Number(right.numericValue)) > tolerance.amount,
          ),
      );
      if (!disagreement)
        throwRefusal(
          'TRIGGER_EXCEPTION_NOT_PRESENT',
          'A disagreement NCR requires source actuals outside the pinned tolerance.',
        );
    }
    if (triggerKind === 'OUT_OF_WINDOW' && !exceptionCode.toUpperCase().includes('OUT_OF_WINDOW')) {
      throwRefusal(
        'TRIGGER_EXCEPTION_NOT_PRESENT',
        'An out-of-window NCR requires an out-of-window exception code.',
      );
    }
    if (triggerKind === 'WORKHOLDING_FAILURE' && actuals.length === 0) {
      throwRefusal(
        'TRIGGER_EXCEPTION_NOT_PRESENT',
        'A workholding failure requires an exact source observation.',
      );
    }
  }

  private async assertNcrTransitionGates(
    tx: TransactionClient,
    ncr: NcrRow,
    toState: Mes4bNcrState,
    authority: string | null,
    rationale: string | null,
  ): Promise<void> {
    const legality = evaluateMes4bNcrTransition(ncr.state, toState);
    if (!legality.ok) throwRefusal(legality.code, legality.message);
    if (toState === 'CONTAINED') {
      if (
        !(await this.hasAcceptedScope(tx, ncr)) ||
        (await this.currentContainment(tx, ncr, 'RECORD_HOLD')) !== 'PLACE' ||
        (await this.currentContainment(tx, ncr, 'PHYSICAL_QUARANTINE')) !== 'PLACE'
      ) {
        throwRefusal(
          'CONTAINMENT_REQUIRED',
          'Affected scope, record hold, and physical quarantine are required before leaving OPEN.',
        );
      }
    }
    if (toState === 'INVESTIGATING' && !(await this.hasAcceptedScope(tx, ncr))) {
      throwRefusal(
        'AFFECTED_SCOPE_REQUIRED',
        'Investigation requires a human-accepted affected scope.',
      );
    }
    if (toState === 'DISPOSITIONED') {
      const decision = await tx.mesNcrBoardDecision.findFirst({
        where: {
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          ncrId: ncr.id,
          approved: true,
        },
        orderBy: [{ revision: 'desc' }, { id: 'desc' }],
      });
      if (!decision || !ncr.disposition)
        throwRefusal(
          'DISPOSITION_UNRESOLVED',
          'An approved board decision is required before disposition.',
        );
    }
    if (toState === 'VERIFIED') await this.verifyDisposition(tx, ncr);
    if (toState === 'CLOSED') {
      requireNonEmpty(authority, 'AUTHORITY_REQUIRED', 'Closure authority is required.');
      requireNonEmpty(rationale, 'RATIONALE_REQUIRED', 'Closure rationale is required.');
    }
  }

  private async verifyDisposition(tx: TransactionClient, ncr: NcrRow): Promise<void> {
    if (!ncr.markingKnown) throwRefusal('UNKNOWN_MARKING', 'Unknown marking fails closed.');
    if (!(await this.hasAcceptedScope(tx, ncr)))
      throwRefusal(
        'AFFECTED_SCOPE_REQUIRED',
        'Verification requires a human-accepted affected scope.',
      );
    if (ncr.recordHoldState === 'OPEN' || ncr.physicalQuarantineState === 'OPEN')
      throwRefusal('CONTAINMENT_OPEN', 'Open record hold or physical quarantine fails closed.');
    if (!ncr.disposition)
      throwRefusal('DISPOSITION_UNRESOLVED', 'Verification requires a resolved disposition.');
    const binding = await tx.travelerInstanceRevisionBinding.findFirst({
      where: {
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        travelerInstanceId: ncr.sourceTravelerInstanceId,
      },
      orderBy: [{ boundAt: 'desc' }, { id: 'desc' }],
      select: { revisionId: true },
    });
    if (!binding || binding.revisionId !== ncr.sourceRevisionId)
      throwRefusal('STALE_EVIDENCE', 'The traveler revision evidence is stale.');
    const decision = await tx.mesNcrBoardDecision.findFirst({
      where: {
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        ncrId: ncr.id,
        approved: true,
      },
      orderBy: [{ revision: 'desc' }, { id: 'desc' }],
    });
    if (!decision)
      throwRefusal('DISPOSITION_UNRESOLVED', 'No approved board decision is available.');
    if (ncr.disposition === 'REWORK' || ncr.disposition === 'REPAIR') {
      const link = await tx.mesNcrDispositionOperation.findFirst({
        where: {
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          ncrId: ncr.id,
          dispositionKind: ncr.disposition,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      if (!link)
        throwRefusal(
          'REBUYOFF_REQUIRED',
          'Rework or repair requires an appended disposition operation.',
        );
      const operation = await tx.mesOperationInstance.findFirst({
        where: {
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          id: link.operationInstanceId,
        },
      });
      if (!operation || operation.state !== 'COMPLETE')
        throwRefusal('REBUYOFF_REQUIRED', 'The appended disposition operation is not complete.');
      const values = await tx.mesProcessValue.findMany({
        where: { organizationId: ncr.organizationId, operationInstanceId: operation.id },
      });
      const superseded = new Set(
        values.flatMap((value) => (value.supersedesId ? [value.supersedesId] : [])),
      );
      const activeValues = values
        .filter((value) => !superseded.has(value.id))
        .map((value) => ({
          id: value.id,
          organizationId: value.organizationId,
          projectId: value.projectId,
          operationInstanceId: value.operationInstanceId,
          name: value.name,
          numericValue: value.numericValue,
          unit: value.unit,
          qualifier: value.qualifier,
          valueRole: value.valueRole,
          captureSource: value.captureSource,
          instrumentId: value.instrumentId,
          method: value.method,
          actorPersonId: value.actorPersonId,
          actorSessionId: value.actorSessionId,
          sampleTime: {
            value: value.sampleTime.toISOString(),
            source: value.sampleTimeSource,
            role: 'OBSERVATION' as const,
          },
          commitTime: {
            value: value.commitTime.toISOString(),
            source: 'FORGEOPS_COMMIT' as const,
            role: 'COMMIT' as const,
          },
          captureStatus: value.captureStatus,
          inferred: value.inferred,
          externalRunId: value.externalRunId,
          externalSessionId: value.externalSessionId,
          adapterContractVersion: value.adapterContractVersion,
          sourceSnapshotDigestSha256: value.sourceSnapshotDigestSha256,
          samplingBasis: value.samplingBasis,
          supersedesId: value.supersedesId,
          correctionRationale: value.correctionRationale,
          effectiveTime: value.effectiveTimeJson,
          visibility: value.visibilityJson,
        }));
      const buyoffs = await tx.mesOperationBuyoff.findMany({
        where: { organizationId: ncr.organizationId, operationInstanceId: operation.id },
      });
      const completion = evaluateMes4aCompletionGate({
        contract: Mes4aOperationContractSchema.parse(operation.executionContractJson),
        actuals: activeValues as never,
        buyoffRoles: buyoffs.map((buyoff) => buyoff.role as Mes0BuyoffRecord['role']),
      });
      if (!completion.ok) throwRefusal('REBUYOFF_REQUIRED', completion.message);
    }
    if (ncr.disposition === 'SCRAP') {
      const operations = await tx.mesOperationInstance.findMany({
        where: {
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          travelerInstanceId: ncr.sourceTravelerInstanceId,
        },
      });
      if (
        operations.some(
          (operation) => !['COMPLETE', 'SKIPPED', 'STOPPED'].includes(operation.state),
        )
      ) {
        throwRefusal(
          'SCRAP_TERMINATION_INCOMPLETE',
          'Scrap cannot verify until remaining operations are terminated.',
        );
      }
    }
  }

  private async terminateRemainingOperations(
    tx: TransactionClient,
    ncr: NcrRow,
    actorPersonId: string,
    actorSessionId: string,
  ): Promise<void> {
    const source = await tx.mesOperationInstance.findFirst({
      where: { organizationId: ncr.organizationId, id: ncr.sourceOperationInstanceId },
    });
    if (!source) throwRefusal('SOURCE_OPERATION_MISSING', 'The NCR source operation is missing.');
    const rows = await tx.mesOperationInstance.findMany({
      where: {
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        travelerInstanceId: ncr.sourceTravelerInstanceId,
      },
    });
    const bySequence = new Map(rows.map((row) => [row.sequence, row]));
    const definitions = await tx.travelerRevisionOperation.findMany({
      where: {
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        revisionId: source.revisionId,
        sequence: { gt: source.sequence },
      },
      orderBy: { sequence: 'asc' },
    });
    for (const definition of definitions) {
      if (bySequence.has(definition.sequence)) continue;
      const operationId = uuidv7();
      const now = new Date();
      await this.audit.record(tx, {
        organizationId: ncr.organizationId,
        actorPersonId,
        actorSessionId,
        action: 'mes.execution.start',
        objectType: 'MesOperationInstance',
        objectId: operationId,
        summary: `Created a reconstructible skipped operation for scrapped NCR ${ncr.displayId}.`,
        details: { ncrId: ncr.id, sequence: definition.sequence, scrap: true },
      });
      await tx.mesOperationInstance.create({
        data: {
          id: operationId,
          organizationId: ncr.organizationId,
          projectId: ncr.projectId,
          travelerInstanceId: ncr.sourceTravelerInstanceId,
          definitionId: source.definitionId,
          revisionId: source.revisionId,
          revisionOperationId: definition.id,
          displayId: definition.displayId,
          sequence: definition.sequence,
          operationKind: definition.operationKind,
          state: 'PLANNED',
          executionCycle: 1,
          reworkOfOperationInstanceId: null,
          repairOfOperationInstanceId: null,
          ncrId: ncr.id,
          executionContractJson:
            definition.executionContractJson === null
              ? asJson(source.executionContractJson)
              : asJson(definition.executionContractJson),
          equipmentJson: Prisma.DbNull,
          fixtureJson: Prisma.DbNull,
          metrologyJson: Prisma.DbNull,
          processBaselineJson:
            definition.processBaselineJson === null
              ? Prisma.DbNull
              : asJson(definition.processBaselineJson),
          visibilityJson: asJson(source.visibilityJson),
          createdByPersonId: actorPersonId,
          createdBySessionId: actorSessionId,
          createdAt: now,
          updatedAt: now,
        },
      });
      await this.insertMesOperationTransition(tx, {
        id: uuidv7(),
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        operationInstanceId: operationId,
        fromState: 'PLANNED',
        toState: 'SKIPPED',
        terminalId: 'MES4B-SCRAP',
        actorPersonId,
        actorSessionId,
        commitTime: now,
        visibility: currentVisibility(source.visibilityJson).visibility,
        skipRationale: `Scrap disposition ${ncr.displayId} terminates remaining operations.`,
        skipAuthorityPersonId: actorPersonId,
        baselineImpactRef: 'MES4B-SCRAP',
        supersedesId: null,
      });
      await tx.mesOperationInstance.update({
        where: { id: operationId },
        data: { state: 'SKIPPED', updatedAt: now },
      });
      bySequence.set(
        definition.sequence,
        await tx.mesOperationInstance.findFirstOrThrow({ where: { id: operationId } }),
      );
    }
    for (const operation of bySequence.values()) {
      if (
        operation.id === source.id ||
        ['COMPLETE', 'SKIPPED', 'STOPPED'].includes(operation.state)
      )
        continue;
      const toState = ['PLANNED', 'READY'].includes(operation.state) ? 'SKIPPED' : 'STOPPED';
      const now = new Date();
      await this.insertMesOperationTransition(tx, {
        id: uuidv7(),
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        operationInstanceId: operation.id,
        fromState: operation.state as Mes0OperationState,
        toState,
        terminalId: 'MES4B-SCRAP',
        actorPersonId,
        actorSessionId,
        commitTime: now,
        visibility: currentVisibility(operation.visibilityJson).visibility,
        skipRationale:
          toState === 'SKIPPED'
            ? `Scrap disposition ${ncr.displayId} terminates remaining operations.`
            : null,
        skipAuthorityPersonId: toState === 'SKIPPED' ? actorPersonId : null,
        baselineImpactRef: 'MES4B-SCRAP',
        supersedesId: null,
      });
      await tx.mesOperationInstance.update({
        where: { id: operation.id },
        data: { state: toState, updatedAt: now },
      });
    }
  }

  private async issuePackageInTx(
    tx: TransactionClient,
    ncr: NcrRow,
    packageId: string,
    actorPersonId: string,
    actorSessionId: string,
  ): Promise<void> {
    const existing = await tx.mesNcrDispositionPackage.findFirst({
      where: { organizationId: ncr.organizationId, projectId: ncr.projectId, ncrId: ncr.id },
    });
    if (existing) return;
    const [
      transitions,
      containments,
      proposals,
      scopes,
      boardProposals,
      decisions,
      votes,
      dispositionOperations,
      escapes,
      effectiveness,
      operations,
    ] = await Promise.all([
      tx.mesNcrTransition.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrContainment.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrGenealogyProposal.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ genealogyRevision: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrAffectedScope.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrBoardProposal.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ revision: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrBoardDecision.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ revision: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrBoardVote.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrDispositionOperation.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrEscapeRecord.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
      }),
      tx.mesNcrEffectivenessEvent.findMany({
        where: { organizationId: ncr.organizationId, ncrId: ncr.id },
        orderBy: [{ verifiedAt: 'asc' }, { id: 'asc' }],
      }),
      tx.mesOperationInstance.findMany({
        where: {
          organizationId: ncr.organizationId,
          travelerInstanceId: ncr.sourceTravelerInstanceId,
        },
        orderBy: [{ sequence: 'asc' }, { executionCycle: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const inputSnapshot = jsonSafe({
      contractVersion: MES4B_CONTRACT_VERSION,
      ncr,
      transitions,
      containments,
      genealogyProposals: proposals,
      affectedScopes: scopes,
      boardProposals,
      boardDecisions: decisions,
      boardVotes: votes,
      dispositionOperations,
      escapes,
      effectiveness,
      operations,
    });
    const content = Buffer.from(canonicalizeJson(inputSnapshot), 'utf8');
    const contentSha256 = hashCanonicalJson(inputSnapshot);
    await this.audit.record(tx, {
      organizationId: ncr.organizationId,
      actorPersonId,
      actorSessionId,
      action: 'mes.ncr.package.export',
      objectType: 'MesNcrDispositionPackage',
      objectId: packageId,
      summary: `Issued immutable reconstructible disposition package for ${ncr.displayId}.`,
      details: { ncrId: ncr.id, contentSha256, inputSnapshotSha256: contentSha256 },
    });
    await tx.mesNcrDispositionPackage.create({
      data: {
        id: packageId,
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        ncrId: ncr.id,
        generatorVersion: MES4B_CONTRACT_VERSION,
        content,
        contentSha256,
        inputSnapshot,
        inputSnapshotSha256: contentSha256,
        approvalState: 'CLOSED_VERIFIED',
        dataClassification: 'SYNTHETIC',
        productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
        createdByPersonId: actorPersonId,
        createdBySessionId: actorSessionId,
      },
    });
  }

  private async applyNcrProjection(
    tx: TransactionClient,
    ncr: NcrRow,
    input: {
      state?: Mes4bNcrState;
      recordHoldState?: 'OPEN' | 'RELEASED';
      physicalQuarantineState?: 'OPEN' | 'RELEASED';
      disposition?: Mes4bNcrDisposition | null;
      acceptanceBlocked?: boolean;
      genealogyRevision?: number;
      acceptedAffectedItems?: readonly Mes4bNcrAffectedItem[];
      closureWorkItemId?: string | null;
      closureWaiver?: unknown | null;
      escaped?: boolean;
      closedAt?: Date | null;
      actorPersonId: string;
      actorSessionId: string;
      transition?: {
        id: string;
        fromState: Mes4bNcrState;
        toState: Mes4bNcrState;
        authority: string | null;
        rationale: string | null;
        observedAt: Date;
      };
    },
  ): Promise<void> {
    if (input.transition)
      await this.insertNcrTransition(tx, {
        id: input.transition.id,
        organizationId: ncr.organizationId,
        projectId: ncr.projectId,
        ncrId: ncr.id,
        fromState: input.transition.fromState,
        toState: input.transition.toState,
        authority: input.transition.authority,
        rationale: input.transition.rationale,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        observedAt: input.transition.observedAt,
      });
    await this.audit.record(tx, {
      organizationId: ncr.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      action: 'mes.ncr.transition',
      objectType: 'MesNcr',
      objectId: ncr.id,
      summary: input.transition
        ? `Advanced NCR ${ncr.displayId} ${input.transition.fromState} -> ${input.transition.toState}.`
        : `Updated controlled NCR projection ${ncr.displayId}.`,
      details: {
        transitionId: input.transition?.id ?? null,
        state: input.state ?? ncr.state,
        projectionOnly: !input.transition,
      },
    });
    await tx.mesNcr.update({
      where: { id: ncr.id },
      data: {
        ...(input.state === undefined ? {} : { state: input.state }),
        ...(input.recordHoldState === undefined ? {} : { recordHoldState: input.recordHoldState }),
        ...(input.physicalQuarantineState === undefined
          ? {}
          : { physicalQuarantineState: input.physicalQuarantineState }),
        ...(input.disposition === undefined ? {} : { disposition: input.disposition }),
        ...(input.acceptanceBlocked === undefined
          ? {}
          : { acceptanceBlocked: input.acceptanceBlocked }),
        ...(input.genealogyRevision === undefined
          ? {}
          : { genealogyRevision: input.genealogyRevision }),
        ...(input.acceptedAffectedItems === undefined
          ? {}
          : { acceptedAffectedItems: asJson(input.acceptedAffectedItems) }),
        ...(input.closureWorkItemId === undefined
          ? {}
          : { closureWorkItemId: input.closureWorkItemId }),
        ...(input.closureWaiver === undefined
          ? {}
          : {
              closureWaiver:
                input.closureWaiver === null ? Prisma.DbNull : asJson(input.closureWaiver),
            }),
        ...(input.escaped === undefined ? {} : { escaped: input.escaped }),
        ...(input.closedAt === undefined ? {} : { closedAt: input.closedAt }),
        updatedAt: new Date(),
      },
    });
  }

  private async insertNcrTransition(
    tx: TransactionClient,
    input: {
      id: string;
      organizationId: string;
      projectId: string;
      ncrId: string;
      fromState: Mes4bNcrState | null;
      toState: Mes4bNcrState;
      authority: string | null;
      rationale: string | null;
      actorPersonId: string;
      actorSessionId: string;
      observedAt: Date;
    },
  ): Promise<void> {
    await this.audit.record(tx, {
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      action: 'mes.ncr.transition',
      objectType: 'MesNcrTransition',
      objectId: input.id,
      summary: `Recorded NCR transition ${input.fromState ?? 'NONE'} -> ${input.toState}.`,
      details: { ncrId: input.ncrId, authority: input.authority, rationale: input.rationale },
    });
    await tx.mesNcrTransition.create({
      data: {
        id: input.id,
        organizationId: input.organizationId,
        projectId: input.projectId,
        ncrId: input.ncrId,
        fromState: input.fromState,
        toState: input.toState,
        authority: input.authority,
        rationale: input.rationale,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        observedAt: input.observedAt,
      },
    });
  }

  private async insertMesOperationTransition(
    tx: TransactionClient,
    input: {
      id: string;
      organizationId: string;
      projectId: string;
      operationInstanceId: string;
      fromState: Mes0OperationState;
      toState: Mes0OperationState;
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
        fromState: input.fromState,
        toState: input.toState,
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
      summary: `Recorded MES4A transition ${input.fromState} -> ${input.toState}.`,
      details: {
        operationInstanceId: input.operationInstanceId,
        baselineImpactRef: input.baselineImpactRef,
      },
    });
    await this.audit.record(tx, {
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      action: 'mes.execution.transition',
      objectType: 'MesOperationInstance',
      objectId: input.operationInstanceId,
      summary: `Advanced MES4A operation ${input.fromState} -> ${input.toState}.`,
      details: { transitionId: input.id, ncrDisposition: true },
    });
  }

  private async currentContainment(
    tx: TransactionClient,
    ncr: NcrRow,
    kind: 'RECORD_HOLD' | 'PHYSICAL_QUARANTINE',
  ): Promise<'PLACE' | 'RELEASE' | null> {
    const row = await tx.mesNcrContainment.findFirst({
      where: { organizationId: ncr.organizationId, projectId: ncr.projectId, ncrId: ncr.id, kind },
      orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
      select: { action: true },
    });
    return row?.action ?? null;
  }

  private async hasAcceptedScope(tx: TransactionClient, ncr: NcrRow): Promise<boolean> {
    const scope = await tx.mesNcrAffectedScope.findFirst({
      where: { organizationId: ncr.organizationId, projectId: ncr.projectId, ncrId: ncr.id },
      orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
      select: { decision: true, acceptedItems: true },
    });
    return Boolean(
      scope && scope.decision !== 'REJECT' && zodAffectedItems(scope.acceptedItems).length > 0,
    );
  }

  private async lockNcr(
    tx: TransactionClient,
    organizationId: string,
    ncrId: string,
  ): Promise<NcrRow | null> {
    await tx.$executeRaw(
      Prisma.sql`SELECT 1 FROM "mes_ncrs" WHERE "organization_id" = ${organizationId}::uuid AND "mes_ncr_id" = ${ncrId}::uuid FOR UPDATE`,
    );
    return tx.mesNcr.findFirst({ where: { organizationId, id: ncrId } });
  }

  private async lockOperation(
    tx: TransactionClient,
    organizationId: string,
    operationId: string,
  ): Promise<void> {
    await tx.$executeRaw(
      Prisma.sql`SELECT 1 FROM "mes_operation_instances" WHERE "organization_id" = ${organizationId}::uuid AND "mes_operation_instance_id" = ${operationId}::uuid FOR UPDATE`,
    );
  }

  private async lastInsertedGenealogyId(tx: TransactionClient, ncrId: string): Promise<string> {
    const row = await tx.mesNcrGenealogyProposal.findFirst({
      where: { ncrId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!row) throw new ForgeOpsError('INTERNAL', 'The NCR genealogy proposal was not persisted.');
    return row.id;
  }

  private async withIdempotency(
    params: MesNcrMutationContext,
    scope: string,
    execute: (tx: TransactionClient) => Promise<string | null>,
    validateActor?: (tx: TransactionClient) => Promise<void>,
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      // Replays remain bound to the submitting person and authenticated session.
      const requestFingerprint = validateActor
        ? hashCanonicalJson({
            requestFingerprint: params.requestFingerprint,
            actorPersonId: params.actorPersonId,
            actorSessionId: params.actorSessionId,
          })
        : params.requestFingerprint;
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${scope}:${params.idempotencyKey}`}, 0))`,
      );
      await validateActor?.(tx);
      const existing = await tx.idempotencyRecord.findFirst({
        where: { organizationId: params.organizationId, scope, key: params.idempotencyKey },
      });
      if (existing) {
        if (existing.requestFingerprint !== requestFingerprint)
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was reused for a different MES4B command.',
          );
        if (existing.status === 'COMPLETED' && existing.resultRef) return existing.resultRef;
        throw new ForgeOpsError('VERSION_CONFLICT', 'The idempotent MES4B command is incomplete.');
      }
      await tx.idempotencyRecord.create({
        data: {
          id: uuidv7(),
          organizationId: params.organizationId,
          scope,
          key: params.idempotencyKey,
          requestFingerprint,
          status: 'IN_FLIGHT',
        },
      });
      const resultRef = await execute(tx);
      if (!resultRef) throw new ForgeOpsError('NOT_FOUND', 'The MES4B NCR resource was not found.');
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
  }
}
