// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  type ImportRowProblem,
  type RequirementImportRow,
  RequirementImportRowSchema,
} from '@forgeops/shared';

/**
 * Turning an import file into requirements, as a pure function.
 *
 * Kept out of the service because this is where the interesting failures live —
 * duplicate tags, a parent that never appears, a cycle — and each of them
 * deserves a test that does not need a database. The service does the writing;
 * this decides what would be written.
 */

export interface PlannedRequirement {
  row: RequirementImportRow;
  ordinal: number;
  /** Index into this same array, resolved from `parentSourceTag`. */
  parentOrdinal: number | null;
}

export interface ImportPlan {
  accepted: boolean;
  requirements: PlannedRequirement[];
  problems: ImportRowProblem[];
}

/**
 * Ordering is the file's own.
 *
 * A standard is a sequence, and an adjudicator reads it in order. Sorting by
 * source tag would look tidier and would be wrong: `4.10` sorts before `4.9`,
 * and `AMR-51(e)` does not sort at all. The file said what order it meant.
 */
export function planRequirementImport(rows: readonly unknown[]): ImportPlan {
  const problems: ImportRowProblem[] = [];
  const parsed: (RequirementImportRow | null)[] = [];

  rows.forEach((raw, index) => {
    const result = RequirementImportRowSchema.safeParse(raw);

    if (!result.success) {
      const rowNumber = index + 1;
      const tag =
        typeof (raw as { sourceTag?: unknown })?.sourceTag === 'string'
          ? (raw as { sourceTag: string }).sourceTag
          : null;
      // A Zod failure always carries at least one issue. Treating that invariant
      // as nullable would make a never-reachable fallback look like a real
      // malformed-file outcome and dilute the error we show the importer.
      const issue = result.error.issues[0] as (typeof result.error.issues)[number];
      const path = issue.path.join('.');

      // Distinguished rather than collapsed into one "invalid row", because the
      // person fixing the file needs to know which column to look at.
      const problem: ImportRowProblem['problem'] =
        issue.code === 'too_big'
          ? 'FIELD_TOO_LONG'
          : path === 'sourceTag'
            ? 'MISSING_SOURCE_TAG'
            : path === 'verbatimText'
              ? 'MISSING_VERBATIM_TEXT'
              : 'MISSING_VERBATIM_TEXT';

      problems.push({
        rowNumber,
        sourceTag: tag,
        problem,
        detail: issue.message,
      });
      parsed.push(null);
      return;
    }

    parsed.push(result.data);
  });

  // Tags index the file, so a repeated one makes "the requirement tagged 4.2.1"
  // ambiguous — and every later reference, every citation and every parent
  // pointer inherits the ambiguity.
  const seen = new Map<string, number>();
  parsed.forEach((row, index) => {
    if (row === null) {
      return;
    }

    if (
      row.structuralKind === 'NOTE' ||
      row.structuralKind === 'EXAMPLE' ||
      row.structuralKind === 'CAPTION'
    ) {
      problems.push({
        rowNumber: index + 1,
        sourceTag: row.sourceTag,
        problem: 'NON_REQUIREMENT_STRUCTURE',
        detail: `${row.structuralKind.toLowerCase()} rows are source structure, not requirements`,
      });
      return;
    }

    const first = seen.get(row.sourceTag);

    if (first !== undefined) {
      problems.push({
        rowNumber: index + 1,
        sourceTag: row.sourceTag,
        problem: 'DUPLICATE_SOURCE_TAG',
        detail: `also used by row ${first + 1}`,
      });
      return;
    }

    seen.set(row.sourceTag, index);
  });

  const planned: PlannedRequirement[] = [];

  parsed.forEach((row, index) => {
    if (row === null) {
      return;
    }

    if (
      row.structuralKind === 'NOTE' ||
      row.structuralKind === 'EXAMPLE' ||
      row.structuralKind === 'CAPTION'
    ) {
      return;
    }

    let parentOrdinal: number | null = null;

    if (row.parentSourceTag !== null) {
      const parentIndex = seen.get(row.parentSourceTag);

      if (parentIndex === undefined) {
        problems.push({
          rowNumber: index + 1,
          sourceTag: row.sourceTag,
          problem: 'PARENT_NOT_FOUND',
          detail: `no row is tagged ${row.parentSourceTag}`,
        });
        return;
      }

      if (parentIndex === index) {
        problems.push({
          rowNumber: index + 1,
          sourceTag: row.sourceTag,
          problem: 'PARENT_CYCLE',
          detail: 'a requirement cannot be its own parent',
        });
        return;
      }

      parentOrdinal = parentIndex;
    }

    planned.push({ row, ordinal: index, parentOrdinal });
  });

  // Longer cycles: A parents B parents A.
  //
  // Three-state traversal with memoization, so each row is settled once and the
  // walk is linear. The first version restarted from every row with a fresh
  // visited set, which is O(n^2) — on a 5,000-row standard that is a single deep
  // chain it performs millions of hops and reports the same cycle repeatedly.
  const parentByOrdinal = new Map(planned.map((item) => [item.ordinal, item.parentOrdinal]));
  const settled = new Map<number, 'CLEAN' | 'IN_CYCLE'>();
  const rowByOrdinal = new Map(planned.map((item) => [item.ordinal, item.row]));

  for (const item of planned) {
    if (settled.has(item.ordinal)) {
      continue;
    }

    const path: number[] = [];
    const onPath = new Set<number>();
    let cursor: number | null = item.ordinal;

    while (cursor !== null && !settled.has(cursor)) {
      if (onPath.has(cursor)) {
        // Everything from the first sighting onward is in the cycle; anything
        // before it merely leads into one, which is not itself a defect.
        const start = path.indexOf(cursor);

        for (const ordinal of path.slice(start)) {
          settled.set(ordinal, 'IN_CYCLE');
          problems.push({
            rowNumber: ordinal + 1,
            // Every `ordinal` in `path` came from `planned`, which populated
            // this map immediately above. Zod's parsed rows make this a
            // trusted internal invariant rather than an importer-facing branch.
            sourceTag: (rowByOrdinal.get(ordinal) as RequirementImportRow).sourceTag,
            problem: 'PARENT_CYCLE',
            detail: 'the parent chain returns to this requirement',
          });
        }

        break;
      }

      path.push(cursor);
      onPath.add(cursor);
      cursor = parentByOrdinal.get(cursor) ?? null;
    }

    // Rows walked without meeting a cycle are clean, and so is everything that
    // led into an already-settled clean chain.
    for (const ordinal of path) {
      if (!settled.has(ordinal)) {
        settled.set(ordinal, settled.get(cursor ?? -1) === 'IN_CYCLE' ? 'IN_CYCLE' : 'CLEAN');
      }
    }
  }

  // All or nothing.
  //
  // A partial import leaves a matrix silently missing requirements, and a
  // missing requirement is invisible in a way a malformed one is not: nothing on
  // screen is wrong, the count just is not the count anybody checked. So the
  // problems are reported per row and the file is fixed and resubmitted.
  const accepted = problems.length === 0;

  return {
    accepted,
    requirements: accepted ? planned : [],
    problems,
  };
}
