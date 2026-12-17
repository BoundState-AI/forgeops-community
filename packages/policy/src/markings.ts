// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MarkingClearanceSchema,
  MarkingDerivativeKindSchema,
  SYNTHETIC_MARKING_TAXONOMY_VERSION,
  SyntheticMarkingLevelSchema,
  SyntheticMarkingSchema,
  UNCONTROLLED_MARKING_ALIAS,
  isExportGovernedAction,
  markingRank,
  type MarkingClearance,
  type MarkingEvaluationOutcome,
  type SyntheticCompartment,
  type SyntheticExclusiveRegime,
  type SyntheticMarking,
  type SyntheticMarkingLevel,
} from '@forgeops/shared/markings';

export const MARKING_DOWNGRADE_AUTHORITY_ROLE = 'DOCUMENT_CONTROLLER_ADMIN' as const;

export type MarkingAccessDecision = { effect: 'ALLOW' } | { effect: 'DENY'; reason: string };

export type MarkingComparison = 'EQUAL' | 'A_DOMINATES_B' | 'B_DOMINATES_A' | 'INCOMPARABLE';

export type MarkingEvaluation =
  | { outcome: 'OK'; marking: SyntheticMarking; reason: 'marking-ok' }
  | {
      outcome: Exclude<MarkingEvaluationOutcome, 'OK'>;
      marking: null;
      reason: string;
    };

export function createSyntheticMarking(
  level: SyntheticMarkingLevel,
  compartments: readonly SyntheticCompartment[] = [],
  exclusiveRegime?: SyntheticExclusiveRegime,
): SyntheticMarking {
  const uniqueCompartments = [...new Set(compartments)].sort();
  return SyntheticMarkingSchema.parse({
    taxonomyVersion: SYNTHETIC_MARKING_TAXONOMY_VERSION,
    level,
    compartments: uniqueCompartments,
    ...(exclusiveRegime !== undefined ? { exclusiveRegime } : {}),
  });
}

export function parseMarking(input: unknown): MarkingEvaluation {
  if (input === undefined || input === null || input === '') {
    return failClosed('UNKNOWN', 'marking-unknown');
  }

  if (typeof input === 'string') {
    const normalized = input === UNCONTROLLED_MARKING_ALIAS ? 'SYNTHETIC_UNCONTROLLED' : input;
    const level = SyntheticMarkingLevelSchema.safeParse(normalized);
    if (!level.success) {
      return failClosed('UNKNOWN', 'marking-unknown');
    }

    return ok(createSyntheticMarking(level.data));
  }

  const parsed = SyntheticMarkingSchema.safeParse(input);
  if (!parsed.success) {
    return failClosed('UNKNOWN', 'marking-unknown');
  }

  return ok(
    createSyntheticMarking(
      parsed.data.level,
      parsed.data.compartments,
      parsed.data.exclusiveRegime,
    ),
  );
}

export function parseClearance(input: unknown): MarkingClearance | null {
  const parsed = MarkingClearanceSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return {
    ...parsed.data,
    compartments: [...new Set(parsed.data.compartments)].sort(),
    exclusiveRegimes: [...new Set(parsed.data.exclusiveRegimes)].sort(),
  };
}

export function compareMarkings(
  left: SyntheticMarking,
  right: SyntheticMarking,
): MarkingComparison {
  const leftDominates = dominates(left, right);
  const rightDominates = dominates(right, left);

  if (leftDominates && rightDominates) {
    return 'EQUAL';
  }

  if (leftDominates) {
    return 'A_DOMINATES_B';
  }

  if (rightDominates) {
    return 'B_DOMINATES_A';
  }

  return 'INCOMPARABLE';
}

export function joinMarkings(left: unknown, right: unknown): MarkingEvaluation {
  const parsedLeft = parseMarking(left);
  if (parsedLeft.outcome !== 'OK') {
    return parsedLeft;
  }

  const parsedRight = parseMarking(right);
  if (parsedRight.outcome !== 'OK') {
    return parsedRight;
  }

  const normalizedLeft = parsedLeft.marking;
  const normalizedRight = parsedRight.marking;

  if (
    normalizedLeft.exclusiveRegime !== undefined &&
    normalizedRight.exclusiveRegime !== undefined &&
    normalizedLeft.exclusiveRegime !== normalizedRight.exclusiveRegime
  ) {
    return failClosed('CONFLICT', 'marking-conflict');
  }

  const level =
    markingRank(normalizedLeft.level) >= markingRank(normalizedRight.level)
      ? normalizedLeft.level
      : normalizedRight.level;
  const exclusiveRegime = normalizedLeft.exclusiveRegime ?? normalizedRight.exclusiveRegime;

  return ok(
    createSyntheticMarking(
      level,
      [...normalizedLeft.compartments, ...normalizedRight.compartments],
      exclusiveRegime,
    ),
  );
}

export function inheritMarking(sources: readonly unknown[]): MarkingEvaluation {
  if (sources.length === 0) {
    return failClosed('UNKNOWN', 'marking-unknown');
  }

  const parsed: SyntheticMarking[] = [];
  for (const source of sources) {
    const result = parseMarking(source);
    if (result.outcome !== 'OK') {
      return result;
    }

    parsed.push(result.marking);
  }

  let joined = parsed[0];
  if (joined === undefined) {
    return failClosed('UNKNOWN', 'marking-unknown');
  }

  for (const next of parsed.slice(1)) {
    const combined = joinMarkings(joined, next);
    if (combined.outcome !== 'OK') {
      return combined;
    }

    joined = combined.marking;
  }

  return ok(joined);
}

