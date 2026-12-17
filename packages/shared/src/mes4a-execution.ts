// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  MES0_CLOCK_SKEW_BOUND_MS,
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  MES0_SYNTHETIC_VISIBILITY,
  Mes0BuyoffRecordSchema,
  Mes0BuyoffRoleSchema,
  Mes0EquipmentSnapshotSchema,
  Mes0FixtureSnapshotSchema,
  Mes0MetrologySnapshotSchema,
  Mes0OperationKindSchema,
  Mes0OperationStateSchema,
  Mes0OperationTransitionSchema,
  Mes0ProcessValueSchema,
  Mes0SessionBindingSchema,
  Mes0TimestampSchema,
  Mes0ValueCaptureSourceSchema,
  Mes0ValueRoleSchema,
  Mes0VisibilitySchema,
  evaluateMes0ValueRoles,
  mes0Fail,
  mes0Ok,
  type Mes0OperationKind,
  type Mes0OperationState,
  type Mes0ProcessValue,
  type Mes0Visibility,
} from './mes0';

const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const MES4A_CONTRACT_VERSION = 'forgeops-mes4a-execution/1.0.0' as const;
export const MES4A_CLOCK_SKEW_BOUND_MS = MES0_CLOCK_SKEW_BOUND_MS;
export const MES4A_SYNTHETIC_VISIBILITY: Mes0Visibility = MES0_SYNTHETIC_VISIBILITY;

/**
 * Execution requirements are pinned with the traveler revision. They are
 * deliberately smaller than the later MES4B/MES5 process and disposition
 * surfaces.
 */
export const Mes4aOperationContractSchema = z
  .object({
    requiredBuyoffRoles: z.array(Mes0BuyoffRoleSchema),
    requiredActualNames: z.array(FrozenText(160)),
    disagreementTolerance: z.object({
      amount: z.number().finite().nonnegative(),
      unit: FrozenText(40),
    }),
  })
  .strict();
export type Mes4aOperationContract = z.infer<typeof Mes4aOperationContractSchema>;

const NO_MEASUREMENTS: Mes4aOperationContract = Object.freeze({
  requiredBuyoffRoles: [],
  requiredActualNames: [],
  disagreementTolerance: Object.freeze({ amount: 0, unit: 'UNSPECIFIED' }),
});

/**
 * Legacy MES3 rows predate the optional executionContract field. Only the
 * synthetic cold-spray operation receives an inferred requirement; callers
 * may pin an explicit contract on new traveler revisions.
 */
export function defaultMes4aOperationContract(
  operationKind: Mes0OperationKind,
): Mes4aOperationContract {
  if (operationKind === 'COLD_SPRAY') {
    return {
      requiredBuyoffRoles: ['OPERATOR', 'INSPECTOR'],
      requiredActualNames: ['synthetic_process_pressure'],
      disagreementTolerance: { amount: 0.5, unit: 'kPa' },
    };
  }
  return {
    requiredBuyoffRoles: [...NO_MEASUREMENTS.requiredBuyoffRoles],
    requiredActualNames: [...NO_MEASUREMENTS.requiredActualNames],
    disagreementTolerance: { ...NO_MEASUREMENTS.disagreementTolerance },
  };
}

export function resolveMes4aOperationContract(input: {
  operationKind: Mes0OperationKind;
  executionContract?: Mes4aOperationContract;
}): Mes4aOperationContract {
  return input.executionContract
    ? Mes4aOperationContractSchema.parse(input.executionContract)
    : defaultMes4aOperationContract(input.operationKind);
}

export const Mes4aStartOperationRequestSchema = z
  .object({
    expectedRevisionId: z.uuid(),
    terminalId: FrozenText(80),
    equipment: Mes0EquipmentSnapshotSchema,
    fixture: Mes0FixtureSnapshotSchema,
    metrology: Mes0MetrologySnapshotSchema,
  })
  .strict();
export type Mes4aStartOperationRequest = z.infer<typeof Mes4aStartOperationRequestSchema>;

export const Mes4aTransitionOperationRequestSchema = z
  .object({
    toState: Mes0OperationStateSchema,
    terminalId: FrozenText(80),
    skipRationale: FrozenText(500).optional(),
    baselineImpactRef: FrozenText(120).optional(),
    supersedesId: z.uuid().optional(),
  })
  .strict();
export type Mes4aTransitionOperationRequest = z.infer<typeof Mes4aTransitionOperationRequestSchema>;

export const Mes4aCaptureActualRequestSchema = z
  .object({
    name: FrozenText(160),
    numericValue: FrozenText(40),
    unit: FrozenText(40),
    qualifier: FrozenText(80),
    valueRole: Mes0ValueRoleSchema,
    captureSource: Mes0ValueCaptureSourceSchema,
    instrumentId: FrozenText(80).nullable().optional(),
    method: FrozenText(160).nullable().optional(),
    sampleTime: Mes0TimestampSchema,
    captureStatus: z.enum(['COMPLETE', 'INCOMPLETE', 'REFUSED']).default('COMPLETE'),
    externalRunId: FrozenText(120).optional(),
    externalSessionId: FrozenText(120).optional(),
    adapterContractVersion: FrozenText(120).optional(),
    sourceSnapshotDigestSha256: Sha256Schema.optional(),
    samplingBasis: FrozenText(200).optional(),
    supersedesId: z.uuid().optional(),
    correctionRationale: FrozenText(500).optional(),
    effectiveTime: Mes0TimestampSchema.optional(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.valueRole !== 'MEASURED_ACTUAL') return;
    if (!request.instrumentId) {
      context.addIssue({
        code: 'custom',
        path: ['instrumentId'],
        message: 'Measured actuals require an instrument identity.',
      });
    }
    if (!request.method) {
      context.addIssue({
        code: 'custom',
        path: ['method'],
        message: 'Measured actuals require a measurement method.',
      });
    }
    if (!request.samplingBasis) {
      context.addIssue({
        code: 'custom',
        path: ['samplingBasis'],
        message: 'Measured actuals require a sampling or aggregation basis.',
      });
    }
  });
