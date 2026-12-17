// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { planRequirementImport } from './requirement-import';

function row(overrides: Record<string, unknown> = {}) {
  return { sourceTag: '1', verbatimText: 'The part shall be marked.', ...overrides };
}

describe('T1: an import is all or nothing', () => {
  it('takes every row when every row is sound', () => {
    const plan = planRequirementImport([
      row({ sourceTag: '4.1' }),
      row({ sourceTag: '4.2' }),
      row({ sourceTag: '4.3' }),
    ]);

    expect(plan.accepted).toBe(true);
    expect(plan.requirements).toHaveLength(3);
    expect(plan.problems).toEqual([]);
  });

  it('takes nothing when one row is bad, however good the rest are', () => {
    // A partial import leaves a matrix silently missing requirements. A missing
    // requirement is invisible in a way a malformed one is not — nothing on
    // screen is wrong, the count simply is not the count anybody checked.
    const plan = planRequirementImport([
      row({ sourceTag: '4.1' }),
      row({ sourceTag: '4.2', verbatimText: '   ' }),
      row({ sourceTag: '4.3' }),
    ]);

    expect(plan.accepted).toBe(false);
    expect(plan.requirements).toEqual([]);
    expect(plan.problems).toHaveLength(1);
  });

  it('reports every bad row, not merely the first', () => {
    // Otherwise fixing a file is one round trip per defect.
    const plan = planRequirementImport([
      row({ sourceTag: '', verbatimText: 'text' }),
      row({ sourceTag: '4.2', verbatimText: '' }),
    ]);

    expect(plan.problems).toHaveLength(2);
    expect(plan.problems.map((p) => p.problem)).toEqual([
      'MISSING_SOURCE_TAG',
      'MISSING_VERBATIM_TEXT',
    ]);
  });

  it('numbers rows from one, as a spreadsheet does', () => {
    const plan = planRequirementImport([row({ sourceTag: '4.1' }), row({ sourceTag: '' })]);

    expect(plan.problems[0]?.rowNumber).toBe(2);
  });

  it('preserves the most useful reason for non-string and oversized fields', () => {
    const plan = planRequirementImport([
      { sourceTag: 42, verbatimText: 'text' },
      row({ sourceTag: 'X'.repeat(201) }),
      row({ sourceTag: '4.2', section: 'X'.repeat(121) }),
      row({ sourceTag: '4.3', page: 'not-a-page' }),
    ]);

    expect(plan.problems.map((problem) => problem.problem)).toEqual([
      'MISSING_SOURCE_TAG',
      'FIELD_TOO_LONG',
      'FIELD_TOO_LONG',
      'MISSING_VERBATIM_TEXT',
    ]);
    expect(plan.problems[0]?.sourceTag).toBeNull();
  });
});

describe('T1: the file keeps its own order', () => {
  it('orders by position in the file, never by source tag', () => {
    // Sorting by tag would look tidier and be wrong: "4.10" sorts before "4.9",
    // and "AMR-51(e)" does not sort at all. A standard is a sequence and an
    // adjudicator reads it in order.
    const plan = planRequirementImport([
      row({ sourceTag: '4.9' }),
      row({ sourceTag: '4.10' }),
      row({ sourceTag: '4.2' }),
    ]);

    expect(plan.requirements.map((r) => r.row.sourceTag)).toEqual(['4.9', '4.10', '4.2']);
    expect(plan.requirements.map((r) => r.ordinal)).toEqual([0, 1, 2]);
  });
});

describe('T1: a source tag identifies exactly one requirement', () => {
  it('refuses a repeated tag', () => {
    // A repeated tag makes "the requirement tagged 4.2.1" ambiguous, and every
    // citation, parent pointer and later reference inherits the ambiguity.
    const plan = planRequirementImport([row({ sourceTag: '4.1' }), row({ sourceTag: '4.1' })]);

    expect(plan.accepted).toBe(false);
    expect(plan.problems[0]?.problem).toBe('DUPLICATE_SOURCE_TAG');
    expect(plan.problems[0]?.detail).toContain('row 1');
  });

  it('names the row it collides with, so the fix is obvious', () => {
    const plan = planRequirementImport([
      row({ sourceTag: 'A' }),
      row({ sourceTag: 'B' }),
      row({ sourceTag: 'A' }),
    ]);

    expect(plan.problems[0]?.rowNumber).toBe(3);
    expect(plan.problems[0]?.detail).toContain('row 1');
  });
});

