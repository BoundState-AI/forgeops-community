// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { hashCanonicalJson } from './process-assurance';
import {
  FORBIDDEN_ERP_OPERATIONS,
  FORBIDDEN_PROCESS_CONTROLLER_OPERATIONS,
  MES0_CLOCK_SKEW_BOUND_MS,
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
  MES0_SYNTHETIC_VISIBILITY,
  Mes0AdapterObservationSchema,
  Mes0AdapterStatusSchema,
  Mes0DisplayIdSchema,
  Mes0ProcessBaselineRefSchema,
  Mes0TimestampSchema,
  Mes0VisibilitySchema,
  evaluateMes0Clock,
  evaluateMes0Scope,
  mes0Fail,
  mes0Ok,
  parseMes0Instant,
  refuseErpMutation,
  refuseProcessControllerMutation,
  type Mes0AdapterObservation,
  type Mes0AdapterStatus,
  type Mes0Fail,
  type Mes0ProcessBaselineRef,
  type Mes0Result,
  type Mes0Visibility,
} from './mes0';

const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const Mes0AdapterFieldRequirementSchema = z.enum(['required', 'optional']);
export type Mes0AdapterFieldRequirement = z.infer<typeof Mes0AdapterFieldRequirementSchema>;

export const Mes0AdapterFieldCatalogEntrySchema = z.object({
  name: FrozenText(80),
  requirement: Mes0AdapterFieldRequirementSchema,
  description: FrozenText(400),
});
export type Mes0AdapterFieldCatalogEntry = z.infer<typeof Mes0AdapterFieldCatalogEntrySchema>;

export const PROCESS_CONTROLLER_REQUEST_FIELDS = Object.freeze([
  Object.freeze({
    name: 'contractVersion',
    requirement: 'required',
    description: 'Must equal forgeops-mes0-process-controller/1.0.0.',
  }),
  Object.freeze({
    name: 'adapterKind',
    requirement: 'required',
    description: 'Literal PROCESS_CONTROLLER. Vendor names are not constitutive types.',
  }),
  Object.freeze({
    name: 'sourceShape',
    requirement: 'required',
    description: 'GENERIC or SPRAYMANAGER_SHAPED fixture profile.',
  }),
  Object.freeze({
    name: 'mode',
    requirement: 'required',
    description: 'Literal READ_ONLY. Writes are contract-illegal.',
  }),
  Object.freeze({
    name: 'correlationId',
    requirement: 'required',
    description: 'ForgeOps correlation UUID echoed on the response.',
  }),
  Object.freeze({
    name: 'idempotencyKey',
    requirement: 'required',
    description: 'Caller-supplied replay key; retries must return the same observation.',
  }),
  Object.freeze({
    name: 'organizationId',
    requirement: 'required',
    description: 'ForgeOps organization scope. Cross-tenant responses are UNBOUND.',
  }),
  Object.freeze({
    name: 'projectId',
    requirement: 'required',
    description: 'ForgeOps project scope. Cross-project responses are UNBOUND.',
  }),
  Object.freeze({
    name: 'travelerInstanceId',
    requirement: 'required',
    description: 'Traveler instance the snapshot must bind before it can satisfy actuals.',
  }),
  Object.freeze({
    name: 'operationInstanceId',
    requirement: 'required',
    description: 'Operation instance the snapshot must bind before it can satisfy actuals.',
  }),
  Object.freeze({
    name: 'sessionPersonId',
    requirement: 'required',
    description: 'Authenticated Person on the ForgeOps session, not the kiosk identity.',
  }),
  Object.freeze({
    name: 'sessionId',
    requirement: 'required',
    description: 'ForgeOps session UUID. Shared-terminal reuse requires a new session.',
  }),
  Object.freeze({
    name: 'forgeopsCommitTime',
    requirement: 'required',
    description: 'Authoritative ForgeOps commit instant (RFC 3339).',
  }),
  Object.freeze({
    name: 'expectedExternalRunId',
    requirement: 'required',
    description: 'External run identifier that must match the snapshot.',
  }),
  Object.freeze({
    name: 'expectedExternalSessionId',
    requirement: 'required',
    description: 'External controller session identifier that must match the snapshot.',
  }),
  Object.freeze({
    name: 'expectedEquipmentId',
    requirement: 'required',
    description: 'Equipment identity expected for this operation.',
  }),
  Object.freeze({
    name: 'expectedProcessBaselineRef',
    requirement: 'required',
    description: 'CS3 composition or MES-native envelope the snapshot must cite.',
  }),
] as const satisfies readonly Mes0AdapterFieldCatalogEntry[]);

