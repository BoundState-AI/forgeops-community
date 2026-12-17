// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { SYNTHETIC_MARKING_TAXONOMY_VERSION } from './markings';
import {
  MES0_CLOCK_SKEW_BOUND_MS,
  MES0_CONTRACT_VERSION,
  MES0_FREEZE,
  MES0_OPERATION_TRANSITIONS,
  MES0_PRODUCTION_RELEASE_STATE,
  MES0_SYNTHETIC_VISIBILITY,
  Mes0Cs3CompositionRefSchema,
  Mes0OperationStateSchema,
  Mes0TravelerInstanceSchema,
  assertApprovalEventPrimitive,
  assertOperationIsNotWorkItem,
  assertQuantityConservation,
  applyMes0Event,
  createMes0QuantityLedger,
  createEmptyMes0World,
  digestMes0World,
  evaluateMes0AcceptanceGate,
  evaluateMes0BreakGlass,
  evaluateMes0Clock,
  evaluateMes0CommitTime,
  evaluateMes0Cs3Composition,
  evaluateMes0Genealogy,
  evaluateMes0OfflineCapture,
  evaluateMes0OperationTransition,
  evaluateMes0Scope,
  evaluateMes0SharedTerminal,
  evaluateMes0TravelerCardinality,
  evaluateMes0ValueRoles,
  evaluateMes0Visibility,
  isLegalMes0OperationTransition,
  replayMes0Events,
  spawnRepairOperation,
  spawnReworkOperation,
  type Mes0Event,
  type Mes0OperationState,
  type Mes0ProcessValue,
  type Mes0SessionBinding,
} from './mes0';
import {
  MES0_COMMIT_TIME,
  MES0_DISPLAY,
  MES0_FOREIGN_ORGANIZATION_ID,
  MES0_FOREIGN_PROJECT_ID,
  MES0_PUMP_COVER_IDS,
  MES0_OPERATOR_PERSON_ID,
  MES0_OPERATOR_SESSION_ID,
  MES0_SAMPLE_TIME,
  MES0_SKEWED_SAMPLE_TIME,
  MES0_TERMINAL_ID,
  createDisagreeingControllerActual,
  createPumpCoverCommandedSetpoint,
  createPumpCoverControllerActual,
  createPumpCoverOperationInstances,
  createPumpCoverOperatorActual,
  createPumpCoverPowderLotIdentity,
  createPumpCoverTravelerDefinition,
  createPumpCoverUnitIdentity,
  createPowderConsumeEvent,
  createSkewedControllerActual,
  createSyntheticFlangeRepairFootgunFixture,
  createSyntheticPumpCoverFixture,
  fixtureContainsPrivateIdentifier,
  mes0OperatorSession,
} from './mes0-fixtures';
import { SYNTHETIC_ORGANIZATION_ID } from './organization';
import { SYNTHETIC_PROJECT_ID } from './programs';
import { WorkItemTypeSchema } from './work';

const operationStates = Mes0OperationStateSchema.options;

function session(overrides: Partial<Mes0SessionBinding> = {}): Mes0SessionBinding {
  return {
    ...mes0OperatorSession(),
    ...overrides,
  };
}

