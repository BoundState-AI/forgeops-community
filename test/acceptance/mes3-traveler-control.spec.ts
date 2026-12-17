// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '../../packages/shared/src/auth';
import {
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES0_SYNTHETIC_VISIBILITY,
} from '../../packages/shared/src/mes0';
import { FakeErpWorkOrderAdapter } from '../../packages/shared/src/mes0-adapters';
import {
  MES0_DISPLAY,
  MES0_INSPECTOR_PERSON_ID,
  MES0_INSPECTOR_SESSION_ID,
  MES0_PUMP_COVER_IDS,
  createEpicorShapedWorkOrderSnapshot,
  createErpWorkOrderObserveRequest,
  createPumpCoverTravelerDefinition,
  createPumpCoverTravelerInstance,
  createSyntheticPumpCoverFixture,
  fixtureContainsPrivateIdentifier,
} from '../../packages/shared/src/mes0-fixtures';
import {
  FORBIDDEN_MES3_ERP_WRITE_OPERATIONS,
  MES3_PRODUCTION_RELEASE_STATE,
  Mes3ErpWorkOrderObservationSchema,
  Mes3InstantiateTravelerRequestSchema,
  Mes3RecordSupersessionDispositionRequestSchema,
  Mes3SupersessionDispositionSchema,
  Mes3TravelerRevisionBindingSchema,
  computeMes3RevisionContentDigest,
  evaluateMes3BaselineReleaseGate,
  evaluateMes3Cardinality,
  evaluateMes3ErpObservationGate,
  evaluateMes3InstructionPins,
  evaluateMes3OperationSequence,
  evaluateMes3ReleasedImmutability,
  evaluateMes3SupersessionDisposition,
  evaluateMes3Visibility,
  mes3Sha256,
  refuseMes3ErpWrite,
  type Mes3BaselineGateInput,
  type Mes3ErpWorkOrderAssociation,
  type Mes3ErpWorkOrderObservation,
  type Mes3RefusalCode,
  type Mes3Result,
  type Mes3SupersessionDisposition,
  type Mes3TravelerInstance,
  type Mes3TravelerOperationDraft,
  type Mes3TravelerRevision,
  type Mes3TravelerRevisionBinding,
} from '../../packages/shared/src/mes3-traveler';
import { SYNTHETIC_ORGANIZATION_ID } from '../../packages/shared/src/organization';
import { SYNTHETIC_PROJECT_ID } from '../../packages/shared/src/programs';
import { RELATIONSHIP_TYPES, pinRequired } from '../../packages/shared/src/relationships';
import { describe, expect, it, vi } from 'vitest';

import type { PolicyService } from '../../apps/api/src/policy/policy.service';
import type { ProgramsService } from '../../apps/api/src/programs/programs.service';
import { MesTravelerService } from '../../apps/api/src/mes-traveler/mes-traveler.service';
import type {
  MesTravelerInstanceDetail,
  MesTravelerStore,
} from '../../apps/api/src/mes-traveler/mes-traveler.store';

const goldenDefinition = createPumpCoverTravelerDefinition();
const goldenMes0Instance = createPumpCoverTravelerInstance();

const processBaselineId = '0190f0e5-0000-7000-a000-00000000b003';
const instructionDocumentId = '0190f0e5-0000-7000-a000-00000000b004';
const travelerRevisionId = '0190f0e5-0000-7000-a000-00000000b005';
const successorRevisionId = '0190f0e5-0000-7000-a000-00000000b006';
const secondUnitId = '0190f0e5-0000-7000-a000-00000000b007';
const initialBindingId = '0190f0e5-0000-7000-a000-00000000b00a';
const migrationBindingId = '0190f0e5-0000-7000-a000-00000000b00b';
const dispositionId = '0190f0e5-0000-7000-a000-00000000b009';
const fixedNow = '2026-08-27T15:00:00.000Z';

const goldenOperations: Mes3TravelerOperationDraft[] = goldenDefinition.operations.map(
  (operation) => ({
    sequence: operation.sequence,
    operationKind: operation.operationKind,
    displayId: operation.displayId,
    instructionDocumentId,
    instructionRevisionId: operation.instructionRevisionId,
    mandatory: operation.mandatory,
    predecessorSequences: operation.predecessorSequences,
    processBaseline: operation.processBaseline,
  }),
);

