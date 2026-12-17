// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { z } from 'zod';

import {
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_PRODUCTION_RELEASE_STATE,
  MES0_SYNTHETIC_VISIBILITY,
  Mes0DisplayIdSchema,
  Mes0OperationKindSchema,
  Mes0ProcessBaselineRefSchema,
  Mes0TimeSourceSchema,
  Mes0VisibilitySchema,
  type Mes0Visibility,
} from './mes0';
import { Mes4aOperationContractSchema } from './mes4a-execution';

const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const MES3_CONTRACT_VERSION = 'forgeops-mes3-traveler/1.0.0' as const;
export const MES3_PRODUCTION_RELEASE_STATE = MES0_PRODUCTION_RELEASE_STATE;
export const MES3_SYNTHETIC_VISIBILITY: Mes0Visibility = MES0_SYNTHETIC_VISIBILITY;

export const Mes3TravelerRevisionStateSchema = z.enum(['DRAFT', 'RELEASED', 'SUPERSEDED']);
export type Mes3TravelerRevisionState = z.infer<typeof Mes3TravelerRevisionStateSchema>;

export const Mes3TravelerCardinalitySchema = z.literal('SERIALIZED_UNIT');
export type Mes3TravelerCardinality = z.infer<typeof Mes3TravelerCardinalitySchema>;

export const Mes3TravelerInstanceStateSchema = z.enum([
  'PENDING_ASSOCIATION',
  'OPEN',
  'IN_PROGRESS',
  'HELD',
  'STOPPED',
  'COMPLETE',
  'SCRAPPED',
]);
export type Mes3TravelerInstanceState = z.infer<typeof Mes3TravelerInstanceStateSchema>;

export const Mes3SupersessionDispositionKindSchema = z.enum([
  'COMPLETE_UNDER_OLD_REVISION',
  'MIGRATE_TO_NEW_REVISION',
]);
export type Mes3SupersessionDispositionKind = z.infer<typeof Mes3SupersessionDispositionKindSchema>;

export const Mes3TravelerRevisionBindingKindSchema = z.enum(['INITIAL', 'MIGRATION']);
export type Mes3TravelerRevisionBindingKind = z.infer<typeof Mes3TravelerRevisionBindingKindSchema>;

export const Mes3ErpSynchronizationStatusSchema = z.enum([
  'CURRENT',
  'STALE',
  'UNRESOLVED',
  'CONTRADICTORY',
]);
export type Mes3ErpSynchronizationStatus = z.infer<typeof Mes3ErpSynchronizationStatusSchema>;

export const Mes3RefusalCodeSchema = z.enum([
  'SCOPE_MISMATCH',
  'UNKNOWN_MARKING',
  'PRODUCTION_RELEASE_FORBIDDEN',
  'CARDINALITY_VIOLATION',
  'SEQUENCE_INVALID',
  'BASELINE_UNRELEASED',
  'BASELINE_SUPERSEDED',
  'BASELINE_IMPACT_OPEN',
  'BASELINE_MISSING',
  'BASELINE_RELATIONSHIP_MISMATCH',
  'INSTRUCTION_INVALID',
  'REVISION_NOT_DRAFT',
  'REVISION_NOT_RELEASED',
  'REVISION_IMMUTABLE',
  'ERP_OBSERVATION_BLOCKED',
  'ERP_WRITE_FORBIDDEN',
  'DISPOSITION_REQUIRED',
  'DISPOSITION_INVALID',
  'IDEMPOTENCY_CONFLICT',
]);
export type Mes3RefusalCode = z.infer<typeof Mes3RefusalCodeSchema>;

export type Mes3Ok<T> = { readonly ok: true; readonly value: T };
export type Mes3Fail = {
  readonly ok: false;
  readonly code: Mes3RefusalCode;
  readonly message: string;
};
export type Mes3Result<T> = Mes3Ok<T> | Mes3Fail;

export function mes3Ok<T>(value: T): Mes3Ok<T> {
  return { ok: true, value };
}

export function mes3Fail(code: Mes3RefusalCode, message: string): Mes3Fail {
  return { ok: false, code, message };
}

function sortJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonKeys);
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .map((key) => [key, sortJsonKeys(source[key])]),
    );
  }
  return value;
}

