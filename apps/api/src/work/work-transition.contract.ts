// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  DEFERRED_WORK_TRANSITION_GUARDS,
  guardsForTransition,
  isLegalBlockExit,
  workItemTypeRequiresReview,
  type WorkItemState,
  type WorkItemTransitionRequest,
  type DeferredWorkTransitionGuard,
  type WorkItemType,
  type WorkTransitionGuard,
} from '@forgeops/shared';

import type { EvidenceGateSnapshot } from './evidence-gate.port';

/**
 * M2.4 real guard projections.
 * These are evaluated by the WorkService inside the transition transaction
 * using the EvidenceGatePort. The DB trigger on WorkItemTransition is the
 * final same-transaction authority that cannot be bypassed by direct SQL.
 *
 * Eligibility (REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION):
 * - evidence linked (linkedWorkItemId or via bundle member for the work item)
 * - latest verification event outcome is VERIFIED (not followed by FAILED/RETRACTED)
 * - if bundle: completeness = COMPLETE and current revision (no successor)
 * - all pinned revisions on evidence members are still current
 *
 * VERIFICATION_RETRACTABLE (on VERIFIED→IN_REVIEW):
 * - the prior verification is no longer effective for the work item (superseded,
 *   retracted, bundle superseded, pins stale, or evidence no longer linked).
 */
/**
 * §7.13 transition contract, elements 2 and 3: the required input fields for
 * each transition and the invariant guards evaluated before it is applied.
 * Element 1 (actor authorization) lives in `@forgeops/policy`; elements 4–6
 * (atomic side effects, idempotency and concurrency, rejection errors) are
 * applied by the work service and store.
 */

export type TransitionInputRequirement =
  'blocker' | 'blockerResolutionSummary' | 'cancellationReason' | 'rationale';

/** The state of the item a guard is evaluated against. */
export interface GuardSubject {
  state: WorkItemState;
  type: WorkItemType;
  accountableOwnerPersonId: string | null;
  priority: string | null;
  targetDate: Date | null;
  nextAction: string | null;
  acceptanceCriteria: string | null;
  stateBeforeBlock: WorkItemState | null;
}

export interface GuardContext {
  subject: GuardSubject;
  to: WorkItemState;
  request: WorkItemTransitionRequest;
  /** Loaded by WorkService and re-checked in the transition transaction. */
  unresolvedPrerequisiteCount?: number;
  /** Whether the cancellation reference was found in the caller's tenant. */
  cancellationReferenceRecorded?: boolean;
  /** M2.4: loaded by WorkService before the pure guard evaluation. */
  evidenceGateSnapshot?: EvidenceGateSnapshot;
}

export type GuardOutcome =
  | { status: 'PASS' }
  | { status: 'NOT_APPLICABLE'; deferredTo: string }
  | { status: 'FAIL'; reason: string };

const PASS: GuardOutcome = { status: 'PASS' };

function fail(reason: string): GuardOutcome {
  return { status: 'FAIL', reason };
}

function deferred(guard: DeferredWorkTransitionGuard): GuardOutcome {
  return { status: 'NOT_APPLICABLE', deferredTo: DEFERRED_WORK_TRANSITION_GUARDS[guard] };
}

/**
 * Guards owned by a later slice answer NOT_APPLICABLE rather than being
 * omitted, so every edge that will one day be guarded is already wired and
 * no TODO enters merged code.
 */
export const WORK_TRANSITION_GUARD_PROVIDERS: Readonly<
  Record<WorkTransitionGuard, (context: GuardContext) => GuardOutcome>