function expectRefusal<T>(result: Mes3Result<T>, code: Mes3RefusalCode): void {
  expect(result).toEqual(expect.objectContaining({ ok: false, code }));
}

function validBaselineGate(overrides: Partial<Mes3BaselineGateInput> = {}): Mes3BaselineGateInput {
  return {
    processBaselineExists: true,
    processBaselineId,
    processBaselineOrganizationId: SYNTHETIC_ORGANIZATION_ID,
    processBaselineProjectId: SYNTHETIC_PROJECT_ID,
    processBaselinePurpose: 'RELEASE',
    expectedOrganizationId: SYNTHETIC_ORGANIZATION_ID,
    expectedProjectId: SYNTHETIC_PROJECT_ID,
    expectedProcessBaselineId: processBaselineId,
    supersededWithoutDisposition: false,
    impactEvaluationStatus: 'COMPLETE',
    openBaselineImpactItemCount: 0,
    relationshipPinnedBaselineId: processBaselineId,
    ...overrides,
  };
}

function releasedTravelerRevision(
  overrides: Partial<Mes3TravelerRevision> = {},
): Mes3TravelerRevision {
  const digest = computeMes3RevisionContentDigest({
    processBaselineId,
    operations: goldenOperations,
  });
  if (!digest.ok) throw new Error(digest.message);

  return {
    id: travelerRevisionId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    definitionId: goldenDefinition.id,
    revisionNumber: 1,
    state: 'RELEASED',
    processFamily: goldenDefinition.processFamily,
    processBaselineId,
    derivationRelationshipId: '0190f0e5-0000-7000-a000-00000000b008',
    contentDigestSha256: digest.value,
    operations: goldenOperations.map((operation, index) => ({
      ...operation,
      id: goldenDefinition.operations[index]?.id ?? MES0_PUMP_COVER_IDS.kittingOpDef,
      revisionId: travelerRevisionId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
    })),
    releasedAt: fixedNow,
    releasedByPersonId: MES0_INSPECTOR_PERSON_ID,
    releasedBySessionId: MES0_INSPECTOR_SESSION_ID,
    supersededAt: null,
    supersededByRevisionId: null,
    supersededByPersonId: null,
    supersededBySessionId: null,
    visibility: MES0_SYNTHETIC_VISIBILITY,
    createdAt: fixedNow,
    updatedAt: fixedNow,
    ...overrides,
  };
}

function travelerInstance(): Mes3TravelerInstance {
  return {
    id: goldenMes0Instance.id,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    definitionId: goldenDefinition.id,
    currentRevisionBindingId: initialBindingId,
    displayId: goldenMes0Instance.displayId,
    cardinality: 'SERIALIZED_UNIT',
    serializedUnitIdentityId: goldenMes0Instance.boundIdentityId,
    serializedUnitDisplayId: MES0_DISPLAY.unit,
    state: 'PENDING_ASSOCIATION',
    erpWorkOrderAssociationId: null,
    visibility: MES0_SYNTHETIC_VISIBILITY,
    createdAt: fixedNow,
    updatedAt: fixedNow,
  };
}