export function mes3CanonicalJson(value: unknown): string {
  return JSON.stringify(sortJsonKeys(value));
}

export function mes3Sha256(value: unknown): string {
  return createHash('sha256').update(mes3CanonicalJson(value), 'utf8').digest('hex');
}

export const Mes3TravelerOperationDraftSchema = z
  .object({
    sequence: z.number().int().positive(),
    operationKind: Mes0OperationKindSchema,
    displayId: Mes0DisplayIdSchema,
    instructionDocumentId: z.uuid(),
    instructionRevisionId: z.uuid(),
    mandatory: z.boolean(),
    predecessorSequences: z.array(z.number().int().positive()).default([]),
    // This MES0 field is an operation-level CS3 composition reference only.
    // The sole ConfigurationBaseline authority is the revision processBaselineId.
    processBaseline: Mes0ProcessBaselineRefSchema.nullable().default(null),
    // Optional in MES3 for backward compatibility; MES4A resolves the
    // synthetic cold-spray default when legacy rows omit it.
    executionContract: Mes4aOperationContractSchema.optional(),
  })
  .strict();
export type Mes3TravelerOperationDraft = z.infer<typeof Mes3TravelerOperationDraftSchema>;

export const Mes3TravelerOperationSchema = Mes3TravelerOperationDraftSchema.extend({
  id: z.uuid(),
  revisionId: z.uuid(),
  organizationId: z.uuid(),
});
export type Mes3TravelerOperation = z.infer<typeof Mes3TravelerOperationSchema>;

export const Mes3CreateTravelerRequestSchema = z
  .object({
    projectId: z.uuid(),
    displayId: Mes0DisplayIdSchema,
    processFamily: FrozenText(160),
    processBaselineId: z.uuid(),
    operations: z.array(Mes3TravelerOperationDraftSchema).min(1),
  })
  .strict();
export type Mes3CreateTravelerRequest = z.infer<typeof Mes3CreateTravelerRequestSchema>;

export const Mes3UpdateDraftRevisionRequestSchema = z
  .object({
    // Required only when maturing a BUILD_INITIATION intake traveler into a
    // normal MES3 draft. Once established, the family remains immutable.
    processFamily: FrozenText(160).optional(),
    processBaselineId: z.uuid().optional(),
    operations: z.array(Mes3TravelerOperationDraftSchema).min(1).optional(),
    expectedContentDigestSha256: Sha256Schema.optional(),
  })
  .strict();
export type Mes3UpdateDraftRevisionRequest = z.infer<typeof Mes3UpdateDraftRevisionRequestSchema>;

export const Mes3ReleaseTravelerRevisionRequestSchema = z
  .object({
    expectedContentDigestSha256: Sha256Schema,
  })
  .strict();
export type Mes3ReleaseTravelerRevisionRequest = z.infer<
  typeof Mes3ReleaseTravelerRevisionRequestSchema
>;

export const Mes3InstantiateTravelerRequestSchema = z
  .object({
    displayId: Mes0DisplayIdSchema,
    serializedUnitIdentityId: z.uuid(),
    serializedUnitDisplayId: Mes0DisplayIdSchema,
    cardinality: Mes3TravelerCardinalitySchema.default('SERIALIZED_UNIT'),
  })
  .strict();
export type Mes3InstantiateTravelerRequest = z.infer<typeof Mes3InstantiateTravelerRequestSchema>;

export const Mes3ObserveErpRequestSchema = z
  .object({
    sourceShape: z.enum(['GENERIC', 'EPICOR_SHAPED']).default('EPICOR_SHAPED'),
    expectedExternalWorkOrderId: Mes0DisplayIdSchema,
    expectedObservedRevision: FrozenText(40).optional(),
  })
  .strict();
export type Mes3ObserveErpRequest = z.infer<typeof Mes3ObserveErpRequestSchema>;

export const Mes3AssociateErpObservationRequestSchema = z
  .object({
    observationId: z.uuid(),
    expectedExternalWorkOrderId: Mes0DisplayIdSchema,
    expectedObservedRevision: FrozenText(40).optional(),
  })
  .strict();