export const PROCESS_CONTROLLER_RESPONSE_FIELDS = Object.freeze([
  Object.freeze({
    name: 'contractVersion',
    requirement: 'required',
    description: 'Must equal the request contract version.',
  }),
  Object.freeze({
    name: 'adapterKind',
    requirement: 'required',
    description: 'Literal PROCESS_CONTROLLER; identifies the observation port.',
  }),
  Object.freeze({
    name: 'sourceShape',
    requirement: 'required',
    description: 'Echo of the generic or deployment-profile source shape.',
  }),
  Object.freeze({
    name: 'status',
    requirement: 'required',
    description:
      'OK, UNAVAILABLE, STALE, MALFORMED, UNAUTHORIZED, UNBOUND, or CONTRACT_INCOMPATIBLE.',
  }),
  Object.freeze({
    name: 'correlationId',
    requirement: 'required',
    description: 'Echo of the request correlationId.',
  }),
  Object.freeze({
    name: 'idempotencyKey',
    requirement: 'required',
    description: 'Echo of the request idempotencyKey.',
  }),
  Object.freeze({
    name: 'externalRunId',
    requirement: 'required',
    description: 'Controller run identifier. Required even on fail-closed statuses when known.',
  }),
  Object.freeze({
    name: 'externalSessionId',
    requirement: 'optional',
    description: 'Controller session identifier when the controller supplies one.',
  }),
  Object.freeze({
    name: 'travelerInstanceId',
    requirement: 'required',
    description: 'ForgeOps traveler instance bound to the observed run.',
  }),
  Object.freeze({
    name: 'operationInstanceId',
    requirement: 'required',
    description: 'ForgeOps operation instance bound to the observed run.',
  }),
  Object.freeze({
    name: 'equipmentId',
    requirement: 'optional',
    description: 'Controller equipment identity. Missing on OK fails as UNBOUND.',
  }),
  Object.freeze({
    name: 'sourceClock',
    requirement: 'required',
    description: 'CONTROLLER_LOCAL, ERP_SOURCE, OPERATOR_ENTERED, FORGEOPS_COMMIT, or UNKNOWN.',
  }),
  Object.freeze({
    name: 'sampleTime',
    requirement: 'required',
    description: 'Observation instant from the controller clock. UNKNOWN source fails closed.',
  }),
  Object.freeze({
    name: 'commandedSetpoints',
    requirement: 'optional',
    description: 'Commanded setpoints. Never satisfy a measured-actual requirement.',
  }),
  Object.freeze({
    name: 'measuredActuals',
    requirement: 'optional',
    description: 'Measured actuals with unit, qualifier, and instrument identity.',
  }),
  Object.freeze({
    name: 'processBaselineRef',
    requirement: 'optional',
    description: 'Envelope/run citation. Missing or mismatched on OK fails as UNBOUND.',
  }),
  Object.freeze({
    name: 'snapshotDigestSha256',
    requirement: 'required',
    description: 'SHA-256 of the canonical source snapshot. Provenance binding.',
  }),
  Object.freeze({
    name: 'sourceSnapshot',
    requirement: 'optional',
    description: 'Opaque controller payload that was digested. Not a second source of truth.',
  }),
  Object.freeze({
    name: 'observationTime',
    requirement: 'required',
    description: 'ForgeOps observation time (commit clock) when the snapshot was imported.',
  }),
  Object.freeze({
    name: 'visibility',
    requirement: 'required',
    description: 'SYNTHETIC and READ_ONLY marking block.',
  }),
] as const satisfies readonly Mes0AdapterFieldCatalogEntry[]);

export const ERP_WORK_ORDER_REQUEST_FIELDS = Object.freeze([
  Object.freeze({
    name: 'contractVersion',
    requirement: 'required',
    description: 'Must equal forgeops-mes0-erp/1.0.0.',
  }),
  Object.freeze({
    name: 'adapterKind',
    requirement: 'required',
    description: 'Literal ERP_WORK_ORDER.',
  }),
  Object.freeze({
    name: 'sourceShape',
    requirement: 'required',
    description: 'GENERIC or EPICOR_SHAPED fixture profile.',
  }),
  Object.freeze({
    name: 'mode',
    requirement: 'required',
    description: 'Literal READ_ONLY.',
  }),
  Object.freeze({
    name: 'correlationId',
    requirement: 'required',
    description: 'ForgeOps correlation UUID.',
  }),
  Object.freeze({
    name: 'idempotencyKey',
    requirement: 'required',
    description: 'Caller-supplied replay key.',
  }),
  Object.freeze({
    name: 'organizationId',
    requirement: 'required',
    description: 'ForgeOps organization scope.',
  }),
  Object.freeze({
    name: 'projectId',
    requirement: 'required',
    description: 'ForgeOps project scope.',
  }),
  Object.freeze({
    name: 'expectedExternalWorkOrderId',
    requirement: 'required',
    description: 'External work-order identifier to observe.',
  }),
  Object.freeze({
    name: 'forgeopsCommitTime',
    requirement: 'required',
    description: 'Authoritative ForgeOps commit instant.',
  }),
] as const satisfies readonly Mes0AdapterFieldCatalogEntry[]);