> = Object.freeze({
  // §8 triage establishes ownership and priority; M1.2 owns the queue, but
  // the field contract for leaving Submitted is §7.13 element 2.
  OWNER_AND_PRIORITY_ASSIGNED: ({ subject }) => {
    if (!subject.accountableOwnerPersonId) {
      return fail('An accountable owner must be assigned before triage completes.');
    }

    return subject.priority
      ? PASS
      : fail('An approved priority must be set before triage completes.');
  },

  // §7.5 Planned — "target dates ... have been evaluated".
  TARGET_DATE_SET: ({ subject }) =>
    subject.targetDate ? PASS : fail('A target date must be set before planning completes.'),

  // §4.6 no hidden work: active work always names its next action.
  NEXT_ACTION_DEFINED: ({ subject }) =>
    subject.nextAction ? PASS : fail('A next action must be defined before work becomes active.'),

  // §7.10 Complete — the executor believes acceptance criteria have been met.
  ACCEPTANCE_CRITERIA_DEFINED: ({ subject }) =>
    subject.acceptanceCriteria
      ? PASS
      : fail('Acceptance criteria must be defined before completion or verification.'),

  // §7.8 — a blocked item must identify its blocker and blocker owner.
  BLOCKER_DETAILS_PRESENT: ({ request }) =>
    request.blocker ? PASS : fail('Blocker details are required to block a work item.'),

  // Blocked is an interrupt: leaving it may never advance the item.
  BLOCK_EXIT_CONSISTENT: ({ subject, to }) => {
    if (!subject.stateBeforeBlock) {
      return fail('The blocked work item does not record the state it was blocked in.');
    }

    return isLegalBlockExit(subject.stateBeforeBlock, to)
      ? PASS
      : fail('A blocked work item may only return to the state it was blocked in or earlier.');
  },

  // §7.9 review may be skipped only for work-item types that do not require
  // it: those types verify straight out of Complete, everything else must pass
  // through In review first.
  REVIEW_NOT_REQUIRED_FOR_TYPE: ({ subject }) =>
    workItemTypeRequiresReview(subject.type)
      ? fail('This work-item type requires review before verification.')
      : PASS,

  NO_UNRESOLVED_PREREQUISITE: ({ unresolvedPrerequisiteCount = 0 }) =>
    unresolvedPrerequisiteCount === 0
      ? PASS
      : fail('All prerequisite work must be satisfied before this item can become Ready.'),
  GOVERNING_DOCUMENT_NOT_STALE: () => deferred('GOVERNING_DOCUMENT_NOT_STALE'),
  REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION: (ctx) =>
    evaluateRequiredEvidenceAndPassingVerification(ctx),
  VERIFICATION_RETRACTABLE: (ctx) => evaluateVerificationRetractable(ctx),
  CANCELLATION_REFERENCE_RECORDED: ({ request, cancellationReferenceRecorded = false }) => {
    if (!['DUPLICATE', 'SUPERSEDED'].includes(request.cancellationReason ?? '')) {
      return PASS;
    }

    return cancellationReferenceRecorded
      ? PASS
      : fail('Duplicate and superseded cancellations must reference another work item.');
  },
});

export interface GuardFailure {
  guard: WorkTransitionGuard;
  reason: string;
}

export function evaluateTransitionGuards(context: GuardContext): GuardFailure | null {
  for (const guard of guardsForTransition(context.subject.state, context.to)) {
    const outcome = WORK_TRANSITION_GUARD_PROVIDERS[guard](context);

    if (outcome.status === 'FAIL') {
      return { guard, reason: outcome.reason };
    }
  }

  return null;
}

/** §7.13 element 2: required input fields for each transition. */
export function requiredInputsFor(
  from: WorkItemState,
  to: WorkItemState,
): readonly TransitionInputRequirement[] {
  const required: TransitionInputRequirement[] = [];

  if (to === 'BLOCKED') {
    required.push('blocker');
  }

  if (from === 'BLOCKED' && to !== 'CANCELLED') {
    required.push('blockerResolutionSummary');
  }

  if (to === 'CANCELLED') {
    required.push('cancellationReason', 'rationale');
  }

  // A retraction reverses a recorded finding and must say why.
  if (from === 'VERIFIED' && to === 'IN_REVIEW') {
    required.push('rationale');
  }

  if (from === 'SUBMITTED' && to === 'DRAFT') {
    required.push('rationale');
  }

  return required;
}

export function missingInputsFor(
  from: WorkItemState,
  to: WorkItemState,
  request: WorkItemTransitionRequest,
): readonly TransitionInputRequirement[] {
  return requiredInputsFor(from, to).filter((requirement) => request[requirement] === undefined);
}

/* -------------------------------------------------------------------------- */
/* M2.4 real guard projections (replacing D-0012 stubs)                       */
/* -------------------------------------------------------------------------- */

export function evaluateRequiredEvidenceAndPassingVerification(ctx: GuardContext): GuardOutcome {
  return ctx.evidenceGateSnapshot?.requiredEvidenceAndPassingVerification
    ? PASS
    : fail('Required evidence with passing verification is missing or unavailable.');
}

export function evaluateVerificationRetractable(ctx: GuardContext): GuardOutcome {
  return ctx.evidenceGateSnapshot?.verificationRetractable
    ? PASS
    : fail(
        'Prior verification is still effective or its status is unavailable; retraction is not permitted.',
      );
}
