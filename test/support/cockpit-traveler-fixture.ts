// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES0_CLOCK_SKEW_BOUND_MS,
  MES0_PRODUCTION_RELEASE_STATE,
  type Mes0OperationDefinition,
  type Mes0OperationInstance,
  type Mes0ProcessValue,
} from '../../packages/shared/src/mes0';

import {
  createPumpCoverBuyoffs,
  createPumpCoverCommandedSetpoint,
  createPumpCoverControllerActual,
  createPumpCoverOperatorActual,
  createSyntheticPumpCoverFixture,
} from '../../packages/shared/src/mes0-fixtures';

import type { Tone } from '../../apps/web/components/cockpit/tone';

export interface EntryCondition {
  readonly label: string;
  readonly state: 'PASS' | 'FAIL' | 'PENDING';
  readonly detail: string;
}

export interface ResourceSnapshot {
  readonly category: string;
  readonly id: string;
  readonly label: string;
  readonly state: string;
  readonly detail: string;
}

export interface ParameterRow {
  readonly name: string;
  readonly commanded: string;
  readonly measured: string;
  readonly unit: string;
  readonly band: string;
  readonly inBand: boolean;
  readonly state: string;
}

export interface BuyoffRow {
  readonly role: string;
  readonly actorPersonId: string;
  readonly state: string;
  readonly at: string;
}

export interface OperationView {
  readonly id: string;
  readonly displayId: string;
  readonly sequence: number;
  readonly name: string;
  readonly state: string;
  readonly tone: Tone;
  readonly isRework: boolean;
  readonly entryConditions: readonly EntryCondition[];
  readonly blockReason: string | null;
  readonly instructionRevisionId: string;
  readonly snapshots: readonly ResourceSnapshot[];
  readonly parameters: readonly ParameterRow[];
  readonly buyoffs: readonly BuyoffRow[];
  readonly baseline: string;
}

export interface TravelerView {
  readonly unitDisplayId: string;
  readonly travelerDisplayId: string;
  readonly travelerInstanceDisplayId: string;
  readonly revision: number;
  readonly definitionId: string;
  readonly state: string;
  readonly processFamily: string;
  readonly pinnedInstructionRevisionId: string;
  readonly powderLotDisplayId: string;
  readonly workOrderDisplayId: string;
  readonly workOrderSyncStatus: string;
  readonly controllingStatement: string;
  readonly productionReleaseState: string;
  readonly operations: readonly OperationView[];
}

const OPERATION_TONES: Readonly<Record<string, Tone>> = Object.freeze({
  PLANNED: 'neutral',
  READY: 'info',
  IN_PROGRESS: 'info',
  HELD: 'warn',
  STOPPED: 'danger',
  SKIPPED: 'neutral',
  COMPLETE: 'ok',
});

/**
 * Every controlled action is unavailable on this fixture-backed screen, and
 * this is the reason shown on each one.
 */
export const CONTROLLED_ACTION_UNAVAILABLE =
  'Operation transitions are evaluated by the MES4A server-side contract. This fixture view has no authenticated traveler instance or expected-version pin, so it cannot submit START, HOLD, STOP, COMPLETE, or SKIP. There is no client-side override.';

function humanizeOperationKind(kind: string): string {
  return kind
    .split('_')
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ');
}

/** Formats a MES0 timestamp for display, keeping the source visible. */
function formatTimestamp(timestamp: { value: string; source: string }): string {
  return `${timestamp.value.slice(11, 19)}Z · ${timestamp.source}`;
}

/**
 * Evaluates entry conditions from the MES0 contract data.
 *
 * This is real derivation, not decoration: predecessor completion comes from the
 * definition's `predecessorSequences` compared against sibling instance states,
 * the buyoff condition from `requiredBuyoffRoles`, and the measurement condition
 * from `requiredActualNames`. It is a *display* evaluation only — the server
 * re-evaluates at every transition, and nothing here grants permission to act.
 */
