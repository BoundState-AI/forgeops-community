// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { SYNTHETIC_MARKING_TAXONOMY_VERSION, SyntheticMarkingSchema } from './markings';
import {
  ApprovalEventSchema,
  DataClassificationSchema,
  ProductionReleaseStateSchema,
  hashCanonicalJson,
  type ApprovalEvent,
} from './process-assurance';

const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
export const MES0_CONTRACT_VERSION = 'forgeops-mes0/1.0.0';
export const MES0_ERP_ADAPTER_CONTRACT_VERSION = 'forgeops-mes0-erp/1.0.0';
export const MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION =
  'forgeops-mes0-process-controller/1.0.0';
export const MES0_CLOCK_SKEW_BOUND_MS = 300_000;
export const MES0_PRODUCTION_RELEASE_STATE = 'NOT_AUTHORIZED' as const;
export const MES0_ACCESS_MODE = 'READ_ONLY' as const;

export const Mes0DisplayIdSchema = z
  .string()
  .regex(/^[A-Z]+-SYN-[A-Z0-9-]+$/, 'MES0 display identifiers must be visibly synthetic.');
export type Mes0DisplayId = z.infer<typeof Mes0DisplayIdSchema>;

/**
 * Load-bearing MES0 freeze. These values are executable defaults for the
 * contract kernel.
 */
export const MES0_FREEZE = Object.freeze({
  A_APPROVAL_CONTRACT: 'GENERIC_APPROVAL_EVENT',
  B_WORK_ITEM_VS_OPERATION: 'DISTINCT',
  C_CS3_RELATIONSHIP: 'COMPOSE_BY_REFERENCE',
  D_SERIALIZED_CARDINALITY: 'ONE_INSTANCE_ONE_SERIAL',
  D_LOT_CARDINALITY: 'ONE_INSTANCE_ONE_LOT',
  D_WORK_ORDER_QUANTITY_TRAVELER: 'REJECTED',
  E_CLOCK_AUTHORITY: 'FORGEOPS_COMMIT_TIME',
  E_EXTERNAL_TIMESTAMP: 'OBSERVATION_ONLY',
  E_SKEW_BOUND_MS: MES0_CLOCK_SKEW_BOUND_MS,
  F_INVENTORY_SEMANTICS: 'QUALITY_GENEALOGY',
  F_ERP_WRITES: 'FORBIDDEN',
  G_MARKINGS: 'M4_3_FAIL_CLOSED',
  H_LABOR: 'DEFERRED',
  I_ADAPTER_PORTS: 'ERP_WORK_ORDER_AND_PROCESS_CONTROLLER_READ_ONLY',
  J_SHARED_TERMINAL: 'REAUTH_PER_CONTROLLED_ACTION',
  J_BREAK_GLASS: 'FORBIDDEN',
  J_OFFLINE_CAPTURE: 'FORBIDDEN',
  K_FORGE_MFG_REUSE: 'PATTERN_REFERENCE_ONLY',
} as const);

export const MES0_DEFERRED_CAPABILITIES = Object.freeze({
  SUPPLIER_MASTERS: 'MES1 allowlist only',
  COMPETENCY_MASTERS: 'MES2 allowlist only',
  EQUIPMENT_MASTERS: 'MES2A allowlist and snapshots only',
  OFFLINE_CAPTURE: 'MEX-10E out of MES0; live-controller dependency is explicit',
  LABOR: 'MES0-H',
  DASHBOARDS: 'MES6',
  LIVE_ADAPTERS: 'later D-number after API contract is supplied',
  WORK_ORDER_QUANTITY_TRAVELERS: 'not a cardinality flag; rejected',
} as const);

export const Mes0RefusalCodeSchema = z.enum([
  'SCOPE_MISMATCH',
  'UNKNOWN_MARKING',
  'NON_SYNTHETIC_MARKING',
  'NON_READ_ONLY',
  'CLOCK_SKEW',
  'INVALID_TIMESTAMP',
  'VALUE_ROLE_DISAGREEMENT',
  'COMMANDED_AS_ACTUAL',
  'UNKNOWN_ACTUAL',
  'INCOMPATIBLE_UNITS',
  'MISSING_QUALIFIER',
  'ADAPTER_STALE',
  'ADAPTER_MALFORMED',
  'ADAPTER_UNAVAILABLE',
  'ADAPTER_UNAUTHORIZED',
  'ADAPTER_UNBOUND',
  'ADAPTER_CONTRACT_INCOMPATIBLE',
  'ERP_WRITE_FORBIDDEN',
  'CONTROLLER_MUTATION_FORBIDDEN',
  'CARDINALITY_VIOLATION',
  'DOUBLE_CONSUME',
  'QUANTITY_CONSERVATION',
  'UNISSUED_IDENTITY',
  'SCRAPPED_IDENTITY',
  'TRANSITION_NOT_ALLOWED',
  'PREDECESSOR_INCOMPLETE',
  'IDENTITY_REUSE',
  'OFFLINE_CAPTURE_FORBIDDEN',
  'BREAK_GLASS_FORBIDDEN',
  'CS3_REFERENCE_MISSING',
  'CS3_REWRITE_FORBIDDEN',
  'UNKNOWN_IDENTITY',
  'WORK_ITEM_COLLAPSE_FORBIDDEN',
  'INCOMPLETE_ACTUAL',
  'MANDATORY_SKIP_UNAUTHORIZED',
  'INDEPENDENCE_VIOLATION',
  'APPROVAL_PRIMITIVE_MISSING',
  'GATE_OPEN_ITEM',
  'PRODUCTION_RELEASE_FORBIDDEN',
]);
export type Mes0RefusalCode = z.infer<typeof Mes0RefusalCodeSchema>;

export type Mes0Ok<T> = { readonly ok: true; readonly value: T };
export type Mes0Fail = {
  readonly ok: false;
  readonly code: Mes0RefusalCode;
  readonly message: string;
};
export type Mes0Result<T> = Mes0Ok<T> | Mes0Fail;

export function mes0Ok<T>(value: T): Mes0Ok<T> {
  return { ok: true, value };
}

export function mes0Fail(code: Mes0RefusalCode, message: string): Mes0Fail {
  return { ok: false, code, message };
}

export const Mes0AccessModeSchema = z.literal(MES0_ACCESS_MODE);
export type Mes0AccessMode = z.infer<typeof Mes0AccessModeSchema>;

export const Mes0ClassificationLabelSchema = z.enum(['SYNTHETIC', 'READ_ONLY']);
export type Mes0ClassificationLabel = z.infer<typeof Mes0ClassificationLabelSchema>;

export const Mes0VisibilitySchema = z
  .object({
    dataClassification: DataClassificationSchema,
    accessMode: Mes0AccessModeSchema,
    labels: z.array(Mes0ClassificationLabelSchema).min(2),
    marking: SyntheticMarkingSchema,
    productionReleaseState: ProductionReleaseStateSchema,
  })
  .superRefine((visibility, context) => {
    if (visibility.dataClassification !== 'SYNTHETIC') {
      context.addIssue({
        code: 'custom',
        message: 'MES0 records must remain SYNTHETIC until a later human decision.',
      });
    }
    if (!visibility.labels.includes('SYNTHETIC') || !visibility.labels.includes('READ_ONLY')) {
      context.addIssue({
        code: 'custom',
        message: 'MES0 records must carry visible SYNTHETIC and READ_ONLY labels.',
      });
    }
    if (new Set(visibility.labels).size !== visibility.labels.length) {
      context.addIssue({
        code: 'custom',
        message: 'MES0 marking labels must be unique.',
      });
    }
    if (visibility.productionReleaseState !== 'NOT_AUTHORIZED') {
      context.addIssue({
        code: 'custom',
        message: 'MES0 cannot authorize production release.',
      });
    }
  });
export type Mes0Visibility = z.infer<typeof Mes0VisibilitySchema>;

export const MES0_SYNTHETIC_VISIBILITY: Mes0Visibility = Object.freeze({
  dataClassification: 'SYNTHETIC',
  accessMode: 'READ_ONLY',
  labels: Object.freeze(['SYNTHETIC', 'READ_ONLY']) as unknown as ('SYNTHETIC' | 'READ_ONLY')[],
  marking: Object.freeze({
    taxonomyVersion: SYNTHETIC_MARKING_TAXONOMY_VERSION,
    level: 'SYNTHETIC_INTERNAL',
    compartments: Object.freeze([]) as unknown as (
      'SYNTHETIC_COMPARTMENT_RED' | 'SYNTHETIC_COMPARTMENT_BLUE'
    )[],
  }),
  productionReleaseState: 'NOT_AUTHORIZED',
});

export const Mes0TimeSourceSchema = z.enum([
  'FORGEOPS_COMMIT',
  'CONTROLLER_LOCAL',
  'ERP_SOURCE',
  'OPERATOR_ENTERED',
  'UNKNOWN',
]);
export type Mes0TimeSource = z.infer<typeof Mes0TimeSourceSchema>;

export const Mes0TimestampSchema = z.object({
  value: FrozenText(40),
  source: Mes0TimeSourceSchema,
  role: z.enum(['COMMIT', 'OBSERVATION']),
});
export type Mes0Timestamp = z.infer<typeof Mes0TimestampSchema>;

export const Mes0ValueRoleSchema = z.enum([
  'COMMANDED_SETPOINT',
  'MEASURED_ACTUAL',
  'CALCULATED',
  'SIMULATED',
  'MODEL_FIT',
  'CITED_SECONDARY',
]);
export type Mes0ValueRole = z.infer<typeof Mes0ValueRoleSchema>;

export const Mes0ValueCaptureSourceSchema = z.enum([
  'OPERATOR_ENTERED',
  'PROCESS_CONTROLLER',
  'CALCULATED',
  'UNKNOWN',
]);
export type Mes0ValueCaptureSource = z.infer<typeof Mes0ValueCaptureSourceSchema>;

export const Mes0ProcessValueSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    operationInstanceId: z.uuid(),
    name: FrozenText(160),
    numericValue: FrozenText(40),
    unit: FrozenText(40),
    qualifier: FrozenText(80),
    valueRole: Mes0ValueRoleSchema,
    captureSource: Mes0ValueCaptureSourceSchema,
    instrumentId: FrozenText(80).nullable(),
    method: FrozenText(160).nullable(),
    sampleTime: Mes0TimestampSchema,
    commitTime: Mes0TimestampSchema,
    captureStatus: z.enum(['COMPLETE', 'INCOMPLETE', 'REFUSED']),
    inferred: z.literal(false),
    visibility: Mes0VisibilitySchema,
  })
  .superRefine((value, context) => {
    if (value.commitTime.role !== 'COMMIT' || value.commitTime.source !== 'FORGEOPS_COMMIT') {
      context.addIssue({
        code: 'custom',
        message: 'ForgeOps commit time is the only authoritative clock.',
      });
    }
    if (value.sampleTime.role !== 'OBSERVATION') {
      context.addIssue({
        code: 'custom',
        message: 'External sample time is an observation, not commit authority.',
      });
    }
    if (value.captureSource === 'UNKNOWN') {
      context.addIssue({
        code: 'custom',
        message: 'Unknown capture source cannot satisfy a measured-actual gate.',
      });
    }
  });
export type Mes0ProcessValue = z.infer<typeof Mes0ProcessValueSchema>;

export const Mes0IdentityKindSchema = z.enum(['SERIALIZED_UNIT', 'LOT_CONTROLLED']);
export type Mes0IdentityKind = z.infer<typeof Mes0IdentityKindSchema>;

export const Mes0TravelerCardinalitySchema = z.enum([
  'SERIALIZED_UNIT',
  'LOT_CONTROLLED',
  'WORK_ORDER_QUANTITY',
]);
export type Mes0TravelerCardinality = z.infer<typeof Mes0TravelerCardinalitySchema>;

