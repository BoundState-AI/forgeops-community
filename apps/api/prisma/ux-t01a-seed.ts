// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps UX-T01A Synthetic Seed
 * Purpose: Builds the deterministic MES4A/MES4B/MES5 pump-cover demonstration chain.
 *
 * The helper is server-only and accepts existing persistence contracts. It has
 * no controller, browser entry point, policy override, or production authority.
 */

import {
  MES0_DISPLAY,
  MES0_PUMP_COVER_IDS,
  MES0_OPERATOR_SESSION_ID,
  MES0_SYNTHETIC_VISIBILITY,
  MES0_TERMINAL_ID,
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  MES1_IDS,
  MES2_FIXTURE_AS_OF,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  Mes0ProcessValueSchema,
  Mes4bBoardProposalRequestSchema,
  Mes4bClosureRequestSchema,
  Mes4bContainmentRequestSchema,
  Mes4bDispositionOperationRequestSchema,
  Mes4bRaiseRequestSchema,
  Mes4bScopeRequestSchema,
  Mes5AcceptanceRequestSchema,
  Mes5AsBuiltExportRequestSchema,
  Mes5GenealogyCommandSchema,
  Mes5IdentityCreateRequestSchema,
  hashCanonicalJson,
  resolveMes4aOperationContract,
  type Mes3TravelerOperation,
} from '@forgeops/shared';

import {
  createPumpCoverCommandedSetpoint,
  createPumpCoverOperationInstances,
  createPumpCoverOperatorActual,
  createSprayManagerShapedSnapshot,
} from '../../../packages/shared/src/mes0-fixtures';
import type { MesExecutionStore } from '../src/mes-execution/mes-execution.store';
import type { MesCompetencyStore } from '../src/mes-competency/mes-competency.store';
import type { MesNcrStore } from '../src/mes-ncr/mes-ncr.store';
import type { Mes5Store } from '../src/mes5/mes5.store';
import {
  UX_T01A_PUMP_COVER_FIXTURE,
  UX_T01A_PUMP_COVER_IDS,
  UX_T01A_ORIGINAL_OPERATION_INSTANCE_IDS,
} from './ux-t01a-profile';

export interface UxT01aPumpCoverSeedInput {
  readonly executionStore: MesExecutionStore;
  readonly competencyStore: MesCompetencyStore;
  readonly ncrStore: MesNcrStore;
  readonly mes5Store: Mes5Store;
  readonly travelerDefinitionId: string;
  readonly travelerRevisionId: string;
  readonly operations: readonly Mes3TravelerOperation[];
  readonly evidenceRecordId: string;
}

export interface UxT01aPumpCoverSeedResult {
  readonly ncrId: string;
  readonly reworkOperationId: string;
  readonly artifactId: string;
}

const OPERATOR = SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR;
const INSPECTOR = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
const BOARD_TECHNICAL = SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER;
const OPERATOR_SESSION = MES0_OPERATOR_SESSION_ID;
const INSPECTOR_SESSION = SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER;
const BOARD_TECHNICAL_SESSION = SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.MANUFACTURING_REVIEWER;
const OBSERVED_AT = '2026-08-29T16:00:00.000Z';

function mutationContext(
  actorPersonId: string,
  actorSessionId: string,
  idempotencyKey: string,
  request: unknown,
) {
  return {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    actorPersonId,
    actorSessionId,
    idempotencyKey,
    requestFingerprint: hashCanonicalJson(request),
  };
}

function requiredAt<T>(values: readonly T[], index: number, label: string): T {
  const value = values[index];
  if (value === undefined) throw new Error(`UX-T01A seed is missing ${label} at index ${index}.`);
  return value;
}

function assertPersisted<T>(value: T | null, label: string): T {
  if (value === null) throw new Error(`UX-T01A seed failed to persist ${label}.`);
  return value;
}