describe('T1: decomposition is resolved by tag', () => {
  it('links a child to its parent by the source tag the file used', () => {
    const plan = planRequirementImport([
      row({ sourceTag: '4.1' }),
      row({ sourceTag: '4.1(a)', parentSourceTag: '4.1' }),
    ]);

    expect(plan.accepted).toBe(true);
    expect(plan.requirements[1]?.parentOrdinal).toBe(0);
  });

  it('resolves a parent that appears later in the file', () => {
    // Forward references are ordinary in real corpora, where a subparagraph can
    // precede the clause that governs it.
    const plan = planRequirementImport([
      row({ sourceTag: '4.1(a)', parentSourceTag: '4.1' }),
      row({ sourceTag: '4.1' }),
    ]);

    expect(plan.accepted).toBe(true);
    expect(plan.requirements[0]?.parentOrdinal).toBe(1);
  });

  it('refuses a parent that never appears', () => {
    const plan = planRequirementImport([row({ sourceTag: '4.1(a)', parentSourceTag: '9.9' })]);

    expect(plan.accepted).toBe(false);
    expect(plan.problems[0]?.problem).toBe('PARENT_NOT_FOUND');
    expect(plan.problems[0]?.detail).toContain('9.9');
  });

  it('refuses a requirement that parents itself', () => {
    const plan = planRequirementImport([row({ sourceTag: '4.1', parentSourceTag: '4.1' })]);

    expect(plan.accepted).toBe(false);
    expect(plan.problems[0]?.problem).toBe('PARENT_CYCLE');
  });

  it('refuses a cycle that runs through several rows', () => {
    // A two-row cycle passes every other check here and would otherwise surface
    // only as a database foreign-key error naming neither row.
    const plan = planRequirementImport([
      row({ sourceTag: 'A', parentSourceTag: 'B' }),
      row({ sourceTag: 'B', parentSourceTag: 'A' }),
    ]);

    expect(plan.accepted).toBe(false);
    expect(plan.problems.some((p) => p.problem === 'PARENT_CYCLE')).toBe(true);
  });

  it('settles a row that leads into a cycle without calling it a third cycle member', () => {
    const plan = planRequirementImport([
      row({ sourceTag: 'LEAD', parentSourceTag: 'A' }),
      row({ sourceTag: 'A', parentSourceTag: 'B' }),
      row({ sourceTag: 'B', parentSourceTag: 'A' }),
    ]);

    expect(plan.accepted).toBe(false);
    expect(plan.problems.filter((problem) => problem.problem === 'PARENT_CYCLE')).toHaveLength(2);
  });

  it('accepts a deep chain, which is not a cycle', () => {
    // The guard above walks parents; without a visited set it would either loop
    // forever or reject legitimate depth.
    const plan = planRequirementImport([
      row({ sourceTag: 'A' }),
      row({ sourceTag: 'B', parentSourceTag: 'A' }),
      row({ sourceTag: 'C', parentSourceTag: 'B' }),
      row({ sourceTag: 'D', parentSourceTag: 'C' }),
    ]);

    expect(plan.accepted).toBe(true);
    expect(plan.requirements).toHaveLength(4);
  });
});

describe('T1: the corpus keeps its own addressing', () => {
  it('carries locator fields it has never heard of through the plan', () => {
    const plan = planRequirementImport([
      row({ sourceTag: '4.1', page: 12, section: '4.1', additional: { annex: 'B' } }),
    ]);

    expect(plan.requirements[0]?.row.additional).toEqual({ annex: 'B' });
    expect(plan.requirements[0]?.row.page).toBe(12);
  });

  it('accepts any tag shape a corpus uses', () => {
    const plan = planRequirementImport([
      row({ sourceTag: 'AMR-51(e)' }),
      row({ sourceTag: '§7.3.2 a) 1)' }),
      row({ sourceTag: 'REQ_0007' }),
    ]);

    expect(plan.accepted).toBe(true);
  });

  it('keeps verbatim text exactly, including awkward whitespace', () => {
    const awkward = 'The coating shall be\n  not less than 250 µm.';
    const plan = planRequirementImport([row({ sourceTag: '1', verbatimText: awkward })]);

    expect(plan.requirements[0]?.row.verbatimText).toBe(awkward);
  });

  it('refuses notes, examples, and captions as requirement rows', () => {
    const plan = planRequirementImport([
      row({ sourceTag: '4.1', structuralKind: 'CLAUSE' }),
      row({ sourceTag: 'note-4.1', structuralKind: 'NOTE' }),
      row({ sourceTag: 'example-4.1', structuralKind: 'EXAMPLE' }),
      row({ sourceTag: 'caption-4.1', structuralKind: 'CAPTION' }),
    ]);

    expect(plan.accepted).toBe(false);
    expect(plan.requirements).toEqual([]);
    expect(plan.problems.map((problem) => problem.problem)).toEqual([
      'NON_REQUIREMENT_STRUCTURE',
      'NON_REQUIREMENT_STRUCTURE',
      'NON_REQUIREMENT_STRUCTURE',
    ]);
  });

  it('retains typed structural locators and source offsets', () => {
    const plan = planRequirementImport([
      row({
        sourceTag: '4.1(a)',
        structuralKind: 'LIST_ITEM',
        offsetStart: 120,
        offsetEnd: 168,
        lineStart: 14,
        lineEnd: 15,
      }),
    ]);

    expect(plan.requirements[0]?.row).toMatchObject({
      structuralKind: 'LIST_ITEM',
      offsetStart: 120,
      offsetEnd: 168,
      lineStart: 14,
      lineEnd: 15,
    });
  });
});