export const ERP_WORK_ORDER_RESPONSE_FIELDS = Object.freeze([
  Object.freeze({
    name: 'contractVersion',
    requirement: 'required',
    description: 'Must equal the request contract version.',
  }),
  Object.freeze({
    name: 'adapterKind',
    requirement: 'required',
    description: 'Literal ERP_WORK_ORDER; identifies the observation port.',
  }),
  Object.freeze({
    name: 'sourceShape',
    requirement: 'required',
    description: 'Echo of the generic or deployment-profile source shape.',
  }),
  Object.freeze({
    name: 'status',
    requirement: 'required',
    description: 'Typed fail-closed adapter status.',
  }),
  Object.freeze({
    name: 'correlationId',
    requirement: 'required',
    description: 'Echo of the request correlationId.',
  }),
  Object.freeze({
    name: 'idempotencyKey',
    requirement: 'required',
    description: 'Echo of the request idempotencyKey.',
  }),
  Object.freeze({
    name: 'externalWorkOrderId',
    requirement: 'required',
    description: 'Observed external work-order identifier.',
  }),
  Object.freeze({
    name: 'observedRevision',
    requirement: 'optional',
    description: 'External revision or version token. Missing on OK is UNRESOLVED/UNBOUND.',
  }),
  Object.freeze({
    name: 'observedStatus',
    requirement: 'optional',
    description: 'External status token. Observation only.',
  }),
  Object.freeze({
    name: 'partDisplayId',
    requirement: 'optional',
    description: 'External part display identifier.',
  }),
  Object.freeze({
    name: 'quantity',
    requirement: 'optional',
    description: 'Observed quantity. Not an inventory decrement.',
  }),
  Object.freeze({
    name: 'quantityUnit',
    requirement: 'optional',
    description: 'Unit of the observed quantity.',
  }),
  Object.freeze({
    name: 'sourceClock',
    requirement: 'required',
    description: 'ERP source clock classification.',
  }),
  Object.freeze({
    name: 'sampleTime',
    requirement: 'required',
    description: 'External observation instant.',
  }),
  Object.freeze({
    name: 'snapshotDigestSha256',
    requirement: 'required',
    description: 'Digest of the observed work-order snapshot.',
  }),
  Object.freeze({
    name: 'observationTime',
    requirement: 'required',
    description: 'ForgeOps observation/commit time.',
  }),
  Object.freeze({
    name: 'visibility',
    requirement: 'required',
    description: 'SYNTHETIC and READ_ONLY marking block.',
  }),
] as const satisfies readonly Mes0AdapterFieldCatalogEntry[]);

export const Mes0ControllerParameterSchema = z.object({
  name: FrozenText(160),
  numericValue: FrozenText(40),
  unit: FrozenText(40),
  qualifier: FrozenText(80),
  instrumentId: FrozenText(80).nullable(),
});
export type Mes0ControllerParameter = z.infer<typeof Mes0ControllerParameterSchema>;

export const ProcessControllerImportRequestSchema = z.object({
  contractVersion: z.literal(MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION),
  adapterKind: z.literal('PROCESS_CONTROLLER'),
  sourceShape: z.enum(['GENERIC', 'SPRAYMANAGER_SHAPED']),
  mode: z.literal('READ_ONLY'),
  correlationId: z.uuid(),
  idempotencyKey: FrozenText(200),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  travelerInstanceId: z.uuid(),
  operationInstanceId: z.uuid(),
  sessionPersonId: z.uuid(),
  sessionId: z.uuid(),
  forgeopsCommitTime: FrozenText(40),
  expectedExternalRunId: Mes0DisplayIdSchema,
  expectedExternalSessionId: Mes0DisplayIdSchema,
  expectedEquipmentId: FrozenText(80),
  expectedProcessBaselineRef: Mes0ProcessBaselineRefSchema,
});
export type ProcessControllerImportRequest = z.infer<typeof ProcessControllerImportRequestSchema>;