export const Mes0MaterialIdentitySchema = z
  .object({
    kind: z.literal('MES0_MATERIAL_IDENTITY'),
    contractVersion: z.literal(MES0_CONTRACT_VERSION),
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    displayId: Mes0DisplayIdSchema,
    identityKind: Mes0IdentityKindSchema,
    issuedQuantity: z.number().finite().nonnegative(),
    remainingQuantity: z.number().finite().nonnegative(),
    quantityUnit: FrozenText(20),
    supplierAllowlistId: FrozenText(80).nullable(),
    feedstockPassportId: z.uuid().nullable(),
    visibility: Mes0VisibilitySchema,
  })
  .superRefine((identity, context) => {
    if (identity.remainingQuantity > identity.issuedQuantity) {
      context.addIssue({
        code: 'custom',
        message: 'Remaining quantity cannot exceed issued quantity.',
      });
    }
    if (identity.identityKind === 'SERIALIZED_UNIT' && identity.issuedQuantity !== 1) {
      context.addIssue({
        code: 'custom',
        message: 'A serialized unit issues quantity 1.',
      });
    }
    if (
      identity.identityKind === 'SERIALIZED_UNIT' &&
      identity.remainingQuantity !== 0 &&
      identity.remainingQuantity !== 1
    ) {
      context.addIssue({
        code: 'custom',
        message: 'A serialized unit has either one remaining unit or none.',
      });
    }
  });
export type Mes0MaterialIdentity = z.infer<typeof Mes0MaterialIdentitySchema>;

export const Mes0Cs3CompositionRefSchema = z.object({
  mode: z.literal('CS3_COMPOSITION'),
  processEnvelopeId: z.uuid(),
  processConfigurationId: z.uuid(),
  runRecordId: z.uuid(),
  rewriteCs3: z.literal(false),
});
export type Mes0Cs3CompositionRef = z.infer<typeof Mes0Cs3CompositionRefSchema>;

export const Mes0NativeEnvelopeRefSchema = z.object({
  mode: z.literal('MES_NATIVE'),
  mesEnvelopeId: z.uuid(),
});
export type Mes0NativeEnvelopeRef = z.infer<typeof Mes0NativeEnvelopeRefSchema>;

export const Mes0ProcessBaselineRefSchema = z.discriminatedUnion('mode', [
  Mes0Cs3CompositionRefSchema,
  Mes0NativeEnvelopeRefSchema,
]);
export type Mes0ProcessBaselineRef = z.infer<typeof Mes0ProcessBaselineRefSchema>;

export const Mes0OperationKindSchema = z.enum([
  'KITTING',
  'WORKHOLDING',
  'COLD_SPRAY',
  'METROLOGY',
  'INSPECTION',
  'MACHINING',
]);
export type Mes0OperationKind = z.infer<typeof Mes0OperationKindSchema>;

export const Mes0EquipmentSnapshotSchema = z.object({
  kind: z.literal('MES0_EQUIPMENT_SNAPSHOT'),
  equipmentId: FrozenText(80),
  configurationRevision: FrozenText(40),
  allowlisted: z.literal(true),
  visibility: Mes0VisibilitySchema,
});
export type Mes0EquipmentSnapshot = z.infer<typeof Mes0EquipmentSnapshotSchema>;

export const Mes0FixtureSnapshotSchema = z.object({
  kind: z.literal('MES0_FIXTURE_SNAPSHOT'),
  fixtureId: FrozenText(80),
  revision: FrozenText(40),
  allowlisted: z.literal(true),
  visibility: Mes0VisibilitySchema,
});
export type Mes0FixtureSnapshot = z.infer<typeof Mes0FixtureSnapshotSchema>;

export const Mes0MetrologySnapshotSchema = z.object({
  kind: z.literal('MES0_METROLOGY_SNAPSHOT'),
  instrumentId: FrozenText(80),
  method: FrozenText(160),
  validity: z.enum(['VALID', 'EXPIRED', 'UNKNOWN']),
  allowlisted: z.literal(true),
  visibility: Mes0VisibilitySchema,
});
export type Mes0MetrologySnapshot = z.infer<typeof Mes0MetrologySnapshotSchema>;

export const Mes0OperationDefinitionSchema = z
  .object({
    kind: z.literal('MES0_OPERATION_DEFINITION'),
    id: z.uuid(),
    sequence: z.number().int().positive(),
    operationKind: Mes0OperationKindSchema,
    displayId: Mes0DisplayIdSchema,
    instructionRevisionId: z.uuid(),
    mandatory: z.boolean(),
    // Some operations are verified by measured actuals or downstream
    // inspection rather than a separate buyoff.  An empty list is therefore
    // valid; when roles are present, every listed role is required at the
    // acceptance gate.
    requiredBuyoffRoles: z.array(z.enum(['OPERATOR', 'INSPECTOR', 'QUALITY'])),
    requiredActualNames: z.array(FrozenText(160)),
    disagreementTolerance: z.object({
      amount: z.number().finite().nonnegative(),
      unit: FrozenText(40),
    }),
    processBaseline: Mes0ProcessBaselineRefSchema.nullable(),
    predecessorSequences: z.array(z.number().int().positive()),
  })
  .superRefine((definition, context) => {
    if (definition.operationKind === 'COLD_SPRAY') {
      if (definition.processBaseline?.mode !== 'CS3_COMPOSITION') {
        context.addIssue({
          code: 'custom',
          message: 'Cold-spray operations must reference a CS3 envelope by composition.',
        });
      }
    }
    if (definition.predecessorSequences.includes(definition.sequence)) {
      context.addIssue({
        code: 'custom',
        message: 'An operation cannot precede itself.',
      });
    }
  });
export type Mes0OperationDefinition = z.infer<typeof Mes0OperationDefinitionSchema>;

export const Mes0TravelerDefinitionSchema = z.object({
  kind: z.literal('MES0_TRAVELER_DEFINITION'),
  contractVersion: z.literal(MES0_CONTRACT_VERSION),
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  displayId: Mes0DisplayIdSchema,
  revision: z.number().int().positive(),
  state: z.enum(['DRAFT', 'RELEASED', 'SUPERSEDED']),
  cardinality: Mes0TravelerCardinalitySchema,
  processFamily: FrozenText(160),
  pinnedInstructionRevisionId: z.uuid(),
  operations: z.array(Mes0OperationDefinitionSchema).min(1),
  visibility: Mes0VisibilitySchema,
});
export type Mes0TravelerDefinition = z.infer<typeof Mes0TravelerDefinitionSchema>;

export const Mes0WorkOrderObservationSchema = z.object({
  kind: z.literal('MES0_WORK_ORDER_OBSERVATION'),
  contractVersion: z.literal(MES0_ERP_ADAPTER_CONTRACT_VERSION),
  adapterKind: z.literal('ERP_WORK_ORDER'),
  sourceShape: z.enum(['GENERIC', 'EPICOR_SHAPED']),
  mode: Mes0AccessModeSchema,
  organizationId: z.uuid(),
  projectId: z.uuid(),
  externalWorkOrderId: Mes0DisplayIdSchema,
  observedRevision: FrozenText(40),
  observedStatus: FrozenText(40),
  observationTime: Mes0TimestampSchema,
  synchronizationStatus: z.enum(['CURRENT', 'STALE', 'UNRESOLVED', 'CONTRADICTORY']),
  snapshotDigestSha256: Sha256Schema,
  visibility: Mes0VisibilitySchema,
});
export type Mes0WorkOrderObservation = z.infer<typeof Mes0WorkOrderObservationSchema>;

export const Mes0TravelerInstanceStateSchema = z.enum([
  'OPEN',
  'IN_PROGRESS',
  'HELD',
  'STOPPED',
  'COMPLETE',
  'SCRAPPED',
]);
export type Mes0TravelerInstanceState = z.infer<typeof Mes0TravelerInstanceStateSchema>;

export const Mes0TravelerInstanceSchema = z
  .object({
    kind: z.literal('MES0_TRAVELER_INSTANCE'),
    contractVersion: z.literal(MES0_CONTRACT_VERSION),
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    displayId: Mes0DisplayIdSchema,
    definitionId: z.uuid(),
    definitionRevision: z.number().int().positive(),
    cardinality: Mes0TravelerCardinalitySchema,
    boundIdentityId: z.uuid(),
    workOrderObservationId: z.uuid(),
    state: Mes0TravelerInstanceStateSchema,
    workItemId: z.undefined().optional(),
    visibility: Mes0VisibilitySchema,
  })
  .superRefine((instance, context) => {
    if (instance.cardinality === 'WORK_ORDER_QUANTITY') {
      context.addIssue({
        code: 'custom',
        message: 'Work-order-quantity travelers are rejected in MES0.',
      });
    }
    if (instance.workItemId !== undefined) {
      context.addIssue({
        code: 'custom',
        message: 'A traveler instance is not a WorkItem.',
      });
    }
  });
export type Mes0TravelerInstance = z.infer<typeof Mes0TravelerInstanceSchema>;

export const Mes0OperationStateSchema = z.enum([
  'PLANNED',
  'READY',
  'IN_PROGRESS',
  'HELD',
  'STOPPED',
  'SKIPPED',
  'COMPLETE',
]);
export type Mes0OperationState = z.infer<typeof Mes0OperationStateSchema>;

export const MES0_OPERATION_TRANSITIONS: Readonly<
  Record<Mes0OperationState, readonly Mes0OperationState[]>
> = Object.freeze({
  PLANNED: Object.freeze(['READY', 'SKIPPED'] as const),
  READY: Object.freeze(['IN_PROGRESS', 'SKIPPED', 'HELD'] as const),
  IN_PROGRESS: Object.freeze(['COMPLETE', 'HELD', 'STOPPED'] as const),
  HELD: Object.freeze(['IN_PROGRESS', 'STOPPED'] as const),
  STOPPED: Object.freeze(['IN_PROGRESS'] as const),
  SKIPPED: Object.freeze([] as const),
  COMPLETE: Object.freeze([] as const),
});

export const MES0_OPERATION_TRANSITION_CONTRACT_VERSION = 'mes0-op-v1';

export const Mes0OperationInstanceSchema = z.object({
  kind: z.literal('MES0_OPERATION_INSTANCE'),
  contractVersion: z.literal(MES0_CONTRACT_VERSION),
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  displayId: Mes0DisplayIdSchema,
  travelerInstanceId: z.uuid(),
  definitionId: z.uuid(),
  sequence: z.number().int().positive(),
  operationKind: Mes0OperationKindSchema,
  state: Mes0OperationStateSchema,
  executionCycle: z.number().int().positive(),
  reworkOfOperationInstanceId: z.uuid().nullable(),
  repairOfOperationInstanceId: z.uuid().nullable(),
  ncrId: z.uuid().nullable(),
  workItemType: z.undefined().optional(),
  equipment: Mes0EquipmentSnapshotSchema.nullable(),
  fixture: Mes0FixtureSnapshotSchema.nullable(),
  metrology: Mes0MetrologySnapshotSchema.nullable(),
  processBaseline: Mes0ProcessBaselineRefSchema.nullable(),
  visibility: Mes0VisibilitySchema,
});
export type Mes0OperationInstance = z.infer<typeof Mes0OperationInstanceSchema>;

export const Mes0ControlledActionSchema = z.enum([
  'START',
  'CAPTURE_ACTUAL',
  'BUYOFF',
  'HOLD',
  'STOP',
  'SKIP',
  'NCR_RAISE',
  'CONSUME',
]);
export type Mes0ControlledAction = z.infer<typeof Mes0ControlledActionSchema>;

export const Mes0SessionBindingSchema = z.object({
  terminalId: FrozenText(80),
  sessionId: z.uuid(),
  personId: z.uuid(),
  captureMode: z.enum(['ONLINE', 'OFFLINE']),
  overrideKind: z.enum(['NONE', 'BREAK_GLASS']),
});
export type Mes0SessionBinding = z.infer<typeof Mes0SessionBindingSchema>;