export type Mes3AssociateErpObservationRequest = z.infer<
  typeof Mes3AssociateErpObservationRequestSchema
>;

export const Mes3SupersedeTravelerRevisionRequestSchema = z
  .object({
    rationale: FrozenText(2000),
  })
  .strict();
export type Mes3SupersedeTravelerRevisionRequest = z.infer<
  typeof Mes3SupersedeTravelerRevisionRequestSchema
>;

export const Mes3RecordSupersessionDispositionRequestSchema = z
  .object({
    disposition: Mes3SupersessionDispositionKindSchema,
    fromRevisionId: z.uuid(),
    targetRevisionId: z.uuid().nullable().optional(),
    rationale: FrozenText(2000),
    inputDigestSha256: Sha256Schema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.disposition === 'MIGRATE_TO_NEW_REVISION' && !value.targetRevisionId) {
      context.addIssue({
        code: 'custom',
        message: 'MIGRATE_TO_NEW_REVISION requires targetRevisionId.',
        path: ['targetRevisionId'],
      });
    }
    if (value.disposition === 'COMPLETE_UNDER_OLD_REVISION' && value.targetRevisionId) {
      context.addIssue({
        code: 'custom',
        message: 'COMPLETE_UNDER_OLD_REVISION must not set targetRevisionId.',
        path: ['targetRevisionId'],
      });
    }
  });
export type Mes3RecordSupersessionDispositionRequest = z.infer<
  typeof Mes3RecordSupersessionDispositionRequestSchema
>;

export const Mes3TravelerRevisionSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  definitionId: z.uuid(),
  revisionNumber: z.number().int().positive(),
  state: Mes3TravelerRevisionStateSchema,
  processFamily: FrozenText(160),
  processBaselineId: z.uuid(),
  derivationRelationshipId: z.uuid().nullable(),
  contentDigestSha256: Sha256Schema,
  operations: z.array(Mes3TravelerOperationSchema).min(1),
  releasedAt: z.iso.datetime().nullable(),
  releasedByPersonId: z.uuid().nullable(),
  releasedBySessionId: z.uuid().nullable(),
  supersededAt: z.iso.datetime().nullable(),
  supersededByRevisionId: z.uuid().nullable(),
  supersededByPersonId: z.uuid().nullable(),
  supersededBySessionId: z.uuid().nullable(),
  visibility: Mes0VisibilitySchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Mes3TravelerRevision = z.infer<typeof Mes3TravelerRevisionSchema>;

export const Mes3TravelerDefinitionSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  displayId: Mes0DisplayIdSchema,
  processFamily: FrozenText(160),
  currentReleasedRevisionId: z.uuid().nullable(),
  visibility: Mes0VisibilitySchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Mes3TravelerDefinition = z.infer<typeof Mes3TravelerDefinitionSchema>;

export const Mes3TravelerInstanceSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    definitionId: z.uuid(),
    currentRevisionBindingId: z.uuid(),
    displayId: Mes0DisplayIdSchema,
    cardinality: Mes3TravelerCardinalitySchema,
    serializedUnitIdentityId: z.uuid(),
    serializedUnitDisplayId: Mes0DisplayIdSchema,
    state: Mes3TravelerInstanceStateSchema,
    erpWorkOrderAssociationId: z.uuid().nullable(),
    visibility: Mes0VisibilitySchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((instance, context) => {
    if (instance.state === 'PENDING_ASSOCIATION' && instance.erpWorkOrderAssociationId !== null) {
      context.addIssue({
        code: 'custom',
        message: 'A pending traveler instance cannot already have an ERP association.',
        path: ['erpWorkOrderAssociationId'],
      });
    }
    if (instance.state !== 'PENDING_ASSOCIATION' && instance.erpWorkOrderAssociationId === null) {
      context.addIssue({
        code: 'custom',
        message: 'An associated traveler instance must pin its ERP association.',
        path: ['erpWorkOrderAssociationId'],
      });
    }
  });
export type Mes3TravelerInstance = z.infer<typeof Mes3TravelerInstanceSchema>;

