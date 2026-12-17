// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ORGANIZATION_ID } from './organization';
import { SYNTHETIC_PROJECT_ID } from './programs';
import {
  MES0_CONTRACT_VERSION,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  MES0_SYNTHETIC_VISIBILITY,
  type Mes0BuyoffRecord,
  type Mes0Event,
  type Mes0GenealogyEvent,
  type Mes0MaterialIdentity,
  type Mes0NcrRecord,
  type Mes0OperationInstance,
  type Mes0ProcessValue,
  type Mes0SessionBinding,
  type Mes0TravelerDefinition,
  type Mes0TravelerInstance,
  type Mes0WorkOrderObservation,
} from './mes0';
import type {
  FakeErpWorkOrderSnapshot,
  FakeProcessControllerSnapshot,
  ProcessControllerImportRequest,
  ErpWorkOrderObserveRequest,
} from './mes0-adapters';
import { hashCanonicalJson } from './process-assurance';
import {
  MES0_ALLOWLIST,
  MES0_COMMIT_TIME,
  MES0_DISPLAY,
  MES0_FLANGE_IDS,
  MES0_INSPECTOR_PERSON_ID,
  MES0_INSPECTOR_SESSION_ID,
  MES0_PUMP_COVER_IDS,
  MES0_OPERATOR_PERSON_ID,
  MES0_OPERATOR_SESSION_ID,
  MES0_SAMPLE_TIME,
  MES0_SKEWED_SAMPLE_TIME,
  MES0_TERMINAL_ID,
} from './mes0-synthetic-profile';

export {
  MES0_ALLOWLIST,
  MES0_COMMIT_TIME,
  MES0_DISPLAY,
  MES0_FLANGE_IDS,
  MES0_FOREIGN_ORGANIZATION_ID,
  MES0_FOREIGN_PROJECT_ID,
  MES0_INSPECTOR_PERSON_ID,
  MES0_INSPECTOR_SESSION_ID,
  MES0_PUMP_COVER_IDS,
  MES0_OPERATOR_PERSON_ID,
  MES0_OPERATOR_SESSION_ID,
  MES0_SAMPLE_TIME,
  MES0_SKEWED_SAMPLE_TIME,
  MES0_TERMINAL_ID,
} from './mes0-synthetic-profile';

const commitTime = {
  value: MES0_COMMIT_TIME,
  source: 'FORGEOPS_COMMIT' as const,
  role: 'COMMIT' as const,
};

const sampleTime = {
  value: MES0_SAMPLE_TIME,
  source: 'CONTROLLER_LOCAL' as const,
  role: 'OBSERVATION' as const,
};

const operatorSampleTime = {
  value: MES0_SAMPLE_TIME,
  source: 'OPERATOR_ENTERED' as const,
  role: 'OBSERVATION' as const,
};

export function mes0OperatorSession(): Mes0SessionBinding {
  return {
    terminalId: MES0_TERMINAL_ID,
    sessionId: MES0_OPERATOR_SESSION_ID,
    personId: MES0_OPERATOR_PERSON_ID,
    captureMode: 'ONLINE',
    overrideKind: 'NONE',
  };
}

export function mes0InspectorSession(): Mes0SessionBinding {
  return {
    terminalId: MES0_TERMINAL_ID,
    sessionId: MES0_INSPECTOR_SESSION_ID,
    personId: MES0_INSPECTOR_PERSON_ID,
    captureMode: 'ONLINE',
    overrideKind: 'NONE',
  };
}

const cs3Baseline = {
  mode: 'CS3_COMPOSITION' as const,
  processEnvelopeId: MES0_PUMP_COVER_IDS.cs3Envelope,
  processConfigurationId: MES0_PUMP_COVER_IDS.cs3Configuration,
  runRecordId: MES0_PUMP_COVER_IDS.cs3Run,
  rewriteCs3: false as const,
};

