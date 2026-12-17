// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  guardsForTransition,
  isLegalBlockExit,
  isLegalWorkItemTransition,
  isTerminalWorkItemState,
  TERMINAL_WORK_ITEM_STATES,
  WORK_ITEM_CREATABLE_STATES,
  WORK_ITEM_SPINE_RANK,
  WORK_ITEM_STATE_LABELS,
  WORK_ITEM_TRANSITIONS,
  WORK_TRANSITION_CONTRACT_VERSION,
  WorkItemStateSchema,
  workTransitionEdge,
  type WorkItemState,
} from './work-lifecycle';

const states = WorkItemStateSchema.options;
const anyState = fc.constantFrom(...states);

function rankDistance(from: WorkItemState, to: WorkItemState): number {
  return (WORK_ITEM_SPINE_RANK[to] as number) - (WORK_ITEM_SPINE_RANK[from] as number);
}

describe('M1.1: the §7 lifecycle matrix', () => {
  it('covers the thirteen specified states with their verbatim labels', () => {
    expect(states).toHaveLength(13);
    expect(WORK_ITEM_STATE_LABELS.IN_PROGRESS).toBe('In progress');
    expect(WORK_ITEM_STATE_LABELS.IN_REVIEW).toBe('In review');
    expect(WORK_ITEM_STATE_LABELS.CANCELLED).toBe('Cancelled');

    for (const state of states) {
      expect(WORK_ITEM_STATE_LABELS[state]).toBeTruthy();
    }
  });

  it('declares exactly thirty-nine legal transitions', () => {
    const total = states.reduce((sum, state) => sum + WORK_ITEM_TRANSITIONS[state].length, 0);

    expect(total).toBe(39);
  });

  it('pins the transition contract version so history cannot be reinterpreted', () => {
    expect(WORK_TRANSITION_CONTRACT_VERSION).toBe('v2');
    expect(WORK_TRANSITION_CONTRACT_VERSION).toMatch(/^v[1-9]\d*$/);
  });

  it('allows creation only in the intake states', () => {
    expect([...WORK_ITEM_CREATABLE_STATES].sort()).toEqual(['DRAFT', 'SUBMITTED']);
  });
});