export const ProcessControllerImportResponseSchema = z
  .object({
    contractVersion: z.literal(MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION),
    adapterKind: z.literal('PROCESS_CONTROLLER'),
    sourceShape: z.enum(['GENERIC', 'SPRAYMANAGER_SHAPED']),
    status: Mes0AdapterStatusSchema,
    correlationId: z.uuid(),
    idempotencyKey: FrozenText(200),
    externalRunId: Mes0DisplayIdSchema,
    externalSessionId: Mes0DisplayIdSchema.nullable(),
    travelerInstanceId: z.uuid(),
    operationInstanceId: z.uuid(),
    equipmentId: FrozenText(80).nullable(),
    sourceClock: z.enum([
      'FORGEOPS_COMMIT',
      'CONTROLLER_LOCAL',
      'ERP_SOURCE',
      'OPERATOR_ENTERED',
      'UNKNOWN',
    ]),
    sampleTime: FrozenText(40),
    commandedSetpoints: z.array(Mes0ControllerParameterSchema),
    measuredActuals: z.array(Mes0ControllerParameterSchema),
    processBaselineRef: Mes0ProcessBaselineRefSchema.nullable(),
    snapshotDigestSha256: Sha256Schema,
    sourceSnapshot: z.record(z.string(), z.json()).nullable(),
    observationTime: Mes0TimestampSchema,
    visibility: Mes0VisibilitySchema,
  })
  .superRefine((response, context) => {
    if (response.status === 'OK') {
      if (response.externalSessionId === null) {
        context.addIssue({
          code: 'custom',
          message: 'An OK controller response must bind a session.',
        });
      }
      if (response.equipmentId === null) {
        context.addIssue({
          code: 'custom',
          message: 'An OK controller response must bind equipment.',
        });
      }
      if (response.processBaselineRef === null) {
        context.addIssue({
          code: 'custom',
          message: 'An OK controller response must cite a baseline.',
        });
      }
    }
  });
export type ProcessControllerImportResponse = z.infer<typeof ProcessControllerImportResponseSchema>;

export const ErpWorkOrderObserveRequestSchema = z.object({
  contractVersion: z.literal(MES0_ERP_ADAPTER_CONTRACT_VERSION),
  adapterKind: z.literal('ERP_WORK_ORDER'),
  sourceShape: z.enum(['GENERIC', 'EPICOR_SHAPED']),
  mode: z.literal('READ_ONLY'),
  correlationId: z.uuid(),
  idempotencyKey: FrozenText(200),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  expectedExternalWorkOrderId: Mes0DisplayIdSchema,
  forgeopsCommitTime: FrozenText(40),
});
export type ErpWorkOrderObserveRequest = z.infer<typeof ErpWorkOrderObserveRequestSchema>;

export const ErpWorkOrderObserveResponseSchema = z
  .object({
    contractVersion: z.literal(MES0_ERP_ADAPTER_CONTRACT_VERSION),
    adapterKind: z.literal('ERP_WORK_ORDER'),
    sourceShape: z.enum(['GENERIC', 'EPICOR_SHAPED']),
    status: Mes0AdapterStatusSchema,
    correlationId: z.uuid(),
    idempotencyKey: FrozenText(200),
    externalWorkOrderId: Mes0DisplayIdSchema,
    observedRevision: FrozenText(40).nullable(),
    observedStatus: FrozenText(40).nullable(),
    partDisplayId: FrozenText(80).nullable(),
    quantity: z.number().finite().nonnegative().nullable(),
    quantityUnit: FrozenText(20).nullable(),
    sourceClock: z.enum([
      'FORGEOPS_COMMIT',
      'CONTROLLER_LOCAL',
      'ERP_SOURCE',
      'OPERATOR_ENTERED',
      'UNKNOWN',
    ]),
    sampleTime: FrozenText(40),
    snapshotDigestSha256: Sha256Schema,
    observationTime: Mes0TimestampSchema,
    visibility: Mes0VisibilitySchema,
  })
  .superRefine((response, context) => {
    if (response.status === 'OK') {
      if (
        response.observedRevision === null ||
        response.observedStatus === null ||
        response.partDisplayId === null ||
        response.quantity === null ||
        response.quantityUnit === null
      ) {
        context.addIssue({
          code: 'custom',
          message: 'An OK ERP response must contain the complete work-order observation.',
        });
      }
    }
  });
export type ErpWorkOrderObserveResponse = z.infer<typeof ErpWorkOrderObserveResponseSchema>;

export interface ErpWorkOrderAdapter {
  readonly contractVersion: typeof MES0_ERP_ADAPTER_CONTRACT_VERSION;
  readonly adapterKind: 'ERP_WORK_ORDER';
  readonly mode: 'READ_ONLY';
  observeWorkOrder(request: ErpWorkOrderObserveRequest): ErpWorkOrderObserveResponse;
}

export interface ProcessControllerAdapter {
  readonly contractVersion: typeof MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION;
  readonly adapterKind: 'PROCESS_CONTROLLER';
  readonly mode: 'READ_ONLY';
  importRunSnapshot(request: ProcessControllerImportRequest): ProcessControllerImportResponse;
}