const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: MES0_INSPECTOR_PERSON_ID,
  sessionId: MES0_INSPECTOR_SESSION_ID,
  displayName: 'Synthetic MES3 Quality Authority',
  email: 'mes3-quality@synthetic.invalid',
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function allowedService(store: MesTravelerStore): MesTravelerService {
  const policy = {
    decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
  } as unknown as PolicyService;
  const programs = {
    assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProgramsService;
  return new MesTravelerService(store, policy, programs, {
    sourceSystem: 'SYNTHETIC_FAKE_ERP',
    adapter: new FakeErpWorkOrderAdapter({
      snapshots: {
        [MES0_DISPLAY.workOrder]: {
          ...createEpicorShapedWorkOrderSnapshot(),
          sampleTime: new Date().toISOString(),
        },
      },
    }),
  });
}

function instanceDetail(): MesTravelerInstanceDetail {
  const binding: Mes3TravelerRevisionBinding = {
    id: initialBindingId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    travelerInstanceId: goldenMes0Instance.id,
    travelerRevisionId,
    bindingKind: 'INITIAL',
    supersedesBindingId: null,
    supersessionDispositionId: null,
    revisionContentDigestSha256: releasedTravelerRevision().contentDigestSha256,
    actorPersonId: principal.personId,
    actorSessionId: principal.sessionId!,
    boundAt: fixedNow,
    transactionBinding: 'txid:synthetic-mes3-initial-binding',
    visibility: MES0_SYNTHETIC_VISIBILITY,
    createdAt: fixedNow,
  };
  return {
    instance: travelerInstance(),
    currentBinding: binding,
    boundRevision: releasedTravelerRevision(),
    erpAssociation: null,
    associatedObservation: null,
    revisionBindings: [binding],
    erpObservations: [],
    dispositions: [],
  };
}

function observationHarness(): {
  service: MesTravelerService;
  persisted: Mes3ErpWorkOrderObservation[];
  associations: Mes3ErpWorkOrderAssociation[];
  association: () => string | null;
  observeErp: MesTravelerStore['observeErp'];
  associateErpObservation: MesTravelerStore['associateErpObservation'];
} {
  const persisted: Mes3ErpWorkOrderObservation[] = [];
  const associations: Mes3ErpWorkOrderAssociation[] = [];
  let associatedObservationId: string | null = null;
  const observeErp: MesTravelerStore['observeErp'] = vi.fn(async (params) => {
    const row = {
      id: params.observationId,
      organizationId: params.organizationId,
      projectId: SYNTHETIC_PROJECT_ID,
      travelerInstanceId: params.instanceId,
      adapterKind: 'ERP_WORK_ORDER',
      adapterContractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
      sourceShape: params.sourceShape,
      sourceSystem: params.sourceSystem,
      externalWorkOrderId: params.externalWorkOrderId,
      expectedObservedRevision: params.expectedObservedRevision,
      observedRevision: params.observedRevision,
      observedStatus: params.observedStatus,
      observedPartDisplayId: params.observedPartDisplayId,
      observedQuantity: params.observedQuantity,
      observedQuantityUnit: params.observedQuantityUnit,
      observationTime: params.observationTime,
      observationTimeSource: params.observationTimeSource,
      forgeopsCommittedAt: params.forgeopsCommittedAt,
      synchronizationStatus: params.synchronizationStatus,
      adapterStatus: params.adapterStatus,
      snapshotDigestSha256: params.snapshotDigestSha256,
      correlationId: params.correlationId,
      idempotencyKey: params.idempotencyKey,
      actorPersonId: params.actorPersonId,
      actorSessionId: params.actorSessionId,
      transactionBinding: 'txid:synthetic-mes3-acceptance',
      visibility: params.visibility,
      createdAt: fixedNow,
    } as Mes3ErpWorkOrderObservation;
    persisted.push(row);
    return row;
  });
  const associateErpObservation: MesTravelerStore['associateErpObservation'] = vi.fn(
    async (params) => {
      const observation = persisted.find((candidate) => candidate.id === params.observationId);
      if (!observation) return null;
      const association: Mes3ErpWorkOrderAssociation = {
        id: params.associationId,
        organizationId: params.organizationId,
        projectId: SYNTHETIC_PROJECT_ID,
        travelerInstanceId: params.instanceId,
        observationId: params.observationId,
        expectedExternalWorkOrderId: params.expectedExternalWorkOrderId,
        expectedObservedRevision: params.expectedObservedRevision,
        observationSnapshotDigestSha256: observation.snapshotDigestSha256,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        associatedAt: fixedNow,
        transactionBinding: 'txid:synthetic-mes3-association',
        visibility: params.visibility,
        createdAt: fixedNow,
      };
      associations.push(association);
      associatedObservationId = params.observationId;
      return association;
    },
  );
  const store = {
    loadInstance: vi.fn().mockResolvedValue(instanceDetail()),
    loadErpObservation: vi.fn(async (_organizationId: string, observationId: string) =>
      persisted.find((candidate) => candidate.id === observationId),
    ),
    findIdempotentResult: vi.fn().mockResolvedValue(null),
    observeErp,
    associateErpObservation,
  } as unknown as MesTravelerStore;
  return {
    service: allowedService(store),
    persisted,
    associations,
    association: () => associatedObservationId,
    observeErp,
    associateErpObservation,
  };
}

describe('MES3 traveler control — behavioral acceptance', () => {
  it('MEX-01: Given the pump-cover plan, When its ordered operations and baseline derivation are released, Then one exact baseline revision is pinned by the existing Relationship contract', () => {
    const sequence = evaluateMes3OperationSequence([...goldenOperations].reverse());
    expect(sequence.ok).toBe(true);
    if (sequence.ok) {
      expect(sequence.value.map((operation) => operation.sequence)).toEqual([1, 2, 3, 4, 5]);
    }

    expect(evaluateMes3BaselineReleaseGate(validBaselineGate())).toEqual({ ok: true, value: true });
    expectRefusal(
      evaluateMes3BaselineReleaseGate(
        validBaselineGate({ relationshipPinnedBaselineId: successorRevisionId }),
      ),
      'BASELINE_RELATIONSHIP_MISMATCH',
    );

    const derivesFrom = RELATIONSHIP_TYPES.find((entry) => entry.key === 'DERIVES_FROM');
    expect(derivesFrom?.allowedSources).toContain('TravelerRevision');
    expect(derivesFrom?.allowedTargets).toContain('ConfigurationBaseline');
    expect(pinRequired('DERIVES_FROM', 'ConfigurationBaseline', 'target')).toBe(true);
  });

  it('MEX-01: Given unordered, duplicate, gapped, or backward-dependent operations, When release ordering is evaluated, Then only the deterministic complete sequence is accepted', () => {
    expectRefusal(evaluateMes3OperationSequence([]), 'SEQUENCE_INVALID');
    expectRefusal(
      evaluateMes3OperationSequence([
        goldenOperations[0]!,
        { ...goldenOperations[1]!, sequence: 1 },
      ]),
      'SEQUENCE_INVALID',
    );
    expectRefusal(
      evaluateMes3OperationSequence([
        goldenOperations[0]!,
        { ...goldenOperations[1]!, sequence: 3 },
      ]),
      'SEQUENCE_INVALID',
    );
    expectRefusal(
      evaluateMes3OperationSequence([
        { ...goldenOperations[0]!, predecessorSequences: [2] },
        goldenOperations[1]!,
      ]),
      'SEQUENCE_INVALID',
    );
  });

  it('MEX-01A: Given the reusable pump-cover definition, When instances are requested, Then each request binds exactly one distinct serialized unit and rejects lot, quantity, mixed, or null bindings', () => {
    expect(
      evaluateMes3Cardinality({
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: goldenMes0Instance.boundIdentityId,
        serializedUnitDisplayId: MES0_DISPLAY.unit,
      }),
    ).toEqual({ ok: true, value: true });
    expect(
      evaluateMes3Cardinality({
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: secondUnitId,
        serializedUnitDisplayId: 'UNIT-SYN-HN-0002',
      }),
    ).toEqual({ ok: true, value: true });

    for (const cardinality of ['LOT_CONTROLLED', 'WORK_ORDER_QUANTITY']) {
      expectRefusal(
        evaluateMes3Cardinality({
          cardinality,
          serializedUnitIdentityId: goldenMes0Instance.boundIdentityId,
          serializedUnitDisplayId: MES0_DISPLAY.unit,
        }),
        'CARDINALITY_VIOLATION',
      );
    }
    expectRefusal(
      evaluateMes3Cardinality({
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: null,
        serializedUnitDisplayId: null,
      }),
      'CARDINALITY_VIOLATION',
    );
    expect(
      Mes3InstantiateTravelerRequestSchema.safeParse({
        displayId: goldenMes0Instance.displayId,
        cardinality: 'SERIALIZED_UNIT',
        serializedUnitIdentityId: goldenMes0Instance.boundIdentityId,
        serializedUnitDisplayId: MES0_DISPLAY.unit,
        serializedUnitIdentityIds: [goldenMes0Instance.boundIdentityId, secondUnitId],
      }).success,
    ).toBe(false);
  });

  it('MEX-02: Given missing, cross-scope, unreleased, superseded, impacted, or inconsistently pinned baselines, When traveler release is evaluated, Then every stale baseline path fails closed', () => {
    const cases: Array<[Partial<Mes3BaselineGateInput>, Mes3RefusalCode]> = [
      [{ processBaselineExists: false }, 'BASELINE_MISSING'],
      [{ processBaselineOrganizationId: secondUnitId }, 'SCOPE_MISMATCH'],
      [{ processBaselineProjectId: secondUnitId }, 'SCOPE_MISMATCH'],
      [{ processBaselinePurpose: 'AUDIT_SNAPSHOT' }, 'BASELINE_UNRELEASED'],
      [{ supersededWithoutDisposition: true }, 'BASELINE_SUPERSEDED'],
      [{ impactEvaluationStatus: 'PENDING' }, 'BASELINE_IMPACT_OPEN'],
      [{ impactEvaluationStatus: 'TRUNCATED' }, 'BASELINE_IMPACT_OPEN'],
      [{ openBaselineImpactItemCount: 1 }, 'BASELINE_IMPACT_OPEN'],
      [{ processBaselineId: successorRevisionId }, 'SCOPE_MISMATCH'],
      [{ relationshipPinnedBaselineId: successorRevisionId }, 'BASELINE_RELATIONSHIP_MISMATCH'],
    ];
    for (const [overrides, expectedCode] of cases) {
      expectRefusal(evaluateMes3BaselineReleaseGate(validBaselineGate(overrides)), expectedCode);
    }
  });

  it('MEX-03: Given the five released pump-cover instructions, When the traveler content is released, Then exact DocumentRevision pins remain digest-bound and a later revision cannot silently replace them', () => {
    const instructionGate = evaluateMes3InstructionPins(
      SYNTHETIC_ORGANIZATION_ID,
      goldenOperations.map((operation) => ({
        operationSequence: operation.sequence,
        instructionRevisionExists: true,
        instructionOrganizationId: SYNTHETIC_ORGANIZATION_ID,
        instructionDocumentId: operation.instructionDocumentId,
        instructionRevisionId: operation.instructionRevisionId,
        instructionState: 'RELEASED',
        expectedDocumentId: operation.instructionDocumentId,
        expectedRevisionId: operation.instructionRevisionId,
      })),
    );
    expect(instructionGate).toEqual({ ok: true, value: true });

    const releasedDigest = computeMes3RevisionContentDigest({
      processBaselineId,
      operations: goldenOperations,
    });
    const reboundDigest = computeMes3RevisionContentDigest({
      processBaselineId,
      operations: [
        { ...goldenOperations[0]!, instructionRevisionId: successorRevisionId },
        ...goldenOperations.slice(1),
      ],
    });
    expect(releasedDigest.ok && reboundDigest.ok).toBe(true);
    if (releasedDigest.ok && reboundDigest.ok) {
      expect(reboundDigest.value).not.toBe(releasedDigest.value);
    }

    expectRefusal(
      evaluateMes3InstructionPins(SYNTHETIC_ORGANIZATION_ID, [
        {
          operationSequence: 1,
          instructionRevisionExists: true,
          instructionOrganizationId: SYNTHETIC_ORGANIZATION_ID,
          instructionDocumentId,
          instructionRevisionId: goldenOperations[0]!.instructionRevisionId,
          instructionState: 'DRAFT',
          expectedDocumentId: instructionDocumentId,
          expectedRevisionId: goldenOperations[0]!.instructionRevisionId,
        },
      ]),
      'INSTRUCTION_INVALID',
    );
    expectRefusal(
      evaluateMes3InstructionPins(SYNTHETIC_ORGANIZATION_ID, [
        {
          operationSequence: 1,
          instructionRevisionExists: true,
          instructionOrganizationId: SYNTHETIC_ORGANIZATION_ID,
          instructionDocumentId,
          instructionRevisionId: successorRevisionId,
          instructionState: 'RELEASED',
          expectedDocumentId: instructionDocumentId,
          expectedRevisionId: goldenOperations[0]!.instructionRevisionId,
        },
      ]),
      'INSTRUCTION_INVALID',
    );
  });

  it('MEX-04: Given the fake read-only ERP adapter, When the synthetic work order is observed or an ERP mutation is attempted, Then observation succeeds and every write remains forbidden', () => {
    const adapter = new FakeErpWorkOrderAdapter({
      snapshots: { [MES0_DISPLAY.workOrder]: createEpicorShapedWorkOrderSnapshot() },
    });
    const observation = adapter.observeWorkOrder(createErpWorkOrderObserveRequest());
    expect(observation).toEqual(
      expect.objectContaining({
        status: 'OK',
        externalWorkOrderId: MES0_DISPLAY.workOrder,
        observedRevision: '1',
      }),
    );
    expect(adapter.mode).toBe('READ_ONLY');

    for (const operation of FORBIDDEN_MES3_ERP_WRITE_OPERATIONS) {
      expectRefusal(refuseMes3ErpWrite(operation), 'ERP_WRITE_FORBIDDEN');
    }
    expect(adapter.writeWorkOrder('completeWorkOrder')).toEqual(
      expect.objectContaining({ ok: false, code: 'ERP_WRITE_FORBIDDEN' }),
    );
  });

  it('MEX-04A: Given an invalid but structurally recordable ERP observation, When association is attempted, Then the immutable observation is persisted as evidence while the traveler association remains unchanged and the command fails closed', async () => {
    const harness = observationHarness();
    const observation = await harness.service.observeErp(
      principal,
      goldenMes0Instance.id,
      {
        sourceShape: 'EPICOR_SHAPED',
        expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
        expectedObservedRevision: '2',
      },
      'idem-mes3-acceptance-contradictory',
    );

    expect(harness.persisted).toHaveLength(1);
    expect(Mes3ErpWorkOrderObservationSchema.safeParse(harness.persisted[0]).success).toBe(true);
    expect(harness.persisted[0]).toEqual(
      expect.objectContaining({
        externalWorkOrderId: MES0_DISPLAY.workOrder,
        sourceSystem: 'SYNTHETIC_FAKE_ERP',
        observedRevision: '1',
        synchronizationStatus: 'CONTRADICTORY',
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
      }),
    );
    await expect(
      harness.service.associateErpObservation(
        principal,
        goldenMes0Instance.id,
        {
          observationId: observation.id,
          expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
          expectedObservedRevision: '2',
        },
        'idem-mes3-acceptance-associate-contradictory',
      ),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'ERP_OBSERVATION_BLOCKED' },
    });
    expect(harness.associateErpObservation).not.toHaveBeenCalled();
    expect(harness.association()).toBeNull();
  });

  it('MEX-04A: Given current, stale, unresolved, and contradictory observations, When release or association gates run, Then only the matching current observation is eligible', async () => {
    const current = evaluateMes3ErpObservationGate({
      adapterStatus: 'OK',
      synchronizationStatus: 'CURRENT',
      externalWorkOrderId: MES0_DISPLAY.workOrder,
      expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
      observedRevision: '1',
      expectedObservedRevision: '1',
    });
    expect(current).toEqual({ ok: true, value: true });

    for (const input of [
      { adapterStatus: 'STALE', synchronizationStatus: 'STALE', observedRevision: '1' },
      { adapterStatus: 'UNBOUND', synchronizationStatus: 'UNRESOLVED', observedRevision: null },
      { adapterStatus: 'OK', synchronizationStatus: 'CONTRADICTORY', observedRevision: '1' },
      { adapterStatus: 'MALFORMED', synchronizationStatus: 'UNRESOLVED', observedRevision: null },
      {
        adapterStatus: 'CONTRACT_INCOMPATIBLE',
        synchronizationStatus: 'UNRESOLVED',
        observedRevision: null,
      },
    ]) {
      expectRefusal(
        evaluateMes3ErpObservationGate({
          ...input,
          externalWorkOrderId: MES0_DISPLAY.workOrder,
          expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
          expectedObservedRevision: '1',
        }),
        'ERP_OBSERVATION_BLOCKED',
      );
    }

    const harness = observationHarness();
    const observation = await harness.service.observeErp(
      principal,
      goldenMes0Instance.id,
      {
        sourceShape: 'EPICOR_SHAPED',
        expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
        expectedObservedRevision: '1',
      },
      'idem-mes3-acceptance-current',
    );
    expect(observation.synchronizationStatus).toBe('CURRENT');
    await expect(
      harness.service.associateErpObservation(
        principal,
        goldenMes0Instance.id,
        {
          observationId: observation.id,
          expectedExternalWorkOrderId: MES0_DISPLAY.workOrder,
          expectedObservedRevision: '1',
        },
        'idem-mes3-acceptance-associate-current',
      ),
    ).resolves.toEqual(expect.objectContaining({ observationId: observation.id }));
    expect(harness.associateErpObservation).toHaveBeenCalledTimes(1);
    expect(harness.association()).toBe(observation.id);
  });

  it('MEX-05: Given a released or superseded traveler revision, When an edit or in-flight disposition is evaluated, Then history is immutable and COMPLETE_OLD versus MIGRATE_TO_NEW has explicit non-ambiguous binding intent', () => {
    expect(evaluateMes3ReleasedImmutability('DRAFT')).toEqual({ ok: true, value: true });
    expectRefusal(evaluateMes3ReleasedImmutability('RELEASED'), 'REVISION_IMMUTABLE');
    expectRefusal(evaluateMes3ReleasedImmutability('SUPERSEDED'), 'REVISION_IMMUTABLE');

    expectRefusal(
      evaluateMes3SupersessionDisposition({
        disposition: 'COMPLETE_UNDER_OLD_REVISION',
        targetRevisionId: null,
        fromRevisionState: 'RELEASED',
        fromRevisionDefinitionId: goldenDefinition.id,
        instanceBoundRevisionId: travelerRevisionId,
        fromRevisionId: travelerRevisionId,
        targetRevisionExists: false,
        targetRevisionState: null,
        targetRevisionDefinitionId: null,
      }),
      'DISPOSITION_INVALID',
    );

    expect(
      evaluateMes3SupersessionDisposition({
        disposition: 'COMPLETE_UNDER_OLD_REVISION',
        targetRevisionId: null,
        fromRevisionState: 'SUPERSEDED',
        fromRevisionDefinitionId: goldenDefinition.id,
        instanceBoundRevisionId: travelerRevisionId,
        fromRevisionId: travelerRevisionId,
        targetRevisionExists: false,
        targetRevisionState: null,
        targetRevisionDefinitionId: null,
      }),
    ).toEqual({ ok: true, value: true });
    expect(
      evaluateMes3SupersessionDisposition({
        disposition: 'MIGRATE_TO_NEW_REVISION',
        targetRevisionId: successorRevisionId,
        fromRevisionState: 'SUPERSEDED',
        fromRevisionDefinitionId: goldenDefinition.id,
        instanceBoundRevisionId: travelerRevisionId,
        fromRevisionId: travelerRevisionId,
        targetRevisionExists: true,
        targetRevisionState: 'RELEASED',
        targetRevisionDefinitionId: goldenDefinition.id,
      }),
    ).toEqual({ ok: true, value: true });
    expectRefusal(
      evaluateMes3SupersessionDisposition({
        disposition: 'MIGRATE_TO_NEW_REVISION',
        targetRevisionId: null,
        fromRevisionState: 'SUPERSEDED',
        fromRevisionDefinitionId: goldenDefinition.id,
        instanceBoundRevisionId: travelerRevisionId,
        fromRevisionId: travelerRevisionId,
        targetRevisionExists: false,
        targetRevisionState: null,
        targetRevisionDefinitionId: null,
      }),
      'DISPOSITION_INVALID',
    );
    expectRefusal(
      evaluateMes3SupersessionDisposition({
        disposition: 'COMPLETE_UNDER_OLD_REVISION',
        targetRevisionId: successorRevisionId,
        fromRevisionState: 'SUPERSEDED',
        fromRevisionDefinitionId: goldenDefinition.id,
        instanceBoundRevisionId: travelerRevisionId,
        fromRevisionId: travelerRevisionId,
        targetRevisionExists: true,
        targetRevisionState: 'RELEASED',
        targetRevisionDefinitionId: goldenDefinition.id,
      }),
      'DISPOSITION_INVALID',
    );

    const completeOld = Mes3RecordSupersessionDispositionRequestSchema.safeParse({
      disposition: 'COMPLETE_UNDER_OLD_REVISION',
      fromRevisionId: travelerRevisionId,
      targetRevisionId: null,
      rationale: 'Complete this synthetic unit under its already released revision.',
      inputDigestSha256: 'a'.repeat(64),
    });
    const migrate = Mes3RecordSupersessionDispositionRequestSchema.safeParse({
      disposition: 'MIGRATE_TO_NEW_REVISION',
      fromRevisionId: travelerRevisionId,
      targetRevisionId: successorRevisionId,
      rationale: 'Migrate this synthetic unit to the explicitly reviewed successor.',
      inputDigestSha256: 'b'.repeat(64),
    });
    expect(completeOld.success).toBe(true);
    expect(migrate.success).toBe(true);

    const initialBinding = instanceDetail().currentBinding;
    const migrationBinding: Mes3TravelerRevisionBinding = {
      ...initialBinding,
      id: migrationBindingId,
      travelerRevisionId: successorRevisionId,
      bindingKind: 'MIGRATION',
      supersedesBindingId: initialBinding.id,
      supersessionDispositionId: dispositionId,
      revisionContentDigestSha256: 'd'.repeat(64),
      boundAt: '2026-08-27T15:05:00.000Z',
      transactionBinding: 'txid:synthetic-mes3-migration-binding',
      createdAt: '2026-08-27T15:05:00.000Z',
    };
    expect(Mes3TravelerRevisionBindingSchema.safeParse(initialBinding).success).toBe(true);
    expect(Mes3TravelerRevisionBindingSchema.safeParse(migrationBinding).success).toBe(true);
    expect(
      Mes3TravelerRevisionBindingSchema.safeParse({
        ...migrationBinding,
        supersedesBindingId: null,
      }).success,
    ).toBe(false);
    expect(initialBinding.travelerRevisionId).toBe(travelerRevisionId);
    expect(migrationBinding.travelerRevisionId).toBe(successorRevisionId);
  });

  it('MEX-05: Given an authorized disposition record, When provenance is validated, Then actor, session, authority, transaction, rationale, and immutable digests are all required', () => {
    const content = {
      disposition: 'MIGRATE_TO_NEW_REVISION' as const,
      fromRevisionId: travelerRevisionId,
      targetRevisionId: successorRevisionId,
      rationale: 'Migrate the synthetic unit after controlled review.',
      inputDigestSha256: 'c'.repeat(64),
    };
    const record: Mes3SupersessionDisposition = {
      id: dispositionId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      travelerInstanceId: goldenMes0Instance.id,
      ...content,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId!,
      authorityRoleKeys: principal.roleKeys,
      committedAt: fixedNow,
      transactionBinding: 'txid:synthetic-mes3-disposition',
      contentDigestSha256: mes3Sha256(content),
      visibility: MES0_SYNTHETIC_VISIBILITY,
      createdAt: fixedNow,
    };
    expect(Mes3SupersessionDispositionSchema.safeParse(record).success).toBe(true);
    expect(
      Mes3SupersessionDispositionSchema.safeParse({ ...record, actorSessionId: null }).success,
    ).toBe(false);
    expect(Mes3SupersessionDispositionSchema.safeParse({ ...record, rationale: '' }).success).toBe(
      false,
    );
    expect(
      Mes3SupersessionDispositionSchema.safeParse({ ...record, authorityRoleKeys: [] }).success,
    ).toBe(false);
  });

  it('D-0073: Given the synthetic six-day golden-thread boundary, When MES3 contracts are exercised, Then production authority stays NOT_AUTHORIZED and no private fixture or ERP write is admitted', () => {
    const fixture = createSyntheticPumpCoverFixture();
    expect(MES3_PRODUCTION_RELEASE_STATE).toBe('NOT_AUTHORIZED');
    expect(evaluateMes3Visibility(MES0_SYNTHETIC_VISIBILITY)).toEqual({
      ok: true,
      value: MES0_SYNTHETIC_VISIBILITY,
    });
    expectRefusal(
      evaluateMes3Visibility({
        ...MES0_SYNTHETIC_VISIBILITY,
        productionReleaseState: 'AUTHORIZED',
      }),
      'UNKNOWN_MARKING',
    );
    expect(
      fixtureContainsPrivateIdentifier(
        JSON.stringify({
          unit: fixture.unit,
          powderLot: fixture.powderLot,
          display: fixture.display,
        }),
      ),
    ).toBe(false);
    expect(fixture.travelerInstance.boundIdentityId).toBe(fixture.unit.id);
    expect(fixture.erpSnapshot.externalWorkOrderId).toBe(MES0_DISPLAY.workOrder);
    for (const operation of FORBIDDEN_MES3_ERP_WRITE_OPERATIONS) {
      expectRefusal(refuseMes3ErpWrite(operation), 'ERP_WRITE_FORBIDDEN');
    }
  });
});
