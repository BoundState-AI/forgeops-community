// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { MARKING_DERIVATIVE_KINDS } from '@forgeops/shared/markings';

import {
  aggregateMarkings,
  compareMarkings,
  createSyntheticMarking,
  evaluateMarkingAccess,
  evaluateMarkingDowngrade,
  inheritMarking,
  joinMarkings,
  parseMarking,
  propagateMarking,
} from './markings';

const uncontrolled = createSyntheticMarking('SYNTHETIC_UNCONTROLLED');
const internal = createSyntheticMarking('SYNTHETIC_INTERNAL');
const restricted = createSyntheticMarking('SYNTHETIC_RESTRICTED');
const highlyRestricted = createSyntheticMarking('SYNTHETIC_HIGHLY_RESTRICTED');
const restrictedRed = createSyntheticMarking('SYNTHETIC_RESTRICTED', ['SYNTHETIC_COMPARTMENT_RED']);
const north = createSyntheticMarking('SYNTHETIC_RESTRICTED', [], 'SYNTHETIC_REGIME_NORTH');
const south = createSyntheticMarking('SYNTHETIC_RESTRICTED', [], 'SYNTHETIC_REGIME_SOUTH');

const domesticRestrictedClearance = {
  taxonomyVersion: 'synthetic-m4.3.1' as const,
  maxLevel: 'SYNTHETIC_RESTRICTED' as const,
  compartments: ['SYNTHETIC_COMPARTMENT_RED'] as const,
  exclusiveRegimes: ['SYNTHETIC_REGIME_NORTH'] as const,
  personStatus: 'SYNTHETIC_DOMESTIC' as const,
  foreignPersonException: false,
  exportEligible: true,
};

describe('M4.3: parse and compare synthetic markings', () => {
  it('accepts the UNCONTROLLED alias and rejects operational or vague tokens', () => {
    expect(parseMarking('UNCONTROLLED')).toEqual({
      outcome: 'OK',
      marking: uncontrolled,
      reason: 'marking-ok',
    });
    expect(parseMarking('CUI').outcome).toBe('UNKNOWN');
    expect(parseMarking('ITAR').outcome).toBe('UNKNOWN');
    expect(parseMarking('SYNTHETIC').outcome).toBe('UNKNOWN');
    expect(parseMarking({}).outcome).toBe('UNKNOWN');
    expect(parseMarking(undefined).outcome).toBe('UNKNOWN');
  });

  it('treats added compartments or an exclusive regime as more restrictive', () => {
    expect(compareMarkings(restrictedRed, restricted)).toBe('A_DOMINATES_B');
    expect(compareMarkings(north, restricted)).toBe('A_DOMINATES_B');
    expect(compareMarkings(north, south)).toBe('INCOMPARABLE');
    expect(compareMarkings(restricted, highlyRestricted)).toBe('B_DOMINATES_A');
  });

  it('fails closed when the public join boundary receives an invalid runtime value', () => {
    expect(
      joinMarkings(
        {
          taxonomyVersion: 'synthetic-m4.3.1',
          level: 'SYNTHETIC_RESTRICTED',
          compartments: ['NOT_A_COMPARTMENT'],
        },
        uncontrolled,
      ),
    ).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
  });
});

describe('M4.3: inheritance, aggregation, and propagation never loosen a label', () => {
  it('inherits the most restrictive source and fails closed on an empty set', () => {
    expect(inheritMarking([uncontrolled, restricted, internal])).toEqual({
      outcome: 'OK',
      marking: restricted,
      reason: 'marking-ok',
    });
    expect(inheritMarking([])).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
    expect(inheritMarking([restricted, 'CUI'])).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
  });

  it('allows a collection to be stricter than its members and rejects a weaker declaration', () => {
    expect(aggregateMarkings([internal, unrestrictedAlias()], highlyRestricted)).toEqual({
      outcome: 'OK',
      marking: highlyRestricted,
      reason: 'marking-ok',
    });
    expect(aggregateMarkings([restricted, internal], uncontrolled)).toEqual({
      outcome: 'CONFLICT',
      marking: null,
      reason: 'marking-conflict',
    });
    expect(aggregateMarkings([north], south)).toEqual({
      outcome: 'INCOMPARABLE',
      marking: null,
      reason: 'marking-incomparable',
    });
  });

  it('propagates the inherited join to every derivative kind', () => {
    for (const kind of MARKING_DERIVATIVE_KINDS) {
      expect(propagateMarking([restrictedRed, internal], kind)).toEqual({
        outcome: 'OK',
        marking: restrictedRed,
        reason: 'marking-ok',
      });
    }

    expect(propagateMarking([highlyRestricted], 'not-a-kind')).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
    expect(propagateMarking([], 'export')).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
  });

  it('refuses to join contradictory exclusive regimes instead of choosing the weaker one', () => {
    expect(inheritMarking([north, south])).toEqual({
      outcome: 'CONFLICT',
      marking: null,
      reason: 'marking-conflict',
    });
  });
});