export function createPumpCoverUnitIdentity(): Mes0MaterialIdentity {
  return {
    kind: 'MES0_MATERIAL_IDENTITY',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_PUMP_COVER_IDS.unit,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.unit,
    identityKind: 'SERIALIZED_UNIT',
    issuedQuantity: 1,
    remainingQuantity: 1,
    quantityUnit: 'EA',
    supplierAllowlistId: MES0_DISPLAY.supplier,
    feedstockPassportId: null,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createPumpCoverPowderLotIdentity(): Mes0MaterialIdentity {
  return {
    kind: 'MES0_MATERIAL_IDENTITY',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_PUMP_COVER_IDS.powderLot,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.powderLot,
    identityKind: 'LOT_CONTROLLED',
    issuedQuantity: 500,
    remainingQuantity: 500,
    quantityUnit: 'g',
    supplierAllowlistId: MES0_DISPLAY.supplier,
    feedstockPassportId: null,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createPumpCoverTravelerDefinition(): Mes0TravelerDefinition {
  return {
    kind: 'MES0_TRAVELER_DEFINITION',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_PUMP_COVER_IDS.travelerDefinition,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.travelerDefinition,
    revision: 1,
    state: 'RELEASED',
    cardinality: 'SERIALIZED_UNIT',
    processFamily: 'synthetic industrial pump-cover',
    pinnedInstructionRevisionId: MES0_PUMP_COVER_IDS.instructionRevision,
    operations: [
      {
        kind: 'MES0_OPERATION_DEFINITION',
        id: MES0_PUMP_COVER_IDS.kittingOpDef,
        sequence: 1,
        operationKind: 'KITTING',
        displayId: 'OP-SYN-HN-001',
        instructionRevisionId: MES0_PUMP_COVER_IDS.instructionRevision,
        mandatory: true,
        requiredBuyoffRoles: [],
        requiredActualNames: [],
        disagreementTolerance: { amount: 0.5, unit: 'kPa' },
        processBaseline: null,
        predecessorSequences: [],
      },
      {
        kind: 'MES0_OPERATION_DEFINITION',
        id: MES0_PUMP_COVER_IDS.workholdingOpDef,
        sequence: 2,
        operationKind: 'WORKHOLDING',
        displayId: 'OP-SYN-HN-002',
        instructionRevisionId: MES0_PUMP_COVER_IDS.instructionRevision,
        mandatory: true,
        requiredBuyoffRoles: [],
        requiredActualNames: [],
        disagreementTolerance: { amount: 0.5, unit: 'kPa' },
        processBaseline: null,
        predecessorSequences: [1],
      },
      {
        kind: 'MES0_OPERATION_DEFINITION',
        id: MES0_PUMP_COVER_IDS.sprayOpDef,
        sequence: 3,
        operationKind: 'COLD_SPRAY',
        displayId: 'OP-SYN-HN-003',
        instructionRevisionId: MES0_PUMP_COVER_IDS.instructionRevision,
        mandatory: true,
        requiredBuyoffRoles: ['OPERATOR', 'INSPECTOR'],
        requiredActualNames: ['synthetic_process_pressure'],
        disagreementTolerance: { amount: 0.5, unit: 'kPa' },
        processBaseline: cs3Baseline,
        predecessorSequences: [2],
      },
      {
        kind: 'MES0_OPERATION_DEFINITION',
        id: MES0_PUMP_COVER_IDS.metrologyOpDef,
        sequence: 4,
        operationKind: 'METROLOGY',
        displayId: 'OP-SYN-HN-004',
        instructionRevisionId: MES0_PUMP_COVER_IDS.instructionRevision,
        mandatory: true,
        requiredBuyoffRoles: [],
        requiredActualNames: [],
        disagreementTolerance: { amount: 0.5, unit: 'kPa' },
        processBaseline: null,
        predecessorSequences: [3],
      },
      {
        kind: 'MES0_OPERATION_DEFINITION',
        id: MES0_PUMP_COVER_IDS.inspectionOpDef,
        sequence: 5,
        operationKind: 'INSPECTION',
        displayId: 'OP-SYN-HN-005',
        instructionRevisionId: MES0_PUMP_COVER_IDS.instructionRevision,
        mandatory: true,
        requiredBuyoffRoles: [],
        requiredActualNames: [],
        disagreementTolerance: { amount: 0.5, unit: 'kPa' },
        processBaseline: null,
        predecessorSequences: [4],
      },
    ],
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createPumpCoverTravelerInstance(): Mes0TravelerInstance {
  return {
    kind: 'MES0_TRAVELER_INSTANCE',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_PUMP_COVER_IDS.travelerInstance,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.travelerInstance,
    definitionId: MES0_PUMP_COVER_IDS.travelerDefinition,
    definitionRevision: 1,
    cardinality: 'SERIALIZED_UNIT',
    boundIdentityId: MES0_PUMP_COVER_IDS.unit,
    workOrderObservationId: MES0_PUMP_COVER_IDS.workOrderObservation,
    state: 'OPEN',
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createPumpCoverWorkOrderObservation(): Mes0WorkOrderObservation {
  const snapshot = {
    externalWorkOrderId: MES0_DISPLAY.workOrder,
    observedRevision: '1',
    observedStatus: 'RELEASED',
  };
  return {
    kind: 'MES0_WORK_ORDER_OBSERVATION',
    contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
    adapterKind: 'ERP_WORK_ORDER',
    sourceShape: 'EPICOR_SHAPED',
    mode: 'READ_ONLY',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    externalWorkOrderId: MES0_DISPLAY.workOrder,
    observedRevision: '1',
    observedStatus: 'RELEASED',
    observationTime: {
      value: MES0_SAMPLE_TIME,
      source: 'ERP_SOURCE',
      role: 'OBSERVATION',
    },
    synchronizationStatus: 'CURRENT',
    snapshotDigestSha256: hashCanonicalJson(snapshot),
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

function operationInstance(
  id: string,
  definitionId: string,
  sequence: number,
  displayId:
    'OP-SYN-HN-001' | 'OP-SYN-HN-002' | 'OP-SYN-HN-003' | 'OP-SYN-HN-004' | 'OP-SYN-HN-005',
  operationKind: Mes0OperationInstance['operationKind'],
  processBaseline: Mes0OperationInstance['processBaseline'],
): Mes0OperationInstance {
  return {
    kind: 'MES0_OPERATION_INSTANCE',
    contractVersion: MES0_CONTRACT_VERSION,
    id,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId,
    travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
    definitionId,
    sequence,
    operationKind,
    state: 'PLANNED',
    executionCycle: 1,
    reworkOfOperationInstanceId: null,
    repairOfOperationInstanceId: null,
    ncrId: null,
    equipment: {
      kind: 'MES0_EQUIPMENT_SNAPSHOT',
      equipmentId: MES0_DISPLAY.equipment,
      configurationRevision: 'SYN-1',
      allowlisted: true,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    },
    fixture: {
      kind: 'MES0_FIXTURE_SNAPSHOT',
      fixtureId: MES0_DISPLAY.fixture,
      revision: 'SYN-1',
      allowlisted: true,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    },
    metrology: {
      kind: 'MES0_METROLOGY_SNAPSHOT',
      instrumentId: MES0_DISPLAY.instrument,
      method: 'SYNTHETIC_FIXTURE_METHOD',
      validity: 'VALID',
      allowlisted: true,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    },
    processBaseline,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createPumpCoverOperationInstances(): Mes0OperationInstance[] {
  return [
    operationInstance(
      MES0_PUMP_COVER_IDS.kittingOp,
      MES0_PUMP_COVER_IDS.kittingOpDef,
      1,
      'OP-SYN-HN-001',
      'KITTING',
      null,
    ),
    operationInstance(
      MES0_PUMP_COVER_IDS.workholdingOp,
      MES0_PUMP_COVER_IDS.workholdingOpDef,
      2,
      'OP-SYN-HN-002',
      'WORKHOLDING',
      null,
    ),
    operationInstance(
      MES0_PUMP_COVER_IDS.sprayOp,
      MES0_PUMP_COVER_IDS.sprayOpDef,
      3,
      'OP-SYN-HN-003',
      'COLD_SPRAY',
      cs3Baseline,
    ),
    operationInstance(
      MES0_PUMP_COVER_IDS.metrologyOp,
      MES0_PUMP_COVER_IDS.metrologyOpDef,
      4,
      'OP-SYN-HN-004',
      'METROLOGY',
      null,
    ),
    operationInstance(
      MES0_PUMP_COVER_IDS.inspectionOp,
      MES0_PUMP_COVER_IDS.inspectionOpDef,
      5,
      'OP-SYN-HN-005',
      'INSPECTION',
      null,
    ),
  ];
}

function processValue(input: {
  id: string;
  valueRole: Mes0ProcessValue['valueRole'];
  captureSource: Mes0ProcessValue['captureSource'];
  numericValue: string;
  sample: Mes0ProcessValue['sampleTime'];
}): Mes0ProcessValue {
  return {
    id: input.id,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    operationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
    name: 'synthetic_process_pressure',
    numericValue: input.numericValue,
    unit: 'kPa',
    qualifier: 'SYNTHETIC_CELL_GAS',
    valueRole: input.valueRole,
    captureSource: input.captureSource,
    instrumentId: MES0_DISPLAY.instrument,
    method: 'SYNTHETIC_FIXTURE_METHOD',
    sampleTime: input.sample,
    commitTime,
    captureStatus: 'COMPLETE',
    inferred: false,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createPumpCoverCommandedSetpoint(): Mes0ProcessValue {
  return processValue({
    id: MES0_PUMP_COVER_IDS.commandedPressure,
    valueRole: 'COMMANDED_SETPOINT',
    captureSource: 'PROCESS_CONTROLLER',
    numericValue: '12.0',
    sample: sampleTime,
  });
}

export function createPumpCoverOperatorActual(): Mes0ProcessValue {
  return processValue({
    id: MES0_PUMP_COVER_IDS.measuredPressureOperator,
    valueRole: 'MEASURED_ACTUAL',
    captureSource: 'OPERATOR_ENTERED',
    numericValue: '12.1',
    sample: operatorSampleTime,
  });
}

export function createPumpCoverControllerActual(): Mes0ProcessValue {
  return processValue({
    id: MES0_PUMP_COVER_IDS.measuredPressureController,
    valueRole: 'MEASURED_ACTUAL',
    captureSource: 'PROCESS_CONTROLLER',
    numericValue: '12.2',
    sample: sampleTime,
  });
}

export function createDisagreeingControllerActual(): Mes0ProcessValue {
  return processValue({
    id: MES0_PUMP_COVER_IDS.measuredPressureController,
    valueRole: 'MEASURED_ACTUAL',
    captureSource: 'PROCESS_CONTROLLER',
    numericValue: '18.0',
    sample: sampleTime,
  });
}

export function createSkewedControllerActual(): Mes0ProcessValue {
  return processValue({
    id: MES0_PUMP_COVER_IDS.measuredPressureController,
    valueRole: 'MEASURED_ACTUAL',
    captureSource: 'PROCESS_CONTROLLER',
    numericValue: '12.2',
    sample: {
      value: MES0_SKEWED_SAMPLE_TIME,
      source: 'CONTROLLER_LOCAL',
      role: 'OBSERVATION',
    },
  });
}

export function createPowderConsumeEvent(): Mes0GenealogyEvent {
  return {
    kind: 'MES0_GENEALOGY_EVENT',
    id: MES0_PUMP_COVER_IDS.consumeEvent,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    edgeType: 'CONSUME',
    ancestorIdentityId: MES0_PUMP_COVER_IDS.powderLot,
    descendantIdentityId: MES0_PUMP_COVER_IDS.unit,
    operationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
    quantity: 120,
    quantityUnit: 'g',
    erpInventoryDecrement: false,
    session: mes0OperatorSession(),
    commitTime,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createPumpCoverBuyoffs(): {
  operator: Mes0BuyoffRecord;
  inspector: Mes0BuyoffRecord;
} {
  const contentDigest = hashCanonicalJson({
    traveler: MES0_PUMP_COVER_IDS.travelerInstance,
    spray: MES0_PUMP_COVER_IDS.sprayOp,
  });
  return {
    operator: {
      kind: 'MES0_BUYOFF',
      id: MES0_PUMP_COVER_IDS.operatorBuyoff,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      operationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
      competencyAuthorizationDecisionId: null,
      role: 'OPERATOR',
      approvalEventId: MES0_PUMP_COVER_IDS.operatorApproval,
      actorPersonId: MES0_OPERATOR_PERSON_ID,
      actorSessionId: MES0_OPERATOR_SESSION_ID,
      session: mes0OperatorSession(),
      contentDigestSha256: contentDigest,
      commitTime,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    },
    inspector: {
      kind: 'MES0_BUYOFF',
      id: MES0_PUMP_COVER_IDS.inspectorBuyoff,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      operationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
      competencyAuthorizationDecisionId: null,
      role: 'INSPECTOR',
      approvalEventId: MES0_PUMP_COVER_IDS.inspectorApproval,
      actorPersonId: MES0_INSPECTOR_PERSON_ID,
      actorSessionId: MES0_INSPECTOR_SESSION_ID,
      session: mes0InspectorSession(),
      contentDigestSha256: contentDigest,
      commitTime,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    },
  };
}

export function createPumpCoverApprovalEvents() {
  return {
    operator: {
      id: MES0_PUMP_COVER_IDS.operatorApproval,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      actorPersonId: MES0_OPERATOR_PERSON_ID,
      actorSessionId: MES0_OPERATOR_SESSION_ID,
      seat: 'PROCESS' as const,
      roleContext: 'OPERATOR',
      authenticationContext: { terminalId: MES0_TERMINAL_ID },
      targetType: 'MES0_OPERATION_INSTANCE',
      targetId: MES0_PUMP_COVER_IDS.sprayOp,
      targetRevision: 1,
      decision: 'APPROVE' as const,
      createdAt: MES0_COMMIT_TIME,
    },
    inspector: {
      id: MES0_PUMP_COVER_IDS.inspectorApproval,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      actorPersonId: MES0_INSPECTOR_PERSON_ID,
      actorSessionId: MES0_INSPECTOR_SESSION_ID,
      seat: 'QUALITY' as const,
      roleContext: 'INSPECTOR',
      authenticationContext: { terminalId: MES0_TERMINAL_ID },
      targetType: 'MES0_OPERATION_INSTANCE',
      targetId: MES0_PUMP_COVER_IDS.sprayOp,
      targetRevision: 1,
      decision: 'APPROVE' as const,
      createdAt: MES0_COMMIT_TIME,
    },
  };
}

export function createSprayManagerShapedSnapshot(): FakeProcessControllerSnapshot {
  return {
    externalRunId: MES0_DISPLAY.run,
    externalSessionId: MES0_DISPLAY.session,
    equipmentId: MES0_DISPLAY.equipment,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
    operationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
    processBaselineRef: cs3Baseline,
    sourceClock: 'CONTROLLER_LOCAL',
    sampleTime: MES0_SAMPLE_TIME,
    commandedSetpoints: [
      {
        name: 'synthetic_process_pressure',
        numericValue: '12.0',
        unit: 'kPa',
        qualifier: 'SYNTHETIC_CELL_GAS',
        instrumentId: MES0_DISPLAY.instrument,
      },
    ],
    measuredActuals: [
      {
        name: 'synthetic_process_pressure',
        numericValue: '12.2',
        unit: 'kPa',
        qualifier: 'SYNTHETIC_CELL_GAS',
        instrumentId: MES0_DISPLAY.instrument,
      },
    ],
    sourceSnapshot: {
      runId: MES0_DISPLAY.run,
      sessionId: MES0_DISPLAY.session,
      cellId: MES0_DISPLAY.equipment,
    },
  };
}

export function createEpicorShapedWorkOrderSnapshot(): FakeErpWorkOrderSnapshot {
  return {
    externalWorkOrderId: MES0_DISPLAY.workOrder,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    observedRevision: '1',
    observedStatus: 'RELEASED',
    partDisplayId: MES0_DISPLAY.unit,
    quantity: 1,
    quantityUnit: 'EA',
    sourceClock: 'ERP_SOURCE',
    sampleTime: MES0_SAMPLE_TIME,
  };
}

export function createProcessControllerImportRequest(): ProcessControllerImportRequest {
  return {
    contractVersion: MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
    adapterKind: 'PROCESS_CONTROLLER',
    sourceShape: 'SPRAYMANAGER_SHAPED',
    mode: 'READ_ONLY',
    correlationId: MES0_PUMP_COVER_IDS.correlation,
    idempotencyKey: 'idem-syn-hn-run-0001',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    travelerInstanceId: MES0_PUMP_COVER_IDS.travelerInstance,
    operationInstanceId: MES0_PUMP_COVER_IDS.sprayOp,
    sessionPersonId: MES0_OPERATOR_PERSON_ID,
    sessionId: MES0_OPERATOR_SESSION_ID,
    forgeopsCommitTime: MES0_COMMIT_TIME,
    expectedExternalRunId: MES0_DISPLAY.run,
    expectedExternalSessionId: MES0_DISPLAY.session,
    expectedEquipmentId: MES0_DISPLAY.equipment,
    expectedProcessBaselineRef: cs3Baseline,
  };
}

export function createErpWorkOrderObserveRequest(): ErpWorkOrderObserveRequest {
  return {
    contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
    adapterKind: 'ERP_WORK_ORDER',
    sourceShape: 'EPICOR_SHAPED',
    mode: 'READ_ONLY',
    correlationId: MES0_PUMP_COVER_IDS.erpCorrelation,
    idempotencyKey: 'idem-syn-hn-wo-0001',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
    forgeopsCommitTime: MES0_COMMIT_TIME,
  };
}

function plannedToReady(operationId: string, transitionId: string): Mes0Event {
  return {
    kind: 'TRANSITION_OPERATION',
    mandatory: true,
    transition: {
      kind: 'MES0_OPERATION_TRANSITION',
      id: transitionId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      operationInstanceId: operationId,
      fromState: 'PLANNED',
      toState: 'READY',
      contractVersion: 'mes0-op-v1',
      session: mes0OperatorSession(),
      skipRationale: null,
      skipAuthorityPersonId: null,
      baselineImpactRef: null,
      commitTime,
      supersedesId: null,
    },
  };
}

function readyToInProgress(operationId: string, transitionId: string): Mes0Event {
  return {
    kind: 'TRANSITION_OPERATION',
    mandatory: true,
    transition: {
      kind: 'MES0_OPERATION_TRANSITION',
      id: transitionId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      operationInstanceId: operationId,
      fromState: 'READY',
      toState: 'IN_PROGRESS',
      contractVersion: 'mes0-op-v1',
      session: mes0OperatorSession(),
      skipRationale: null,
      skipAuthorityPersonId: null,
      baselineImpactRef: null,
      commitTime,
      supersedesId: null,
    },
  };
}

function inProgressToComplete(operationId: string, transitionId: string): Mes0Event {
  return {
    kind: 'TRANSITION_OPERATION',
    mandatory: true,
    transition: {
      kind: 'MES0_OPERATION_TRANSITION',
      id: transitionId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      operationInstanceId: operationId,
      fromState: 'IN_PROGRESS',
      toState: 'COMPLETE',
      contractVersion: 'mes0-op-v1',
      session: mes0OperatorSession(),
      skipRationale: null,
      skipAuthorityPersonId: null,
      baselineImpactRef: null,
      commitTime,
      supersedesId: null,
    },
  };
}

function transitionId(sequence: number, step: number): string {
  return `0190f0e5-0000-7000-a000-00000003${String(sequence).padStart(2, '0')}${String(step).padStart(2, '0')}`;
}

function executeOperation(operationId: string, sequence: number): Mes0Event[] {
  return [
    plannedToReady(operationId, transitionId(sequence, 1)),
    readyToInProgress(operationId, transitionId(sequence, 2)),
    inProgressToComplete(operationId, transitionId(sequence, 3)),
  ];
}

export function buildPumpCoverHappyPathEvents(): Mes0Event[] {
  const buyoffs = createPumpCoverBuyoffs();
  const approvals = createPumpCoverApprovalEvents();
  const operations = createPumpCoverOperationInstances();
  return [
    { kind: 'SEED_IDENTITY', identity: createPumpCoverUnitIdentity() },
    { kind: 'SEED_IDENTITY', identity: createPumpCoverPowderLotIdentity() },
    { kind: 'SEED_TRAVELER_DEFINITION', definition: createPumpCoverTravelerDefinition() },
    {
      kind: 'OPEN_TRAVELER_INSTANCE',
      instance: createPumpCoverTravelerInstance(),
      identityId: MES0_PUMP_COVER_IDS.unit,
    },
    ...operations.map(
      (instance) => ({ kind: 'SEED_OPERATION_INSTANCE', instance }) satisfies Mes0Event,
    ),
    ...executeOperation(MES0_PUMP_COVER_IDS.kittingOp, 1),
    ...executeOperation(MES0_PUMP_COVER_IDS.workholdingOp, 2),
    plannedToReady(MES0_PUMP_COVER_IDS.sprayOp, '0190f0e5-0000-7000-a000-000000000231'),
    readyToInProgress(MES0_PUMP_COVER_IDS.sprayOp, '0190f0e5-0000-7000-a000-000000000232'),
    { kind: 'CAPTURE_ACTUAL', actual: createPumpCoverCommandedSetpoint() },
    { kind: 'CAPTURE_ACTUAL', actual: createPumpCoverOperatorActual() },
    { kind: 'CAPTURE_ACTUAL', actual: createPumpCoverControllerActual() },
    { kind: 'RECORD_GENEALOGY', event: createPowderConsumeEvent() },
    { kind: 'RECORD_BUYOFF', buyoff: buyoffs.operator, approval: approvals.operator },
    { kind: 'RECORD_BUYOFF', buyoff: buyoffs.inspector, approval: approvals.inspector },
    inProgressToComplete(MES0_PUMP_COVER_IDS.sprayOp, '0190f0e5-0000-7000-a000-000000000233'),
    ...executeOperation(MES0_PUMP_COVER_IDS.metrologyOp, 4),
    ...executeOperation(MES0_PUMP_COVER_IDS.inspectionOp, 5),
  ];
}

export function createFlangeUnitIdentity(): Mes0MaterialIdentity {
  return {
    kind: 'MES0_MATERIAL_IDENTITY',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_FLANGE_IDS.unit,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.flangeUnit,
    identityKind: 'SERIALIZED_UNIT',
    issuedQuantity: 1,
    remainingQuantity: 1,
    quantityUnit: 'EA',
    supplierAllowlistId: MES0_DISPLAY.supplier,
    feedstockPassportId: null,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createFlangeTravelerDefinition(): Mes0TravelerDefinition {
  return {
    kind: 'MES0_TRAVELER_DEFINITION',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_FLANGE_IDS.travelerDefinition,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.flangeTraveler,
    revision: 1,
    state: 'RELEASED',
    cardinality: 'SERIALIZED_UNIT',
    processFamily: 'synthetic 304SS flange repair',
    pinnedInstructionRevisionId: MES0_FLANGE_IDS.instructionRevision,
    operations: [
      {
        kind: 'MES0_OPERATION_DEFINITION',
        id: MES0_FLANGE_IDS.machiningOpDef,
        sequence: 1,
        operationKind: 'MACHINING',
        displayId: MES0_DISPLAY.flangeOp,
        instructionRevisionId: MES0_FLANGE_IDS.instructionRevision,
        mandatory: true,
        requiredBuyoffRoles: ['OPERATOR', 'INSPECTOR'],
        requiredActualNames: ['synthetic_bore_diameter'],
        disagreementTolerance: { amount: 0.05, unit: 'mm' },
        processBaseline: {
          mode: 'MES_NATIVE',
          mesEnvelopeId: MES0_FLANGE_IDS.nativeEnvelope,
        },
        predecessorSequences: [],
      },
    ],
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createFlangeOperationInstance(): Mes0OperationInstance {
  return {
    kind: 'MES0_OPERATION_INSTANCE',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_FLANGE_IDS.machiningOp,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.flangeOp,
    travelerInstanceId: MES0_FLANGE_IDS.travelerInstance,
    definitionId: MES0_FLANGE_IDS.machiningOpDef,
    sequence: 1,
    operationKind: 'MACHINING',
    state: 'PLANNED',
    executionCycle: 1,
    reworkOfOperationInstanceId: null,
    repairOfOperationInstanceId: null,
    ncrId: null,
    equipment: null,
    fixture: null,
    metrology: null,
    processBaseline: {
      mode: 'MES_NATIVE',
      mesEnvelopeId: MES0_FLANGE_IDS.nativeEnvelope,
    },
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createFlangeNcr(): Mes0NcrRecord {
  return {
    kind: 'MES0_NCR',
    contractVersion: MES0_CONTRACT_VERSION,
    id: MES0_FLANGE_IDS.ncr,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    displayId: MES0_DISPLAY.flangeNcr,
    state: 'OPEN',
    operationInstanceId: MES0_FLANGE_IDS.machiningOp,
    travelerInstanceId: MES0_FLANGE_IDS.travelerInstance,
    identityId: MES0_FLANGE_IDS.unit,
    holdKind: 'RECORD_HOLD',
    disposition: null,
    closureWorkItemId: null,
    approvalEventId: null,
    visibility: MES0_SYNTHETIC_VISIBILITY,
  };
}

export function createSyntheticPumpCoverFixture() {
  return {
    labels: MES0_SYNTHETIC_VISIBILITY.labels,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    display: MES0_DISPLAY,
    allowlist: MES0_ALLOWLIST,
    unit: createPumpCoverUnitIdentity(),
    powderLot: createPumpCoverPowderLotIdentity(),
    travelerDefinition: createPumpCoverTravelerDefinition(),
    travelerInstance: createPumpCoverTravelerInstance(),
    workOrderObservation: createPumpCoverWorkOrderObservation(),
    operations: createPumpCoverOperationInstances(),
    cs3Composition: cs3Baseline,
    controllerSnapshot: createSprayManagerShapedSnapshot(),
    erpSnapshot: createEpicorShapedWorkOrderSnapshot(),
    happyPathEvents: buildPumpCoverHappyPathEvents(),
  };
}

export function createSyntheticFlangeRepairFootgunFixture() {
  return {
    labels: MES0_SYNTHETIC_VISIBILITY.labels,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    unit: createFlangeUnitIdentity(),
    travelerDefinition: createFlangeTravelerDefinition(),
    operation: createFlangeOperationInstance(),
    ncr: createFlangeNcr(),
    displayId: MES0_DISPLAY.flangeUnit,
    materialNote: 'synthetic 304SS inner-diameter flange-repair insufficient-evidence case',
  };
}

export function fixtureContainsPrivateIdentifier(text: string): boolean {
  return new RegExp(
    ['examplecorp', 'epicor', 'nasa', 'cus' + 'tomer', 'raytheon', 'internal-only'].join('|'),
    'i',
  ).test(text);
}