export const Mes0OperationTransitionSchema = z.object({
  kind: z.literal('MES0_OPERATION_TRANSITION'),
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  operationInstanceId: z.uuid(),
  fromState: Mes0OperationStateSchema,
  toState: Mes0OperationStateSchema,
  contractVersion: z.literal(MES0_OPERATION_TRANSITION_CONTRACT_VERSION),
  session: Mes0SessionBindingSchema,
  skipRationale: FrozenText(500).nullable(),
  skipAuthorityPersonId: z.uuid().nullable(),
  baselineImpactRef: FrozenText(120).nullable(),
  commitTime: Mes0TimestampSchema,
  supersedesId: z.uuid().nullable(),
});
export type Mes0OperationTransition = z.infer<typeof Mes0OperationTransitionSchema>;

export const Mes0BuyoffRoleSchema = z.enum(['OPERATOR', 'INSPECTOR', 'QUALITY']);
export type Mes0BuyoffRole = z.infer<typeof Mes0BuyoffRoleSchema>;

export const Mes0BuyoffRecordSchema = z.object({
  kind: z.literal('MES0_BUYOFF'),
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  operationInstanceId: z.uuid(),
  competencyAuthorizationDecisionId: z.uuid().nullable(),
  role: Mes0BuyoffRoleSchema,
  approvalEventId: z.uuid(),
  actorPersonId: z.uuid(),
  actorSessionId: z.uuid(),
  session: Mes0SessionBindingSchema,
  contentDigestSha256: Sha256Schema,
  commitTime: Mes0TimestampSchema,
  visibility: Mes0VisibilitySchema,
});
export type Mes0BuyoffRecord = z.infer<typeof Mes0BuyoffRecordSchema>;

export const Mes0GenealogyEdgeTypeSchema = z.enum([
  'ISSUE',
  'SPLIT',
  'MERGE',
  'CONSUME',
  'ASSEMBLE',
  'TRANSFORM',
  'SCRAP_QTY',
  'QUARANTINE',
]);
export type Mes0GenealogyEdgeType = z.infer<typeof Mes0GenealogyEdgeTypeSchema>;

export const Mes0GenealogyEventSchema = z.object({
  kind: z.literal('MES0_GENEALOGY_EVENT'),
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  edgeType: Mes0GenealogyEdgeTypeSchema,
  ancestorIdentityId: z.uuid().nullable(),
  descendantIdentityId: z.uuid().nullable(),
  operationInstanceId: z.uuid().nullable(),
  quantity: z.number().finite().positive(),
  quantityUnit: FrozenText(20),
  erpInventoryDecrement: z.literal(false),
  session: Mes0SessionBindingSchema,
  commitTime: Mes0TimestampSchema,
  visibility: Mes0VisibilitySchema,
});
export type Mes0GenealogyEvent = z.infer<typeof Mes0GenealogyEventSchema>;

export const Mes0HoldKindSchema = z.enum(['RECORD_HOLD', 'PHYSICAL_QUARANTINE']);
export type Mes0HoldKind = z.infer<typeof Mes0HoldKindSchema>;

export const Mes0NcrStateSchema = z.enum([
  'OPEN',
  'CONTAINED',
  'INVESTIGATING',
  'DISPOSITIONED',
  'VERIFIED',
  'CLOSED',
  'REOPENED',
  'VOIDED',
]);
export type Mes0NcrState = z.infer<typeof Mes0NcrStateSchema>;

export const Mes0NcrDispositionSchema = z.enum([
  'USE_AS_IS',
  'REWORK',
  'REPAIR',
  'SCRAP',
  'RETURN',
]);
export type Mes0NcrDisposition = z.infer<typeof Mes0NcrDispositionSchema>;

export const Mes0NcrRecordSchema = z.object({
  kind: z.literal('MES0_NCR'),
  contractVersion: z.literal(MES0_CONTRACT_VERSION),
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  displayId: Mes0DisplayIdSchema,
  state: Mes0NcrStateSchema,
  operationInstanceId: z.uuid(),
  travelerInstanceId: z.uuid(),
  identityId: z.uuid(),
  holdKind: Mes0HoldKindSchema.nullable(),
  disposition: Mes0NcrDispositionSchema.nullable(),
  closureWorkItemId: z.uuid().nullable(),
  approvalEventId: z.uuid().nullable(),
  visibility: Mes0VisibilitySchema,
});
export type Mes0NcrRecord = z.infer<typeof Mes0NcrRecordSchema>;

export const Mes0AdapterStatusSchema = z.enum([
  'OK',
  'UNAVAILABLE',
  'STALE',
  'MALFORMED',
  'UNAUTHORIZED',
  'UNBOUND',
  'CONTRACT_INCOMPATIBLE',
]);
export type Mes0AdapterStatus = z.infer<typeof Mes0AdapterStatusSchema>;

export const Mes0AdapterObservationSchema = z.object({
  kind: z.literal('MES0_ADAPTER_OBSERVATION'),
  adapterKind: z.enum(['ERP_WORK_ORDER', 'PROCESS_CONTROLLER']),
  contractVersion: FrozenText(80),
  sourceShape: z.enum(['GENERIC', 'EPICOR_SHAPED', 'SPRAYMANAGER_SHAPED']),
  mode: Mes0AccessModeSchema,
  correlationId: z.uuid(),
  idempotencyKey: FrozenText(200),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  status: Mes0AdapterStatusSchema,
  snapshotDigestSha256: Sha256Schema.nullable(),
  observationTime: Mes0TimestampSchema,
  visibility: Mes0VisibilitySchema,
});
export type Mes0AdapterObservation = z.infer<typeof Mes0AdapterObservationSchema>;

export const FORBIDDEN_ERP_OPERATIONS = Object.freeze([
  'writeWorkOrder',
  'createWorkOrder',
  'updateWorkOrder',
  'decrementInventory',
  'issueMaterial',
  'completeWorkOrder',
  'releaseWorkOrder',
] as const);

export const FORBIDDEN_PROCESS_CONTROLLER_OPERATIONS = Object.freeze([
  'commandGun',
  'writeSetpoint',
  'startSpray',
  'stopSpray',
  'releaseRun',
  'bypassInterlock',
  'promoteAuthority',
  'mutateControllerState',
] as const);

export function refuseErpMutation(operation: string): Mes0Fail {
  return mes0Fail('ERP_WRITE_FORBIDDEN', `ERP mutation '${operation}' is forbidden in MES0.`);
}

export function refuseProcessControllerMutation(operation: string): Mes0Fail {
  return mes0Fail(
    'CONTROLLER_MUTATION_FORBIDDEN',
    `Process-controller mutation '${operation}' is forbidden in MES0.`,
  );
}

export function isForbiddenErpOperation(
  operation: string,
): operation is (typeof FORBIDDEN_ERP_OPERATIONS)[number] {
  return (FORBIDDEN_ERP_OPERATIONS as readonly string[]).includes(operation);
}

export function isForbiddenProcessControllerOperation(
  operation: string,
): operation is (typeof FORBIDDEN_PROCESS_CONTROLLER_OPERATIONS)[number] {
  return (FORBIDDEN_PROCESS_CONTROLLER_OPERATIONS as readonly string[]).includes(operation);
}

export function evaluateMes0Scope(
  organizationId: string,
  projectId: string,
  record: { organizationId: string; projectId: string },
): Mes0Result<true> {
  if (record.organizationId !== organizationId || record.projectId !== projectId) {
    return mes0Fail(
      'SCOPE_MISMATCH',
      'MES0 records are organization- and project-scoped; cross-scope access is refused.',
    );
  }
  return mes0Ok(true);
}

export function evaluateMes0Visibility(visibility: unknown): Mes0Result<Mes0Visibility> {
  const parsed = Mes0VisibilitySchema.safeParse(visibility);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'MES0 visibility failed closed.';
    if (message.includes('production')) {
      return mes0Fail('PRODUCTION_RELEASE_FORBIDDEN', message);
    }
    if (message.includes('READ_ONLY')) {
      return mes0Fail('NON_READ_ONLY', message);
    }
    return mes0Fail('UNKNOWN_MARKING', message);
  }
  if (parsed.data.marking.taxonomyVersion !== SYNTHETIC_MARKING_TAXONOMY_VERSION) {
    return mes0Fail('UNKNOWN_MARKING', 'Unknown marking taxonomy fails closed.');
  }
  return mes0Ok(parsed.data);
}

export function parseMes0Instant(value: string): Mes0Result<number> {
  const millis = Date.parse(value);
  if (!Number.isFinite(millis)) {
    return mes0Fail('INVALID_TIMESTAMP', `Timestamp '${value}' is not a usable instant.`);
  }
  return mes0Ok(millis);
}

export function evaluateMes0Clock(
  commit: Mes0Timestamp,
  observation: Mes0Timestamp,
  skewBoundMs: number = MES0_CLOCK_SKEW_BOUND_MS,
): Mes0Result<true> {
  if (commit.role !== 'COMMIT' || commit.source !== 'FORGEOPS_COMMIT') {
    return mes0Fail('INVALID_TIMESTAMP', 'Commit time must be ForgeOps commit authority.');
  }
  if (observation.role !== 'OBSERVATION') {
    return mes0Fail('INVALID_TIMESTAMP', 'External clocks are observations only.');
  }
  if (observation.source === 'UNKNOWN') {
    return mes0Fail('INVALID_TIMESTAMP', 'Unknown source clocks fail closed.');
  }
  const commitMs = parseMes0Instant(commit.value);
  const observationMs = parseMes0Instant(observation.value);
  if (!commitMs.ok) {
    return commitMs;
  }
  if (!observationMs.ok) {
    return observationMs;
  }
  if (Math.abs(commitMs.value - observationMs.value) > skewBoundMs) {
    return mes0Fail(
      'CLOCK_SKEW',
      `Observation skew exceeds the MES0 bound of ${skewBoundMs} milliseconds.`,
    );
  }
  return mes0Ok(true);
}

/**
 * Validate a ForgeOps-owned commit timestamp without treating an external
 * clock as authority. Every append-only MES0 record uses this check before it
 * enters the in-memory world.
 */
export function evaluateMes0CommitTime(commit: Mes0Timestamp): Mes0Result<true> {
  if (commit.role !== 'COMMIT' || commit.source !== 'FORGEOPS_COMMIT') {
    return mes0Fail('INVALID_TIMESTAMP', 'MES0 commit time must be ForgeOps commit authority.');
  }
  const parsed = parseMes0Instant(commit.value);
  if (!parsed.ok) {
    return parsed;
  }
  return mes0Ok(true);
}

