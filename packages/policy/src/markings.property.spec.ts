// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MARKING_DERIVATIVE_KINDS,
  SyntheticMarkingLevelSchema,
  markingRank,
  type SyntheticCompartment,
  type SyntheticExclusiveRegime,
  type SyntheticMarking,
} from '@forgeops/shared/markings';

import {
  aggregateMarkings,
  compareMarkings,
  createSyntheticMarking,
  inheritMarking,
  parseMarking,
  propagateMarking,
} from './markings';

const levels = SyntheticMarkingLevelSchema.options;
const compartments: SyntheticCompartment[] = [
  'SYNTHETIC_COMPARTMENT_RED',
  'SYNTHETIC_COMPARTMENT_BLUE',
];
const regimes: Array<SyntheticExclusiveRegime | undefined> = [
  undefined,
  'SYNTHETIC_REGIME_NORTH',
  'SYNTHETIC_REGIME_SOUTH',
];

const markingArbitrary = fc
  .record({
    level: fc.constantFrom(...levels),
    compartmentFlags: fc.array(fc.boolean(), { minLength: 2, maxLength: 2 }),
    regime: fc.constantFrom(...regimes),
  })
  .map(({ level, compartmentFlags, regime }) =>
    createSyntheticMarking(
      level,
      compartments.filter((_, index) => compartmentFlags[index] === true),
      regime,
    ),
  );

describe('M4.3: marking inheritance and aggregation properties', () => {
  it('never emits a marking weaker than a valid source', () => {
    fc.assert(
      fc.property(fc.array(markingArbitrary, { minLength: 1, maxLength: 6 }), (sources) => {
        const inherited = inheritMarking(sources);
        if (inherited.outcome !== 'OK') {
          expect(inherited.marking).toBeNull();
          return;
        }

        for (const source of sources) {
          const comparison = compareMarkings(inherited.marking, source);
          expect(comparison === 'EQUAL' || comparison === 'A_DOMINATES_B').toBe(true);
          expect(markingRank(inherited.marking.level)).toBeGreaterThanOrEqual(
            markingRank(source.level),
          );
        }
      }),
    );
  });

  it('rejects a declared aggregation weaker than the member join', () => {
    fc.assert(
      fc.property(markingArbitrary, markingArbitrary, (member, declared) => {
        const comparison = compareMarkings(member, declared);
        const aggregated = aggregateMarkings([member], declared);

        if (comparison === 'A_DOMINATES_B' && !sameMarking(member, declared)) {
          expect(aggregated).toEqual({
            outcome: 'CONFLICT',
            marking: null,
            reason: 'marking-conflict',
          });
          return;
        }

        if (comparison === 'INCOMPARABLE') {
          expect(aggregated.outcome).toBe('INCOMPARABLE');
          expect(aggregated.marking).toBeNull();
        }
      }),
    );
  });

  it('propagates the same join for every derivative kind', () => {
    fc.assert(
      fc.property(
        fc.array(markingArbitrary, { minLength: 1, maxLength: 4 }),
        fc.constantFrom(...MARKING_DERIVATIVE_KINDS),
        (sources, kind) => {
          expect(propagateMarking(sources, kind)).toEqual(inheritMarking(sources));
        },
      ),
    );
  });

  it('never parses unknown tokens into a usable marking', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('CUI', 'ITAR', 'export-controlled', 'SYNTHETIC', 'secret', ''),
        (token) => {
          const parsed = parseMarking(token);
          expect(parsed.outcome).toBe('UNKNOWN');
          expect(parsed.marking).toBeNull();
        },
      ),
    );
  });
});

function sameMarking(left: SyntheticMarking, right: SyntheticMarking): boolean {
  return compareMarkings(left, right) === 'EQUAL';
}