describe('M4.3: access and downgrade are fail-closed', () => {
  it('allows a dominating clearance and denies weaker, unknown, or incomparable inputs', () => {
    expect(
      evaluateMarkingAccess({
        resourceMarking: restrictedRed,
        clearance: domesticRestrictedClearance,
        action: 'work.item.read',
      }),
    ).toEqual({ effect: 'ALLOW' });

    expect(
      evaluateMarkingAccess({
        resourceMarking: highlyRestricted,
        clearance: domesticRestrictedClearance,
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-insufficient' });

    expect(
      evaluateMarkingAccess({
        resourceMarking: south,
        clearance: domesticRestrictedClearance,
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-incomparable' });

    expect(
      evaluateMarkingAccess({
        resourceMarking: 'ITAR',
        clearance: domesticRestrictedClearance,
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-unknown' });
  });

  it('blocks export of a restricted derivative without export eligibility', () => {
    expect(
      evaluateMarkingAccess({
        resourceMarking: restricted,
        clearance: { ...domesticRestrictedClearance, exportEligible: false },
        action: 'traceability.report.export',
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-export-ineligible' });
  });

  it('never admits an unknown person status above uncontrolled', () => {
    expect(
      evaluateMarkingAccess({
        resourceMarking: internal,
        clearance: { ...domesticRestrictedClearance, personStatus: 'SYNTHETIC_UNKNOWN' },
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-insufficient' });
  });

  it('allows a foreign-person exception for restricted but not highly restricted data', () => {
    const foreignException = {
      ...domesticRestrictedClearance,
      maxLevel: 'SYNTHETIC_HIGHLY_RESTRICTED' as const,
      personStatus: 'SYNTHETIC_FOREIGN' as const,
      foreignPersonException: true,
    };

    expect(
      evaluateMarkingAccess({
        resourceMarking: restricted,
        clearance: foreignException,
      }),
    ).toEqual({ effect: 'ALLOW' });
    expect(
      evaluateMarkingAccess({
        resourceMarking: highlyRestricted,
        clearance: foreignException,
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-insufficient' });
  });

  it('requires the named authority and a rationale before loosening a label', () => {
    expect(
      evaluateMarkingDowngrade({
        current: restricted,
        target: uncontrolled,
        rationale: 'Synthetic fixture declassification for review.',
        roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      }),
    ).toEqual({
      outcome: 'OK',
      marking: uncontrolled,
      reason: 'marking-ok',
    });

    expect(
      evaluateMarkingDowngrade({
        current: restricted,
        target: uncontrolled,
        rationale: 'Synthetic fixture declassification for review.',
        roleKeys: ['ENGINEER'],
      }),
    ).toEqual({
      outcome: 'DENIED',
      marking: null,
      reason: 'marking-downgrade-authority-missing',
    });

    expect(
      evaluateMarkingDowngrade({
        current: restricted,
        target: uncontrolled,
        rationale: '   ',
        roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      }),
    ).toEqual({
      outcome: 'DENIED',
      marking: null,
      reason: 'marking-downgrade-rationale-missing',
    });
  });

  it('treats a tightening as an allowed change, not a downgrade', () => {
    expect(
      evaluateMarkingDowngrade({
        current: internal,
        target: highlyRestricted,
        rationale: undefined,
        roleKeys: ['ENGINEER'],
      }),
    ).toEqual({
      outcome: 'OK',
      marking: highlyRestricted,
      reason: 'marking-ok',
    });
  });
});

function unrestrictedAlias(): string {
  return 'UNCONTROLLED';
}