export function parseMes0Numeric(value: string): Mes0Result<number> {
  if (!/^-?\d+(\.\d+)?$/.test(value)) {
    return mes0Fail('INCOMPLETE_ACTUAL', `Numeric value '${value}' is not a finite decimal.`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return mes0Fail('INCOMPLETE_ACTUAL', `Numeric value '${value}' is not finite.`);
  }
  return mes0Ok(parsed);
}

export function evaluateMes0ValueRoles(
  requiredName: string,
  requiredUnit: string,
  values: readonly Mes0ProcessValue[],
  toleranceAmount: number,
): Mes0Result<Mes0ProcessValue> {
  const group = values.filter((value) => value.name === requiredName);
  const measured = group.filter((value) => value.valueRole === 'MEASURED_ACTUAL');
  if (measured.length === 0) {
    const commanded = group.find((value) => value.valueRole === 'COMMANDED_SETPOINT');
    if (commanded) {
      return mes0Fail(
        'COMMANDED_AS_ACTUAL',
        'A commanded setpoint cannot satisfy a measured-actual requirement.',
      );
    }
    return mes0Fail('INCOMPLETE_ACTUAL', `Required actual '${requiredName}' is missing.`);
  }

  for (const value of measured) {
    if (value.qualifier.trim().length === 0) {
      return mes0Fail('MISSING_QUALIFIER', `Actual '${requiredName}' is missing a qualifier.`);
    }
    if (value.unit !== requiredUnit) {
      return mes0Fail(
        'INCOMPATIBLE_UNITS',
        `Actual '${requiredName}' unit '${value.unit}' is incompatible with '${requiredUnit}'.`,
      );
    }
    if (value.captureStatus !== 'COMPLETE') {
      return mes0Fail('INCOMPLETE_ACTUAL', `Actual '${requiredName}' is incomplete.`);
    }
    if (value.captureSource === 'UNKNOWN') {
      return mes0Fail('UNKNOWN_ACTUAL', `Actual '${requiredName}' has an unknown capture source.`);
    }
    const clock = evaluateMes0Clock(value.commitTime, value.sampleTime);
    if (!clock.ok) {
      return clock;
    }
  }

  const bySource = new Map<Mes0ValueCaptureSource, number>();
  for (const value of measured) {
    const numeric = parseMes0Numeric(value.numericValue);
    if (!numeric.ok) {
      return numeric;
    }
    const prior = bySource.get(value.captureSource);
    if (prior !== undefined && Math.abs(prior - numeric.value) > toleranceAmount) {
      return mes0Fail(
        'VALUE_ROLE_DISAGREEMENT',
        `Repeated ${value.captureSource} actuals for '${requiredName}' disagree.`,
      );
    }
    bySource.set(value.captureSource, numeric.value);
  }

  const sources = [...bySource.entries()];
  for (let i = 0; i < sources.length; i += 1) {
    for (let j = i + 1; j < sources.length; j += 1) {
      const left = sources[i];
      const right = sources[j];
      if (left === undefined || right === undefined) {
        continue;
      }
      if (Math.abs(left[1] - right[1]) > toleranceAmount) {
        return mes0Fail(
          'VALUE_ROLE_DISAGREEMENT',
          `Operator, controller, and calculated actuals for '${requiredName}' disagree; none satisfy the gate.`,
        );
      }
    }
  }

  const accepted = measured[0];
  if (accepted === undefined) {
    return mes0Fail('INCOMPLETE_ACTUAL', `Required actual '${requiredName}' is missing.`);
  }
  return mes0Ok(accepted);
}

export function evaluateMes0TravelerCardinality(
  cardinality: Mes0TravelerCardinality,
  identity: Mes0MaterialIdentity,
): Mes0Result<true> {
  if (cardinality === 'WORK_ORDER_QUANTITY') {
    return mes0Fail(
      'CARDINALITY_VIOLATION',
      'Work-order-quantity travelers are not a MES0 cardinality option.',
    );
  }
  if (cardinality === 'SERIALIZED_UNIT') {
    if (identity.identityKind !== 'SERIALIZED_UNIT' || identity.issuedQuantity !== 1) {
      return mes0Fail(
        'CARDINALITY_VIOLATION',
        'A serialized traveler instance binds exactly one serialized unit.',
      );
    }
    return mes0Ok(true);
  }
  if (identity.identityKind !== 'LOT_CONTROLLED' || identity.issuedQuantity < 1) {
    return mes0Fail(
      'CARDINALITY_VIOLATION',
      'A lot traveler instance binds exactly one lot-controlled identity.',
    );
  }
  return mes0Ok(true);
}

export function evaluateMes0Cs3Composition(
  operationKind: Mes0OperationKind,
  baseline: Mes0ProcessBaselineRef | null,
): Mes0Result<true> {
  if (operationKind === 'COLD_SPRAY') {
    if (baseline?.mode !== 'CS3_COMPOSITION') {
      return mes0Fail(
        'CS3_REFERENCE_MISSING',
        'Cold-spray operations must compose a CS3 envelope, configuration, and run by reference.',
      );
    }
    if (baseline.rewriteCs3 !== false) {
      return mes0Fail('CS3_REWRITE_FORBIDDEN', 'MES0 must not rewrite CS3 history.');
    }
    return mes0Ok(true);
  }
  return mes0Ok(true);
}

export function isLegalMes0OperationTransition(
  from: Mes0OperationState,
  to: Mes0OperationState,
): boolean {
  return MES0_OPERATION_TRANSITIONS[from].includes(to);
}

export function evaluateMes0OperationTransition(
  from: Mes0OperationState,
  to: Mes0OperationState,
  input: {
    mandatory: boolean;
    skipRationale: string | null;
    skipAuthorityPersonId: string | null;
    baselineImpactRef: string | null;
  },
): Mes0Result<true> {
  if (!isLegalMes0OperationTransition(from, to)) {
    return mes0Fail(
      'TRANSITION_NOT_ALLOWED',
      `Operation transition ${from} -> ${to} is not on the MES0 contract.`,
    );
  }
  if (to === 'SKIPPED') {
    if (
      input.mandatory &&
      (input.skipRationale === null ||
        input.skipAuthorityPersonId === null ||
        input.baselineImpactRef === null)
    ) {
      return mes0Fail(
        'MANDATORY_SKIP_UNAUTHORIZED',
        'Skipping a mandatory operation requires authority, rationale, and baseline-impact evaluation.',
      );
    }
  }
  return mes0Ok(true);
}

export function evaluateMes0SharedTerminal(
  previous: Mes0SessionBinding | null,
  next: Mes0SessionBinding,
): Mes0Result<true> {
  if (next.overrideKind === 'BREAK_GLASS') {
    return mes0Fail(
      'BREAK_GLASS_FORBIDDEN',
      'Break-glass is not a MES0 shortcut and cannot satisfy a controlled action.',
    );
  }
  if (next.captureMode === 'OFFLINE') {
    return mes0Fail(
      'OFFLINE_CAPTURE_FORBIDDEN',
      'Offline capture is deferred and fail-closed in MES0.',
    );
  }
  if (previous === null || previous.terminalId !== next.terminalId) {
    return mes0Ok(true);
  }
  if (previous.personId !== next.personId && previous.sessionId === next.sessionId) {
    return mes0Fail(
      'IDENTITY_REUSE',
      'A shared terminal cannot reuse a prior session identity for a different person.',
    );
  }
  return mes0Ok(true);
}

export function evaluateMes0OfflineCapture(captureMode: 'ONLINE' | 'OFFLINE'): Mes0Result<true> {
  if (captureMode === 'OFFLINE') {
    return mes0Fail('OFFLINE_CAPTURE_FORBIDDEN', 'MES0 does not accept offline capture envelopes.');
  }
  return mes0Ok(true);
}

export function evaluateMes0BreakGlass(overrideKind: 'NONE' | 'BREAK_GLASS'): Mes0Result<true> {
  if (overrideKind === 'BREAK_GLASS') {
    return mes0Fail('BREAK_GLASS_FORBIDDEN', 'MES0 has no break-glass authority path.');
  }
  return mes0Ok(true);
}

export function assertOperationIsNotWorkItem(record: {
  kind: string;
  workItemType?: unknown;
  workItemId?: unknown;
}): Mes0Result<true> {
  if (
    record.kind === 'WORK_ITEM' ||
    record.workItemType !== undefined ||
    record.workItemId !== undefined
  ) {
    return mes0Fail(
      'WORK_ITEM_COLLAPSE_FORBIDDEN',
      'Traveler and operation execution records are distinct from WorkItem.',
    );
  }
  return mes0Ok(true);
}

export function assertApprovalEventPrimitive(
  approval: ApprovalEvent | null | undefined,
): Mes0Result<ApprovalEvent> {
  if (approval === null || approval === undefined) {
    return mes0Fail(
      'APPROVAL_PRIMITIVE_MISSING',
      'MES0 buyoffs bind the generic ApprovalEvent; no MES-prefixed approval exists.',
    );
  }
  const parsed = ApprovalEventSchema.safeParse(approval);
  if (!parsed.success) {
    return mes0Fail('APPROVAL_PRIMITIVE_MISSING', 'Buyoff approval is not a valid ApprovalEvent.');
  }
  return mes0Ok(parsed.data);
}

export function evaluateMes0Independence(
  existing: readonly Mes0BuyoffRecord[],
  candidate: Mes0BuyoffRecord,
): Mes0Result<true> {
  const conflict = existing.find(
    (buyoff) =>
      buyoff.operationInstanceId === candidate.operationInstanceId &&
      buyoff.actorPersonId === candidate.actorPersonId &&
      buyoff.role !== candidate.role,
  );
  if (conflict) {
    return mes0Fail(
      'INDEPENDENCE_VIOLATION',
      'The same person cannot occupy distinct buyoff roles on one operation.',
    );
  }
  return mes0Ok(true);
}

export type Mes0QuantityLedger = {
  remaining: Record<string, number>;
  issued: Record<string, number>;
  consumed: Record<string, number>;
  transferred: Record<string, number>;
  scrapped: Record<string, number>;
  quarantined: Record<string, number>;
  consumedSerials: string[];
};

export function createMes0QuantityLedger(
  identities: readonly Mes0MaterialIdentity[],
): Mes0QuantityLedger {
  const remaining: Record<string, number> = {};
  const issued: Record<string, number> = {};
  const consumed: Record<string, number> = {};
  const transferred: Record<string, number> = {};
  const scrapped: Record<string, number> = {};
  const quarantined: Record<string, number> = {};
  const consumedSerials: string[] = [];
  for (const identity of identities) {
    remaining[identity.id] = identity.remainingQuantity;
    issued[identity.id] = identity.issuedQuantity;
    consumed[identity.id] = identity.issuedQuantity - identity.remainingQuantity;
    transferred[identity.id] = 0;
    scrapped[identity.id] = 0;
    quarantined[identity.id] = 0;
    if (identity.identityKind === 'SERIALIZED_UNIT' && (consumed[identity.id] ?? 0) > 0) {
      consumedSerials.push(identity.id);
    }
  }
  return {
    remaining,
    issued,
    consumed,
    transferred,
    scrapped,
    quarantined,
    consumedSerials,
  };
}

function addMes0IdentityToLedger(
  ledger: Mes0QuantityLedger,
  identity: Mes0MaterialIdentity,
): Mes0QuantityLedger {
  const consumedAtSeed = identity.issuedQuantity - identity.remainingQuantity;
  return {
    remaining: { ...ledger.remaining, [identity.id]: identity.remainingQuantity },
    issued: { ...ledger.issued, [identity.id]: identity.issuedQuantity },
    consumed: { ...ledger.consumed, [identity.id]: consumedAtSeed },
    transferred: { ...ledger.transferred, [identity.id]: 0 },
    scrapped: { ...ledger.scrapped, [identity.id]: 0 },
    quarantined: { ...ledger.quarantined, [identity.id]: 0 },
    consumedSerials:
      identity.identityKind === 'SERIALIZED_UNIT' && consumedAtSeed > 0
        ? [...ledger.consumedSerials, identity.id]
        : [...ledger.consumedSerials],
  };
}

export function evaluateMes0Genealogy(
  ledger: Mes0QuantityLedger,
  identities: Readonly<Record<string, Mes0MaterialIdentity>>,
  event: Mes0GenealogyEvent,
): Mes0Result<Mes0QuantityLedger> {
  if (event.erpInventoryDecrement !== false) {
    return mes0Fail('ERP_WRITE_FORBIDDEN', 'Genealogy is a quality record, not an ERP decrement.');
  }
  const next: Mes0QuantityLedger = {
    remaining: { ...ledger.remaining },
    issued: { ...ledger.issued },
    consumed: { ...ledger.consumed },
    transferred: { ...ledger.transferred },
    scrapped: { ...ledger.scrapped },
    quarantined: { ...ledger.quarantined },
    consumedSerials: [...ledger.consumedSerials],
  };

  const requireIdentity = (id: string | null): Mes0Result<Mes0MaterialIdentity> => {
    if (id === null) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Genealogy event is missing a required identity.');
    }
    const identity = identities[id];
    if (identity === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', `Identity ${id} is not on the MES0 allowlist.`);
    }
    return mes0Ok(identity);
  };

  const requireQuantityUnit = (identity: Mes0MaterialIdentity): Mes0Result<true> => {
    if (identity.quantityUnit !== event.quantityUnit) {
      return mes0Fail(
        'INCOMPATIBLE_UNITS',
        `Genealogy quantity unit '${event.quantityUnit}' does not match identity unit '${identity.quantityUnit}'.`,
      );
    }
    return mes0Ok(true);
  };

  const requireSerializedQuantity = (identity: Mes0MaterialIdentity): Mes0Result<true> => {
    if (identity.identityKind === 'SERIALIZED_UNIT' && event.quantity !== 1) {
      return mes0Fail(
        'CARDINALITY_VIOLATION',
        'A serialized identity can participate in exactly one unit quantity.',
      );
    }
    return mes0Ok(true);
  };

  if (event.edgeType === 'ISSUE') {
    const descendant = requireIdentity(event.descendantIdentityId);
    if (!descendant.ok) {
      return descendant;
    }
    const unit = requireQuantityUnit(descendant.value);
    if (!unit.ok) {
      return unit;
    }
    const serialized = requireSerializedQuantity(descendant.value);
    if (!serialized.ok) {
      return serialized;
    }
    if (
      descendant.value.identityKind === 'SERIALIZED_UNIT' &&
      (next.issued[descendant.value.id] ?? 0) > 0
    ) {
      return mes0Fail('CARDINALITY_VIOLATION', 'A serialized identity can only be issued once.');
    }
    next.issued[descendant.value.id] = (next.issued[descendant.value.id] ?? 0) + event.quantity;
    next.remaining[descendant.value.id] =
      (next.remaining[descendant.value.id] ?? 0) + event.quantity;
    return mes0Ok(next);
  }

  if (event.edgeType === 'CONSUME' || event.edgeType === 'ASSEMBLE') {
    const ancestor = requireIdentity(event.ancestorIdentityId);
    if (!ancestor.ok) {
      return ancestor;
    }
    const unit = requireQuantityUnit(ancestor.value);
    if (!unit.ok) {
      return unit;
    }
    const serialized = requireSerializedQuantity(ancestor.value);
    if (!serialized.ok) {
      return serialized;
    }
    if ((next.quarantined[ancestor.value.id] ?? 0) > 0) {
      return mes0Fail('SCRAPPED_IDENTITY', 'Quarantined identity cannot be consumed or assembled.');
    }
    if ((next.scrapped[ancestor.value.id] ?? 0) > 0) {
      return mes0Fail('SCRAPPED_IDENTITY', 'Scrapped identity cannot be consumed or assembled.');
    }
    if (
      ancestor.value.identityKind === 'SERIALIZED_UNIT' &&
      next.consumedSerials.includes(ancestor.value.id)
    ) {
      return mes0Fail('DOUBLE_CONSUME', 'A serialized unit cannot be consumed twice.');
    }
    const remaining = next.remaining[ancestor.value.id] ?? 0;
    if (remaining <= 0) {
      return mes0Fail('UNISSUED_IDENTITY', 'Unissued or depleted identity cannot be consumed.');
    }
    if (event.quantity > remaining) {
      return mes0Fail('QUANTITY_CONSERVATION', 'Consume cannot exceed remaining quantity.');
    }
    next.remaining[ancestor.value.id] = remaining - event.quantity;
    next.consumed[ancestor.value.id] = (next.consumed[ancestor.value.id] ?? 0) + event.quantity;
    if (ancestor.value.identityKind === 'SERIALIZED_UNIT') {
      next.consumedSerials.push(ancestor.value.id);
    }
    if (event.edgeType === 'ASSEMBLE') {
      const descendant = requireIdentity(event.descendantIdentityId);
      if (!descendant.ok) {
        return descendant;
      }
      if (descendant.value.id === ancestor.value.id) {
        return mes0Fail(
          'QUANTITY_CONSERVATION',
          'Assemble cannot use the same identity as both source and result.',
        );
      }
    }
    return mes0Ok(next);
  }

  if (event.edgeType === 'SPLIT') {
    const ancestor = requireIdentity(event.ancestorIdentityId);
    const descendant = requireIdentity(event.descendantIdentityId);
    if (!ancestor.ok) {
      return ancestor;
    }
    if (!descendant.ok) {
      return descendant;
    }
    const ancestorUnit = requireQuantityUnit(ancestor.value);
    if (!ancestorUnit.ok) {
      return ancestorUnit;
    }
    if (ancestor.value.quantityUnit !== descendant.value.quantityUnit) {
      return mes0Fail(
        'INCOMPATIBLE_UNITS',
        'Split parent and child identities must use the same quantity unit.',
      );
    }
    if (ancestor.value.id === descendant.value.id) {
      return mes0Fail(
        'QUANTITY_CONSERVATION',
        'Split cannot use the same identity as parent and child.',
      );
    }
    const serialized = requireSerializedQuantity(ancestor.value);
    if (!serialized.ok) {
      return serialized;
    }
    const serializedDescendant = requireSerializedQuantity(descendant.value);
    if (!serializedDescendant.ok) {
      return serializedDescendant;
    }
    const remaining = next.remaining[ancestor.value.id] ?? 0;
    if (event.quantity > remaining) {
      return mes0Fail('QUANTITY_CONSERVATION', 'Split cannot exceed remaining parent quantity.');
    }
    next.remaining[ancestor.value.id] = remaining - event.quantity;
    next.transferred[ancestor.value.id] =
      (next.transferred[ancestor.value.id] ?? 0) + event.quantity;
    next.issued[descendant.value.id] = (next.issued[descendant.value.id] ?? 0) + event.quantity;
    next.remaining[descendant.value.id] =
      (next.remaining[descendant.value.id] ?? 0) + event.quantity;
    return mes0Ok(next);
  }

  if (event.edgeType === 'MERGE') {
    const ancestor = requireIdentity(event.ancestorIdentityId);
    const descendant = requireIdentity(event.descendantIdentityId);
    if (!ancestor.ok) {
      return ancestor;
    }
    if (!descendant.ok) {
      return descendant;
    }
    const ancestorUnit = requireQuantityUnit(ancestor.value);
    if (!ancestorUnit.ok) {
      return ancestorUnit;
    }
    if (ancestor.value.quantityUnit !== descendant.value.quantityUnit) {
      return mes0Fail(
        'INCOMPATIBLE_UNITS',
        'Merge parent and child identities must use the same quantity unit.',
      );
    }
    if (ancestor.value.id === descendant.value.id) {
      return mes0Fail(
        'QUANTITY_CONSERVATION',
        'Merge cannot use the same identity as parent and child.',
      );
    }
    const serialized = requireSerializedQuantity(ancestor.value);
    if (!serialized.ok) {
      return serialized;
    }
    const serializedDescendant = requireSerializedQuantity(descendant.value);
    if (!serializedDescendant.ok) {
      return serializedDescendant;
    }
    const remaining = next.remaining[ancestor.value.id] ?? 0;
    if (event.quantity > remaining) {
      return mes0Fail('QUANTITY_CONSERVATION', 'Merge cannot exceed remaining child quantity.');
    }
    next.remaining[ancestor.value.id] = remaining - event.quantity;
    next.transferred[ancestor.value.id] =
      (next.transferred[ancestor.value.id] ?? 0) + event.quantity;
    next.remaining[descendant.value.id] =
      (next.remaining[descendant.value.id] ?? 0) + event.quantity;
    next.issued[descendant.value.id] = (next.issued[descendant.value.id] ?? 0) + event.quantity;
    return mes0Ok(next);
  }

  if (event.edgeType === 'SCRAP_QTY' || event.edgeType === 'QUARANTINE') {
    const ancestor = requireIdentity(event.ancestorIdentityId);
    if (!ancestor.ok) {
      return ancestor;
    }
    const unit = requireQuantityUnit(ancestor.value);
    if (!unit.ok) {
      return unit;
    }
    const serialized = requireSerializedQuantity(ancestor.value);
    if (!serialized.ok) {
      return serialized;
    }
    const remaining = next.remaining[ancestor.value.id] ?? 0;
    if (event.quantity > remaining) {
      return mes0Fail(
        'QUANTITY_CONSERVATION',
        'Scrap or quarantine cannot exceed remaining quantity.',
      );
    }
    next.remaining[ancestor.value.id] = remaining - event.quantity;
    if (event.edgeType === 'SCRAP_QTY') {
      next.scrapped[ancestor.value.id] = (next.scrapped[ancestor.value.id] ?? 0) + event.quantity;
    } else {
      next.quarantined[ancestor.value.id] =
        (next.quarantined[ancestor.value.id] ?? 0) + event.quantity;
    }
    return mes0Ok(next);
  }

  if (event.edgeType === 'TRANSFORM') {
    const ancestor = requireIdentity(event.ancestorIdentityId);
    const descendant = requireIdentity(event.descendantIdentityId);
    if (!ancestor.ok) {
      return ancestor;
    }
    if (!descendant.ok) {
      return descendant;
    }
    if (ancestor.value.id === descendant.value.id) {
      return mes0Fail(
        'QUANTITY_CONSERVATION',
        'Transform cannot use the same identity as parent and child.',
      );
    }
    const serialized = requireSerializedQuantity(descendant.value);
    if (!serialized.ok) {
      return serialized;
    }
    const remaining = next.remaining[ancestor.value.id] ?? 0;
    if (event.quantity > remaining) {
      return mes0Fail('QUANTITY_CONSERVATION', 'Transform cannot exceed remaining quantity.');
    }
    next.remaining[ancestor.value.id] = remaining - event.quantity;
    next.transferred[ancestor.value.id] =
      (next.transferred[ancestor.value.id] ?? 0) + event.quantity;
    next.issued[descendant.value.id] = (next.issued[descendant.value.id] ?? 0) + event.quantity;
    next.remaining[descendant.value.id] =
      (next.remaining[descendant.value.id] ?? 0) + event.quantity;
    return mes0Ok(next);
  }

  return mes0Fail('TRANSITION_NOT_ALLOWED', `Unsupported genealogy edge ${event.edgeType}.`);
}