describe('MES0: freeze rows are executable and vendor-neutral', () => {
  it('pins the contract version, clock bound, and compose-not-rewrite defaults', () => {
    expect(MES0_CONTRACT_VERSION).toBe('forgeops-mes0/1.0.0');
    expect(MES0_CLOCK_SKEW_BOUND_MS).toBe(300_000);
    expect(MES0_PRODUCTION_RELEASE_STATE).toBe('NOT_AUTHORIZED');
    expect(MES0_FREEZE.A_APPROVAL_CONTRACT).toBe('GENERIC_APPROVAL_EVENT');
    expect(MES0_FREEZE.B_WORK_ITEM_VS_OPERATION).toBe('DISTINCT');
    expect(MES0_FREEZE.C_CS3_RELATIONSHIP).toBe('COMPOSE_BY_REFERENCE');
    expect(MES0_FREEZE.D_SERIALIZED_CARDINALITY).toBe('ONE_INSTANCE_ONE_SERIAL');
    expect(MES0_FREEZE.D_LOT_CARDINALITY).toBe('ONE_INSTANCE_ONE_LOT');
    expect(MES0_FREEZE.D_WORK_ORDER_QUANTITY_TRAVELER).toBe('REJECTED');
    expect(MES0_FREEZE.F_INVENTORY_SEMANTICS).toBe('QUALITY_GENEALOGY');
    expect(MES0_FREEZE.F_ERP_WRITES).toBe('FORBIDDEN');
    expect(MES0_FREEZE.J_BREAK_GLASS).toBe('FORBIDDEN');
    expect(MES0_FREEZE.J_OFFLINE_CAPTURE).toBe('FORBIDDEN');
    expect(MES0_FREEZE.I_ADAPTER_PORTS).toBe('ERP_WORK_ORDER_AND_PROCESS_CONTROLLER_READ_ONLY');
    expect(Object.isFrozen(MES0_SYNTHETIC_VISIBILITY.labels)).toBe(true);
    expect(Object.isFrozen(MES0_SYNTHETIC_VISIBILITY.marking)).toBe(true);
    expect(Object.isFrozen(MES0_SYNTHETIC_VISIBILITY.marking.compartments)).toBe(true);
  });
});

describe('MES0: deterministic replay yields the same digest', () => {
  it('replays the synthetic pump-cover events to a stable digest', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const first = replayMes0Events(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROJECT_ID,
      fixture.happyPathEvents,
    );
    const second = replayMes0Events(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROJECT_ID,
      fixture.happyPathEvents,
    );

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }
    expect(digestMes0World(first.value)).toBe(digestMes0World(second.value));
    expect(digestMes0World(first.value)).toMatch(/^[0-9a-f]{64}$/);
    expect(evaluateMes0AcceptanceGate(first.value, MES0_PUMP_COVER_IDS.travelerInstance).ok).toBe(
      true,
    );
    expect(first.value.ledger.remaining[MES0_PUMP_COVER_IDS.powderLot]).toBe(380);
  });
});

describe('MES0: tenant and project scope is required', () => {
  it('refuses cross-organization and cross-project records', () => {
    const identity = createPumpCoverUnitIdentity();
    expect(evaluateMes0Scope(MES0_FOREIGN_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, identity).ok).toBe(
      false,
    );
    expect(evaluateMes0Scope(SYNTHETIC_ORGANIZATION_ID, MES0_FOREIGN_PROJECT_ID, identity).ok).toBe(
      false,
    );
    const replayed = replayMes0Events(MES0_FOREIGN_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, [
      { kind: 'SEED_IDENTITY', identity },
    ]);
    expect(replayed.ok).toBe(false);
    if (replayed.ok) {
      return;
    }
    expect(replayed.code).toBe('SCOPE_MISMATCH');
  });
});

describe('MES0: serialized traveler cardinality is one instance one serial', () => {
  it('binds a serialized instance to exactly one unit and rejects a second bind', () => {
    const unit = createPumpCoverUnitIdentity();
    expect(evaluateMes0TravelerCardinality('SERIALIZED_UNIT', unit).ok).toBe(true);
    expect(evaluateMes0TravelerCardinality('LOT_CONTROLLED', unit).ok).toBe(false);
    const fixture = createSyntheticPumpCoverFixture();
    const duplicate: Mes0Event[] = [
      { kind: 'SEED_IDENTITY', identity: unit },
      { kind: 'SEED_TRAVELER_DEFINITION', definition: fixture.travelerDefinition },
      {
        kind: 'OPEN_TRAVELER_INSTANCE',
        instance: fixture.travelerInstance,
        identityId: unit.id,
      },
      {
        kind: 'OPEN_TRAVELER_INSTANCE',
        instance: {
          ...fixture.travelerInstance,
          id: '0190f0e5-0000-7000-a000-000000000099',
          displayId: 'TRV-SYN-HN-PUMP-COVER-INST-0002',
        },
        identityId: unit.id,
      },
    ];
    const result = replayMes0Events(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, duplicate);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.code).toBe('CARDINALITY_VIOLATION');
  });
});