function evaluateEntryConditions(
  definition: Mes0OperationDefinition,
  instance: Mes0OperationInstance,
  siblings: readonly { definition: Mes0OperationDefinition; instance: Mes0OperationInstance }[],
  capturedActualNames: readonly string[],
  buyoffRoles: readonly string[],
): EntryCondition[] {
  const conditions: EntryCondition[] = [];

  const predecessors = siblings.filter((sibling) =>
    definition.predecessorSequences.includes(sibling.definition.sequence),
  );
  const incomplete = predecessors.filter((sibling) => sibling.instance.state !== 'COMPLETE');
  conditions.push({
    label: 'Predecessor operations complete',
    state: predecessors.length === 0 ? 'PASS' : incomplete.length === 0 ? 'PASS' : 'FAIL',
    detail:
      predecessors.length === 0
        ? 'no predecessor operations declared'
        : incomplete.length === 0
          ? `${predecessors.length} of ${predecessors.length} closed`
          : `${incomplete.map((sibling) => sibling.instance.displayId).join(', ')} not complete`,
  });

  conditions.push({
    label: 'Process baseline pinned',
    state: definition.processBaseline === null ? 'FAIL' : 'PASS',
    detail:
      definition.processBaseline === null
        ? 'no baseline reference — execution would not be traceable to an envelope'
        : `${definition.processBaseline.mode} reference pinned`,
  });

  const missingBuyoffs = definition.requiredBuyoffRoles.filter(
    (role) => !buyoffRoles.includes(role),
  );
  conditions.push({
    label: 'Required buyoff roles satisfied',
    state:
      definition.requiredBuyoffRoles.length === 0
        ? 'PASS'
        : missingBuyoffs.length === 0
          ? 'PASS'
          : 'PENDING',
    detail:
      definition.requiredBuyoffRoles.length === 0
        ? 'verified by measured actuals or downstream inspection'
        : missingBuyoffs.length === 0
          ? `${definition.requiredBuyoffRoles.join(', ')} recorded — executor ≠ verifier enforced server-side`
          : `awaiting ${missingBuyoffs.join(', ')}`,
  });

  const missingActuals = definition.requiredActualNames.filter(
    (name) => !capturedActualNames.includes(name),
  );
  conditions.push({
    label: 'Required measured actuals captured',
    state:
      definition.requiredActualNames.length === 0
        ? 'PASS'
        : missingActuals.length === 0
          ? 'PASS'
          : 'PENDING',
    detail:
      definition.requiredActualNames.length === 0
        ? 'no measured actuals required at this operation'
        : missingActuals.length === 0
          ? `${definition.requiredActualNames.length} of ${definition.requiredActualNames.length} captured`
          : `missing: ${missingActuals.join(', ')}`,
  });

  const metrologyValid = instance.metrology === null || instance.metrology.validity === 'VALID';
  conditions.push({
    label: 'Resources allowlisted and metrology valid',
    state: metrologyValid ? 'PASS' : 'FAIL',
    detail:
      instance.metrology === null
        ? 'no instrument bound to this operation'
        : `${instance.metrology.instrumentId} · calibration ${instance.metrology.validity}`,
  });

  return conditions;
}

function buildParameterRows(
  definition: Mes0OperationDefinition,
  commanded: Mes0ProcessValue,
  actuals: readonly Mes0ProcessValue[],
): ParameterRow[] {
  return actuals.map((actual) => {
    const commandedNumber = Number.parseFloat(commanded.numericValue);
    const actualNumber = Number.parseFloat(actual.numericValue);
    const tolerance = definition.disagreementTolerance.amount;

    // Two independent gates, both fail-closed. A value that cannot be parsed is
    // out of band, not "probably fine"; and an observation sampled outside the
    // 300-second skew bound is not evidence about this commit even if the number
    // itself looks good.
    const parsable = Number.isFinite(commandedNumber) && Number.isFinite(actualNumber);
    const withinTolerance = parsable && Math.abs(actualNumber - commandedNumber) <= tolerance;

    const skewMs = Math.abs(
      Date.parse(actual.sampleTime.value) - Date.parse(actual.commitTime.value),
    );
    const withinSkew = Number.isFinite(skewMs) && skewMs <= MES0_CLOCK_SKEW_BOUND_MS;

    const inBand = withinTolerance && withinSkew;

    return {
      name: `${actual.name} · ${actual.captureSource}`,
      commanded: commanded.numericValue,
      measured: actual.numericValue,
      unit: actual.unit,
      band: `±${tolerance} ${definition.disagreementTolerance.unit}`,
      inBand,
      state: !parsable
        ? 'UNPARSABLE'
        : !withinTolerance
          ? 'DISAGREEMENT'
          : !withinSkew
            ? 'SKEW EXCEEDED'
            : 'IN BAND',
    };
  });
}

/**
 * Assembles the pump-cover traveler view from the authorized MES0 fixture.
 *
 * Synchronous and pure. This function is the temporary seam that the MES cockpit
 * track replaces with authenticated MES3-MES5 reads.
 */