export const Mes3TravelerRevisionBindingSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    travelerInstanceId: z.uuid(),
    travelerRevisionId: z.uuid(),
    bindingKind: Mes3TravelerRevisionBindingKindSchema,
    supersedesBindingId: z.uuid().nullable(),
    supersessionDispositionId: z.uuid().nullable(),
    revisionContentDigestSha256: Sha256Schema,
    actorPersonId: z.uuid(),
    actorSessionId: z.uuid(),
    boundAt: z.iso.datetime(),
    transactionBinding: FrozenText(80),
    visibility: Mes0VisibilitySchema,
    createdAt: z.iso.datetime(),
  })
  .superRefine((binding, context) => {
    if (binding.bindingKind === 'INITIAL') {
      if (binding.supersedesBindingId !== null || binding.supersessionDispositionId !== null) {
        context.addIssue({
          code: 'custom',
          message: 'An initial revision binding cannot carry migration lineage.',
          path: ['supersedesBindingId'],
        });
      }
      return;
    }
    if (binding.supersedesBindingId === null || binding.supersessionDispositionId === null) {
      context.addIssue({
        code: 'custom',
        message: 'A migration binding requires prior-binding and disposition lineage.',
        path: ['supersedesBindingId'],
      });
    }
  });
export type Mes3TravelerRevisionBinding = z.infer<typeof Mes3TravelerRevisionBindingSchema>;

export const Mes3ErpWorkOrderObservationSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  travelerInstanceId: z.uuid(),
  adapterKind: z.literal('ERP_WORK_ORDER'),
  adapterContractVersion: z.literal(MES0_ERP_ADAPTER_CONTRACT_VERSION),
  sourceShape: z.enum(['GENERIC', 'EPICOR_SHAPED']),
  sourceSystem: FrozenText(80),
  externalWorkOrderId: Mes0DisplayIdSchema,
  expectedObservedRevision: FrozenText(40).nullable(),
  observedRevision: FrozenText(40).nullable(),
  observedStatus: FrozenText(40).nullable(),
  observedPartDisplayId: FrozenText(80).nullable(),
  observedQuantity: z.number().finite().nonnegative().nullable(),
  observedQuantityUnit: FrozenText(20).nullable(),
  observationTime: FrozenText(40),
  observationTimeSource: Mes0TimeSourceSchema,
  forgeopsCommittedAt: z.iso.datetime(),
  synchronizationStatus: Mes3ErpSynchronizationStatusSchema,
  adapterStatus: z.enum([
    'OK',
    'UNAVAILABLE',
    'STALE',
    'MALFORMED',
    'UNAUTHORIZED',
    'UNBOUND',
    'CONTRACT_INCOMPATIBLE',
  ]),
  snapshotDigestSha256: Sha256Schema,
  correlationId: z.uuid(),
  idempotencyKey: FrozenText(200),
  actorPersonId: z.uuid(),
  actorSessionId: z.uuid(),
  transactionBinding: FrozenText(80),
  visibility: Mes0VisibilitySchema,
  createdAt: z.iso.datetime(),
});
export type Mes3ErpWorkOrderObservation = z.infer<typeof Mes3ErpWorkOrderObservationSchema>;

export const Mes3ErpWorkOrderAssociationSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  travelerInstanceId: z.uuid(),
  observationId: z.uuid(),
  expectedExternalWorkOrderId: Mes0DisplayIdSchema,
  expectedObservedRevision: FrozenText(40).nullable(),
  observationSnapshotDigestSha256: Sha256Schema,
  actorPersonId: z.uuid(),
  actorSessionId: z.uuid(),
  associatedAt: z.iso.datetime(),
  transactionBinding: FrozenText(80),
  visibility: Mes0VisibilitySchema,
  createdAt: z.iso.datetime(),
});
export type Mes3ErpWorkOrderAssociation = z.infer<typeof Mes3ErpWorkOrderAssociationSchema>;

export const Mes3SupersessionDispositionSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  travelerInstanceId: z.uuid(),
  disposition: Mes3SupersessionDispositionKindSchema,
  fromRevisionId: z.uuid(),
  targetRevisionId: z.uuid().nullable(),
  rationale: FrozenText(2000),
  actorPersonId: z.uuid(),
  actorSessionId: z.uuid(),
  authorityRoleKeys: z.array(FrozenText(64)).min(1),
  committedAt: z.iso.datetime(),
  transactionBinding: FrozenText(80),
  inputDigestSha256: Sha256Schema,
  contentDigestSha256: Sha256Schema,
  visibility: Mes0VisibilitySchema,
  createdAt: z.iso.datetime(),
});
export type Mes3SupersessionDisposition = z.infer<typeof Mes3SupersessionDispositionSchema>;