export function aggregateMarkings(
  members: readonly unknown[],
  declared?: unknown,
): MarkingEvaluation {
  const inherited = inheritMarking(members);
  if (inherited.outcome !== 'OK') {
    return inherited;
  }

  if (declared === undefined) {
    return inherited;
  }

  const parsedDeclared = parseMarking(declared);
  if (parsedDeclared.outcome !== 'OK') {
    return parsedDeclared;
  }

  const comparison = compareMarkings(parsedDeclared.marking, inherited.marking);
  if (comparison === 'INCOMPARABLE') {
    return failClosed('INCOMPARABLE', 'marking-incomparable');
  }

  if (comparison === 'B_DOMINATES_A') {
    return failClosed('CONFLICT', 'marking-conflict');
  }

  return parsedDeclared;
}

export function propagateMarking(
  sources: readonly unknown[],
  derivativeKind: unknown,
): MarkingEvaluation {
  if (!MarkingDerivativeKindSchema.safeParse(derivativeKind).success) {
    return failClosed('UNKNOWN', 'marking-unknown');
  }

  // Kind is recorded by callers; it never reduces the inherited join.
  return inheritMarking(sources);
}

export function evaluateMarkingAccess(input: {
  resourceMarking: unknown;
  clearance: unknown;
  action?: string;
}): MarkingAccessDecision {
  try {
    const marking = parseMarking(input.resourceMarking);
    if (marking.outcome !== 'OK') {
      return denyAccess(marking.reason);
    }

    const clearance = parseClearance(input.clearance);
    if (clearance === null) {
      return denyAccess('marking-clearance-missing');
    }

    if (!clearanceDominates(clearance, marking.marking)) {
      return denyAccess(accessDenialReason(clearance, marking.marking));
    }

    if (
      input.action !== undefined &&
      isExportGovernedAction(input.action) &&
      markingRank(marking.marking.level) > markingRank('SYNTHETIC_UNCONTROLLED') &&
      !clearance.exportEligible
    ) {
      return denyAccess('marking-export-ineligible');
    }

    return { effect: 'ALLOW' };
  } catch {
    return denyAccess('marking-evaluation-fault');
  }
}

export function evaluateMarkingDowngrade(input: {
  current: unknown;
  target: unknown;
  rationale: unknown;
  roleKeys: readonly string[];
}): MarkingEvaluation {
  const current = parseMarking(input.current);
  if (current.outcome !== 'OK') {
    return current;
  }

  const target = parseMarking(input.target);
  if (target.outcome !== 'OK') {
    return target;
  }

  const comparison = compareMarkings(current.marking, target.marking);
  if (comparison === 'INCOMPARABLE') {
    return failClosed('INCOMPARABLE', 'marking-incomparable');
  }

  if (comparison === 'EQUAL' || comparison === 'B_DOMINATES_A') {
    return target;
  }

  if (!input.roleKeys.includes(MARKING_DOWNGRADE_AUTHORITY_ROLE)) {
    return failClosed('DENIED', 'marking-downgrade-authority-missing');
  }

  if (typeof input.rationale !== 'string' || input.rationale.trim().length === 0) {
    return failClosed('DENIED', 'marking-downgrade-rationale-missing');
  }

  return target;
}

function dominates(candidate: SyntheticMarking, other: SyntheticMarking): boolean {
  if (markingRank(candidate.level) < markingRank(other.level)) {
    return false;
  }

  if (!other.compartments.every((compartment) => candidate.compartments.includes(compartment))) {
    return false;
  }

  if (other.exclusiveRegime !== undefined && candidate.exclusiveRegime !== other.exclusiveRegime) {
    return false;
  }

  return true;
}

function clearanceDominates(clearance: MarkingClearance, marking: SyntheticMarking): boolean {
  if (markingRank(clearance.maxLevel) < markingRank(marking.level)) {
    return false;
  }

  if (!marking.compartments.every((compartment) => clearance.compartments.includes(compartment))) {
    return false;
  }

  if (
    marking.exclusiveRegime !== undefined &&
    !clearance.exclusiveRegimes.includes(marking.exclusiveRegime)
  ) {
    return false;
  }

  if (marking.level === 'SYNTHETIC_UNCONTROLLED') {
    return true;
  }

  if (clearance.personStatus === 'SYNTHETIC_UNKNOWN') {
    return false;
  }

  if (marking.level === 'SYNTHETIC_HIGHLY_RESTRICTED') {
    return clearance.personStatus === 'SYNTHETIC_DOMESTIC';
  }

  if (clearance.personStatus === 'SYNTHETIC_FOREIGN') {
    return clearance.foreignPersonException;
  }

  return clearance.personStatus === 'SYNTHETIC_DOMESTIC';
}

function accessDenialReason(clearance: MarkingClearance, marking: SyntheticMarking): string {
  if (
    marking.exclusiveRegime !== undefined &&
    !clearance.exclusiveRegimes.includes(marking.exclusiveRegime)
  ) {
    return 'marking-incomparable';
  }

  if (!marking.compartments.every((compartment) => clearance.compartments.includes(compartment))) {
    return 'marking-incomparable';
  }

  return 'marking-insufficient';
}

function ok(marking: SyntheticMarking): MarkingEvaluation {
  return { outcome: 'OK', marking, reason: 'marking-ok' };
}

function failClosed(
  outcome: Exclude<MarkingEvaluationOutcome, 'OK'>,
  reason: string,
): MarkingEvaluation {
  return { outcome, marking: null, reason };
}

function denyAccess(reason: string): MarkingAccessDecision {
  return { effect: 'DENY', reason };
}