describe('MES0: lot traveler cardinality is one instance one lot', () => {
  it('accepts one lot identity and rejects work-order-quantity travelers', () => {
    const lot = createPumpCoverPowderLotIdentity();
    expect(evaluateMes0TravelerCardinality('LOT_CONTROLLED', lot).ok).toBe(true);
    expect(evaluateMes0TravelerCardinality('SERIALIZED_UNIT', lot).ok).toBe(false);
    const rejected = evaluateMes0TravelerCardinality('WORK_ORDER_QUANTITY', lot);
    expect(rejected.ok).toBe(false);
    if (rejected.ok) {
      return;
    }
    expect(rejected.code).toBe('CARDINALITY_VIOLATION');
    expect(
      Mes0TravelerInstanceSchema.safeParse({
        ...createSyntheticPumpCoverFixture().travelerInstance,
        cardinality: 'WORK_ORDER_QUANTITY',
      }).success,
    ).toBe(false);
  });
});

describe('MES0: operation instances are distinct from WorkItem', () => {
  it('refuses WorkItem collapse and keeps operation types off the WorkItem registry', () => {
    expect(assertOperationIsNotWorkItem({ kind: 'MES0_OPERATION_INSTANCE' }).ok).toBe(true);
    expect(assertOperationIsNotWorkItem({ kind: 'WORK_ITEM' }).ok).toBe(false);
    expect(
      assertOperationIsNotWorkItem({ kind: 'MES0_OPERATION_INSTANCE', workItemType: 'TASK' }).ok,
    ).toBe(false);
    expect(WorkItemTypeSchema.options).not.toContain('OPERATION');
    expect(WorkItemTypeSchema.options).not.toContain('TRAVELER');
    expect(WorkItemTypeSchema.options).not.toContain('MES_OPERATION');
    expect(assertApprovalEventPrimitive(null).ok).toBe(false);
  });
});