export function evaluateMes3OperationSequence(
  operations: readonly Mes3TravelerOperationDraft[],
): Mes3Result<readonly Mes3TravelerOperationDraft[]> {
  if (operations.length === 0) {
    return mes3Fail('SEQUENCE_INVALID', 'A traveler revision must contain at least one operation.');
  }
  const sequences = operations.map((operation) => operation.sequence);
  const unique = new Set(sequences);
  if (unique.size !== sequences.length) {
    return mes3Fail('SEQUENCE_INVALID', 'Traveler operation sequences must be unique.');
  }
  const ordered = [...operations].sort((left, right) => left.sequence - right.sequence);
  for (let index = 0; index < ordered.length; index += 1) {
    const operation = ordered[index];
    if (operation === undefined) {
      return mes3Fail('SEQUENCE_INVALID', 'Traveler operation sequence is incomplete.');
    }
    if (operation.sequence !== index + 1) {
      return mes3Fail(
        'SEQUENCE_INVALID',
        'Traveler operation sequences must be contiguous starting at 1.',
      );
    }
    for (const predecessor of operation.predecessorSequences) {
      if (predecessor >= operation.sequence) {
        return mes3Fail(
          'SEQUENCE_INVALID',
          'Operation predecessors must reference earlier sequences only.',
        );
      }
      if (!unique.has(predecessor)) {
        return mes3Fail(
          'SEQUENCE_INVALID',
          `Predecessor sequence ${predecessor} is not present in the traveler.`,
        );
      }
    }
  }
  return mes3Ok(ordered);
}

export function computeMes3RevisionContentDigest(input: {
  processBaselineId: string;
  operations: readonly Mes3TravelerOperationDraft[];
}): Mes3Result<string> {
  const sequence = evaluateMes3OperationSequence(input.operations);
  if (!sequence.ok) {
    return sequence;
  }
  return mes3Ok(
    mes3Sha256({
      processBaselineId: input.processBaselineId,
      operations: sequence.value.map((operation) => ({
        sequence: operation.sequence,
        operationKind: operation.operationKind,
        displayId: operation.displayId,
        instructionDocumentId: operation.instructionDocumentId,
        instructionRevisionId: operation.instructionRevisionId,
        mandatory: operation.mandatory,
        predecessorSequences: operation.predecessorSequences,
        processBaseline: operation.processBaseline,
        ...(operation.executionContract ? { executionContract: operation.executionContract } : {}),
      })),
    }),
  );
}

export function evaluateMes3Visibility(visibility: unknown): Mes3Result<Mes0Visibility> {
  const parsed = Mes0VisibilitySchema.safeParse(visibility);
  if (!parsed.success) {
    return mes3Fail('UNKNOWN_MARKING', parsed.error.issues[0]?.message ?? 'Visibility failed.');
  }
  if (parsed.data.productionReleaseState !== 'NOT_AUTHORIZED') {
    return mes3Fail('PRODUCTION_RELEASE_FORBIDDEN', 'MES3 cannot authorize production release.');
  }
  return mes3Ok(parsed.data);
}

export function evaluateMes3Cardinality(input: {
  cardinality: string;
  serializedUnitIdentityId: string | null | undefined;
  serializedUnitDisplayId: string | null | undefined;
}): Mes3Result<true> {
  if (input.cardinality !== 'SERIALIZED_UNIT') {
    return mes3Fail(
      'CARDINALITY_VIOLATION',
      'MES3 golden-thread travelers accept only SERIALIZED_UNIT cardinality.',
    );
  }
  if (!input.serializedUnitIdentityId || !input.serializedUnitDisplayId) {
    return mes3Fail(
      'CARDINALITY_VIOLATION',
      'A traveler instance must bind exactly one serialized unit identity.',
    );
  }
  return mes3Ok(true);
}