export type Mes4aCaptureActualRequest = z.infer<typeof Mes4aCaptureActualRequestSchema>;

export const Mes4aProcessValueSchema = Mes0ProcessValueSchema.extend({
  actorPersonId: z.uuid(),
  actorSessionId: z.uuid(),
  externalRunId: FrozenText(120).nullable(),
  externalSessionId: FrozenText(120).nullable(),
  adapterContractVersion: FrozenText(120).nullable(),
  sourceSnapshotDigestSha256: Sha256Schema.nullable(),
  samplingBasis: FrozenText(200).nullable(),
  supersedesId: z.uuid().nullable(),
  correctionRationale: FrozenText(500).nullable(),
  effectiveTime: Mes0TimestampSchema.nullable(),
});
export type Mes4aProcessValue = z.infer<typeof Mes4aProcessValueSchema>;

export const Mes4aRecordBuyoffRequestSchema = z
  .object({
    role: Mes0BuyoffRoleSchema,
    terminalId: FrozenText(80),
    contentDigestSha256: Sha256Schema,
    approvalEventId: z.uuid().optional(),
  })
  .strict();
export type Mes4aRecordBuyoffRequest = z.infer<typeof Mes4aRecordBuyoffRequestSchema>;

export const Mes4aStartCheckSchema = z.object({
  kind: z.literal('MES4A_START_CHECK'),
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  operationInstanceId: z.uuid(),
  competencyAuthorizationDecisionId: z.uuid().nullable(),
  personId: z.uuid(),
  sessionId: z.uuid(),
  terminalId: FrozenText(80),
  expectedRevisionId: z.uuid(),
  travelerRevisionCurrent: z.literal(true),
  markingKnown: z.literal(true),
  equipment: Mes0EquipmentSnapshotSchema,
  fixture: Mes0FixtureSnapshotSchema,
  metrology: Mes0MetrologySnapshotSchema,
  status: z.literal('PASS'),
  commitTime: Mes0TimestampSchema,
  visibility: Mes0VisibilitySchema,
});
export type Mes4aStartCheck = z.infer<typeof Mes4aStartCheckSchema>;

export const Mes4aExecutionDetailSchema = z.object({
  executionContract: Mes4aOperationContractSchema,
  operation: z.object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    displayId: FrozenText(80),
    travelerInstanceId: z.uuid(),
    definitionId: z.uuid(),
    sequence: z.number().int().positive(),
    operationKind: Mes0OperationKindSchema,
    state: Mes0OperationStateSchema,
    executionCycle: z.number().int().positive(),
    reworkOfOperationInstanceId: z.uuid().nullable(),
    repairOfOperationInstanceId: z.uuid().nullable(),
    ncrId: z.uuid().nullable(),
    equipment: Mes0EquipmentSnapshotSchema.nullable(),
    fixture: Mes0FixtureSnapshotSchema.nullable(),
    metrology: Mes0MetrologySnapshotSchema.nullable(),
    processBaseline: z.unknown().nullable(),
    visibility: Mes0VisibilitySchema,
  }),
  startChecks: z.array(Mes4aStartCheckSchema),
  transitions: z.array(Mes0OperationTransitionSchema),
  actuals: z.array(Mes4aProcessValueSchema),
  buyoffs: z.array(Mes0BuyoffRecordSchema),
});

export type Mes4aExecutionDetail = z.infer<typeof Mes4aExecutionDetailSchema>;

export function isMes4aProcessControllerCapture(value: Pick<Mes0ProcessValue, 'captureSource'>) {
  return value.captureSource === 'PROCESS_CONTROLLER';
}

export function mes4aProcessControllerContractVersionIsValid(value: string | undefined): boolean {
  return value === MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION;
}

export function mes4aStateIsExecuting(state: Mes0OperationState): boolean {
  return state === 'IN_PROGRESS' || state === 'COMPLETE';
}

/**
 * Completion is a local MES4A gate, not MES5 acceptance. It only proves that
 * the pinned operation has its required buyoff roles and compatible actuals;
 * traveler acceptance and NCR disposition remain later-slice concerns.
 */
export function evaluateMes4aCompletionGate(input: {
  contract: Mes4aOperationContract;
  actuals: readonly Mes0ProcessValue[];
  buyoffRoles: readonly z.infer<typeof Mes0BuyoffRoleSchema>[];
}): { ok: true; value: true } | { ok: false; code: string; message: string } {
  const contract = Mes4aOperationContractSchema.parse(input.contract);
  for (const role of contract.requiredBuyoffRoles) {
    if (!input.buyoffRoles.includes(role)) {
      return mes0Fail('GATE_OPEN_ITEM', `Missing ${role} buyoff on the operation.`);
    }
  }
  for (const requiredName of contract.requiredActualNames) {
    const evaluated = evaluateMes0ValueRoles(
      requiredName,
      contract.disagreementTolerance.unit,
      input.actuals,
      contract.disagreementTolerance.amount,
    );
    if (!evaluated.ok) return evaluated;
  }
  return mes0Ok(true);
}

export function mes4aSessionBinding(input: {
  terminalId: string;
  sessionId: string;
  personId: string;
}): z.infer<typeof Mes0SessionBindingSchema> {
  return Mes0SessionBindingSchema.parse({
    terminalId: input.terminalId,
    sessionId: input.sessionId,
    personId: input.personId,
    captureMode: 'ONLINE',
    overrideKind: 'NONE',
  });
}