describe('MES0: hold, stop, skip, rework, repair, and scrap follow the bounded state machine', () => {
  it('permits only the named transitions and requires authority to skip a mandatory operation', () => {
    expect(isLegalMes0OperationTransition('IN_PROGRESS', 'HELD')).toBe(true);
    expect(isLegalMes0OperationTransition('IN_PROGRESS', 'STOPPED')).toBe(true);
    expect(isLegalMes0OperationTransition('READY', 'SKIPPED')).toBe(true);
    expect(isLegalMes0OperationTransition('COMPLETE', 'IN_PROGRESS')).toBe(false);
    expect(
      evaluateMes0OperationTransition('READY', 'SKIPPED', {
        mandatory: true,
        skipRationale: null,
        skipAuthorityPersonId: null,
        baselineImpactRef: null,
      }).ok,
    ).toBe(false);
    expect(
      evaluateMes0OperationTransition('READY', 'SKIPPED', {
        mandatory: true,
        skipRationale: 'SYNTHETIC_SKIP',
        skipAuthorityPersonId: MES0_OPERATOR_PERSON_ID,
        baselineImpactRef: 'BASELINE-SYN-HN-1',
      }).ok,
    ).toBe(true);
  });

  it('derives mandatory skip authority from the definition rather than the event flag', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const seeded = replayMes0Events(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROJECT_ID,
      fixture.happyPathEvents.slice(0, 9),
    );
    expect(seeded.ok).toBe(true);
    if (!seeded.ok) {
      return;
    }
    const transition = fixture.happyPathEvents.find(
      (event): event is Extract<Mes0Event, { kind: 'TRANSITION_OPERATION' }> =>
        event.kind === 'TRANSITION_OPERATION' &&
        event.transition.operationInstanceId === MES0_PUMP_COVER_IDS.sprayOp &&
        event.transition.fromState === 'PLANNED',
    );
    expect(transition).toBeDefined();
    if (transition === undefined) {
      return;
    }
    const spoofed = applyMes0Event(seeded.value, {
      ...transition,
      mandatory: false,
      transition: {
        ...transition.transition,
        id: '0190f0e5-0000-7000-a000-000000000392',
        toState: 'SKIPPED',
        skipRationale: null,
        skipAuthorityPersonId: null,
        baselineImpactRef: null,
      },
    });
    expect(spoofed.ok).toBe(false);
    if (!spoofed.ok) {
      expect(spoofed.code).toBe('GATE_OPEN_ITEM');
    }
  });

  it('spawns rework and repair as new instances and scraps the traveler through NCR', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const spray = fixture.operations[2];
    expect(spray).toBeDefined();
    if (spray === undefined) {
      return;
    }
    const completed = { ...spray, state: 'COMPLETE' as const };
    const rework = spawnReworkOperation(
      completed,
      '0190f0e5-0000-7000-a000-000000000141',
      '0190f0e5-0000-7000-a000-000000000036',
      'OP-SYN-HN-003R',
    );
    const repair = spawnRepairOperation(
      completed,
      '0190f0e5-0000-7000-a000-000000000141',
      '0190f0e5-0000-7000-a000-000000000037',
      'OP-SYN-HN-003P',
    );
    expect(rework.ok).toBe(true);
    expect(repair.ok).toBe(true);
    if (!rework.ok || !repair.ok) {
      return;
    }
    expect(completed.state).toBe('COMPLETE');
    expect(rework.value.state).toBe('PLANNED');
    expect(rework.value.reworkOfOperationInstanceId).toBe(completed.id);
    expect(repair.value.repairOfOperationInstanceId).toBe(completed.id);
    expect(rework.value.executionCycle).toBe(2);

    const flange = createSyntheticFlangeRepairFootgunFixture();
    const scrapped = replayMes0Events(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, [
      { kind: 'SEED_IDENTITY', identity: flange.unit },
      { kind: 'SEED_TRAVELER_DEFINITION', definition: flange.travelerDefinition },
      {
        kind: 'OPEN_TRAVELER_INSTANCE',
        instance: {
          kind: 'MES0_TRAVELER_INSTANCE',
          contractVersion: MES0_CONTRACT_VERSION,
          id: '0190f0e5-0000-7000-a000-000000000111',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          displayId: MES0_DISPLAY.flangeInstance,
          definitionId: flange.travelerDefinition.id,
          definitionRevision: 1,
          cardinality: 'SERIALIZED_UNIT',
          boundIdentityId: flange.unit.id,
          workOrderObservationId: MES0_PUMP_COVER_IDS.workOrderObservation,
          state: 'OPEN',
          visibility: MES0_SYNTHETIC_VISIBILITY,
        },
        identityId: flange.unit.id,
      },
      { kind: 'SEED_OPERATION_INSTANCE', instance: flange.operation },
      {
        kind: 'RAISE_NCR',
        ncr: { ...flange.ncr, state: 'DISPOSITIONED', disposition: 'SCRAP' },
      },
    ]);
    expect(scrapped.ok).toBe(true);
    if (!scrapped.ok) {
      return;
    }
    expect(scrapped.value.travelerInstances['0190f0e5-0000-7000-a000-000000000111']?.state).toBe(
      'SCRAPPED',
    );
    expect(
      evaluateMes0AcceptanceGate(scrapped.value, '0190f0e5-0000-7000-a000-000000000111').ok,
    ).toBe(false);
  });

  it('holds the transition invariants for every state pair', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...operationStates),
        fc.constantFrom(...operationStates),
        (from: Mes0OperationState, to: Mes0OperationState) => {
          const legal = MES0_OPERATION_TRANSITIONS[from].includes(to);
          expect(isLegalMes0OperationTransition(from, to)).toBe(legal);
        },
      ),
    );
  });
});

