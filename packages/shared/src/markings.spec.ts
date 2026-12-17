// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  MARKING_DERIVATIVE_KINDS,
  MarkingAuditDetailsSchema,
  MarkingClearanceSchema,
  SYNTHETIC_MARKING_TAXONOMY_VERSION,
  SyntheticMarkingLevelSchema,
  SyntheticMarkingSchema,
  isExportGovernedAction,
  markingRank,
} from './markings';

describe('M4.3: synthetic marking taxonomy is closed and ranked', () => {
  it('orders the four synthetic ranks from least to most restrictive', () => {
    expect(markingRank('SYNTHETIC_UNCONTROLLED')).toBeLessThan(markingRank('SYNTHETIC_INTERNAL'));
    expect(markingRank('SYNTHETIC_INTERNAL')).toBeLessThan(markingRank('SYNTHETIC_RESTRICTED'));
    expect(markingRank('SYNTHETIC_RESTRICTED')).toBeLessThan(
      markingRank('SYNTHETIC_HIGHLY_RESTRICTED'),
    );
    expect(SyntheticMarkingLevelSchema.options).toHaveLength(4);
  });

  it('rejects operational control labels and unknown tokens', () => {
    expect(SyntheticMarkingLevelSchema.safeParse('CUI').success).toBe(false);
    expect(SyntheticMarkingLevelSchema.safeParse('ITAR').success).toBe(false);
    expect(SyntheticMarkingLevelSchema.safeParse('export-controlled').success).toBe(false);
    expect(SyntheticMarkingLevelSchema.safeParse('SYNTHETIC').success).toBe(false);
    expect(SyntheticMarkingLevelSchema.safeParse('UNCONTROLLED').success).toBe(false);
  });

  it('accepts a well-formed synthetic marking and clearance', () => {
    const marking = SyntheticMarkingSchema.parse({
      taxonomyVersion: SYNTHETIC_MARKING_TAXONOMY_VERSION,
      level: 'SYNTHETIC_RESTRICTED',
      compartments: ['SYNTHETIC_COMPARTMENT_RED'],
      exclusiveRegime: 'SYNTHETIC_REGIME_NORTH',
    });
    const clearance = MarkingClearanceSchema.parse({
      taxonomyVersion: SYNTHETIC_MARKING_TAXONOMY_VERSION,
      maxLevel: 'SYNTHETIC_RESTRICTED',
      personStatus: 'SYNTHETIC_DOMESTIC',
    });

    expect(marking.compartments).toEqual(['SYNTHETIC_COMPARTMENT_RED']);
    expect(clearance.exportEligible).toBe(false);
    expect(clearance.foreignPersonException).toBe(false);
  });

  it('names every §20.7 / §33.10 derivative kind and keys exports to .export actions', () => {
    expect(MARKING_DERIVATIVE_KINDS).toEqual(
      expect.arrayContaining([
        'trace',
        'embedding',
        'audit_event',
        'export',
        'ai_prompt',
        'search_chunk',
        'backup',
        'log',
        'integration',
        'ai_execution_record',
      ]),
    );
    expect(isExportGovernedAction('traceability.report.export')).toBe(true);
    expect(isExportGovernedAction('work.item.read')).toBe(false);
  });

  it('requires a retained marking or an explicit null on audit details', () => {
    const details = MarkingAuditDetailsSchema.parse({
      taxonomyVersion: SYNTHETIC_MARKING_TAXONOMY_VERSION,
      operation: 'propagate',
      outcome: 'UNKNOWN',
      reason: 'marking-unknown',
      retainedMarking: null,
      sourceCount: 1,
    });

    expect(details.retainedMarking).toBeNull();
    expect(details.requestedMarking).toBeNull();
  });
});