export type FakeProcessControllerSnapshot = {
  externalRunId: string;
  externalSessionId: string;
  equipmentId: string;
  organizationId: string;
  projectId: string;
  travelerInstanceId: string;
  operationInstanceId: string;
  processBaselineRef: Mes0ProcessBaselineRef;
  sourceClock: ProcessControllerImportResponse['sourceClock'];
  sampleTime: string;
  commandedSetpoints: Mes0ControllerParameter[];
  measuredActuals: Mes0ControllerParameter[];
  sourceSnapshot: NonNullable<ProcessControllerImportResponse['sourceSnapshot']>;
};

export type FakeErpWorkOrderSnapshot = {
  externalWorkOrderId: string;
  organizationId: string;
  projectId: string;
  observedRevision: string;
  observedStatus: string;
  partDisplayId: string;
  quantity: number;
  quantityUnit: string;
  sourceClock: ErpWorkOrderObserveResponse['sourceClock'];
  sampleTime: string;
};

export type FakeAdapterScript =
  | { type: 'SNAPSHOT' }
  | { type: 'UNAVAILABLE' }
  | { type: 'MALFORMED' }
  | { type: 'UNAUTHORIZED' }
  | { type: 'FORCE_STATUS'; status: Mes0AdapterStatus };

function catalogNames(entries: readonly Mes0AdapterFieldCatalogEntry[]): string[] {
  return entries.map((entry) => entry.name);
}

export function processControllerRequestFieldNames(): string[] {
  return catalogNames(PROCESS_CONTROLLER_REQUEST_FIELDS);
}

export function processControllerResponseFieldNames(): string[] {
  return catalogNames(PROCESS_CONTROLLER_RESPONSE_FIELDS);
}

export function erpWorkOrderRequestFieldNames(): string[] {
  return catalogNames(ERP_WORK_ORDER_REQUEST_FIELDS);
}

export function erpWorkOrderResponseFieldNames(): string[] {
  return catalogNames(ERP_WORK_ORDER_RESPONSE_FIELDS);
}

export function assertAdapterFieldCatalog(
  catalog: readonly Mes0AdapterFieldCatalogEntry[],
  schemaKeys: readonly string[],
): Mes0Result<true> {
  const catalogKeys = catalog.map((entry) => entry.name).sort();
  const sortedSchema = [...schemaKeys].sort();
  if (hashCanonicalJson(catalogKeys) !== hashCanonicalJson(sortedSchema)) {
    return mes0Fail(
      'ADAPTER_CONTRACT_INCOMPATIBLE',
      'Adapter field catalog drifted from the Zod contract.',
    );
  }
  return mes0Ok(true);
}

function commitTimestamp(value: string) {
  return {
    value,
    source: 'FORGEOPS_COMMIT' as const,
    role: 'COMMIT' as const,
  };
}

function observationTimestamp(
  value: string,
  source: ProcessControllerImportResponse['sourceClock'],
) {
  return {
    value,
    source,
    role: 'OBSERVATION' as const,
  };
}

function classifyControllerStatus(input: {
  request: ProcessControllerImportRequest;
  snapshot: FakeProcessControllerSnapshot | undefined;
  script: FakeAdapterScript;
}): Mes0AdapterStatus {
  if (input.script.type === 'UNAVAILABLE') {
    return 'UNAVAILABLE';
  }
  if (input.script.type === 'MALFORMED') {
    return 'MALFORMED';
  }
  if (input.script.type === 'UNAUTHORIZED') {
    return 'UNAUTHORIZED';
  }
  if (input.script.type === 'FORCE_STATUS') {
    return input.script.status;
  }
  if (input.request.contractVersion !== MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION) {
    return 'CONTRACT_INCOMPATIBLE';
  }
  if (input.snapshot === undefined) {
    return 'UNAVAILABLE';
  }
  const scope = evaluateMes0Scope(input.request.organizationId, input.request.projectId, {
    organizationId: input.snapshot.organizationId,
    projectId: input.snapshot.projectId,
  });
  if (!scope.ok) {
    return 'UNBOUND';
  }
  if (
    input.snapshot.travelerInstanceId !== input.request.travelerInstanceId ||
    input.snapshot.operationInstanceId !== input.request.operationInstanceId ||
    input.snapshot.externalRunId !== input.request.expectedExternalRunId ||
    input.snapshot.externalSessionId !== input.request.expectedExternalSessionId ||
    input.snapshot.equipmentId !== input.request.expectedEquipmentId
  ) {
    return 'UNBOUND';
  }
  if (
    hashCanonicalJson(input.snapshot.processBaselineRef) !==
    hashCanonicalJson(input.request.expectedProcessBaselineRef)
  ) {
    return 'UNBOUND';
  }
  if (
    input.snapshot.commandedSetpoints.some(
      (parameter) => !Mes0ControllerParameterSchema.safeParse(parameter).success,
    ) ||
    input.snapshot.measuredActuals.some(
      (parameter) => !Mes0ControllerParameterSchema.safeParse(parameter).success,
    )
  ) {
    return 'MALFORMED';
  }
  if (input.snapshot.sourceClock === 'UNKNOWN') {
    return 'MALFORMED';
  }
  const clock = evaluateMes0Clock(
    commitTimestamp(input.request.forgeopsCommitTime),
    observationTimestamp(input.snapshot.sampleTime, input.snapshot.sourceClock),
  );
  if (!clock.ok) {
    return clock.code === 'CLOCK_SKEW' ? 'STALE' : 'MALFORMED';
  }
  const sample = parseMes0Instant(input.snapshot.sampleTime);
  const commit = parseMes0Instant(input.request.forgeopsCommitTime);
  if (!sample.ok || !commit.ok) {
    return 'MALFORMED';
  }
  if (Math.abs(sample.value - commit.value) > MES0_CLOCK_SKEW_BOUND_MS) {
    return 'STALE';
  }
  return 'OK';
}