describe('M1.1: lifecycle matrix invariants hold for every state pair', () => {
  it('never permits a self-transition', () => {
    fc.assert(
      fc.property(anyState, (state) => {
        expect(isLegalWorkItemTransition(state, state)).toBe(false);
      }),
    );
  });

  it('gives terminal states no outbound edge', () => {
    for (const state of TERMINAL_WORK_ITEM_STATES) {
      expect(WORK_ITEM_TRANSITIONS[state]).toHaveLength(0);
      expect(isTerminalWorkItemState(state)).toBe(true);
    }

    fc.assert(
      fc.property(anyState, anyState, (from, to) => {
        if (isTerminalWorkItemState(from)) {
          expect(isLegalWorkItemTransition(from, to)).toBe(false);
        }
      }),
    );
  });

  it('reaches CLOSED only from VERIFIED, so every closed item was independently confirmed', () => {
    const predecessors = states.filter((state) => isLegalWorkItemTransition(state, 'CLOSED'));

    expect(predecessors).toEqual(['VERIFIED']);
  });

  it('reaches VERIFIED only from a state where completion has been claimed', () => {
    const predecessors = states.filter((state) => isLegalWorkItemTransition(state, 'VERIFIED'));

    // Two routes and no others: the reviewed path, and the review-skipping path
    // that only a type not requiring review can take (see the guard table).
    expect([...predecessors].sort()).toEqual(['COMPLETE', 'IN_REVIEW']);
    expect(guardsForTransition('COMPLETE', 'VERIFIED')).toContain('REVIEW_NOT_REQUIRED_FOR_TYPE');
    expect(guardsForTransition('IN_REVIEW', 'VERIFIED')).not.toContain(
      'REVIEW_NOT_REQUIRED_FOR_TYPE',
    );
  });

  it('orders the spine so a claim precedes its examination and its confirmation', () => {
    // D-0010: §7.10 Complete is the executor's claim, §7.9 In review is the
    // examination of that claim, §7.11 Verified is independent confirmation.
    // The §7 list is an enumeration of states, not a sequence of them.
    const rank = (state: WorkItemState): number => WORK_ITEM_SPINE_RANK[state] as number;

    expect(rank('IN_PROGRESS')).toBeLessThan(rank('COMPLETE'));
    expect(rank('COMPLETE')).toBeLessThan(rank('IN_REVIEW'));
    expect(rank('IN_REVIEW')).toBeLessThan(rank('VERIFIED'));
    expect(rank('VERIFIED')).toBeLessThan(rank('CLOSED'));

    // The spine is a total order over exactly the rankable states: BLOCKED is
    // an interrupt and CANCELLED a terminal, so neither may carry a rank.
    expect(WORK_ITEM_SPINE_RANK['BLOCKED']).toBeUndefined();
    expect(WORK_ITEM_SPINE_RANK['CANCELLED']).toBeUndefined();

    const ranks = states
      .filter((state) => WORK_ITEM_SPINE_RANK[state] !== undefined)
      .map((state) => rank(state));

    expect([...ranks].sort((a, b) => a - b)).toEqual([...ranks.keys()]);
  });

  it('advances the spine one rank at a time and never skips forward, except the review skip', () => {
    const forwardEdges = states.flatMap((from) =>
      WORK_ITEM_TRANSITIONS[from]
        .filter((to) => {
          const fromRank = WORK_ITEM_SPINE_RANK[from];
          const toRank = WORK_ITEM_SPINE_RANK[to];

          return fromRank !== undefined && toRank !== undefined && toRank > fromRank;
        })
        .map((to) => ({ from, to, distance: rankDistance(from, to) })),
    );

    const skips = forwardEdges.filter((edge) => edge.distance > 1);

    // Only Complete → Verified may leap a rank, and only because it is the edge
    // that skips In review for a type that does not require review.
    expect(skips.map((edge) => workTransitionEdge(edge.from, edge.to))).toEqual([
      'COMPLETE->VERIFIED',
    ]);
  });

  it('permits cancellation from every state before verification and nowhere else', () => {
    const cancellable = states.filter((state) => isLegalWorkItemTransition(state, 'CANCELLED'));

    expect(cancellable.sort()).toEqual(
      [
        'APPROVED',
        'BLOCKED',
        'COMPLETE',
        'DRAFT',
        'IN_PROGRESS',
        'IN_REVIEW',
        'PLANNED',
        'READY',
        'SUBMITTED',
        'TRIAGED',
      ].sort(),
    );
    expect(isLegalWorkItemTransition('VERIFIED', 'CANCELLED')).toBe(false);
  });

  it('guards every route into CANCELLED against an unbacked duplicate claim', () => {
    // D-0009 amendment 2: cancelling as DUPLICATE or SUPERSEDED asserts another
    // work item exists. Every edge into CANCELLED carries the guard that will
    // demand the §6.7 link once M1.4 provides one — no route is left unguarded
    // just because the guard cannot be enforced yet.
    const cancellable = states.filter((state) => isLegalWorkItemTransition(state, 'CANCELLED'));

    expect(cancellable.length).toBeGreaterThan(0);

    for (const from of cancellable) {
      expect(
        guardsForTransition(from, 'CANCELLED'),
        `${workTransitionEdge(from, 'CANCELLED')} must carry the reference guard`,
      ).toContain('CANCELLATION_REFERENCE_RECORDED');
    }

    // And it belongs to no other edge: it is about the cancellation reason.
    const elsewhere = states.flatMap((from) =>
      states
        .filter(
          (to) =>
            to !== 'CANCELLED' &&
            guardsForTransition(from, to).includes('CANCELLATION_REFERENCE_RECORDED'),
        )
        .map((to) => workTransitionEdge(from, to)),
    );

    expect(elsewhere).toEqual([]);
  });

  it('lets every non-terminal state reach a terminal state', () => {
    for (const start of states) {
      const seen = new Set<WorkItemState>([start]);
      const queue: WorkItemState[] = [start];
      let reachedTerminal = isTerminalWorkItemState(start);

      while (queue.length > 0 && !reachedTerminal) {
        const current = queue.shift() as WorkItemState;

        for (const next of WORK_ITEM_TRANSITIONS[current]) {
          if (isTerminalWorkItemState(next)) {
            reachedTerminal = true;
            break;
          }

          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }

      expect(reachedTerminal, `${start} must reach a terminal state`).toBe(true);
    }
  });

  it('only names states that exist in the enum', () => {
    for (const state of states) {
      for (const target of WORK_ITEM_TRANSITIONS[state]) {
        expect(states).toContain(target);
      }
    }
  });

  it('declares guards only for edges the matrix permits', () => {
    fc.assert(
      fc.property(anyState, anyState, (from, to) => {
        if (guardsForTransition(from, to).length > 0) {
          expect(
            isLegalWorkItemTransition(from, to),
            `${workTransitionEdge(from, to)} has guards but is not a legal edge`,
          ).toBe(true);
        }
      }),
    );
  });
});

describe('M1.1: BLOCKED is an interrupt that can never advance an item', () => {
  it('is entered only from states where execution has been planned', () => {
    const entries = states.filter((state) => isLegalWorkItemTransition(state, 'BLOCKED'));

    expect(entries.sort()).toEqual(['COMPLETE', 'IN_PROGRESS', 'IN_REVIEW', 'PLANNED', 'READY']);
  });

  it('never exits to a state ranked above the state it was blocked in', () => {
    const rankable = states.filter((state) => WORK_ITEM_SPINE_RANK[state] !== undefined);

    fc.assert(
      fc.property(fc.constantFrom(...rankable), fc.constantFrom(...rankable), (before, to) => {
        if (isLegalBlockExit(before, to)) {
          const beforeRank = WORK_ITEM_SPINE_RANK[before] as number;
          const toRank = WORK_ITEM_SPINE_RANK[to] as number;

          expect(toRank).toBeLessThanOrEqual(beforeRank);
        }
      }),
    );
  });

  it('always permits returning to the state the item was blocked in, and cancelling', () => {
    const blockEntryStates: WorkItemState[] = [
      'PLANNED',
      'READY',
      'IN_PROGRESS',
      'COMPLETE',
      'IN_REVIEW',
    ];

    for (const before of blockEntryStates) {
      expect(isLegalBlockExit(before, before)).toBe(true);
      expect(isLegalBlockExit(before, 'CANCELLED')).toBe(true);
      expect(isLegalBlockExit(before, 'VERIFIED')).toBe(false);
      expect(isLegalBlockExit(before, 'CLOSED')).toBe(false);
    }
  });

  it('rejects an exit target that is not a legal de-escalation from the pre-block state', () => {
    expect(isLegalBlockExit('PLANNED', 'READY')).toBe(false);
    expect(isLegalBlockExit('READY', 'PLANNED')).toBe(true);
    expect(isLegalBlockExit('IN_PROGRESS', 'PLANNED')).toBe(false);
    expect(isLegalBlockExit('IN_REVIEW', 'COMPLETE')).toBe(true);
    // The reverse is an advance now that examination follows the claim, so
    // unblocking may not carry an item from Complete into In review.
    expect(isLegalBlockExit('COMPLETE', 'IN_REVIEW')).toBe(false);
    expect(isLegalBlockExit('BLOCKED', 'READY')).toBe(false);
  });
});