export function assertQuantityConservation(
  ledger: Mes0QuantityLedger,
  identityId: string,
): Mes0Result<true> {
  const issued = ledger.issued[identityId] ?? 0;
  const remaining = ledger.remaining[identityId] ?? 0;
  const consumed = ledger.consumed[identityId] ?? 0;
  const transferred = ledger.transferred[identityId] ?? 0;
  const scrapped = ledger.scrapped[identityId] ?? 0;
  const quarantined = ledger.quarantined[identityId] ?? 0;
  if (remaining < 0 || consumed < 0 || transferred < 0 || scrapped < 0 || quarantined < 0) {
    return mes0Fail('QUANTITY_CONSERVATION', 'Quantity ledger cannot go negative.');
  }
  if (issued !== remaining + consumed + transferred + scrapped + quarantined) {
    return mes0Fail(
      'QUANTITY_CONSERVATION',
      'Issued quantity must equal remaining plus consumed, transferred, scrapped, and quarantined.',
    );
  }
  return mes0Ok(true);
}

export type Mes0World = {
  contractVersion: typeof MES0_CONTRACT_VERSION;
  organizationId: string;
  projectId: string;
  travelerDefinitions: Record<string, Mes0TravelerDefinition>;
  travelerInstances: Record<string, Mes0TravelerInstance>;
  operationInstances: Record<string, Mes0OperationInstance>;
  identities: Record<string, Mes0MaterialIdentity>;
  actuals: Mes0ProcessValue[];
  transitions: Mes0OperationTransition[];
  buyoffs: Mes0BuyoffRecord[];
  genealogy: Mes0GenealogyEvent[];
  ncrs: Mes0NcrRecord[];
  adapterObservations: Mes0AdapterObservation[];
  terminalSessions: Record<string, Mes0SessionBinding>;
  ledger: Mes0QuantityLedger;
  idempotencyKeys: string[];
};

