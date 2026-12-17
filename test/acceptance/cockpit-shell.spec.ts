// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  applyNavOrder,
  DEFAULT_GROUP_ORDER,
  NAV_GROUPS,
  type NavGroup,
} from '../../apps/web/components/cockpit/nav-model';
import { toneForState, toneStyle } from '../../apps/web/components/cockpit/tone';

describe('Cockpit: every state pairs a glyph with a word, never colour alone', () => {
  it('gives all five tones a non-empty glyph', () => {
    for (const tone of ['ok', 'warn', 'danger', 'info', 'neutral'] as const) {
      expect(toneStyle(tone).glyph.trim()).not.toBe('');
    }
  });

  it('gives each tone a distinct glyph so the glyph alone identifies the state', () => {
    const glyphs = (['ok', 'warn', 'danger', 'info', 'neutral'] as const).map(
      (tone) => toneStyle(tone).glyph,
    );

    expect(new Set(glyphs).size).toBe(glyphs.length);
  });
});

describe('Cockpit: an unrecognised state never renders as a pass', () => {
  it('resolves an unknown state word to neutral, not ok', () => {
    expect(toneForState('SOME_FUTURE_STATE')).toBe('neutral');
    expect(toneForState('')).toBe('neutral');
    expect(toneForState('   ')).toBe('neutral');
  });

  it('does not read a negated state as its positive form', () => {
    // "NOT STARTED" contains STARTED and "NOT REQUIRED" contains REQUIRED. If the
    // negation is missed, an unstarted buyoff renders as in-progress and a
    // not-required disposition renders as outstanding.
    expect(toneForState('NOT STARTED')).toBe('neutral');
    expect(toneForState('NOT REQUIRED')).toBe('neutral');
    expect(toneForState('NOT APPLICABLE')).toBe('neutral');
  });

  it('treats an explicit refusal as danger', () => {
    expect(toneForState('NOT AUTHORIZED')).toBe('danger');
  });

  it('resolves genuinely failed and blocked states to danger', () => {
    for (const state of ['BLOCKED', 'FAIL', 'REJECTED', 'VOID — NCR', 'OVERDUE']) {
      expect(toneForState(state)).toBe('danger');
    }
  });
});

describe('Cockpit: navigation groups are fixed authority domains, not folders', () => {
  const groupOf = (groups: readonly NavGroup[], itemId: string): string | undefined =>
    groups.find((group) => group.items.some((item) => item.id === itemId))?.id;

  it('never moves an item into a different group, whatever order is stored', () => {
    // A stored preference that claims an item belongs to another group is the
    // exact shape a tampered or migrated localStorage value would take.
    const hostile = {
      governance: ['readiness', 'decisions', 'risks', 'adjudication'],
      manufacturing: ['decisions', 'readiness'],
    };

    const reordered = applyNavOrder(NAV_GROUPS, DEFAULT_GROUP_ORDER, hostile);

    expect(groupOf(reordered, 'readiness')).toBe('manufacturing');
    expect(groupOf(reordered, 'decisions')).toBe('governance');
  });

  it('preserves every item across any reordering', () => {
    const before = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.id)).sort();

    const reordered = applyNavOrder(NAV_GROUPS, ['system', 'evidence', 'nonexistent-group'], {
      work: ['dependencies', 'queue'],
      evidence: ['unknown-item'],
    });

    const after = reordered.flatMap((group) => group.items.map((item) => item.id)).sort();
    expect(after).toEqual(before);
  });

  it('keeps every group when the stored order names only some of them', () => {
    const reordered = applyNavOrder(NAV_GROUPS, ['system'], {});

    expect(reordered).toHaveLength(NAV_GROUPS.length);
    expect(reordered[0]?.id).toBe('system');
  });

  it('applies a stored item order within a group', () => {
    const reordered = applyNavOrder(NAV_GROUPS, DEFAULT_GROUP_ORDER, {
      work: ['dependencies', 'dashboard', 'queue'],
    });

    const work = reordered.find((group) => group.id === 'work');
    expect(work?.items.map((item) => item.id)).toEqual(['dependencies', 'dashboard', 'queue']);
  });

  it('routes tailoring and extraction navigation to implemented entry surfaces', () => {
    const items = NAV_GROUPS.flatMap((group) => group.items);

    expect(items.find((item) => item.id === 'requirements')?.href).toBe('/tailoring');
    expect(items.find((item) => item.id === 'tailoring')?.href).toBe('/tailoring');
    expect(items.find((item) => item.id === 'extraction')?.href).toBe('/extraction-runs');
  });

  it('does not expose scoped-but-unbuilt placeholder routes in the navigation rail', () => {
    const items = NAV_GROUPS.flatMap((group) => group.items);

    expect(items.every((item) => !item.href.startsWith('/modules/'))).toBe(true);
    expect(items.find((item) => item.id === 'decisions')?.href).toBe('/decisions');
    expect(items.find((item) => item.id === 'records')?.href).toBe('/evidence-records');
    expect(items.find((item) => item.id === 'baselines')?.href).toBe('/baselines');
  });

  it('includes MES1 Suppliers and Receiving under MANUFACTURING', () => {
    const manufacturing = NAV_GROUPS.find((group) => group.id === 'manufacturing');
    expect(manufacturing).toBeDefined();
    expect(groupOf(NAV_GROUPS, 'suppliers')).toBe('manufacturing');
    expect(groupOf(NAV_GROUPS, 'receiving')).toBe('manufacturing');
    expect(manufacturing?.items.find((item) => item.id === 'suppliers')?.href).toBe('/suppliers');
    expect(manufacturing?.items.find((item) => item.id === 'receiving')?.href).toBe('/receiving');
    expect(manufacturing?.items.some((item) => item.id === 'travelers')).toBe(true);
    expect(manufacturing?.items.some((item) => item.id === 'ncrs')).toBe(true);
  });
});
