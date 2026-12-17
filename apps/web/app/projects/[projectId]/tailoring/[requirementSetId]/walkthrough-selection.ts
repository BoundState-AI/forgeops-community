// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { MatrixRow } from '@forgeops/shared';

/**
 * A requirement counts as undecided until a terminal code settles it.
 * `isTerminal` distinguishes a decided posture from an interim one, and an
 * UNDETERMINED applicability is by definition still open. Shared by the
 * matrix filter and the guided walkthrough so both views agree on progress.
 */
export function isUndecided(row: MatrixRow): boolean {
  return (
    row.assessment === null ||
    row.assessment.applicability === 'UNDETERMINED' ||
    row.assessmentCode === null ||
    !row.assessmentCode.isTerminal
  );
}

export interface WalkthroughPosition {
  /** The requirement currently in front of the user; null only for an empty set. */
  current: MatrixRow | null;
  /** Zero-based position of `current` in the frozen requirement order. */
  index: number;
  total: number;
  decidedCount: number;
  /** Neighbouring requirements in frozen order, for manual stepping. */
  previousId: string | null;
  nextId: string | null;
  /**
   * The next undecided requirement strictly after `current`, wrapping to the
   * start; null when everything else is decided.
   */
  nextUndecidedId: string | null;
}

/**
 * Chooses the walkthrough position from the ordinal-ordered matrix rows. A
 * requested id wins when it exists; otherwise the walk resumes at the first
 * undecided requirement, falling back to the first row of a fully decided set.
 */
export function walkthroughPosition(
  rows: readonly MatrixRow[],
  requestedId: string | null,
): WalkthroughPosition {
  const decidedCount = rows.filter((row) => !isUndecided(row)).length;
  const requestedIndex =
    requestedId === null ? -1 : rows.findIndex((row) => row.requirement.id === requestedId);
  const firstUndecidedIndex = rows.findIndex((row) => isUndecided(row));
  const index =
    requestedIndex !== -1 ? requestedIndex : firstUndecidedIndex !== -1 ? firstUndecidedIndex : 0;
  const current = rows[index] ?? null;

  let nextUndecidedId: string | null = null;
  for (let offset = 1; offset < rows.length; offset += 1) {
    const candidate = rows[(index + offset) % rows.length];
    if (candidate !== undefined && isUndecided(candidate)) {
      nextUndecidedId = candidate.requirement.id;
      break;
    }
  }

  return {
    current,
    index,
    total: rows.length,
    decidedCount,
    previousId: rows[index - 1]?.requirement.id ?? null,
    nextId: rows[index + 1]?.requirement.id ?? null,
    nextUndecidedId,
  };
}
