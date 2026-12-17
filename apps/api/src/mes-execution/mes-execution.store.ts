// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4A Execution Store
 * Purpose: Defines the atomic persistence boundary for MEX-06..11.
 *
 * The store owns transaction boundaries for operation projections and their
 * append-only start checks, transitions, actuals, and buyoffs. Callers cannot
 * assemble a controlled action and its ActivityEvent from separate writes.
 */

import type {
  Mes0BuyoffRecord,
  Mes0EquipmentSnapshot,
  Mes0FixtureSnapshot,
  Mes0MetrologySnapshot,
  Mes0OperationInstance,
  Mes0OperationState,
  Mes0OperationTransition,
  Mes0ProcessBaselineRef,
  Mes0ProcessValue,
  Mes0Visibility,
  Mes3TravelerOperation,
  Mes4aOperationContract,
  Mes4aProcessValue,
  Mes4aStartCheck,
} from '@forgeops/shared';

export const MES_EXECUTION_STORE = Symbol('MES_EXECUTION_STORE');

type MutationContext = {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
};

export type MesExecutionDetail = {
  executionContract: Mes4aOperationContract;
  operation: Mes0OperationInstance;
  startChecks: Mes4aStartCheck[];
  transitions: Mes0OperationTransition[];
  actuals: Mes4aProcessValue[];
  buyoffs: Mes0BuyoffRecord[];
};

export interface MesExecutionStore {
  loadOperation(
    organizationId: string,
    operationInstanceId: string,
  ): Promise<MesExecutionDetail | null>;

  listInstanceOperations(
    organizationId: string,
    travelerInstanceId: string,
  ): Promise<MesExecutionDetail[]>;

  startOperation(
    params: MutationContext & {
      projectId: string;
      travelerInstanceId: string;
      definitionId: string;
      sequence: number;
      operationInstanceId: string;
      competencyAuthorizationDecisionId: string | null;
      startCheckId: string;
      firstTransitionId: string;
      secondTransitionId: string;
      expectedRevisionId: string;
      terminalId: string;
      equipment: Mes0EquipmentSnapshot;
      fixture: Mes0FixtureSnapshot;
      metrology: Mes0MetrologySnapshot;
      executionContract: Mes4aOperationContract;
      processBaseline: Mes0ProcessBaselineRef | null;
      operation: Mes3TravelerOperation;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes0OperationInstance | null>;

  transitionOperation(
    params: MutationContext & {
      projectId: string;
      operationInstanceId: string;
      transitionId: string;
      expectedFromState: Mes0OperationState;
      toState: Mes0OperationState;
      terminalId: string;
      skipRationale: string | null;
      skipAuthorityPersonId: string | null;
      baselineImpactRef: string | null;
      supersedesId: string | null;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes0OperationTransition | null>;

  captureActual(
    params: MutationContext & {
      projectId: string;
      operationInstanceId: string;
      valueId: string;
      value: Mes0ProcessValue;
      externalRunId: string | null;
      externalSessionId: string | null;
      adapterContractVersion: string | null;
      sourceSnapshotDigestSha256: string | null;
      samplingBasis: string | null;
      supersedesId: string | null;
      correctionRationale: string | null;
      effectiveTime: Mes0ProcessValue['sampleTime'] | null;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes4aProcessValue | null>;

  recordBuyoff(
    params: MutationContext & {
      projectId: string;
      operationInstanceId: string;
      competencyAuthorizationDecisionId: string | null;
      buyoffId: string;
      approvalEventId: string;
      role: Mes0BuyoffRecord['role'];
      terminalId: string;
      contentDigestSha256: string;
      visibility: Mes0Visibility;
    },
  ): Promise<Mes0BuyoffRecord | null>;
}