async function authorizeBoundary(input: {
  readonly store: MesCompetencyStore;
  readonly personId: string;
  readonly sessionId: string;
  readonly purpose: 'EXECUTION_START' | 'BUYOFF';
  readonly operation: Mes3TravelerOperation;
  readonly operationInstanceId: string;
  readonly decisionId: string;
  readonly buyoffRole?: 'OPERATOR' | 'INSPECTOR';
  readonly priorBuyoffPersonIds?: string[];
  readonly idempotencyKey: string;
}): Promise<string | null> {
  const operationBinding =
    input.purpose === 'BUYOFF' ? { operationInstanceId: input.operationInstanceId } : {};
  const request = {
    personId: input.personId,
    purpose: input.purpose,
    travelerRevisionOperationId: input.operation.id,
    ...operationBinding,
    buyoffRole: input.buyoffRole ?? null,
    priorBuyoffPersonIds: input.priorBuyoffPersonIds ?? [],
  };
  const result = await input.store.authorizeExecutionBoundary({
    ...mutationContext(input.personId, input.sessionId, input.idempotencyKey, request),
    projectId: SYNTHETIC_PROJECT_ID,
    personId: input.personId,
    purpose: input.purpose,
    operationKind: input.operation.operationKind,
    travelerRevisionOperationId: input.operation.id,
    ...operationBinding,
    ...(input.buyoffRole === undefined ? {} : { buyoffRole: input.buyoffRole }),
    ...(input.priorBuyoffPersonIds === undefined
      ? {}
      : { priorBuyoffPersonIds: input.priorBuyoffPersonIds }),
    asOf: MES2_FIXTURE_AS_OF,
    decisionId: input.decisionId,
  });
  return result.mode === 'MES2' ? result.decision.id : null;
}

/**
 * Replays the approved golden thread through atomic domain stores. Every public
 * fixture identity and every command idempotency key is stable across reruns.
 */