describe('MES0: quantity conservation and no double-consume', () => {
  it('consumes lot quantity once and refuses a second consume past remaining', () => {
    const lot = createPumpCoverPowderLotIdentity();
    const unit = createPumpCoverUnitIdentity();
    const identities = { [lot.id]: lot, [unit.id]: unit };
    const empty = createEmptyMes0World(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID);
    empty.identities = identities;
    empty.ledger.issued[lot.id] = 500;
    empty.ledger.remaining[lot.id] = 500;
    empty.ledger.consumed[lot.id] = 0;
    empty.ledger.scrapped[lot.id] = 0;
    empty.ledger.quarantined[lot.id] = 0;
    const first = evaluateMes0Genealogy(empty.ledger, identities, createPowderConsumeEvent());
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(first.value.remaining[lot.id]).toBe(380);
    expect(assertQuantityConservation(first.value, lot.id).ok).toBe(true);
    const overConsume = evaluateMes0Genealogy(first.value, identities, {
      ...createPowderConsumeEvent(),
      id: '0190f0e5-0000-7000-a000-000000000072',
      quantity: 400,
    });
    expect(overConsume.ok).toBe(false);
    if (overConsume.ok) {
      return;
    }
    expect(overConsume.code).toBe('QUANTITY_CONSERVATION');

    const serialConsume = {
      ...createPowderConsumeEvent(),
      ancestorIdentityId: unit.id,
      quantity: 1,
      quantityUnit: 'EA',
    };
    empty.ledger.issued[unit.id] = 1;
    empty.ledger.remaining[unit.id] = 1;
    empty.ledger.consumed[unit.id] = 0;
    empty.ledger.scrapped[unit.id] = 0;
    empty.ledger.quarantined[unit.id] = 0;
    const consumedSerial = evaluateMes0Genealogy(empty.ledger, identities, serialConsume);
    expect(consumedSerial.ok).toBe(true);
    if (!consumedSerial.ok) {
      return;
    }
    const double = evaluateMes0Genealogy(consumedSerial.value, identities, {
      ...serialConsume,
      id: '0190f0e5-0000-7000-a000-000000000073',
    });
    expect(double.ok).toBe(false);
    if (double.ok) {
      return;
    }
    expect(double.code).toBe('DOUBLE_CONSUME');
  });
});

describe('MES0: value-role disagreement cannot satisfy a gate', () => {
  it('rejects commanded-as-actual, unknown actuals, and disagreeing sources', () => {
    const commanded = createPumpCoverCommandedSetpoint();
    const missing = evaluateMes0ValueRoles('synthetic_process_pressure', 'kPa', [commanded], 0.5);
    expect(missing.ok).toBe(false);
    if (missing.ok) {
      return;
    }
    expect(missing.code).toBe('COMMANDED_AS_ACTUAL');

    const agree = evaluateMes0ValueRoles(
      'synthetic_process_pressure',
      'kPa',
      [createPumpCoverOperatorActual(), createPumpCoverControllerActual()],
      0.5,
    );
    expect(agree.ok).toBe(true);

    const disagree = evaluateMes0ValueRoles(
      'synthetic_process_pressure',
      'kPa',
      [createPumpCoverOperatorActual(), createDisagreeingControllerActual()],
      0.5,
    );
    expect(disagree.ok).toBe(false);
    if (disagree.ok) {
      return;
    }
    expect(disagree.code).toBe('VALUE_ROLE_DISAGREEMENT');
  });
});

describe('MES0: CS3 envelopes are referenced by composition', () => {
  it('requires CS3 composition for cold spray and forbids rewrite', () => {
    expect(evaluateMes0Cs3Composition('COLD_SPRAY', null).ok).toBe(false);
    expect(
      evaluateMes0Cs3Composition('COLD_SPRAY', {
        mode: 'CS3_COMPOSITION',
        processEnvelopeId: MES0_PUMP_COVER_IDS.cs3Envelope,
        processConfigurationId: MES0_PUMP_COVER_IDS.cs3Configuration,
        runRecordId: MES0_PUMP_COVER_IDS.cs3Run,
        rewriteCs3: false,
      }).ok,
    ).toBe(true);
    expect(
      Mes0Cs3CompositionRefSchema.safeParse({
        mode: 'CS3_COMPOSITION',
        processEnvelopeId: MES0_PUMP_COVER_IDS.cs3Envelope,
        processConfigurationId: MES0_PUMP_COVER_IDS.cs3Configuration,
        runRecordId: MES0_PUMP_COVER_IDS.cs3Run,
        rewriteCs3: true,
      }).success,
    ).toBe(false);
    expect(
      evaluateMes0Cs3Composition('MACHINING', {
        mode: 'MES_NATIVE',
        mesEnvelopeId: MES0_PUMP_COVER_IDS.cs3Envelope,
      }).ok,
    ).toBe(true);
    expect(createSyntheticPumpCoverFixture().cs3Composition.rewriteCs3).toBe(false);
  });
});