export type Mes3BaselineGateInput = {
  processBaselineExists: boolean;
  processBaselineId: string;
  processBaselineOrganizationId: string;
  processBaselineProjectId: string;
  processBaselinePurpose: string;
  expectedOrganizationId: string;
  expectedProjectId: string;
  expectedProcessBaselineId: string;
  supersededWithoutDisposition: boolean;
  impactEvaluationStatus: 'PENDING' | 'RUNNING' | 'COMPLETE' | 'TRUNCATED' | null;
  openBaselineImpactItemCount: number;
  relationshipPinnedBaselineId: string | null;
};

export function evaluateMes3BaselineReleaseGate(input: Mes3BaselineGateInput): Mes3Result<true> {
  if (!input.processBaselineExists) {
    return mes3Fail('BASELINE_MISSING', 'ConfigurationBaseline process authority is missing.');
  }
  if (
    input.processBaselineId !== input.expectedProcessBaselineId ||
    input.processBaselineOrganizationId !== input.expectedOrganizationId ||
    input.processBaselineProjectId !== input.expectedProjectId
  ) {
    return mes3Fail(
      'SCOPE_MISMATCH',
      'Process baseline is outside the requested identity or scope.',
    );
  }
  if (input.processBaselinePurpose !== 'RELEASE') {
    return mes3Fail('BASELINE_UNRELEASED', 'Process baseline purpose is not RELEASE.');
  }
  if (input.supersededWithoutDisposition) {
    return mes3Fail(
      'BASELINE_SUPERSEDED',
      'Process baseline is superseded without authorized disposition.',
    );
  }
  if (
    input.impactEvaluationStatus === 'PENDING' ||
    input.impactEvaluationStatus === 'RUNNING' ||
    input.impactEvaluationStatus === 'TRUNCATED'
  ) {
    return mes3Fail(
      'BASELINE_IMPACT_OPEN',
      'Process baseline impact evaluation is incomplete or indeterminate.',
    );
  }
  if (input.openBaselineImpactItemCount > 0) {
    return mes3Fail(
      'BASELINE_IMPACT_OPEN',
      'Open baseline impact items invalidate traveler release.',
    );
  }
  if (
    input.relationshipPinnedBaselineId !== null &&
    input.relationshipPinnedBaselineId !== input.expectedProcessBaselineId
  ) {
    return mes3Fail(
      'BASELINE_RELATIONSHIP_MISMATCH',
      'Pinned derivation relationship does not match the traveler process baseline.',
    );
  }
  return mes3Ok(true);
}

export type Mes3InstructionGateItem = {
  operationSequence: number;
  instructionRevisionExists: boolean;
  instructionOrganizationId: string;
  instructionDocumentId: string;
  instructionRevisionId: string;
  instructionState: string;
  expectedDocumentId: string;
  expectedRevisionId: string;
};

export function evaluateMes3InstructionPins(
  expectedOrganizationId: string,
  items: readonly Mes3InstructionGateItem[],
): Mes3Result<true> {
  for (const item of items) {
    if (!item.instructionRevisionExists) {
      return mes3Fail(
        'INSTRUCTION_INVALID',
        `Instruction revision missing for operation ${item.operationSequence}.`,
      );
    }
    if (item.instructionOrganizationId !== expectedOrganizationId) {
      return mes3Fail('SCOPE_MISMATCH', 'Instruction revision is outside organization scope.');
    }
    if (
      item.instructionDocumentId !== item.expectedDocumentId ||
      item.instructionRevisionId !== item.expectedRevisionId
    ) {
      return mes3Fail(
        'INSTRUCTION_INVALID',
        `Instruction document/revision pin mismatch at operation ${item.operationSequence}.`,
      );
    }
    if (item.instructionState !== 'RELEASED') {
      return mes3Fail(
        'INSTRUCTION_INVALID',
        `Instruction revision for operation ${item.operationSequence} is not released.`,
      );
    }
  }
  return mes3Ok(true);
}