export function loadPumpCoverTraveler(): TravelerView {
  const fixture = createSyntheticPumpCoverFixture();
  const buyoffs = createPumpCoverBuyoffs();
  const commanded = createPumpCoverCommandedSetpoint();
  const operatorActual = createPumpCoverOperatorActual();
  const controllerActual = createPumpCoverControllerActual();

  const definitionsById = new Map(
    fixture.travelerDefinition.operations.map((definition) => [definition.id, definition]),
  );

  const pairs = fixture.operations
    .map((instance) => {
      const definition = definitionsById.get(instance.definitionId);
      return definition ? { definition, instance } : null;
    })
    .filter(
      (pair): pair is { definition: Mes0OperationDefinition; instance: Mes0OperationInstance } =>
        pair !== null,
    )
    .sort((a, b) => a.definition.sequence - b.definition.sequence);

  const operations: OperationView[] = pairs.map(({ definition, instance }) => {
    const isSprayOperation = instance.id === commanded.operationInstanceId;

    const actuals = isSprayOperation ? [operatorActual, controllerActual] : [];
    const capturedActualNames = actuals.map((actual) => actual.name);
    const buyoffRoles = isSprayOperation ? [buyoffs.operator.role, buyoffs.inspector.role] : [];

    const entryConditions = evaluateEntryConditions(
      definition,
      instance,
      pairs,
      capturedActualNames,
      buyoffRoles,
    );

    const failed = entryConditions.filter((condition) => condition.state !== 'PASS');

    const snapshots: ResourceSnapshot[] = [];
    if (instance.equipment) {
      snapshots.push({
        category: 'EQUIPMENT',
        id: instance.equipment.equipmentId,
        label: 'Allowlisted cold-spray cell',
        state: instance.equipment.allowlisted ? 'ALLOWLISTED' : 'NOT ALLOWLISTED',
        detail: `configuration revision ${instance.equipment.configurationRevision}`,
      });
    }
    if (instance.fixture) {
      snapshots.push({
        category: 'FIXTURE',
        id: instance.fixture.fixtureId,
        label: 'Allowlisted fixture',
        state: instance.fixture.allowlisted ? 'ALLOWLISTED' : 'NOT ALLOWLISTED',
        detail: `revision ${instance.fixture.revision}`,
      });
    }
    if (instance.metrology) {
      snapshots.push({
        category: 'INSTRUMENT',
        id: instance.metrology.instrumentId,
        label: instance.metrology.method,
        state: `CAL ${instance.metrology.validity}`,
        detail: instance.metrology.allowlisted ? 'allowlisted instrument' : 'not allowlisted',
      });
    }

    return {
      id: instance.id,
      displayId: instance.displayId,
      sequence: definition.sequence,
      name: humanizeOperationKind(definition.operationKind),
      state: instance.state,
      tone: OPERATION_TONES[instance.state] ?? 'neutral',
      isRework: instance.reworkOfOperationInstanceId !== null,
      entryConditions,
      blockReason:
        failed.length === 0
          ? null
          : `${failed.length} of ${entryConditions.length} entry conditions not satisfied.`,
      instructionRevisionId: definition.instructionRevisionId,
      snapshots,
      parameters: isSprayOperation ? buildParameterRows(definition, commanded, actuals) : [],
      buyoffs: isSprayOperation
        ? [
            {
              role: buyoffs.operator.role,
              actorPersonId: buyoffs.operator.actorPersonId,
              state: 'RECORDED',
              at: formatTimestamp(buyoffs.operator.commitTime),
            },
            {
              role: buyoffs.inspector.role,
              actorPersonId: buyoffs.inspector.actorPersonId,
              state: 'RECORDED',
              at: formatTimestamp(buyoffs.inspector.commitTime),
            },
          ]
        : definition.requiredBuyoffRoles.map((role) => ({
            role,
            actorPersonId: '—',
            state: 'NOT STARTED',
            at: '—',
          })),
      baseline: definition.processBaseline === null ? 'none' : definition.processBaseline.mode,
    };
  });

  const held = operations.filter((operation) => operation.state === 'HELD');
  const incomplete = operations.filter((operation) => operation.state !== 'COMPLETE');

  return {
    unitDisplayId: fixture.display.unit,
    travelerDisplayId: fixture.display.travelerDefinition,
    travelerInstanceDisplayId: fixture.display.travelerInstance,
    revision: fixture.travelerDefinition.revision,
    definitionId: fixture.travelerDefinition.id,
    state: fixture.travelerDefinition.state,
    processFamily: fixture.travelerDefinition.processFamily,
    pinnedInstructionRevisionId: fixture.travelerDefinition.pinnedInstructionRevisionId,
    powderLotDisplayId: fixture.display.powderLot,
    workOrderDisplayId: fixture.workOrderObservation.externalWorkOrderId,
    workOrderSyncStatus: fixture.workOrderObservation.synchronizationStatus,
    controllingStatement:
      held.length > 0
        ? `${held.length} operation${held.length === 1 ? ' is' : 's are'} held. A held operation does not resume without a recorded release.`
        : incomplete.length > 0
          ? `${incomplete.length} of ${operations.length} operations are not complete. This fixture view is read-only and is not bound to MES4A execution.`
          : 'All operations complete.',
    productionReleaseState: MES0_PRODUCTION_RELEASE_STATE,
    operations,
  };
}