describe('MES0: external timestamp skew fails closed', () => {
  it('treats ForgeOps commit time as authority and refuses skewed or invalid observations', () => {
    const commit = {
      value: MES0_COMMIT_TIME,
      source: 'FORGEOPS_COMMIT' as const,
      role: 'COMMIT' as const,
    };
    expect(
      evaluateMes0Clock(commit, {
        value: MES0_SAMPLE_TIME,
        source: 'CONTROLLER_LOCAL',
        role: 'OBSERVATION',
      }).ok,
    ).toBe(true);
    const skewed = evaluateMes0Clock(commit, {
      value: MES0_SKEWED_SAMPLE_TIME,
      source: 'CONTROLLER_LOCAL',
      role: 'OBSERVATION',
    });
    expect(skewed.ok).toBe(false);
    if (skewed.ok) {
      return;
    }
    expect(skewed.code).toBe('CLOCK_SKEW');
    expect(
      evaluateMes0Clock(commit, {
        value: 'not-a-timestamp',
        source: 'CONTROLLER_LOCAL',
        role: 'OBSERVATION',
      }).ok,
    ).toBe(false);
    expect(
      evaluateMes0Clock(commit, {
        value: MES0_SAMPLE_TIME,
        source: 'UNKNOWN',
        role: 'OBSERVATION',
      }).ok,
    ).toBe(false);
    const replayed = replayMes0Events(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, [
      { kind: 'SEED_IDENTITY', identity: createPumpCoverUnitIdentity() },
      { kind: 'SEED_TRAVELER_DEFINITION', definition: createPumpCoverTravelerDefinition() },
      {
        kind: 'OPEN_TRAVELER_INSTANCE',
        instance: createSyntheticPumpCoverFixture().travelerInstance,
        identityId: MES0_PUMP_COVER_IDS.unit,
      },
      {
        kind: 'SEED_OPERATION_INSTANCE',
        instance: createSyntheticPumpCoverFixture().operations[2] as never,
      },
      { kind: 'CAPTURE_ACTUAL', actual: createSkewedControllerActual() },
    ]);
    expect(replayed.ok).toBe(false);
    if (replayed.ok) {
      return;
    }
    expect(replayed.code).toBe('CLOCK_SKEW');
  });
});

describe('MES0: synthetic and read-only markings fail closed on unknown', () => {
  it('requires visible SYNTHETIC and READ_ONLY labels and refuses unknown taxonomies', () => {
    expect(evaluateMes0Visibility(MES0_SYNTHETIC_VISIBILITY).ok).toBe(true);
    expect(MES0_SYNTHETIC_VISIBILITY.labels).toEqual(['SYNTHETIC', 'READ_ONLY']);
    expect(
      evaluateMes0Visibility({
        ...MES0_SYNTHETIC_VISIBILITY,
        marking: {
          taxonomyVersion: 'not-a-taxonomy',
          level: 'SYNTHETIC_INTERNAL',
          compartments: [],
        },
      }).ok,
    ).toBe(false);
    expect(
      evaluateMes0Visibility({
        ...MES0_SYNTHETIC_VISIBILITY,
        labels: ['SYNTHETIC'],
      }).ok,
    ).toBe(false);
    expect(MES0_SYNTHETIC_VISIBILITY.marking.taxonomyVersion).toBe(
      SYNTHETIC_MARKING_TAXONOMY_VERSION,
    );
  });
});

describe('MES0: shared-terminal identity reuse fails closed', () => {
  it('requires a new session when the person at the terminal changes', () => {
    const prior = session();
    expect(evaluateMes0SharedTerminal(null, prior).ok).toBe(true);
    expect(
      evaluateMes0SharedTerminal(prior, {
        ...prior,
        personId: '0190f000-0000-7000-8000-000000000023',
      }).ok,
    ).toBe(false);
    expect(
      evaluateMes0SharedTerminal(prior, {
        ...prior,
        personId: '0190f000-0000-7000-8000-000000000023',
        sessionId: '0190f0e5-0000-7000-a000-000000000109',
      }).ok,
    ).toBe(true);
  });
});