export function createEmptyMes0World(organizationId: string, projectId: string): Mes0World {
  return {
    contractVersion: MES0_CONTRACT_VERSION,
    organizationId,
    projectId,
    travelerDefinitions: {},
    travelerInstances: {},
    operationInstances: {},
    identities: {},
    actuals: [],
    transitions: [],
    buyoffs: [],
    genealogy: [],
    ncrs: [],
    adapterObservations: [],
    terminalSessions: {},
    ledger: createMes0QuantityLedger([]),
    idempotencyKeys: [],
  };
}

export const Mes0EventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('SEED_IDENTITY'),
    identity: Mes0MaterialIdentitySchema,
  }),
  z.object({
    kind: z.literal('SEED_TRAVELER_DEFINITION'),
    definition: Mes0TravelerDefinitionSchema,
  }),
  z.object({
    kind: z.literal('OPEN_TRAVELER_INSTANCE'),
    instance: Mes0TravelerInstanceSchema,
    identityId: z.uuid(),
  }),
  z.object({
    kind: z.literal('SEED_OPERATION_INSTANCE'),
    instance: Mes0OperationInstanceSchema,
  }),
  z.object({
    kind: z.literal('TRANSITION_OPERATION'),
    transition: Mes0OperationTransitionSchema,
    mandatory: z.boolean(),
  }),
  z.object({
    kind: z.literal('CAPTURE_ACTUAL'),
    actual: Mes0ProcessValueSchema,
  }),
  z.object({
    kind: z.literal('RECORD_BUYOFF'),
    buyoff: Mes0BuyoffRecordSchema,
    approval: ApprovalEventSchema,
  }),
  z.object({
    kind: z.literal('RECORD_GENEALOGY'),
    event: Mes0GenealogyEventSchema,
  }),
  z.object({
    kind: z.literal('RAISE_NCR'),
    ncr: Mes0NcrRecordSchema,
  }),
  z.object({
    kind: z.literal('RECORD_ADAPTER_OBSERVATION'),
    observation: Mes0AdapterObservationSchema,
  }),
]);
export type Mes0Event = z.infer<typeof Mes0EventSchema>;

function cloneWorld(world: Mes0World): Mes0World {
  return structuredClone(world);
}

function bindSession(world: Mes0World, session: Mes0SessionBinding): Mes0Result<Mes0World> {
  const scoped = evaluateMes0BreakGlass(session.overrideKind);
  if (!scoped.ok) {
    return scoped;
  }
  const offline = evaluateMes0OfflineCapture(session.captureMode);
  if (!offline.ok) {
    return offline;
  }
  const previous = world.terminalSessions[session.terminalId] ?? null;
  const terminal = evaluateMes0SharedTerminal(previous, session);
  if (!terminal.ok) {
    return terminal;
  }
  const next = cloneWorld(world);
  next.terminalSessions[session.terminalId] = session;
  return mes0Ok(next);
}

