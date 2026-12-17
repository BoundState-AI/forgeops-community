// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * §7 work lifecycle. This module is the single source of truth for state
 * legality: the API decides transitions from this table and the web
 * application may consult it only to hide impossible actions (§7.13 — "the
 * user interface never decides legality").
 */
export const WorkItemStateSchema = z.enum([
  'DRAFT',
  'SUBMITTED',
  'TRIAGED',
  'APPROVED',
  'PLANNED',
  'READY',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'COMPLETE',
  'VERIFIED',
  'CLOSED',
  'CANCELLED',
]);
export type WorkItemState = z.infer<typeof WorkItemStateSchema>;

/** §7 display wording, preserved verbatim (never "clean up" source text). */
export const WORK_ITEM_STATE_LABELS: Readonly<Record<WorkItemState, string>> = Object.freeze({
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  TRIAGED: 'Triaged',
  APPROVED: 'Approved',
  PLANNED: 'Planned',
  READY: 'Ready',
  IN_PROGRESS: 'In progress',
  BLOCKED: 'Blocked',
  IN_REVIEW: 'In review',
  COMPLETE: 'Complete',
  VERIFIED: 'Verified',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
});

/**
 * The transition contract is versioned (§7.13). Every persisted transition
 * records the version that authorised it, so a later contract revision never
 * rewrites the meaning of transitions already taken.
 *
 * Version 2 introduces the D-0010 spine ordering. A v1 item whose latest state
 * is IN_REVIEW has not yet made the COMPLETE claim required by v2; the API
 * therefore requires a v2 transition into COMPLETE before it can verify such
 * an item.
 */
export const WORK_TRANSITION_CONTRACT_VERSION = 'v2';

/** Terminal states have no outbound edge. Reopening is a new work item. */
export const TERMINAL_WORK_ITEM_STATES: readonly WorkItemState[] = Object.freeze([
  'CLOSED',
  'CANCELLED',
]);

/**
 * Forward spine rank. The §7 enumeration lists In review before Complete, but
 * it is an enumeration of states, not a sequence of them — Blocked is an
 * interrupt listed mid-list and Cancelled a terminal listed after Closed. The
 * causal order the subsections describe is Complete (§7.10, the executor's
 * claim) → In review (§7.9, examination of that claim) → Verified (§7.11,
 * independent confirmation). See D-0010 and the Rev 0.8 amendment proposal.
 *
 * BLOCKED is an interrupt and CANCELLED a terminal, so neither carries a rank;
 * the block-exit guard uses this ordering.
 */
export const WORK_ITEM_SPINE_RANK: Readonly<Partial<Record<WorkItemState, number>>> = Object.freeze(
  {
    DRAFT: 0,
    SUBMITTED: 1,
    TRIAGED: 2,
    APPROVED: 3,
    PLANNED: 4,
    READY: 5,
    IN_PROGRESS: 6,
    COMPLETE: 7,
    IN_REVIEW: 8,
    VERIFIED: 9,
    CLOSED: 10,
  },
);

/**
 * The legal transition matrix: 39 edges over 13 states. Cancellation is
 * reachable from every pre-verification state; CLOSED is reachable only from
 * VERIFIED, which makes "every closed item passed independent confirmation"
 * (§7.11) a testable system property.
 *
 * Verification is reached two ways: the reviewed path IN_REVIEW → VERIFIED,
 * and COMPLETE → VERIFIED for work-item types that do not require review
 * (guarded by REVIEW_NOT_REQUIRED_FOR_TYPE, so the skip is a decision about
 * the type rather than about the actor).
 */
export const WORK_ITEM_TRANSITIONS: Readonly<Record<WorkItemState, readonly WorkItemState[]>> =
  Object.freeze({
    DRAFT: Object.freeze(['SUBMITTED', 'CANCELLED'] as const),
    SUBMITTED: Object.freeze(['TRIAGED', 'DRAFT', 'CANCELLED'] as const),
    TRIAGED: Object.freeze(['APPROVED', 'CANCELLED'] as const),
    APPROVED: Object.freeze(['PLANNED', 'TRIAGED', 'CANCELLED'] as const),
    PLANNED: Object.freeze(['READY', 'BLOCKED', 'CANCELLED'] as const),
    READY: Object.freeze(['IN_PROGRESS', 'PLANNED', 'BLOCKED', 'CANCELLED'] as const),
    IN_PROGRESS: Object.freeze(['COMPLETE', 'READY', 'BLOCKED', 'CANCELLED'] as const),
    BLOCKED: Object.freeze([
      'PLANNED',
      'READY',
      'IN_PROGRESS',
      'COMPLETE',
      'IN_REVIEW',
      'CANCELLED',
    ] as const),
    COMPLETE: Object.freeze([
      'IN_REVIEW',
      'VERIFIED',
      'IN_PROGRESS',
      'BLOCKED',
      'CANCELLED',
    ] as const),
    IN_REVIEW: Object.freeze([
      'VERIFIED',
      'COMPLETE',
      'IN_PROGRESS',
      'BLOCKED',
      'CANCELLED',
    ] as const),
    VERIFIED: Object.freeze(['CLOSED', 'IN_REVIEW'] as const),
    CLOSED: Object.freeze([] as const),
    CANCELLED: Object.freeze([] as const),
  });

/** States a work item may be created in. Anything else would let an
 * integration mint an approved or verified item and bypass the contract. */
export const WORK_ITEM_CREATABLE_STATES: readonly WorkItemState[] = Object.freeze([
  'DRAFT',
  'SUBMITTED',
]);

/**
 * States before §7.3 Triaged — that is, work that has not yet been triaged.
 *
 * Awaiting triage is a fact about the lifecycle, not about which fields happen
 * to be blank. Defining the queue as "missing an owner or a priority" meant an
 * item whose owner and priority had been recorded, but which had not yet been
 * moved, silently left the queue — and the triage surface is the only way to
 * move it, so it became unreachable. An item is awaiting triage until it is
 * triaged.
 */
export const PRE_TRIAGE_WORK_ITEM_STATES: readonly WorkItemState[] = Object.freeze([
  'DRAFT',
  'SUBMITTED',
]);

/**
 * States in which an item owes nobody an owner or a priority: it has not
 * reached triage yet, or it has stopped. Everything else is live work past
 * triage, where §7.3's owner and priority must remain set.
 */
export const WORK_ITEM_PRE_TRIAGE_OR_TERMINAL_STATES: readonly WorkItemState[] = Object.freeze([
  ...PRE_TRIAGE_WORK_ITEM_STATES,
  ...TERMINAL_WORK_ITEM_STATES,
]);

export function isLegalWorkItemTransition(from: WorkItemState, to: WorkItemState): boolean {
  return WORK_ITEM_TRANSITIONS[from].includes(to);
}

export function isTerminalWorkItemState(state: WorkItemState): boolean {
  return TERMINAL_WORK_ITEM_STATES.includes(state);
}

/**
 * Named invariant guards (§7.13). Guards owned by a later slice are declared
 * now and answer NOT_APPLICABLE, so no edge ships silently unguarded.
 */
export const WorkTransitionGuardSchema = z.enum([
  'OWNER_AND_PRIORITY_ASSIGNED',
  'TARGET_DATE_SET',
  'NEXT_ACTION_DEFINED',
  'ACCEPTANCE_CRITERIA_DEFINED',
  'BLOCKER_DETAILS_PRESENT',
  'BLOCK_EXIT_CONSISTENT',
  'REVIEW_NOT_REQUIRED_FOR_TYPE',
  'NO_UNRESOLVED_PREREQUISITE',
  'GOVERNING_DOCUMENT_NOT_STALE',
  'REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION',
  'VERIFICATION_RETRACTABLE',
  'CANCELLATION_REFERENCE_RECORDED',
]);
export type WorkTransitionGuard = z.infer<typeof WorkTransitionGuardSchema>;

/** Guards whose real implementation belongs to a later slice. */
export const DEFERRED_WORK_TRANSITION_GUARDS = Object.freeze({
  GOVERNING_DOCUMENT_NOT_STALE: 'M2.1 documents and revisions',
} as const satisfies Partial<Record<WorkTransitionGuard, string>>);

export type DeferredWorkTransitionGuard = keyof typeof DEFERRED_WORK_TRANSITION_GUARDS;

export type WorkTransitionEdge = `${WorkItemState}->${WorkItemState}`;

export function workTransitionEdge(from: WorkItemState, to: WorkItemState): WorkTransitionEdge {
  return `${from}->${to}`;
}

/** Guards evaluated for each legal edge, in declaration order. */
export const WORK_TRANSITION_GUARDS: Readonly<
  Partial<Record<WorkTransitionEdge, readonly WorkTransitionGuard[]>>
> = Object.freeze({
  'SUBMITTED->TRIAGED': Object.freeze(['OWNER_AND_PRIORITY_ASSIGNED'] as const),
  'APPROVED->PLANNED': Object.freeze(['TARGET_DATE_SET'] as const),
  'PLANNED->READY': Object.freeze(['NO_UNRESOLVED_PREREQUISITE'] as const),
  'BLOCKED->READY': Object.freeze(['BLOCK_EXIT_CONSISTENT', 'NO_UNRESOLVED_PREREQUISITE'] as const),
  'READY->IN_PROGRESS': Object.freeze([
    'NEXT_ACTION_DEFINED',
    'GOVERNING_DOCUMENT_NOT_STALE',
  ] as const),
  'COMPLETE->IN_PROGRESS': Object.freeze([
    'NEXT_ACTION_DEFINED',
    'GOVERNING_DOCUMENT_NOT_STALE',
  ] as const),
  'IN_REVIEW->IN_PROGRESS': Object.freeze([
    'NEXT_ACTION_DEFINED',
    'GOVERNING_DOCUMENT_NOT_STALE',
  ] as const),
  'BLOCKED->IN_PROGRESS': Object.freeze([
    'BLOCK_EXIT_CONSISTENT',
    'NEXT_ACTION_DEFINED',
    'GOVERNING_DOCUMENT_NOT_STALE',
  ] as const),
  // Entering COMPLETE is a claim measured against acceptance criteria, so the
  // criteria must exist however the state is reached.
  'IN_PROGRESS->COMPLETE': Object.freeze(['ACCEPTANCE_CRITERIA_DEFINED'] as const),
  'IN_REVIEW->COMPLETE': Object.freeze(['ACCEPTANCE_CRITERIA_DEFINED'] as const),
  'BLOCKED->COMPLETE': Object.freeze([
    'BLOCK_EXIT_CONSISTENT',
    'ACCEPTANCE_CRITERIA_DEFINED',
  ] as const),
  'COMPLETE->IN_REVIEW': Object.freeze(['GOVERNING_DOCUMENT_NOT_STALE'] as const),
  'BLOCKED->IN_REVIEW': Object.freeze([
    'BLOCK_EXIT_CONSISTENT',
    'GOVERNING_DOCUMENT_NOT_STALE',
  ] as const),
  'VERIFIED->IN_REVIEW': Object.freeze(['VERIFICATION_RETRACTABLE'] as const),
  'BLOCKED->PLANNED': Object.freeze(['BLOCK_EXIT_CONSISTENT'] as const),
  'IN_REVIEW->VERIFIED': Object.freeze([
    'ACCEPTANCE_CRITERIA_DEFINED',
    'REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION',
    'GOVERNING_DOCUMENT_NOT_STALE',
  ] as const),
  // Verification without review is legal only for a type that does not require
  // review; the guard sits on this edge because this is the edge that skips it.
  'COMPLETE->VERIFIED': Object.freeze([
    'REVIEW_NOT_REQUIRED_FOR_TYPE',
    'ACCEPTANCE_CRITERIA_DEFINED',
    'REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION',
    'GOVERNING_DOCUMENT_NOT_STALE',
  ] as const),
  'PLANNED->BLOCKED': Object.freeze(['BLOCKER_DETAILS_PRESENT'] as const),
  'READY->BLOCKED': Object.freeze(['BLOCKER_DETAILS_PRESENT'] as const),
  'IN_PROGRESS->BLOCKED': Object.freeze(['BLOCKER_DETAILS_PRESENT'] as const),
  'COMPLETE->BLOCKED': Object.freeze(['BLOCKER_DETAILS_PRESENT'] as const),
  'IN_REVIEW->BLOCKED': Object.freeze(['BLOCKER_DETAILS_PRESENT'] as const),
  // Every route into CANCELLED carries the same deferred guard: a DUPLICATE or
  // SUPERSEDED reason must name the surviving item once relationships exist.
  'DRAFT->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'SUBMITTED->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'TRIAGED->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'APPROVED->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'PLANNED->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'READY->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'IN_PROGRESS->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'BLOCKED->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'COMPLETE->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
  'IN_REVIEW->CANCELLED': Object.freeze(['CANCELLATION_REFERENCE_RECORDED'] as const),
});

export function guardsForTransition(
  from: WorkItemState,
  to: WorkItemState,
): readonly WorkTransitionGuard[] {
  return WORK_TRANSITION_GUARDS[workTransitionEdge(from, to)] ?? [];
}

/**
 * Exiting BLOCKED may never advance an item: the target must be the state the
 * item was blocked in, or a state that is a legal de-escalation from it.
 */
export function isLegalBlockExit(stateBeforeBlock: WorkItemState, to: WorkItemState): boolean {
  if (to === 'CANCELLED') {
    return true;
  }

  if (to === stateBeforeBlock) {
    return true;
  }

  const beforeRank = WORK_ITEM_SPINE_RANK[stateBeforeBlock];
  const targetRank = WORK_ITEM_SPINE_RANK[to];

  if (beforeRank === undefined || targetRank === undefined || targetRank >= beforeRank) {
    return false;
  }

  return isLegalWorkItemTransition(stateBeforeBlock, to);
}