function classifyErpStatus(input: {
  request: ErpWorkOrderObserveRequest;
  snapshot: FakeErpWorkOrderSnapshot | undefined;
  script: FakeAdapterScript;
}): Mes0AdapterStatus {
  if (input.script.type === 'UNAVAILABLE') {
    return 'UNAVAILABLE';
  }
  if (input.script.type === 'MALFORMED') {
    return 'MALFORMED';
  }
  if (input.script.type === 'UNAUTHORIZED') {
    return 'UNAUTHORIZED';
  }
  if (input.script.type === 'FORCE_STATUS') {
    return input.script.status;
  }
  if (input.request.contractVersion !== MES0_ERP_ADAPTER_CONTRACT_VERSION) {
    return 'CONTRACT_INCOMPATIBLE';
  }
  if (input.snapshot === undefined) {
    return 'UNAVAILABLE';
  }
  const scope = evaluateMes0Scope(input.request.organizationId, input.request.projectId, {
    organizationId: input.snapshot.organizationId,
    projectId: input.snapshot.projectId,
  });
  if (!scope.ok) {
    return 'UNBOUND';
  }
  if (input.snapshot.externalWorkOrderId !== input.request.expectedExternalWorkOrderId) {
    return 'UNBOUND';
  }
  if (
    input.snapshot.observedRevision.trim().length === 0 ||
    input.snapshot.observedStatus.trim().length === 0 ||
    input.snapshot.partDisplayId.trim().length === 0 ||
    !Number.isFinite(input.snapshot.quantity) ||
    input.snapshot.quantityUnit.trim().length === 0
  ) {
    return 'UNBOUND';
  }
  const clock = evaluateMes0Clock(
    commitTimestamp(input.request.forgeopsCommitTime),
    observationTimestamp(input.snapshot.sampleTime, input.snapshot.sourceClock),
  );
  if (!clock.ok) {
    return clock.code === 'CLOCK_SKEW' ? 'STALE' : 'MALFORMED';
  }
  return 'OK';
}

export class FakeProcessControllerAdapter implements ProcessControllerAdapter {
  readonly contractVersion = MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION;
  readonly adapterKind = 'PROCESS_CONTROLLER' as const;
  readonly mode = 'READ_ONLY' as const;

  private readonly snapshots: Readonly<Record<string, FakeProcessControllerSnapshot>>;
  private readonly scripts: Readonly<Record<string, FakeAdapterScript>>;
  private readonly replay = new Map<string, ProcessControllerImportResponse>();

  constructor(input: {
    snapshots?: Record<string, FakeProcessControllerSnapshot>;
    scripts?: Record<string, FakeAdapterScript>;
  }) {
    this.snapshots = input.snapshots ?? {};
    this.scripts = input.scripts ?? {};
  }