export function evaluateMes3ErpObservationGate(input: {
  adapterStatus: string;
  synchronizationStatus: string;
  externalWorkOrderId: string;
  expectedExternalWorkOrderId: string;
  observedRevision: string | null;
  expectedObservedRevision?: string | undefined;
}): Mes3Result<true> {
  if (input.adapterStatus !== 'OK') {
    return mes3Fail(
      'ERP_OBSERVATION_BLOCKED',
      `ERP observation adapter status '${input.adapterStatus}' blocks association/release.`,
    );
  }
  if (input.synchronizationStatus !== 'CURRENT') {
    return mes3Fail(
      'ERP_OBSERVATION_BLOCKED',
      `ERP observation synchronization '${input.synchronizationStatus}' blocks association/release.`,
    );
  }
  if (input.externalWorkOrderId !== input.expectedExternalWorkOrderId) {
    return mes3Fail('ERP_OBSERVATION_BLOCKED', 'ERP observation work-order identifier mismatch.');
  }
  if (!input.observedRevision) {
    return mes3Fail('ERP_OBSERVATION_BLOCKED', 'ERP observation revision is unresolved.');
  }
  if (
    input.expectedObservedRevision !== undefined &&
    input.observedRevision !== input.expectedObservedRevision
  ) {
    return mes3Fail(
      'ERP_OBSERVATION_BLOCKED',
      'ERP observation revision is contradictory to the expected revision.',
    );
  }
  return mes3Ok(true);
}

export function evaluateMes3ReleasedImmutability(
  state: Mes3TravelerRevisionState,
): Mes3Result<true> {
  if (state === 'RELEASED' || state === 'SUPERSEDED') {
    return mes3Fail('REVISION_IMMUTABLE', 'Released traveler revisions are immutable.');
  }
  return mes3Ok(true);
}

export function evaluateMes3SupersessionDisposition(input: {
  disposition: Mes3SupersessionDispositionKind;
  targetRevisionId: string | null | undefined;
  fromRevisionState: Mes3TravelerRevisionState;
  fromRevisionDefinitionId: string;
  instanceBoundRevisionId: string;
  fromRevisionId: string;
  targetRevisionExists: boolean;
  targetRevisionState: Mes3TravelerRevisionState | null;
  targetRevisionDefinitionId: string | null;
}): Mes3Result<true> {
  if (input.fromRevisionId !== input.instanceBoundRevisionId) {
    return mes3Fail(
      'DISPOSITION_INVALID',
      'Disposition fromRevisionId must match the in-flight instance bound revision.',
    );
  }
  if (input.fromRevisionState !== 'SUPERSEDED') {
    return mes3Fail(
      'DISPOSITION_INVALID',
      'Supersession disposition requires a superseded source revision.',
    );
  }
  if (input.disposition === 'MIGRATE_TO_NEW_REVISION') {
    if (!input.targetRevisionId) {
      return mes3Fail('DISPOSITION_INVALID', 'Migration requires a target revision.');
    }
    if (input.targetRevisionId === input.fromRevisionId) {
      return mes3Fail('DISPOSITION_INVALID', 'Migration target must differ from the old revision.');
    }
    if (!input.targetRevisionExists || input.targetRevisionState !== 'RELEASED') {
      return mes3Fail(
        'DISPOSITION_INVALID',
        'Migration target must be an existing released traveler revision.',
      );
    }
    if (input.targetRevisionDefinitionId !== input.fromRevisionDefinitionId) {
      return mes3Fail(
        'DISPOSITION_INVALID',
        'Migration target must belong to the same traveler definition.',
      );
    }
  }
  if (input.disposition === 'COMPLETE_UNDER_OLD_REVISION' && input.targetRevisionId) {
    return mes3Fail(
      'DISPOSITION_INVALID',
      'COMPLETE_UNDER_OLD_REVISION must not rebind to a new revision.',
    );
  }
  return mes3Ok(true);
}

export const FORBIDDEN_MES3_ERP_WRITE_OPERATIONS = Object.freeze([
  'writeWorkOrder',
  'createWorkOrder',
  'updateWorkOrder',
  'decrementInventory',
  'issueMaterial',
  'completeWorkOrder',
  'releaseWorkOrder',
] as const);

export function refuseMes3ErpWrite(operation: string): Mes3Fail {
  return mes3Fail('ERP_WRITE_FORBIDDEN', `ERP mutation '${operation}' is forbidden in MES3.`);
}
