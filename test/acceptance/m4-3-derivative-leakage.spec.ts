// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { MARKING_DERIVATIVE_KINDS } from '../../packages/shared/src/markings';
import {
  createSyntheticMarking,
  evaluateMarkingAccess,
  propagateMarking,
} from '../../packages/policy/src/markings';
import { evaluatePolicy } from '../../packages/policy/src/policy';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000020';
const evidenceBundle = createSyntheticMarking('SYNTHETIC_HIGHLY_RESTRICTED');
const section3310Kinds = ['trace', 'embedding', 'audit_event', 'export', 'ai_prompt'] as const;

const weakerClearance = {
  taxonomyVersion: 'synthetic-m4.3.1' as const,
  maxLevel: 'SYNTHETIC_UNCONTROLLED' as const,
  compartments: [],
  exclusiveRegimes: [],
  personStatus: 'SYNTHETIC_DOMESTIC' as const,
  foreignPersonException: false,
  exportEligible: true,
};

describe('M4.3: derivative-leakage tests (§33.10)', () => {
  it('Given a highly restricted evidence bundle, when a §33.10 derivative is spawned, then the derivative keeps that marking', () => {
    for (const kind of section3310Kinds) {
      const derived = propagateMarking([evidenceBundle], kind);
      expect(derived, kind).toEqual({
        outcome: 'OK',
        marking: evidenceBundle,
        reason: 'marking-ok',
      });
    }
  });

  it('Given every stored and derived artifact kind in §20.7, when propagation runs, then none of them become uncontrolled', () => {
    for (const kind of MARKING_DERIVATIVE_KINDS) {
      const derived = propagateMarking(
        [createSyntheticMarking('SYNTHETIC_UNCONTROLLED'), evidenceBundle],
        kind,
      );
      expect(derived.marking, kind).toEqual(evidenceBundle);
      expect(derived.marking?.level, kind).not.toBe('SYNTHETIC_UNCONTROLLED');
    }
  });

  it('Given a weaker clearance, when the caller asks about a highly restricted derivative, then access is denied', () => {
    for (const action of ['work.item.read', 'search.read', 'traceability.report.export'] as const) {
      expect(
        evaluatePolicy({
          principal: {
            organizationId,
            personId,
            roleKeys: ['ENGINEER', 'QUALITY_ENGINEER'],
            markingClearance: weakerClearance,
          },
          action,
          resource: { organizationId, marking: evidenceBundle },
        }),
        action,
      ).toEqual({ effect: 'DENY', reason: 'marking-insufficient' });
    }
  });

  it('Given an unmarked derivative attempt, when sources are missing or unknown, then the spawn is refused', () => {
    expect(propagateMarking([], 'trace')).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
    expect(propagateMarking([evidenceBundle, 'ITAR'], 'embedding')).toEqual({
      outcome: 'UNKNOWN',
      marking: null,
      reason: 'marking-unknown',
    });
    expect(
      evaluateMarkingAccess({
        resourceMarking: 'CUI',
        clearance: weakerClearance,
        action: 'search.read',
      }),
    ).toEqual({ effect: 'DENY', reason: 'marking-unknown' });
  });
});