  importRunSnapshot(request: ProcessControllerImportRequest): ProcessControllerImportResponse {
    const cached = this.replay.get(request.idempotencyKey);
    if (cached !== undefined) {
      return cached;
    }
    const parsed = ProcessControllerImportRequestSchema.safeParse(request);
    if (!parsed.success) {
      const failed = this.failClosed(request, 'MALFORMED', 'empty-digest');
      this.replay.set(request.idempotencyKey, failed);
      return failed;
    }
    const snapshot = this.snapshots[request.expectedExternalRunId];
    const script = this.scripts[request.expectedExternalRunId] ?? { type: 'SNAPSHOT' };
    if (script.type === 'MALFORMED') {
      const failed = this.failClosed(request, 'MALFORMED', 'malformed-digest');
      this.replay.set(request.idempotencyKey, failed);
      return failed;
    }
    const status = classifyControllerStatus({ request: parsed.data, snapshot, script });
    const sourceSnapshot = snapshot?.sourceSnapshot ?? null;
    const digest = hashCanonicalJson(snapshot ?? null);
    const response: ProcessControllerImportResponse = {
      contractVersion: MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
      adapterKind: 'PROCESS_CONTROLLER',
      sourceShape: parsed.data.sourceShape,
      status,
      correlationId: parsed.data.correlationId,
      idempotencyKey: parsed.data.idempotencyKey,
      externalRunId: snapshot?.externalRunId ?? parsed.data.expectedExternalRunId,
      externalSessionId: snapshot?.externalSessionId ?? null,
      travelerInstanceId: snapshot?.travelerInstanceId ?? parsed.data.travelerInstanceId,
      operationInstanceId: snapshot?.operationInstanceId ?? parsed.data.operationInstanceId,
      equipmentId: snapshot?.equipmentId ?? null,
      sourceClock: snapshot?.sourceClock ?? 'UNKNOWN',
      sampleTime: snapshot?.sampleTime ?? parsed.data.forgeopsCommitTime,
      commandedSetpoints: snapshot?.commandedSetpoints ?? [],
      measuredActuals: snapshot?.measuredActuals ?? [],
      processBaselineRef: snapshot?.processBaselineRef ?? null,
      snapshotDigestSha256: digest,
      sourceSnapshot,
      observationTime: commitTimestamp(parsed.data.forgeopsCommitTime),
      visibility: MES0_SYNTHETIC_VISIBILITY,
    };
    const parsedResponse = ProcessControllerImportResponseSchema.safeParse(response);
    if (!parsedResponse.success) {
      const failed = this.failClosed(parsed.data, 'MALFORMED', 'response-schema');
      this.replay.set(request.idempotencyKey, failed);
      return failed;
    }
    this.replay.set(request.idempotencyKey, parsedResponse.data);
    return parsedResponse.data;
  }

  mutateControllerState(operation: string): Mes0Fail {
    return refuseProcessControllerMutation(operation);
  }

  private failClosed(
    request: ProcessControllerImportRequest,
    status: Mes0AdapterStatus,
    digestSeed: string,
  ): ProcessControllerImportResponse {
    return {
      contractVersion: MES0_PROCESS_CONTROLLER_ADAPTER_CONTRACT_VERSION,
      adapterKind: 'PROCESS_CONTROLLER',
      sourceShape: request.sourceShape,
      status,
      correlationId: request.correlationId,
      idempotencyKey: request.idempotencyKey,
      externalRunId: request.expectedExternalRunId,
      externalSessionId: null,
      travelerInstanceId: request.travelerInstanceId,
      operationInstanceId: request.operationInstanceId,
      equipmentId: null,
      sourceClock: 'UNKNOWN',
      sampleTime: request.forgeopsCommitTime,
      commandedSetpoints: [],
      measuredActuals: [],
      processBaselineRef: null,
      snapshotDigestSha256: hashCanonicalJson({ digestSeed, status }),
      sourceSnapshot: null,
      observationTime: commitTimestamp(request.forgeopsCommitTime),
      visibility: MES0_SYNTHETIC_VISIBILITY,
    };
  }
}

export class FakeErpWorkOrderAdapter implements ErpWorkOrderAdapter {
  readonly contractVersion = MES0_ERP_ADAPTER_CONTRACT_VERSION;
  readonly adapterKind = 'ERP_WORK_ORDER' as const;
  readonly mode = 'READ_ONLY' as const;

  private readonly snapshots: Readonly<Record<string, FakeErpWorkOrderSnapshot>>;
  private readonly scripts: Readonly<Record<string, FakeAdapterScript>>;
  private readonly replay = new Map<string, ErpWorkOrderObserveResponse>();

  constructor(input: {
    snapshots?: Record<string, FakeErpWorkOrderSnapshot>;
    scripts?: Record<string, FakeAdapterScript>;
  }) {
    this.snapshots = input.snapshots ?? {};
    this.scripts = input.scripts ?? {};
  }