export function applyMes0Event(world: Mes0World, event: Mes0Event): Mes0Result<Mes0World> {
  const parsedEvent = Mes0EventSchema.safeParse(event);
  if (!parsedEvent.success) {
    return mes0Fail(
      'ADAPTER_MALFORMED',
      parsedEvent.error.issues[0]?.message ?? 'Malformed MES0 event.',
    );
  }
  const nextEvent = parsedEvent.data;

  if (nextEvent.kind === 'SEED_IDENTITY') {
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, nextEvent.identity);
    if (!scope.ok) {
      return scope;
    }
    const visibility = evaluateMes0Visibility(nextEvent.identity.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    if (world.identities[nextEvent.identity.id] !== undefined) {
      return mes0Fail('IDENTITY_REUSE', 'An identity record is immutable and cannot be reseeded.');
    }
    const next = cloneWorld(world);
    next.identities[nextEvent.identity.id] = nextEvent.identity;
    next.ledger = addMes0IdentityToLedger(next.ledger, nextEvent.identity);
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'SEED_TRAVELER_DEFINITION') {
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, nextEvent.definition);
    if (!scope.ok) {
      return scope;
    }
    if (nextEvent.definition.cardinality === 'WORK_ORDER_QUANTITY') {
      return mes0Fail('CARDINALITY_VIOLATION', 'Work-order-quantity travelers are rejected.');
    }
    const visibility = evaluateMes0Visibility(nextEvent.definition.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    if (world.travelerDefinitions[nextEvent.definition.id] !== undefined) {
      return mes0Fail(
        'IDENTITY_REUSE',
        'A traveler definition revision is immutable and cannot be reseeded.',
      );
    }
    const sequences = nextEvent.definition.operations.map((operation) => operation.sequence);
    if (new Set(sequences).size !== sequences.length) {
      return mes0Fail('CARDINALITY_VIOLATION', 'Operation sequences on a traveler must be unique.');
    }
    for (const operation of nextEvent.definition.operations) {
      const cs3 = evaluateMes0Cs3Composition(operation.operationKind, operation.processBaseline);
      if (!cs3.ok) {
        return cs3;
      }
    }
    const operationIds = nextEvent.definition.operations.map((operation) => operation.id);
    if (new Set(operationIds).size !== operationIds.length) {
      return mes0Fail('CARDINALITY_VIOLATION', 'Operation definition ids must be unique.');
    }
    const sequenceSet = new Set(sequences);
    for (const operation of nextEvent.definition.operations) {
      if (operation.predecessorSequences.some((predecessor) => !sequenceSet.has(predecessor))) {
        return mes0Fail(
          'CARDINALITY_VIOLATION',
          'An operation predecessor must refer to an operation on the same traveler.',
        );
      }
    }
    const next = cloneWorld(world);
    next.travelerDefinitions[nextEvent.definition.id] = nextEvent.definition;
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'OPEN_TRAVELER_INSTANCE') {
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, nextEvent.instance);
    if (!scope.ok) {
      return scope;
    }
    const notWorkItem = assertOperationIsNotWorkItem(nextEvent.instance);
    if (!notWorkItem.ok) {
      return notWorkItem;
    }
    const visibility = evaluateMes0Visibility(nextEvent.instance.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    if (world.travelerInstances[nextEvent.instance.id] !== undefined) {
      return mes0Fail('IDENTITY_REUSE', 'A traveler instance is immutable and cannot be reopened.');
    }
    if (nextEvent.instance.state !== 'OPEN') {
      return mes0Fail(
        'TRANSITION_NOT_ALLOWED',
        'A traveler instance must be opened in OPEN state.',
      );
    }
    const definition = world.travelerDefinitions[nextEvent.instance.definitionId];
    if (definition === undefined || definition.revision !== nextEvent.instance.definitionRevision) {
      return mes0Fail(
        'UNKNOWN_IDENTITY',
        'Traveler instance must bind an existing definition revision.',
      );
    }
    if (definition.state !== 'RELEASED') {
      return mes0Fail('GATE_OPEN_ITEM', 'A traveler instance must bind a released definition.');
    }
    const identity = world.identities[nextEvent.identityId];
    if (identity === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Traveler instance identity is unknown.');
    }
    const cardinality = evaluateMes0TravelerCardinality(nextEvent.instance.cardinality, identity);
    if (!cardinality.ok) {
      return cardinality;
    }
    if (definition.cardinality !== nextEvent.instance.cardinality) {
      return mes0Fail(
        'CARDINALITY_VIOLATION',
        'Traveler instance cardinality must match its definition.',
      );
    }
    const bound = Object.values(world.travelerInstances).find(
      (instance) => instance.boundIdentityId === identity.id,
    );
    if (bound !== undefined) {
      return mes0Fail(
        'CARDINALITY_VIOLATION',
        'An identity cannot be bound to two traveler instances.',
      );
    }
    const next = cloneWorld(world);
    next.travelerInstances[nextEvent.instance.id] = nextEvent.instance;
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'SEED_OPERATION_INSTANCE') {
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, nextEvent.instance);
    if (!scope.ok) {
      return scope;
    }
    const notWorkItem = assertOperationIsNotWorkItem(nextEvent.instance);
    if (!notWorkItem.ok) {
      return notWorkItem;
    }
    const visibility = evaluateMes0Visibility(nextEvent.instance.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    if (world.operationInstances[nextEvent.instance.id] !== undefined) {
      return mes0Fail(
        'IDENTITY_REUSE',
        'An operation instance is immutable and cannot be reseeded.',
      );
    }
    if (nextEvent.instance.state !== 'PLANNED') {
      return mes0Fail(
        'TRANSITION_NOT_ALLOWED',
        'An operation instance must be seeded in PLANNED state.',
      );
    }
    const traveler = world.travelerInstances[nextEvent.instance.travelerInstanceId];
    if (traveler === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Operation instance is missing its traveler instance.');
    }
    if (traveler.state === 'SCRAPPED') {
      return mes0Fail(
        'SCRAPPED_IDENTITY',
        'Scrapped traveler instances cannot receive operations.',
      );
    }
    const definition = world.travelerDefinitions[traveler.definitionId];
    const operationDefinition = definition?.operations.find(
      (candidate) => candidate.id === nextEvent.instance.definitionId,
    );
    if (
      definition === undefined ||
      operationDefinition === undefined ||
      operationDefinition.sequence !== nextEvent.instance.sequence ||
      operationDefinition.operationKind !== nextEvent.instance.operationKind ||
      hashCanonicalJson(operationDefinition.processBaseline) !==
        hashCanonicalJson(nextEvent.instance.processBaseline)
    ) {
      return mes0Fail(
        'UNKNOWN_IDENTITY',
        'Operation instance must bind a definition on its traveler with matching sequence and kind.',
      );
    }
    const lineageReferences = [
      ['rework', nextEvent.instance.reworkOfOperationInstanceId],
      ['repair', nextEvent.instance.repairOfOperationInstanceId],
    ] as const;
    const populatedLineageReferences = lineageReferences.filter(
      (reference): reference is readonly ['rework' | 'repair', string] => reference[1] !== null,
    );
    if (populatedLineageReferences.length > 1) {
      return mes0Fail(
        'CARDINALITY_VIOLATION',
        'An operation instance cannot be both rework and repair of another instance.',
      );
    }
    for (const [lineageKind, sourceId] of populatedLineageReferences) {
      if (sourceId === nextEvent.instance.id) {
        return mes0Fail(
          'TRANSITION_NOT_ALLOWED',
          'An operation instance cannot use itself as a rework or repair source.',
        );
      }
      const source = world.operationInstances[sourceId];
      if (source === undefined) {
        return mes0Fail(
          'UNKNOWN_IDENTITY',
          `${lineageKind} source operation ${sourceId} is not on the traveler history.`,
        );
      }
      if (source.travelerInstanceId !== nextEvent.instance.travelerInstanceId) {
        return mes0Fail(
          'SCOPE_MISMATCH',
          `${lineageKind} source operation must belong to the same traveler instance.`,
        );
      }
      if (source.state !== 'COMPLETE') {
        return mes0Fail(
          'TRANSITION_NOT_ALLOWED',
          `${lineageKind} source operation must be COMPLETE before a new cycle is seeded.`,
        );
      }
      if (
        source.definitionId !== nextEvent.instance.definitionId ||
        source.sequence !== nextEvent.instance.sequence ||
        source.operationKind !== nextEvent.instance.operationKind ||
        nextEvent.instance.executionCycle !== source.executionCycle + 1
      ) {
        return mes0Fail(
          'CARDINALITY_VIOLATION',
          `${lineageKind} operation must preserve definition, sequence, kind, and cycle lineage.`,
        );
      }
    }
    if (populatedLineageReferences.length > 0 && nextEvent.instance.ncrId === null) {
      return mes0Fail(
        'UNKNOWN_IDENTITY',
        'A rework or repair operation must cite its existing NCR.',
      );
    }
    if (populatedLineageReferences.length === 0 && nextEvent.instance.executionCycle !== 1) {
      return mes0Fail(
        'CARDINALITY_VIOLATION',
        'An initial operation instance must begin at execution cycle 1.',
      );
    }
    if (
      nextEvent.instance.ncrId !== null &&
      world.ncrs.every((candidate) => candidate.id !== nextEvent.instance.ncrId)
    ) {
      return mes0Fail(
        'UNKNOWN_IDENTITY',
        'An operation NCR reference must bind an existing NCR record.',
      );
    }
    const duplicateSequence = Object.values(world.operationInstances).some(
      (candidate) =>
        candidate.travelerInstanceId === nextEvent.instance.travelerInstanceId &&
        candidate.sequence === nextEvent.instance.sequence &&
        candidate.id !== nextEvent.instance.id &&
        nextEvent.instance.reworkOfOperationInstanceId === null &&
        nextEvent.instance.repairOfOperationInstanceId === null,
    );
    if (duplicateSequence) {
      return mes0Fail(
        'CARDINALITY_VIOLATION',
        'A traveler cannot have two initial operation instances at one sequence.',
      );
    }
    const cs3 = evaluateMes0Cs3Composition(
      nextEvent.instance.operationKind,
      nextEvent.instance.processBaseline,
    );
    if (!cs3.ok) {
      return cs3;
    }
    const next = cloneWorld(world);
    next.operationInstances[nextEvent.instance.id] = nextEvent.instance;
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'TRANSITION_OPERATION') {
    const transition = nextEvent.transition;
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, transition);
    if (!scope.ok) {
      return scope;
    }
    const commitTime = evaluateMes0CommitTime(transition.commitTime);
    if (!commitTime.ok) {
      return commitTime;
    }
    const sessionWorld = bindSession(world, transition.session);
    if (!sessionWorld.ok) {
      return sessionWorld;
    }
    const operation = sessionWorld.value.operationInstances[transition.operationInstanceId];
    if (operation === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Operation instance is unknown.');
    }
    if (operation.state !== transition.fromState) {
      return mes0Fail(
        'TRANSITION_NOT_ALLOWED',
        'Append-only transition from-state must match the current operation state.',
      );
    }
    const traveler = sessionWorld.value.travelerInstances[operation.travelerInstanceId];
    const travelerDefinition =
      traveler === undefined
        ? undefined
        : sessionWorld.value.travelerDefinitions[traveler.definitionId];
    const operationDefinition = travelerDefinition?.operations.find(
      (candidate) => candidate.id === operation.definitionId,
    );
    if (operationDefinition === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Operation transition is missing its definition.');
    }
    if (nextEvent.mandatory !== operationDefinition.mandatory) {
      return mes0Fail(
        'GATE_OPEN_ITEM',
        'Operation transition cannot override the mandatory flag on its definition.',
      );
    }
    if (sessionWorld.value.transitions.some((candidate) => candidate.id === transition.id)) {
      return mes0Fail('IDENTITY_REUSE', 'An operation transition id cannot be reused.');
    }
    const legality = evaluateMes0OperationTransition(transition.fromState, transition.toState, {
      mandatory: operationDefinition.mandatory,
      skipRationale: transition.skipRationale,
      skipAuthorityPersonId: transition.skipAuthorityPersonId,
      baselineImpactRef: transition.baselineImpactRef,
    });
    if (!legality.ok) {
      return legality;
    }
    if (transition.toState === 'IN_PROGRESS') {
      const travelerOps = Object.values(sessionWorld.value.operationInstances).filter(
        (candidate) => candidate.travelerInstanceId === operation.travelerInstanceId,
      );
      const predecessors = operationDefinition.predecessorSequences.map((sequence) =>
        travelerOps.find((candidate) => candidate.sequence === sequence),
      );
      for (const predecessor of predecessors) {
        if (predecessor === undefined || !['COMPLETE', 'SKIPPED'].includes(predecessor.state)) {
          return mes0Fail(
            'PREDECESSOR_INCOMPLETE',
            'An operation cannot start before its predecessors are complete or authorized-skipped.',
          );
        }
      }
    }
    const next = sessionWorld.value;
    const updated = { ...operation, state: transition.toState };
    next.operationInstances[operation.id] = updated;
    next.transitions.push(transition);
    const updatedTraveler = next.travelerInstances[operation.travelerInstanceId];
    if (updatedTraveler !== undefined && transition.toState === 'HELD') {
      next.travelerInstances[updatedTraveler.id] = { ...updatedTraveler, state: 'HELD' };
    }
    if (updatedTraveler !== undefined && transition.toState === 'STOPPED') {
      next.travelerInstances[updatedTraveler.id] = { ...updatedTraveler, state: 'STOPPED' };
    }
    if (
      updatedTraveler !== undefined &&
      transition.toState === 'IN_PROGRESS' &&
      updatedTraveler.state !== 'SCRAPPED'
    ) {
      next.travelerInstances[updatedTraveler.id] = { ...updatedTraveler, state: 'IN_PROGRESS' };
    }
    if (updatedTraveler !== undefined && transition.toState === 'COMPLETE') {
      const definition = next.travelerDefinitions[updatedTraveler.definitionId];
      const travelerOperations = Object.values(next.operationInstances).filter(
        (candidate) => candidate.travelerInstanceId === updatedTraveler.id,
      );
      if (
        definition !== undefined &&
        travelerOperations.length >= definition.operations.length &&
        travelerOperations.every((candidate) => ['COMPLETE', 'SKIPPED'].includes(candidate.state))
      ) {
        next.travelerInstances[updatedTraveler.id] = {
          ...updatedTraveler,
          state: 'COMPLETE',
        };
      }
    }
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'CAPTURE_ACTUAL') {
    const actual = nextEvent.actual;
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, actual);
    if (!scope.ok) {
      return scope;
    }
    const visibility = evaluateMes0Visibility(actual.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    const clock = evaluateMes0Clock(actual.commitTime, actual.sampleTime);
    if (!clock.ok) {
      return clock;
    }
    if (actual.valueRole === 'MEASURED_ACTUAL' && actual.captureSource === 'UNKNOWN') {
      return mes0Fail('UNKNOWN_ACTUAL', 'Unknown actuals cannot satisfy a gate.');
    }
    const operation = world.operationInstances[actual.operationInstanceId];
    if (operation === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Actual is not bound to an operation instance.');
    }
    if (!['IN_PROGRESS', 'COMPLETE'].includes(operation.state)) {
      return mes0Fail(
        'TRANSITION_NOT_ALLOWED',
        'Process actuals can only be captured while an operation is executing or after completion.',
      );
    }
    if (world.actuals.some((candidate) => candidate.id === actual.id)) {
      return mes0Fail('IDENTITY_REUSE', 'A process actual id cannot be reused.');
    }
    const next = cloneWorld(world);
    next.actuals.push(actual);
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'RECORD_BUYOFF') {
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, nextEvent.buyoff);
    if (!scope.ok) {
      return scope;
    }
    const visibility = evaluateMes0Visibility(nextEvent.buyoff.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    const commitTime = evaluateMes0CommitTime(nextEvent.buyoff.commitTime);
    if (!commitTime.ok) {
      return commitTime;
    }
    const operation = world.operationInstances[nextEvent.buyoff.operationInstanceId];
    if (operation === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Buyoff is not bound to an operation instance.');
    }
    if (!['IN_PROGRESS', 'COMPLETE'].includes(operation.state)) {
      return mes0Fail(
        'TRANSITION_NOT_ALLOWED',
        'Buyoffs can only be recorded while an operation is executing or after completion.',
      );
    }
    if (
      operation.organizationId !== nextEvent.buyoff.organizationId ||
      operation.projectId !== nextEvent.buyoff.projectId
    ) {
      return mes0Fail(
        'SCOPE_MISMATCH',
        'Buyoff and operation must share organization and project scope.',
      );
    }
    const definition = Object.values(world.travelerDefinitions)
      .flatMap((traveler) => traveler.operations)
      .find((candidate) => candidate.id === operation.definitionId);
    if (
      definition === undefined ||
      !definition.requiredBuyoffRoles.includes(nextEvent.buyoff.role)
    ) {
      return mes0Fail('GATE_OPEN_ITEM', 'Buyoff role is not required by the operation definition.');
    }
    if (world.buyoffs.some((candidate) => candidate.id === nextEvent.buyoff.id)) {
      return mes0Fail('IDENTITY_REUSE', 'A buyoff id cannot be reused.');
    }
    if (
      world.buyoffs.some(
        (candidate) => candidate.approvalEventId === nextEvent.buyoff.approvalEventId,
      )
    ) {
      return mes0Fail('IDENTITY_REUSE', 'An ApprovalEvent cannot authorize two buyoff records.');
    }
    if (
      world.buyoffs.some(
        (candidate) =>
          candidate.operationInstanceId === nextEvent.buyoff.operationInstanceId &&
          candidate.role === nextEvent.buyoff.role,
      )
    ) {
      return mes0Fail('IDENTITY_REUSE', 'An operation role can have only one immutable buyoff.');
    }
    const approval = assertApprovalEventPrimitive(nextEvent.approval);
    if (!approval.ok) {
      return approval;
    }
    if (approval.value.id !== nextEvent.buyoff.approvalEventId) {
      return mes0Fail('APPROVAL_PRIMITIVE_MISSING', 'Buyoff must cite its ApprovalEvent id.');
    }
    if (approval.value.actorPersonId !== nextEvent.buyoff.actorPersonId) {
      return mes0Fail('INDEPENDENCE_VIOLATION', 'Buyoff actor must match the ApprovalEvent actor.');
    }
    if (
      nextEvent.buyoff.session.personId !== nextEvent.buyoff.actorPersonId ||
      nextEvent.buyoff.session.sessionId !== nextEvent.buyoff.actorSessionId
    ) {
      return mes0Fail('INDEPENDENCE_VIOLATION', 'Buyoff session must bind its actor identity.');
    }
    if (
      approval.value.organizationId !== nextEvent.buyoff.organizationId ||
      approval.value.targetType !== 'MES0_OPERATION_INSTANCE' ||
      approval.value.targetId !== nextEvent.buyoff.operationInstanceId ||
      approval.value.decision !== 'APPROVE' ||
      approval.value.actorSessionId !== nextEvent.buyoff.actorSessionId ||
      approval.value.targetRevision !== operation.executionCycle
    ) {
      return mes0Fail(
        'APPROVAL_PRIMITIVE_MISSING',
        'Buyoff ApprovalEvent must approve this operation execution in the same scope and session.',
      );
    }
    const sessionWorld = bindSession(world, nextEvent.buyoff.session);
    if (!sessionWorld.ok) {
      return sessionWorld;
    }
    const independence = evaluateMes0Independence(sessionWorld.value.buyoffs, nextEvent.buyoff);
    if (!independence.ok) {
      return independence;
    }
    const next = sessionWorld.value;
    next.buyoffs.push(nextEvent.buyoff);
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'RECORD_GENEALOGY') {
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, nextEvent.event);
    if (!scope.ok) {
      return scope;
    }
    const visibility = evaluateMes0Visibility(nextEvent.event.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    const commitTime = evaluateMes0CommitTime(nextEvent.event.commitTime);
    if (!commitTime.ok) {
      return commitTime;
    }
    if (world.genealogy.some((candidate) => candidate.id === nextEvent.event.id)) {
      return mes0Fail('IDENTITY_REUSE', 'A genealogy event id cannot be reused.');
    }
    if (
      nextEvent.event.operationInstanceId !== null &&
      world.operationInstances[nextEvent.event.operationInstanceId] === undefined
    ) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Genealogy event is not bound to an operation instance.');
    }
    const sessionWorld = bindSession(world, nextEvent.event.session);
    if (!sessionWorld.ok) {
      return sessionWorld;
    }
    const ledger = evaluateMes0Genealogy(
      sessionWorld.value.ledger,
      sessionWorld.value.identities,
      nextEvent.event,
    );
    if (!ledger.ok) {
      return ledger;
    }
    const identityIds = new Set(
      [nextEvent.event.ancestorIdentityId, nextEvent.event.descendantIdentityId].filter(
        (identityId): identityId is string => identityId !== null,
      ),
    );
    for (const identityId of identityIds) {
      const conserved = assertQuantityConservation(ledger.value, identityId);
      if (!conserved.ok) {
        return conserved;
      }
    }
    const next = sessionWorld.value;
    next.ledger = ledger.value;
    next.genealogy.push(nextEvent.event);
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'RAISE_NCR') {
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, nextEvent.ncr);
    if (!scope.ok) {
      return scope;
    }
    const visibility = evaluateMes0Visibility(nextEvent.ncr.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    if (world.ncrs.some((candidate) => candidate.id === nextEvent.ncr.id)) {
      return mes0Fail('IDENTITY_REUSE', 'An NCR id cannot be reused.');
    }
    if (
      nextEvent.ncr.disposition !== null &&
      !['DISPOSITIONED', 'VERIFIED', 'CLOSED'].includes(nextEvent.ncr.state)
    ) {
      return mes0Fail(
        'GATE_OPEN_ITEM',
        'An NCR disposition cannot change material state before disposition authority is recorded.',
      );
    }
    const ncrOperation = world.operationInstances[nextEvent.ncr.operationInstanceId];
    const ncrTraveler = world.travelerInstances[nextEvent.ncr.travelerInstanceId];
    const ncrIdentity = world.identities[nextEvent.ncr.identityId];
    if (ncrOperation === undefined || ncrTraveler === undefined || ncrIdentity === undefined) {
      return mes0Fail(
        'UNKNOWN_IDENTITY',
        'NCR must bind an existing operation, traveler, and identity.',
      );
    }
    if (
      ncrTraveler.boundIdentityId !== ncrIdentity.id ||
      ncrOperation.travelerInstanceId !== ncrTraveler.id
    ) {
      return mes0Fail(
        'UNKNOWN_IDENTITY',
        'NCR operation, traveler, and identity bindings disagree.',
      );
    }
    const next = cloneWorld(world);
    next.ncrs.push(nextEvent.ncr);
    const traveler = next.travelerInstances[nextEvent.ncr.travelerInstanceId];
    if (traveler !== undefined) {
      const travelerState =
        nextEvent.ncr.disposition === 'SCRAP'
          ? 'SCRAPPED'
          : nextEvent.ncr.holdKind !== null && !['CLOSED', 'VOIDED'].includes(nextEvent.ncr.state)
            ? 'HELD'
            : traveler.state;
      next.travelerInstances[traveler.id] = { ...traveler, state: travelerState };
    }
    return mes0Ok(next);
  }

  if (nextEvent.kind === 'RECORD_ADAPTER_OBSERVATION') {
    const observation = nextEvent.observation;
    const scope = evaluateMes0Scope(world.organizationId, world.projectId, observation);
    if (!scope.ok) {
      return scope;
    }
    const visibility = evaluateMes0Visibility(observation.visibility);
    if (!visibility.ok) {
      return visibility;
    }
    const commitTime = evaluateMes0CommitTime(observation.observationTime);
    if (!commitTime.ok) {
      return commitTime;
    }
    const expectedContract =
      observation.adapterKind === 'PROCESS_CONTROLLER'
        ? MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION
        : MES0_ERP_ADAPTER_CONTRACT_VERSION;
    if (observation.contractVersion !== expectedContract) {
      return mes0Fail(
        'ADAPTER_CONTRACT_INCOMPATIBLE',
        'Adapter observation contract version does not match its adapter kind.',
      );
    }
    const expectedSourceShape =
      observation.adapterKind === 'PROCESS_CONTROLLER'
        ? ['GENERIC', 'SPRAYMANAGER_SHAPED']
        : ['GENERIC', 'EPICOR_SHAPED'];
    if (!expectedSourceShape.includes(observation.sourceShape)) {
      return mes0Fail(
        'ADAPTER_CONTRACT_INCOMPATIBLE',
        'Adapter source shape does not match its adapter kind.',
      );
    }
    if (observation.snapshotDigestSha256 === null) {
      return mes0Fail('ADAPTER_MALFORMED', 'Adapter observations require a snapshot digest.');
    }
    if (observation.mode !== 'READ_ONLY') {
      return mes0Fail('NON_READ_ONLY', 'Adapters are read-only in MES0.');
    }
    if (world.idempotencyKeys.includes(observation.idempotencyKey)) {
      const prior = world.adapterObservations.find(
        (candidate) => candidate.idempotencyKey === observation.idempotencyKey,
      );
      if (
        prior !== undefined &&
        prior.correlationId === observation.correlationId &&
        prior.snapshotDigestSha256 === observation.snapshotDigestSha256 &&
        prior.status === observation.status
      ) {
        return mes0Ok(world);
      }
      return mes0Fail(
        'ADAPTER_CONTRACT_INCOMPATIBLE',
        'An idempotency key cannot be reused for a different adapter observation.',
      );
    }
    if (observation.status !== 'OK') {
      const codeByStatus: Record<Exclude<Mes0AdapterStatus, 'OK'>, Mes0RefusalCode> = {
        UNAVAILABLE: 'ADAPTER_UNAVAILABLE',
        STALE: 'ADAPTER_STALE',
        MALFORMED: 'ADAPTER_MALFORMED',
        UNAUTHORIZED: 'ADAPTER_UNAUTHORIZED',
        UNBOUND: 'ADAPTER_UNBOUND',
        CONTRACT_INCOMPATIBLE: 'ADAPTER_CONTRACT_INCOMPATIBLE',
      };
      return mes0Fail(
        codeByStatus[observation.status],
        `Adapter observation status ${observation.status} cannot satisfy a gate.`,
      );
    }
    const next = cloneWorld(world);
    next.adapterObservations.push(observation);
    next.idempotencyKeys.push(observation.idempotencyKey);
    return mes0Ok(next);
  }

  return mes0Fail('TRANSITION_NOT_ALLOWED', 'Unsupported MES0 event.');
}