describe('MES0: offline capture is rejected', () => {
  it('fails closed on offline envelopes and break-glass shortcuts', () => {
    expect(evaluateMes0OfflineCapture('ONLINE').ok).toBe(true);
    expect(evaluateMes0OfflineCapture('OFFLINE').ok).toBe(false);
    expect(evaluateMes0BreakGlass('NONE').ok).toBe(true);
    expect(evaluateMes0BreakGlass('BREAK_GLASS').ok).toBe(false);
    expect(evaluateMes0SharedTerminal(null, session({ captureMode: 'OFFLINE' })).ok).toBe(false);
    expect(evaluateMes0SharedTerminal(null, session({ overrideKind: 'BREAK_GLASS' })).ok).toBe(
      false,
    );
  });
});

describe('MES0: commanded setpoint cannot satisfy measured actual', () => {
  it('keeps commanded and measured roles distinct on the pump-cover spray operation', () => {
    const values: Mes0ProcessValue[] = [createPumpCoverCommandedSetpoint()];
    const result = evaluateMes0ValueRoles('synthetic_process_pressure', 'kPa', values, 0.5);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.code).toBe('COMMANDED_AS_ACTUAL');
  });
});

describe('MES0: fixtures remain visibly synthetic', () => {
  it('uses SYN- display identifiers and no private corpus names on identities', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const flange = createSyntheticFlangeRepairFootgunFixture();
    const scanned = [
      fixture.unit.displayId,
      fixture.powderLot.displayId,
      fixture.travelerDefinition.displayId,
      fixture.travelerInstance.displayId,
      flange.unit.displayId,
      flange.displayId,
      MES0_DISPLAY.workOrder,
      MES0_DISPLAY.run,
      MES0_OPERATOR_PERSON_ID,
      MES0_OPERATOR_SESSION_ID,
      MES0_TERMINAL_ID,
    ].join(' ');
    expect(fixtureContainsPrivateIdentifier(scanned)).toBe(false);
    expect(fixture.labels).toEqual(['SYNTHETIC', 'READ_ONLY']);
    expect(flange.labels).toEqual(['SYNTHETIC', 'READ_ONLY']);
    expect(flange.materialNote).toContain('304SS');
  });
});

describe('MES0: empty world and malformed events fail closed', () => {
  it('refuses unsupported events without mutating the seed world', () => {
    const world = createEmptyMes0World(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID);
    expect(world.contractVersion).toBe(MES0_CONTRACT_VERSION);
    const refused = replayMes0Events(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, [
      { kind: 'SEED_IDENTITY' } as unknown as Mes0Event,
    ]);
    expect(refused.ok).toBe(false);
  });
});

describe('MES0: append-only seeds cannot overwrite execution state', () => {
  it('rejects duplicate identities without resetting the quantity ledger', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const seeded = replayMes0Events(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, [
      { kind: 'SEED_IDENTITY', identity: fixture.powderLot },
    ]);
    expect(seeded.ok).toBe(true);
    if (!seeded.ok) {
      return;
    }
    seeded.value.ledger.remaining[fixture.powderLot.id] = 380;
    seeded.value.ledger.consumed[fixture.powderLot.id] = 120;
    const duplicate = applyMes0Event(seeded.value, {
      kind: 'SEED_IDENTITY',
      identity: fixture.powderLot,
    });
    expect(duplicate.ok).toBe(false);
    if (duplicate.ok) {
      return;
    }
    expect(duplicate.code).toBe('IDENTITY_REUSE');
    expect(seeded.value.ledger.remaining[fixture.powderLot.id]).toBe(380);
    expect(seeded.value.ledger.consumed[fixture.powderLot.id]).toBe(120);
  });

  it('rejects seeding a completed operation as a shortcut around transitions', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const operations = createPumpCoverOperationInstances();
    const first = operations[0];
    expect(first).toBeDefined();
    if (first === undefined) {
      return;
    }
    const result = replayMes0Events(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_PROJECT_ID, [
      { kind: 'SEED_IDENTITY', identity: fixture.unit },
      { kind: 'SEED_TRAVELER_DEFINITION', definition: fixture.travelerDefinition },
      {
        kind: 'OPEN_TRAVELER_INSTANCE',
        instance: fixture.travelerInstance,
        identityId: fixture.unit.id,
      },
      { kind: 'SEED_OPERATION_INSTANCE', instance: { ...first, state: 'COMPLETE' } },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.code).toBe('TRANSITION_NOT_ALLOWED');
  });
});