  observeWorkOrder(request: ErpWorkOrderObserveRequest): ErpWorkOrderObserveResponse {
    const cached = this.replay.get(request.idempotencyKey);
    if (cached !== undefined) {
      return cached;
    }
    const parsed = ErpWorkOrderObserveRequestSchema.safeParse(request);
    if (!parsed.success) {
      const failed = this.failClosed(request, 'MALFORMED');
      this.replay.set(request.idempotencyKey, failed);
      return failed;
    }
    const snapshot = this.snapshots[request.expectedExternalWorkOrderId];
    const script = this.scripts[request.expectedExternalWorkOrderId] ?? { type: 'SNAPSHOT' };
    const status = classifyErpStatus({ request: parsed.data, snapshot, script });
    const response: ErpWorkOrderObserveResponse = {
      contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      adapterKind: 'ERP_WORK_ORDER',
      sourceShape: parsed.data.sourceShape,
      status,
      correlationId: parsed.data.correlationId,
      idempotencyKey: parsed.data.idempotencyKey,
      externalWorkOrderId: snapshot?.externalWorkOrderId ?? parsed.data.expectedExternalWorkOrderId,
      observedRevision: snapshot?.observedRevision ?? null,
      observedStatus: snapshot?.observedStatus ?? null,
      partDisplayId: snapshot?.partDisplayId ?? null,
      quantity: snapshot?.quantity ?? null,
      quantityUnit: snapshot?.quantityUnit ?? null,
      sourceClock: snapshot?.sourceClock ?? 'UNKNOWN',
      sampleTime: snapshot?.sampleTime ?? parsed.data.forgeopsCommitTime,
      snapshotDigestSha256: hashCanonicalJson(snapshot ?? null),
      observationTime: commitTimestamp(parsed.data.forgeopsCommitTime),
      visibility: MES0_SYNTHETIC_VISIBILITY,
    };
    const parsedResponse = ErpWorkOrderObserveResponseSchema.safeParse(response);
    if (!parsedResponse.success) {
      const failed = this.failClosed(parsed.data, 'MALFORMED');
      this.replay.set(request.idempotencyKey, failed);
      return failed;
    }
    this.replay.set(request.idempotencyKey, parsedResponse.data);
    return parsedResponse.data;
  }

  writeWorkOrder(operation: string): Mes0Fail {
    return refuseErpMutation(operation);
  }

  decrementInventory(): Mes0Fail {
    return refuseErpMutation('decrementInventory');
  }

  private failClosed(
    request: ErpWorkOrderObserveRequest,
    status: Mes0AdapterStatus,
  ): ErpWorkOrderObserveResponse {
    return {
      contractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      adapterKind: 'ERP_WORK_ORDER',
      sourceShape: request.sourceShape,
      status,
      correlationId: request.correlationId,
      idempotencyKey: request.idempotencyKey,
      externalWorkOrderId: request.expectedExternalWorkOrderId,
      observedRevision: null,
      observedStatus: null,
      partDisplayId: null,
      quantity: null,
      quantityUnit: null,
      sourceClock: 'UNKNOWN',
      sampleTime: request.forgeopsCommitTime,
      snapshotDigestSha256: hashCanonicalJson({ status, seed: 'erp-fail-closed' }),
      observationTime: commitTimestamp(request.forgeopsCommitTime),
      visibility: MES0_SYNTHETIC_VISIBILITY,
    };
  }
}

export function toAdapterObservation(
  adapterKind: 'ERP_WORK_ORDER' | 'PROCESS_CONTROLLER',
  sourceShape: 'GENERIC' | 'EPICOR_SHAPED' | 'SPRAYMANAGER_SHAPED',
  contractVersion: string,
  response: {
    correlationId: string;
    idempotencyKey: string;
    status: Mes0AdapterStatus;
    snapshotDigestSha256: string;
    observationTime: { value: string; source: 'FORGEOPS_COMMIT'; role: 'COMMIT' };
    visibility: Mes0Visibility;
    organizationId: string;
    projectId: string;
  },
): Mes0Result<Mes0AdapterObservation> {
  return Mes0AdapterObservationSchema.safeParse({
    kind: 'MES0_ADAPTER_OBSERVATION',
    adapterKind,
    contractVersion,
    sourceShape,
    mode: 'READ_ONLY',
    correlationId: response.correlationId,
    idempotencyKey: response.idempotencyKey,
    organizationId: response.organizationId,
    projectId: response.projectId,
    status: response.status,
    snapshotDigestSha256: response.snapshotDigestSha256,
    observationTime: response.observationTime,
    visibility: response.visibility,
  }).success
    ? mes0Ok({
        kind: 'MES0_ADAPTER_OBSERVATION',
        adapterKind,
        contractVersion,
        sourceShape,
        mode: 'READ_ONLY',
        correlationId: response.correlationId,
        idempotencyKey: response.idempotencyKey,
        organizationId: response.organizationId,
        projectId: response.projectId,
        status: response.status,
        snapshotDigestSha256: response.snapshotDigestSha256,
        observationTime: response.observationTime,
        visibility: response.visibility,
      })
    : mes0Fail('ADAPTER_MALFORMED', 'Adapter observation failed schema validation.');
}

export function listForbiddenAdapterOperations(): {
  erp: readonly string[];
  processController: readonly string[];
} {
  return {
    erp: FORBIDDEN_ERP_OPERATIONS,
    processController: FORBIDDEN_PROCESS_CONTROLLER_OPERATIONS,
  };
}