export async function seedUxT01aPumpCoverGoldenThread(
  input: UxT01aPumpCoverSeedInput,
): Promise<UxT01aPumpCoverSeedResult> {
  const orderedOperations = [...input.operations].sort(
    (left, right) => left.sequence - right.sequence,
  );
  const fixtureOperations = createPumpCoverOperationInstances().sort(
    (left, right) => left.sequence - right.sequence,
  );
  if (orderedOperations.length !== 5 || fixtureOperations.length !== 5) {
    throw new Error('UX-T01A seed requires the five-operation synthetic pump-cover traveler.');
  }

  const [existingNcr, existingArtifact] = await Promise.all([
    input.ncrStore.loadNcr(SYNTHETIC_ORGANIZATION_ID, UX_T01A_PUMP_COVER_IDS.ncr),
    input.mes5Store.loadArtifact(SYNTHETIC_ORGANIZATION_ID, UX_T01A_PUMP_COVER_IDS.asBuiltArtifact),
  ]);
  if (existingNcr || existingArtifact) {
    if (
      existingNcr?.state !== 'CLOSED' ||
      existingArtifact?.travelerInstanceId !== MES0_PUMP_COVER_IDS.travelerInstance ||
      existingArtifact.manifest.acceptance.accepted !== true
    ) {
      throw new Error('UX-T01A seed found a partial or inconsistent golden-thread fixture.');
    }
    return {
      ncrId: existingNcr.id,
      reworkOperationId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
      artifactId: existingArtifact.id,
    };
  }

  const commanded = createPumpCoverCommandedSetpoint();
  const measured = createPumpCoverOperatorActual();
  const controllerSnapshot = createSprayManagerShapedSnapshot();

  for (const [index, operation] of orderedOperations.entries()) {
    const fixture = requiredAt(fixtureOperations, index, 'operation resource snapshot');
    if (
      operation.sequence !== fixture.sequence ||
      operation.operationKind !== fixture.operationKind
    ) {
      throw new Error('UX-T01A seed traveler operations do not match the synthetic profile.');
    }
    if (fixture.equipment === null || fixture.fixture === null || fixture.metrology === null) {
      throw new Error('UX-T01A seed requires complete synthetic operation resource snapshots.');
    }
    const operationInstanceId = requiredAt(
      UX_T01A_ORIGINAL_OPERATION_INSTANCE_IDS,
      index,
      'operation instance id',
    );
    const startActor = operation.operationKind === 'INSPECTION' ? INSPECTOR : OPERATOR;
    const startSession =
      operation.operationKind === 'INSPECTION' ? INSPECTOR_SESSION : OPERATOR_SESSION;
    const startAuthorization =
      operation.operationKind === 'COLD_SPRAY'
        ? await authorizeBoundary({
            store: input.competencyStore,
            personId: startActor.personId,
            sessionId: startSession,
            purpose: 'EXECUTION_START',
            operation,
            operationInstanceId,
            decisionId: UX_T01A_PUMP_COVER_IDS.sprayStartAuthorization,
            idempotencyKey: 'ux-t01a-spray-start-authorization',
          })
        : operation.operationKind === 'INSPECTION'
          ? await authorizeBoundary({
              store: input.competencyStore,
              personId: startActor.personId,
              sessionId: startSession,
              purpose: 'EXECUTION_START',
              operation,
              operationInstanceId,
              decisionId: UX_T01A_PUMP_COVER_IDS.inspectionStartAuthorization,
              idempotencyKey: 'ux-t01a-inspection-start-authorization',
            })
          : null;
    const startRequest = {
      travelerRevisionId: input.travelerRevisionId,
      operationId: operation.id,
      operationInstanceId,
      sequence: operation.sequence,
    };
    assertPersisted(
      await input.executionStore.startOperation({
        ...mutationContext(
          startActor.personId,
          startSession,
          `ux-t01a-start-${operation.sequence}`,
          startRequest,
        ),
        projectId: SYNTHETIC_PROJECT_ID,
        travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
        definitionId: input.travelerDefinitionId,
        sequence: operation.sequence,
        operationInstanceId,
        competencyAuthorizationDecisionId: startAuthorization,
        startCheckId: requiredAt(
          UX_T01A_PUMP_COVER_IDS.operationStartChecks,
          index,
          'start-check id',
        ),
        firstTransitionId: requiredAt(
          UX_T01A_PUMP_COVER_IDS.operationReadyTransitions,
          index,
          'ready transition id',
        ),
        secondTransitionId: requiredAt(
          UX_T01A_PUMP_COVER_IDS.operationStartTransitions,
          index,
          'start transition id',
        ),
        expectedRevisionId: input.travelerRevisionId,
        terminalId: MES0_TERMINAL_ID,
        equipment: fixture.equipment,
        fixture: fixture.fixture,
        metrology: fixture.metrology,
        executionContract: resolveMes4aOperationContract({
          operationKind: operation.operationKind,
          ...(operation.executionContract === undefined
            ? {}
            : { executionContract: operation.executionContract }),
        }),
        processBaseline: operation.processBaseline,
        operation,
        visibility: MES0_SYNTHETIC_VISIBILITY,
      }),
      `operation ${operation.sequence}`,
    );

    if (operation.operationKind === 'COLD_SPRAY') {
      for (const value of [commanded, measured]) {
        const adapterBinding =
          value.captureSource === 'PROCESS_CONTROLLER'
            ? {
                externalRunId: controllerSnapshot.externalRunId,
                externalSessionId: controllerSnapshot.externalSessionId,
                adapterContractVersion: MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
                sourceSnapshotDigestSha256: hashCanonicalJson(controllerSnapshot),
              }
            : {
                externalRunId: null,
                externalSessionId: null,
                adapterContractVersion: null,
                sourceSnapshotDigestSha256: null,
              };
        assertPersisted(
          await input.executionStore.captureActual({
            ...mutationContext(
              OPERATOR.personId,
              OPERATOR_SESSION,
              `ux-t01a-actual-${value.id}`,
              value,
            ),
            projectId: SYNTHETIC_PROJECT_ID,
            operationInstanceId,
            valueId: value.id,
            value,
            ...adapterBinding,
            samplingBasis: 'deterministic synthetic pump-cover fixture',
            supersedesId: null,
            correctionRationale: null,
            effectiveTime: null,
            visibility: MES0_SYNTHETIC_VISIBILITY,
          }),
          `${value.valueRole.toLowerCase()} process value`,
        );
      }

      const buyoffDigest = hashCanonicalJson({
        operationInstanceId,
        commanded: commanded.id,
        measured: measured.id,
      });
      const operatorBuyoffAuthorization = await authorizeBoundary({
        store: input.competencyStore,
        personId: OPERATOR.personId,
        sessionId: OPERATOR_SESSION,
        purpose: 'BUYOFF',
        operation,
        operationInstanceId,
        decisionId: UX_T01A_PUMP_COVER_IDS.sprayOperatorBuyoffAuthorization,
        buyoffRole: 'OPERATOR',
        priorBuyoffPersonIds: [],
        idempotencyKey: 'ux-t01a-spray-operator-buyoff-authorization',
      });
      assertPersisted(
        await input.executionStore.recordBuyoff({
          ...mutationContext(OPERATOR.personId, OPERATOR_SESSION, 'ux-t01a-spray-operator-buyoff', {
            operationInstanceId,
            role: 'OPERATOR',
            buyoffDigest,
          }),
          projectId: SYNTHETIC_PROJECT_ID,
          operationInstanceId,
          competencyAuthorizationDecisionId: operatorBuyoffAuthorization,
          buyoffId: MES0_PUMP_COVER_IDS.operatorBuyoff,
          approvalEventId: MES0_PUMP_COVER_IDS.operatorApproval,
          role: 'OPERATOR',
          terminalId: MES0_TERMINAL_ID,
          contentDigestSha256: buyoffDigest,
          visibility: MES0_SYNTHETIC_VISIBILITY,
        }),
        'source operator buyoff',
      );
      const inspectorBuyoffAuthorization = await authorizeBoundary({
        store: input.competencyStore,
        personId: INSPECTOR.personId,
        sessionId: INSPECTOR_SESSION,
        purpose: 'BUYOFF',
        operation,
        operationInstanceId,
        decisionId: UX_T01A_PUMP_COVER_IDS.sprayInspectorBuyoffAuthorization,
        buyoffRole: 'INSPECTOR',
        priorBuyoffPersonIds: [OPERATOR.personId],
        idempotencyKey: 'ux-t01a-spray-inspector-buyoff-authorization',
      });
      assertPersisted(
        await input.executionStore.recordBuyoff({
          ...mutationContext(
            INSPECTOR.personId,
            INSPECTOR_SESSION,
            'ux-t01a-spray-inspector-buyoff',
            { operationInstanceId, role: 'INSPECTOR', buyoffDigest },
          ),
          projectId: SYNTHETIC_PROJECT_ID,
          operationInstanceId,
          competencyAuthorizationDecisionId: inspectorBuyoffAuthorization,
          buyoffId: MES0_PUMP_COVER_IDS.inspectorBuyoff,
          approvalEventId: MES0_PUMP_COVER_IDS.inspectorApproval,
          role: 'INSPECTOR',
          terminalId: MES0_TERMINAL_ID,
          contentDigestSha256: buyoffDigest,
          visibility: MES0_SYNTHETIC_VISIBILITY,
        }),
        'source inspector buyoff',
      );
    }

    const completeRequest = { operationInstanceId, toState: 'COMPLETE' };
    assertPersisted(
      await input.executionStore.transitionOperation({
        ...mutationContext(
          startActor.personId,
          startSession,
          `ux-t01a-complete-${operation.sequence}`,
          completeRequest,
        ),
        projectId: SYNTHETIC_PROJECT_ID,
        operationInstanceId,
        transitionId: requiredAt(
          UX_T01A_PUMP_COVER_IDS.operationCompleteTransitions,
          index,
          'complete transition id',
        ),
        expectedFromState: 'IN_PROGRESS',
        toState: 'COMPLETE',
        terminalId: MES0_TERMINAL_ID,
        skipRationale: null,
        skipAuthorityPersonId: null,
        baselineImpactRef: null,
        supersedesId: null,
        visibility: MES0_SYNTHETIC_VISIBILITY,
      }),
      `operation ${operation.sequence} completion`,
    );
  }

  const raiseRequest = Mes4bRaiseRequestSchema.parse({
    sourceOperationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
    triggerKind: 'OUT_OF_WINDOW',
    exceptionCode: 'SYNTHETIC_OUT_OF_WINDOW_PRESSURE',
    sourceActualIds: [measured.id],
    boardClass: 'INTERNAL',
    rationale: 'Synthetic pump-cover pressure observation requires governed rework inspection.',
    observationTime: OBSERVED_AT,
  });
  let ncr = assertPersisted(
    await input.ncrStore.raise({
      ...mutationContext(INSPECTOR.personId, INSPECTOR_SESSION, 'ux-t01a-ncr-raise', raiseRequest),
      ncrId: UX_T01A_PUMP_COVER_IDS.ncr,
      displayId: UX_T01A_PUMP_COVER_FIXTURE.ncrDisplayId,
      request: raiseRequest,
    }),
    'pump-cover NCR',
  );

  const scopeRequest = Mes4bScopeRequestSchema.parse({
    genealogyRevision: ncr.genealogyRevision,
    decision: 'CONFIRM',
    acceptedItems: [
      {
        identityId: MES0_PUMP_COVER_IDS.unit,
        identityDisplayId: MES0_DISPLAY.unit,
        unitRevision: null,
        source: 'HUMAN_CONFIRMED',
      },
    ],
    rationale: 'The synthetic pump-cover unit is the confirmed affected scope.',
    observationTime: OBSERVED_AT,
  });
  ncr = assertPersisted(
    await input.ncrStore.recordScope({
      ...mutationContext(INSPECTOR.personId, INSPECTOR_SESSION, 'ux-t01a-ncr-scope', scopeRequest),
      ncrId: ncr.id,
      request: scopeRequest,
    }),
    'NCR affected scope',
  );

  for (const kind of ['RECORD_HOLD', 'PHYSICAL_QUARANTINE'] as const) {
    const request = Mes4bContainmentRequestSchema.parse({
      kind,
      action: 'PLACE',
      location: 'SYNTHETIC-HN-CELL-HOLD',
      rationale: 'Synthetic containment for the UX-T01A read-only walkthrough.',
      observedAt: OBSERVED_AT,
    });
    ncr = assertPersisted(
      await input.ncrStore.recordContainment({
        ...mutationContext(
          INSPECTOR.personId,
          INSPECTOR_SESSION,
          `ux-t01a-ncr-${kind.toLowerCase()}-place`,
          request,
        ),
        ncrId: ncr.id,
        request,
      }),
      `${kind.toLowerCase()} containment`,
    );
  }
  if (ncr.state !== 'CONTAINED') {
    throw new Error('UX-T01A seed containment did not fail closed in CONTAINED state.');
  }

  ncr = assertPersisted(
    await input.ncrStore.transition({
      ...mutationContext(INSPECTOR.personId, INSPECTOR_SESSION, 'ux-t01a-ncr-investigating', {
        ncrId: ncr.id,
        from: 'CONTAINED',
        to: 'INVESTIGATING',
      }),
      ncrId: ncr.id,
      transitionId: UX_T01A_PUMP_COVER_IDS.ncrInvestigatingTransition,
      fromState: 'CONTAINED',
      toState: 'INVESTIGATING',
      authority: null,
      rationale: 'Synthetic independent investigation opened.',
    }),
    'NCR investigation transition',
  );

  const evidenceDigest = hashCanonicalJson({
    ncrId: ncr.id,
    disposition: 'REWORK',
    evidenceRecordId: input.evidenceRecordId,
  });
  const boardEvidence = {
    reference: UX_T01A_PUMP_COVER_FIXTURE.evidenceDataReference,
    digestSha256: evidenceDigest,
    observedAt: OBSERVED_AT,
  };
  const decisionRequest = Mes4bBoardProposalRequestSchema.parse({
    expectedVersion: ncr.version,
    boardType: ncr.boardType,
    disposition: 'REWORK',
    boardMembers: [
      { personId: INSPECTOR.personId, role: 'QUALITY_ENGINEER' },
      { personId: BOARD_TECHNICAL.personId, role: 'MANUFACTURING_ENGINEER' },
    ],
    quorum: 2,
    votingRule: 'UNANIMOUS',
    rationale: 'Repeat the cold-spray operation and independently re-buy off the result.',
    evidence: [boardEvidence],
  });
  ncr = assertPersisted(
    await input.ncrStore.recordDecision({
      ...mutationContext(
        INSPECTOR.personId,
        INSPECTOR_SESSION,
        'ux-t01a-ncr-proposal',
        decisionRequest,
      ),
      ncrId: ncr.id,
      decisionId: UX_T01A_PUMP_COVER_IDS.ncrDecision,
      request: decisionRequest,
    }),
    'NCR rework proposal',
  );
  const proposal = ncr.boardProposals.find(
    (candidate) => candidate.id === UX_T01A_PUMP_COVER_IDS.ncrDecision,
  );
  if (!proposal) throw new Error('The synthetic NCR proposal was not retained.');
  // Explicit fixture-only independent session commands. Browser actions never generate votes.
  for (const reviewer of [
    { personId: INSPECTOR.personId, sessionId: INSPECTOR_SESSION, label: 'quality' },
    {
      personId: BOARD_TECHNICAL.personId,
      sessionId: BOARD_TECHNICAL_SESSION,
      label: 'manufacturing',
    },
  ]) {
    const voteRequest = {
      contentDigestSha256: proposal.contentDigestSha256,
      vote: 'APPROVE' as const,
      rationale: `Synthetic ${reviewer.label} review for the read-only tour fixture.`,
      evidence: [boardEvidence],
    };
    ncr = assertPersisted(
      await input.ncrStore.recordVote({
        ...mutationContext(
          reviewer.personId,
          reviewer.sessionId,
          `ux-t01a-ncr-vote-${reviewer.label}`,
          voteRequest,
        ),
        ncrId: ncr.id,
        proposalId: proposal.id,
        request: voteRequest,
      }),
      'NCR independent fixture vote',
    );
  }

  const sourceOperation = requiredAt(
    fixtureOperations,
    orderedOperations.findIndex((operation) => operation.operationKind === 'COLD_SPRAY'),
    'cold-spray resource snapshot',
  );
  if (
    sourceOperation.equipment === null ||
    sourceOperation.fixture === null ||
    sourceOperation.metrology === null
  ) {
    throw new Error('UX-T01A seed requires the cold-spray resource snapshots.');
  }
  const dispositionRequest = Mes4bDispositionOperationRequestSchema.parse({
    operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    kind: 'REWORK',
    terminalId: MES0_TERMINAL_ID,
    expectedRevisionId: input.travelerRevisionId,
    equipment: sourceOperation.equipment,
    fixture: sourceOperation.fixture,
    metrology: sourceOperation.metrology,
  });
  const sprayOperation = orderedOperations.find(
    (operation) => operation.operationKind === 'COLD_SPRAY',
  );
  if (sprayOperation === undefined) {
    throw new Error('UX-T01A seed requires the cold-spray traveler operation.');
  }
  const reworkStartAuthorization = await authorizeBoundary({
    store: input.competencyStore,
    personId: OPERATOR.personId,
    sessionId: OPERATOR_SESSION,
    purpose: 'EXECUTION_START',
    operation: sprayOperation,
    operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    decisionId: UX_T01A_PUMP_COVER_IDS.ncrReworkStartAuthorization,
    idempotencyKey: 'ux-t01a-ncr-rework-start-authorization',
  });
  assertPersisted(
    await input.ncrStore.appendDispositionOperation({
      ...mutationContext(
        OPERATOR.personId,
        OPERATOR_SESSION,
        'ux-t01a-ncr-rework-operation',
        dispositionRequest,
      ),
      ncrId: ncr.id,
      linkId: UX_T01A_PUMP_COVER_IDS.ncrReworkLink,
      operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
      competencyAuthorizationDecisionId: reworkStartAuthorization,
      startCheckId: UX_T01A_PUMP_COVER_IDS.ncrReworkStartCheck,
      firstTransitionId: UX_T01A_PUMP_COVER_IDS.ncrReworkReadyTransition,
      secondTransitionId: UX_T01A_PUMP_COVER_IDS.ncrReworkStartTransition,
      request: dispositionRequest,
    }),
    'NCR rework operation',
  );

  const reworkActual = Mes0ProcessValueSchema.parse({
    ...measured,
    id: UX_T01A_PUMP_COVER_IDS.ncrReworkActual,
    operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    numericValue: '12.0',
    qualifier: 'SYNTHETIC_REWORK_VERIFICATION',
  });
  assertPersisted(
    await input.executionStore.captureActual({
      ...mutationContext(
        OPERATOR.personId,
        OPERATOR_SESSION,
        'ux-t01a-ncr-rework-actual',
        reworkActual,
      ),
      projectId: SYNTHETIC_PROJECT_ID,
      operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
      valueId: reworkActual.id,
      value: reworkActual,
      externalRunId: null,
      externalSessionId: null,
      adapterContractVersion: null,
      sourceSnapshotDigestSha256: null,
      samplingBasis: 'deterministic synthetic rework verification',
      supersedesId: null,
      correctionRationale: null,
      effectiveTime: null,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    }),
    'NCR rework actual',
  );
  const reworkDigest = hashCanonicalJson({
    ncrId: ncr.id,
    operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    actualId: reworkActual.id,
  });
  const reworkOperatorAuthorization = await authorizeBoundary({
    store: input.competencyStore,
    personId: OPERATOR.personId,
    sessionId: OPERATOR_SESSION,
    purpose: 'BUYOFF',
    operation: sprayOperation,
    operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    decisionId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperatorBuyoffAuthorization,
    buyoffRole: 'OPERATOR',
    priorBuyoffPersonIds: [],
    idempotencyKey: 'ux-t01a-ncr-rework-operator-buyoff-authorization',
  });
  const reworkInspectorAuthorization = await authorizeBoundary({
    store: input.competencyStore,
    personId: INSPECTOR.personId,
    sessionId: INSPECTOR_SESSION,
    purpose: 'BUYOFF',
    operation: sprayOperation,
    operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    decisionId: UX_T01A_PUMP_COVER_IDS.ncrReworkInspectorBuyoffAuthorization,
    buyoffRole: 'INSPECTOR',
    priorBuyoffPersonIds: [OPERATOR.personId],
    idempotencyKey: 'ux-t01a-ncr-rework-inspector-buyoff-authorization',
  });
  for (const buyoff of [
    {
      personId: OPERATOR.personId,
      sessionId: OPERATOR_SESSION,
      role: 'OPERATOR' as const,
      buyoffId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperatorBuyoff,
      approvalEventId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperatorApproval,
      authorizationId: reworkOperatorAuthorization,
    },
    {
      personId: INSPECTOR.personId,
      sessionId: INSPECTOR_SESSION,
      role: 'INSPECTOR' as const,
      buyoffId: UX_T01A_PUMP_COVER_IDS.ncrReworkInspectorBuyoff,
      approvalEventId: UX_T01A_PUMP_COVER_IDS.ncrReworkInspectorApproval,
      authorizationId: reworkInspectorAuthorization,
    },
  ]) {
    assertPersisted(
      await input.executionStore.recordBuyoff({
        ...mutationContext(
          buyoff.personId,
          buyoff.sessionId,
          `ux-t01a-ncr-rework-${buyoff.role.toLowerCase()}-buyoff`,
          { operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation, role: buyoff.role },
        ),
        projectId: SYNTHETIC_PROJECT_ID,
        operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
        competencyAuthorizationDecisionId: buyoff.authorizationId,
        buyoffId: buyoff.buyoffId,
        approvalEventId: buyoff.approvalEventId,
        role: buyoff.role,
        terminalId: MES0_TERMINAL_ID,
        contentDigestSha256: reworkDigest,
        visibility: MES0_SYNTHETIC_VISIBILITY,
      }),
      `NCR rework ${buyoff.role.toLowerCase()} buyoff`,
    );
  }
  assertPersisted(
    await input.executionStore.transitionOperation({
      ...mutationContext(OPERATOR.personId, OPERATOR_SESSION, 'ux-t01a-ncr-rework-complete', {
        operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
        toState: 'COMPLETE',
      }),
      projectId: SYNTHETIC_PROJECT_ID,
      operationInstanceId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
      transitionId: UX_T01A_PUMP_COVER_IDS.ncrReworkCompleteTransition,
      expectedFromState: 'IN_PROGRESS',
      toState: 'COMPLETE',
      terminalId: MES0_TERMINAL_ID,
      skipRationale: null,
      skipAuthorityPersonId: null,
      baselineImpactRef: 'MES4B_DISPOSITION',
      supersedesId: null,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    }),
    'NCR rework completion',
  );

  for (const kind of ['RECORD_HOLD', 'PHYSICAL_QUARANTINE'] as const) {
    const request = Mes4bContainmentRequestSchema.parse({
      kind,
      action: 'RELEASE',
      location: 'SYNTHETIC-HN-CELL-HOLD',
      rationale: 'Completed rework and independent re-buyoff release synthetic containment.',
      observedAt: OBSERVED_AT,
    });
    ncr = assertPersisted(
      await input.ncrStore.recordContainment({
        ...mutationContext(
          INSPECTOR.personId,
          INSPECTOR_SESSION,
          `ux-t01a-ncr-${kind.toLowerCase()}-release`,
          request,
        ),
        ncrId: ncr.id,
        request,
      }),
      `${kind.toLowerCase()} release`,
    );
  }

  ncr = assertPersisted(
    await input.ncrStore.transition({
      ...mutationContext(INSPECTOR.personId, INSPECTOR_SESSION, 'ux-t01a-ncr-verified', {
        ncrId: ncr.id,
        from: 'DISPOSITIONED',
        to: 'VERIFIED',
      }),
      ncrId: ncr.id,
      transitionId: UX_T01A_PUMP_COVER_IDS.ncrVerifiedTransition,
      fromState: 'DISPOSITIONED',
      toState: 'VERIFIED',
      authority: 'Synthetic quality verification',
      rationale: 'Rework actual and independent re-buyoffs satisfy the pinned operation contract.',
    }),
    'NCR verification transition',
  );

  const closureRequest = Mes4bClosureRequestSchema.parse({
    closingWorkItemId: null,
    waiver: {
      authority: 'Synthetic UX-T01A fixture authority',
      reason:
        'Synthetic-only closed demonstration; no real corrective-action authority is claimed.',
      evidence: [boardEvidence],
    },
    effectivenessEvidence: [],
  });
  ncr = assertPersisted(
    await input.ncrStore.close({
      ...mutationContext(
        INSPECTOR.personId,
        INSPECTOR_SESSION,
        'ux-t01a-ncr-close',
        closureRequest,
      ),
      ncrId: ncr.id,
      transitionId: UX_T01A_PUMP_COVER_IDS.ncrClosedTransition,
      effectivenessEventId: UX_T01A_PUMP_COVER_IDS.ncrEffectiveness,
      packageId: UX_T01A_PUMP_COVER_IDS.ncrPackage,
      request: closureRequest,
    }),
    'closed pump-cover NCR',
  );
  if (ncr.state !== 'CLOSED') throw new Error('UX-T01A seed NCR did not close.');

  const lotIdentityRequest = Mes5IdentityCreateRequestSchema.parse({
    identityKind: 'LOT_CONTROLLED',
    displayId: MES0_DISPLAY.powderLot,
    quantityUnit: 'g',
    issuedQuantity: 500,
    feedstockLotId: MES1_IDS.feedstockLotId,
    marking: MES0_SYNTHETIC_VISIBILITY.marking,
    markingKnown: true,
  });
  assertPersisted(
    await input.mes5Store.registerIdentity({
      ...mutationContext(
        OPERATOR.personId,
        OPERATOR_SESSION,
        'ux-t01a-genealogy-powder-lot',
        lotIdentityRequest,
      ),
      projectId: SYNTHETIC_PROJECT_ID,
      identityId: MES0_PUMP_COVER_IDS.powderLot,
      request: lotIdentityRequest,
    }),
    'MES5 powder-lot identity',
  );
  const unitIdentityRequest = Mes5IdentityCreateRequestSchema.parse({
    identityKind: 'SERIALIZED_UNIT',
    displayId: MES0_DISPLAY.unit,
    quantityUnit: 'EA',
    issuedQuantity: 1,
    serializedUnitIdentityId: MES0_PUMP_COVER_IDS.unit,
    travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
    marking: MES0_SYNTHETIC_VISIBILITY.marking,
    markingKnown: true,
  });
  assertPersisted(
    await input.mes5Store.registerIdentity({
      ...mutationContext(
        OPERATOR.personId,
        OPERATOR_SESSION,
        'ux-t01a-genealogy-unit',
        unitIdentityRequest,
      ),
      projectId: SYNTHETIC_PROJECT_ID,
      identityId: MES0_PUMP_COVER_IDS.unit,
      request: unitIdentityRequest,
    }),
    'MES5 pump-cover unit identity',
  );

  const genealogyRequest = Mes5GenealogyCommandSchema.parse({
    edgeType: 'CONSUME',
    ancestorIdentityId: MES0_PUMP_COVER_IDS.powderLot,
    descendantIdentityId: MES0_PUMP_COVER_IDS.unit,
    quantity: 120,
    quantityUnit: 'g',
    operationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
    evidenceRecordIds: [input.evidenceRecordId],
  });
  assertPersisted(
    await input.mes5Store.appendGenealogy({
      ...mutationContext(
        OPERATOR.personId,
        OPERATOR_SESSION,
        'ux-t01a-genealogy-consume',
        genealogyRequest,
      ),
      projectId: SYNTHETIC_PROJECT_ID,
      operationId: UX_T01A_PUMP_COVER_IDS.genealogyOperation,
      edgeId: UX_T01A_PUMP_COVER_IDS.genealogyEdge,
      request: genealogyRequest,
    }),
    'MES5 powder-to-unit genealogy edge',
  );

  const acceptanceRequest = Mes5AcceptanceRequestSchema.parse({
    cutoff: UX_T01A_PUMP_COVER_FIXTURE.cutoff,
  });
  const acceptance = assertPersisted(
    await input.mes5Store.evaluateAcceptance({
      ...mutationContext(
        INSPECTOR.personId,
        INSPECTOR_SESSION,
        'ux-t01a-acceptance',
        acceptanceRequest,
      ),
      travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
      request: acceptanceRequest,
      evaluationId: UX_T01A_PUMP_COVER_IDS.acceptanceEvaluation,
    }),
    'MES5 acceptance evaluation',
  );
  if (!acceptance.accepted) {
    throw new Error(
      `UX-T01A seed failed MES5 acceptance: ${acceptance.reasons
        .map((reason) => reason.code)
        .join(', ')}`,
    );
  }

  const asBuiltRequest = Mes5AsBuiltExportRequestSchema.parse({
    cutoff: UX_T01A_PUMP_COVER_FIXTURE.cutoff,
  });
  const artifact = assertPersisted(
    await input.mes5Store.issueAsBuilt({
      ...mutationContext(INSPECTOR.personId, INSPECTOR_SESSION, 'ux-t01a-as-built', asBuiltRequest),
      travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
      request: asBuiltRequest,
      artifactId: UX_T01A_PUMP_COVER_IDS.asBuiltArtifact,
    }),
    'MES5 as-built artifact',
  );

  return {
    ncrId: ncr.id,
    reworkOperationId: UX_T01A_PUMP_COVER_IDS.ncrReworkOperation,
    artifactId: artifact.id,
  };
}

export const UX_T01A_READ_ONLY_ADAPTER_VERSION = MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION;