export function replayMes0Events(
  organizationId: string,
  projectId: string,
  events: readonly Mes0Event[],
): Mes0Result<Mes0World> {
  let world = createEmptyMes0World(organizationId, projectId);
  for (const event of events) {
    const applied = applyMes0Event(world, event);
    if (!applied.ok) {
      return applied;
    }
    world = applied.value;
  }
  return mes0Ok(world);
}

export function digestMes0World(world: Mes0World): string {
  return hashCanonicalJson({
    contractVersion: world.contractVersion,
    organizationId: world.organizationId,
    projectId: world.projectId,
    travelerDefinitions: world.travelerDefinitions,
    travelerInstances: world.travelerInstances,
    operationInstances: world.operationInstances,
    identities: world.identities,
    actuals: world.actuals,
    transitions: world.transitions,
    buyoffs: world.buyoffs,
    genealogy: world.genealogy,
    ncrs: world.ncrs,
    adapterObservations: world.adapterObservations,
    ledger: world.ledger,
    idempotencyKeys: world.idempotencyKeys,
  });
}

export function evaluateMes0AcceptanceGate(
  world: Mes0World,
  travelerInstanceId: string,
): Mes0Result<true> {
  const traveler = world.travelerInstances[travelerInstanceId];
  if (traveler === undefined) {
    return mes0Fail('UNKNOWN_IDENTITY', 'Acceptance gate is missing the traveler instance.');
  }
  if (traveler.state === 'SCRAPPED') {
    return mes0Fail('GATE_OPEN_ITEM', 'Scrapped units cannot be accepted.');
  }
  if (traveler.state === 'HELD' || traveler.state === 'STOPPED') {
    return mes0Fail('GATE_OPEN_ITEM', 'Held or stopped travelers cannot be accepted.');
  }
  if (traveler.state !== 'COMPLETE') {
    return mes0Fail('GATE_OPEN_ITEM', 'Traveler must be COMPLETE before acceptance.');
  }
  const operations = Object.values(world.operationInstances).filter(
    (operation) => operation.travelerInstanceId === travelerInstanceId,
  );
  const definition = world.travelerDefinitions[traveler.definitionId];
  if (definition === undefined) {
    return mes0Fail('UNKNOWN_IDENTITY', 'Acceptance gate is missing the traveler definition.');
  }
  if (traveler.definitionRevision !== definition.revision) {
    return mes0Fail('GATE_OPEN_ITEM', 'Traveler definition revision is not the released revision.');
  }
  const mandatoryDefinitions = definition.operations.filter((operation) => operation.mandatory);
  for (const mandatory of mandatoryDefinitions) {
    const instance = operations.find((operation) => operation.definitionId === mandatory.id);
    if (instance === undefined) {
      return mes0Fail(
        'GATE_OPEN_ITEM',
        `Mandatory operation ${mandatory.displayId} has no execution instance.`,
      );
    }
  }
  for (const operation of operations) {
    if (!['COMPLETE', 'SKIPPED'].includes(operation.state)) {
      return mes0Fail('GATE_OPEN_ITEM', `Operation ${operation.displayId} is not complete.`);
    }
    const opDef = definition.operations.find(
      (candidate) => candidate.id === operation.definitionId,
    );
    if (opDef === undefined) {
      return mes0Fail('UNKNOWN_IDENTITY', 'Operation definition is missing at acceptance.');
    }
    for (const role of opDef.requiredBuyoffRoles) {
      const buyoff = world.buyoffs.find(
        (candidate) => candidate.operationInstanceId === operation.id && candidate.role === role,
      );
      if (buyoff === undefined && operation.state !== 'SKIPPED') {
        return mes0Fail('GATE_OPEN_ITEM', `Missing ${role} buyoff on ${operation.displayId}.`);
      }
    }
    for (const requiredName of opDef.requiredActualNames) {
      if (operation.state === 'SKIPPED') {
        continue;
      }
      const actuals = world.actuals.filter((actual) => actual.operationInstanceId === operation.id);
      const evaluated = evaluateMes0ValueRoles(
        requiredName,
        opDef.disagreementTolerance.unit,
        actuals,
        opDef.disagreementTolerance.amount,
      );
      if (!evaluated.ok) {
        return evaluated;
      }
    }
  }
  const openNcr = world.ncrs.find(
    (ncr) =>
      ncr.travelerInstanceId === travelerInstanceId && !['CLOSED', 'VOIDED'].includes(ncr.state),
  );
  if (openNcr !== undefined) {
    return mes0Fail('GATE_OPEN_ITEM', 'Open NCRs fail the acceptance gate.');
  }
  return mes0Ok(true);
}

export function spawnReworkOperation(
  completed: Mes0OperationInstance,
  ncrId: string,
  newId: string,
  displayId: Mes0DisplayId,
): Mes0Result<Mes0OperationInstance> {
  if (completed.state !== 'COMPLETE') {
    return mes0Fail(
      'TRANSITION_NOT_ALLOWED',
      'Rework requires a completed operation and must not overwrite its history.',
    );
  }
  return mes0Ok({
    ...completed,
    id: newId,
    displayId,
    state: 'PLANNED',
    executionCycle: completed.executionCycle + 1,
    reworkOfOperationInstanceId: completed.id,
    repairOfOperationInstanceId: null,
    ncrId,
  });
}

export function spawnRepairOperation(
  completed: Mes0OperationInstance,
  ncrId: string,
  newId: string,
  displayId: Mes0DisplayId,
): Mes0Result<Mes0OperationInstance> {
  if (completed.state !== 'COMPLETE') {
    return mes0Fail(
      'TRANSITION_NOT_ALLOWED',
      'Repair requires a completed operation and must not overwrite its history.',
    );
  }
  return mes0Ok({
    ...completed,
    id: newId,
    displayId,
    state: 'PLANNED',
    executionCycle: completed.executionCycle + 1,
    reworkOfOperationInstanceId: null,
    repairOfOperationInstanceId: completed.id,
    ncrId,
  });
}

export function digestMes0Canonical(value: unknown): string {
  return hashCanonicalJson(value);
}