describe('MES0: acceptance requires every mandatory execution instance', () => {
  it('fails when a mandatory operation is missing even if the traveler is marked complete', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const replayed = replayMes0Events(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROJECT_ID,
      fixture.happyPathEvents,
    );
    expect(replayed.ok).toBe(true);
    if (!replayed.ok) {
      return;
    }
    const {
      [MES0_PUMP_COVER_IDS.inspectionOp]: _missingInspection,
      ...remainingOperationInstances
    } = replayed.value.operationInstances;
    void _missingInspection;
    replayed.value.operationInstances = remainingOperationInstances;
    const result = evaluateMes0AcceptanceGate(replayed.value, MES0_PUMP_COVER_IDS.travelerInstance);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.code).toBe('GATE_OPEN_ITEM');
  });
});

describe('MES0: rework and repair preserve operation lineage', () => {
  it('refuses an unknown source and mutually ambiguous lineage', () => {
    const fixture = createSyntheticPumpCoverFixture();
    const replayed = replayMes0Events(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROJECT_ID,
      fixture.happyPathEvents,
    );
    expect(replayed.ok).toBe(true);
    if (!replayed.ok) {
      return;
    }
    const completed = replayed.value.operationInstances[MES0_PUMP_COVER_IDS.sprayOp];
    expect(completed).toBeDefined();
    if (completed === undefined) {
      return;
    }
    const unknownSource = applyMes0Event(replayed.value, {
      kind: 'SEED_OPERATION_INSTANCE',
      instance: {
        ...completed,
        id: '0190f0e5-0000-7000-a000-000000000391',
        displayId: 'OP-SYN-HN-003R',
        state: 'PLANNED',
        executionCycle: 2,
        reworkOfOperationInstanceId: '0190f0e5-0000-7000-a000-000000000392',
        repairOfOperationInstanceId: null,
        ncrId: '0190f0e5-0000-7000-a000-000000000393',
      },
    });
    expect(unknownSource.ok).toBe(false);
    if (!unknownSource.ok) {
      expect(unknownSource.code).toBe('UNKNOWN_IDENTITY');
    }

    const ambiguous = applyMes0Event(replayed.value, {
      kind: 'SEED_OPERATION_INSTANCE',
      instance: {
        ...completed,
        id: '0190f0e5-0000-7000-a000-000000000394',
        displayId: 'OP-SYN-HN-003P',
        state: 'PLANNED',
        executionCycle: 2,
        reworkOfOperationInstanceId: completed.id,
        repairOfOperationInstanceId: completed.id,
        ncrId: '0190f0e5-0000-7000-a000-000000000393',
      },
    });
    expect(ambiguous.ok).toBe(false);
    if (!ambiguous.ok) {
      expect(ambiguous.code).toBe('CARDINALITY_VIOLATION');
    }
  });
});

describe('MES0: genealogy quantities retain unit and serial semantics', () => {
  it('refuses mismatched units and fractional serialized consumption', () => {
    const lot = createPumpCoverPowderLotIdentity();
    const unit = createPumpCoverUnitIdentity();
    const identities = { [lot.id]: lot, [unit.id]: unit };
    const ledger = createMes0QuantityLedger([lot, unit]);
    const mismatched = evaluateMes0Genealogy(ledger, identities, {
      ...createPowderConsumeEvent(),
      quantityUnit: 'kg',
    });
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) {
      expect(mismatched.code).toBe('INCOMPATIBLE_UNITS');
    }
    const fractionalSerial = evaluateMes0Genealogy(ledger, identities, {
      ...createPowderConsumeEvent(),
      ancestorIdentityId: unit.id,
      quantity: 0.5,
      quantityUnit: 'EA',
    });
    expect(fractionalSerial.ok).toBe(false);
    if (!fractionalSerial.ok) {
      expect(fractionalSerial.code).toBe('CARDINALITY_VIOLATION');
    }
  });
});

describe('MES0: commit timestamps are ForgeOps-owned', () => {
  it('rejects an external source claiming commit authority', () => {
    const result = evaluateMes0CommitTime({
      value: MES0_COMMIT_TIME,
      source: 'CONTROLLER_LOCAL',
      role: 'COMMIT',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('INVALID_TIMESTAMP');
    }
  });
});
