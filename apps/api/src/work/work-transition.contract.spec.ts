// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  DEFERRED_WORK_TRANSITION_GUARDS,
  WorkTransitionGuardSchema,
  type WorkItemState,
  type WorkItemTransitionRequest,
} from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import {
  evaluateTransitionGuards,
  missingInputsFor,
  requiredInputsFor,
  WORK_TRANSITION_GUARD_PROVIDERS,
  type GuardSubject,
} from './work-transition.contract';

function subject(overrides: Partial<GuardSubject> = {}): GuardSubject {
  return {
    state: 'READY',
    type: 'TASK',
    accountableOwnerPersonId: '0190f000-0000-7000-8000-000000000026',
    priority: 'P3',
    targetDate: new Date('2027-01-01T00:00:00.000Z'),
    nextAction: 'Do the synthetic thing.',
    acceptanceCriteria: 'The synthetic thing is done.',
    stateBeforeBlock: null,
    ...overrides,
  };
}

function request(overrides: Partial<WorkItemTransitionRequest> = {}): WorkItemTransitionRequest {
  return {
    to: 'IN_PROGRESS',
    expectedVersion: 1,
    idempotencyKey: 'synthetic-idempotency-key-1',
    ...overrides,
  };
}

const blocker = {
  blockerDescription: 'Synthetic blocker description.',
  blockerOwnerPersonId: '0190f000-0000-7000-8000-000000000025',
  expectedResolutionDate: '2026-08-24T00:00:00.000Z',
  blockerImpact: 'Synthetic impact statement.',
  escalationState: 'NONE' as const,
};

const passingEvidenceGateSnapshot = {
  requiredEvidenceAndPassingVerification: true,
  verificationRetractable: true,
} as const;

describe('M1.1: transition guards enforce the invariants this slice owns', () => {
  it('requires an accountable owner and an approved priority before triage completes', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'SUBMITTED', accountableOwnerPersonId: null }),
        to: 'TRIAGED',
        request: request({ to: 'TRIAGED' }),
      }),
    ).toMatchObject({ guard: 'OWNER_AND_PRIORITY_ASSIGNED' });

    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'SUBMITTED', priority: null }),
        to: 'TRIAGED',
        request: request({ to: 'TRIAGED' }),
      }),
    ).toMatchObject({ guard: 'OWNER_AND_PRIORITY_ASSIGNED' });

    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'SUBMITTED' }),
        to: 'TRIAGED',
        request: request({ to: 'TRIAGED' }),
      }),
    ).toBeNull();
  });

  it('requires a target date before planning completes', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'APPROVED', targetDate: null }),
        to: 'PLANNED',
        request: request({ to: 'PLANNED' }),
      }),
    ).toMatchObject({ guard: 'TARGET_DATE_SET' });
  });

  it('requires a next action before work becomes active', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ nextAction: null }),
        to: 'IN_PROGRESS',
        request: request(),
      }),
    ).toMatchObject({ guard: 'NEXT_ACTION_DEFINED' });
  });

  it('requires acceptance criteria before completion is claimed', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'IN_PROGRESS', acceptanceCriteria: null }),
        to: 'COMPLETE',
        request: request({ to: 'COMPLETE' }),
      }),
    ).toMatchObject({ guard: 'ACCEPTANCE_CRITERIA_DEFINED' });

    // Every route into COMPLETE, since the state means "claimed done against
    // the criteria" no matter which edge reached it.
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'IN_REVIEW', acceptanceCriteria: null }),
        to: 'COMPLETE',
        request: request({ to: 'COMPLETE' }),
      }),
    ).toMatchObject({ guard: 'ACCEPTANCE_CRITERIA_DEFINED' });

    expect(
      evaluateTransitionGuards({
        subject: subject({
          state: 'BLOCKED',
          stateBeforeBlock: 'COMPLETE',
          acceptanceCriteria: null,
        }),
        to: 'COMPLETE',
        request: request({ to: 'COMPLETE' }),
      }),
    ).toMatchObject({ guard: 'ACCEPTANCE_CRITERIA_DEFINED' });
  });

  it('requires blocker details to block, per §7.8', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject(),
        to: 'BLOCKED',
        request: request({ to: 'BLOCKED' }),
      }),
    ).toMatchObject({ guard: 'BLOCKER_DETAILS_PRESENT' });

    expect(
      evaluateTransitionGuards({
        subject: subject(),
        to: 'BLOCKED',
        request: request({ to: 'BLOCKED', blocker }),
      }),
    ).toBeNull();
  });

  it('refuses to verify without review for a work-item type that requires it', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'COMPLETE', type: 'ENGINEERING_CHANGE' }),
        to: 'VERIFIED',
        request: request({ to: 'VERIFIED' }),
      }),
    ).toMatchObject({ guard: 'REVIEW_NOT_REQUIRED_FOR_TYPE' });

    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'COMPLETE', type: 'TASK' }),
        to: 'VERIFIED',
        request: request({ to: 'VERIFIED' }),
        evidenceGateSnapshot: passingEvidenceGateSnapshot,
      }),
    ).toBeNull();

    // The reviewed route is open to every type: a type that requires review
    // reaches Verified through In review, it is not barred from Verified.
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'IN_REVIEW', type: 'ENGINEERING_CHANGE' }),
        to: 'VERIFIED',
        request: request({ to: 'VERIFIED' }),
        evidenceGateSnapshot: passingEvidenceGateSnapshot,
      }),
    ).toBeNull();

    // Claiming completion is never gated on the review question — the guard
    // belongs to the edge that skips review, not to the edge that ends work.
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'IN_PROGRESS', type: 'ENGINEERING_CHANGE' }),
        to: 'COMPLETE',
        request: request({ to: 'COMPLETE' }),
      }),
    ).toBeNull();
  });

  it('refuses a block exit that would advance the item or that lost its pre-block state', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'BLOCKED', stateBeforeBlock: null }),
        to: 'READY',
        request: request({ to: 'READY' }),
      }),
    ).toMatchObject({ guard: 'BLOCK_EXIT_CONSISTENT' });

    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'BLOCKED', stateBeforeBlock: 'READY' }),
        to: 'IN_PROGRESS',
        request: request(),
      }),
    ).toMatchObject({ guard: 'BLOCK_EXIT_CONSISTENT' });

    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'BLOCKED', stateBeforeBlock: 'READY' }),
        to: 'READY',
        request: request({ to: 'READY' }),
      }),
    ).toBeNull();
  });
});

describe('M1.1: guards owned by later slices are registered, not omitted', () => {
  it('answers NOT_APPLICABLE with the owning slice named', () => {
    for (const guard of Object.keys(DEFERRED_WORK_TRANSITION_GUARDS) as Array<
      keyof typeof DEFERRED_WORK_TRANSITION_GUARDS
    >) {
      const outcome = WORK_TRANSITION_GUARD_PROVIDERS[guard]({
        subject: subject(),
        to: 'READY',
        request: request({ to: 'READY' }),
      });

      expect(outcome.status).toBe('NOT_APPLICABLE');
      expect(outcome).toHaveProperty('deferredTo');
    }
  });

  it('registers a provider for every declared guard name', () => {
    for (const guard of WorkTransitionGuardSchema.options) {
      expect(typeof WORK_TRANSITION_GUARD_PROVIDERS[guard]).toBe('function');
    }
  });
});

describe('M1.4: typed dependencies are a live transition guard', () => {
  it('M1.4: an open predecessor prevents Ready', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'PLANNED' }),
        to: 'READY',
        request: request({ to: 'READY' }),
        unresolvedPrerequisiteCount: 1,
      }),
    ).toMatchObject({ guard: 'NO_UNRESOLVED_PREREQUISITE' });
  });

  it('M1.4: a satisfied predecessor permits Ready', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'PLANNED' }),
        to: 'READY',
        request: request({ to: 'READY' }),
        unresolvedPrerequisiteCount: 0,
      }),
    ).toBeNull();
  });

  it('M1.4: duplicate and superseded cancellation records a reference', () => {
    const missing = evaluateTransitionGuards({
      subject: subject({ state: 'PLANNED' }),
      to: 'CANCELLED',
      request: request({
        to: 'CANCELLED',
        cancellationReason: 'DUPLICATE',
        rationale: 'Duplicate.',
      }),
      cancellationReferenceRecorded: false,
    });
    expect(missing).toMatchObject({ guard: 'CANCELLATION_REFERENCE_RECORDED' });

    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'PLANNED' }),
        to: 'CANCELLED',
        request: request({
          to: 'CANCELLED',
          cancellationReason: 'SUPERSEDED',
          rationale: 'Superseded.',
        }),
        cancellationReferenceRecorded: true,
      }),
    ).toBeNull();
  });
});

describe('M1.1: a rejection always explains itself', () => {
  const failingContexts: Array<{
    guard: string;
    context: Parameters<typeof evaluateTransitionGuards>[0];
  }> = [
    {
      guard: 'OWNER_AND_PRIORITY_ASSIGNED',
      context: {
        subject: subject({ state: 'SUBMITTED', accountableOwnerPersonId: null }),
        to: 'TRIAGED',
        request: request({ to: 'TRIAGED' }),
      },
    },
    {
      guard: 'OWNER_AND_PRIORITY_ASSIGNED',
      context: {
        subject: subject({ state: 'SUBMITTED', priority: null }),
        to: 'TRIAGED',
        request: request({ to: 'TRIAGED' }),
      },
    },
    {
      guard: 'TARGET_DATE_SET',
      context: {
        subject: subject({ state: 'APPROVED', targetDate: null }),
        to: 'PLANNED',
        request: request({ to: 'PLANNED' }),
      },
    },
    {
      guard: 'NEXT_ACTION_DEFINED',
      context: { subject: subject({ nextAction: null }), to: 'IN_PROGRESS', request: request() },
    },
    {
      guard: 'ACCEPTANCE_CRITERIA_DEFINED',
      context: {
        subject: subject({ state: 'IN_PROGRESS', acceptanceCriteria: null }),
        to: 'COMPLETE',
        request: request({ to: 'COMPLETE' }),
      },
    },
    {
      guard: 'BLOCKER_DETAILS_PRESENT',
      context: { subject: subject(), to: 'BLOCKED', request: request({ to: 'BLOCKED' }) },
    },
    {
      guard: 'BLOCK_EXIT_CONSISTENT',
      context: {
        subject: subject({ state: 'BLOCKED', stateBeforeBlock: null }),
        to: 'READY',
        request: request({ to: 'READY' }),
      },
    },
    {
      guard: 'BLOCK_EXIT_CONSISTENT',
      context: {
        subject: subject({ state: 'BLOCKED', stateBeforeBlock: 'READY' }),
        to: 'IN_PROGRESS',
        request: request(),
      },
    },
    {
      guard: 'REVIEW_NOT_REQUIRED_FOR_TYPE',
      context: {
        subject: subject({ state: 'COMPLETE', type: 'ENGINEERING_CHANGE' }),
        to: 'VERIFIED',
        request: request({ to: 'VERIFIED' }),
      },
    },
    {
      guard: 'REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION',
      context: {
        subject: subject({ state: 'IN_REVIEW' }),
        to: 'VERIFIED',
        request: request({ to: 'VERIFIED' }),
        evidenceGateSnapshot: {
          requiredEvidenceAndPassingVerification: false,
          verificationRetractable: true,
        },
      },
    },
    {
      guard: 'VERIFICATION_RETRACTABLE',
      context: {
        subject: subject({ state: 'VERIFIED' }),
        to: 'IN_REVIEW',
        request: request({ to: 'IN_REVIEW', rationale: 'Evidence became stale.' }),
        evidenceGateSnapshot: {
          requiredEvidenceAndPassingVerification: true,
          verificationRetractable: false,
        },
      },
    },
  ];

  it('names the guard and states why, for every guard this slice enforces', () => {
    const seen = new Set<string>();

    for (const { guard, context } of failingContexts) {
      const failure = evaluateTransitionGuards(context);

      expect(failure?.guard, `${guard} must fail here`).toBe(guard);
      // A guard that fails silently is unactionable for the caller.
      expect(failure?.reason.trim().length ?? 0).toBeGreaterThan(20);
      expect(failure?.reason).toMatch(/\.$/);
      seen.add(failure?.reason ?? '');
    }

    // Every failure reason is distinct — including the two ways triage can
    // fail — so a caller can tell them apart without parsing the guard name.
    expect(seen.size).toBe(failingContexts.length);
  });
});

describe('M2.4: evidence-backed verification guards', () => {
  it('fails closed when the evidence projection is unavailable', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'IN_REVIEW' }),
        to: 'VERIFIED',
        request: request({ to: 'VERIFIED' }),
      }),
    ).toMatchObject({ guard: 'REQUIRED_EVIDENCE_AND_PASSING_VERIFICATION' });
  });

  it('permits verification only with current passing evidence', () => {
    expect(
      evaluateTransitionGuards({
        subject: subject({ state: 'IN_REVIEW' }),
        to: 'VERIFIED',
        request: request({ to: 'VERIFIED' }),
        evidenceGateSnapshot: {
          requiredEvidenceAndPassingVerification: true,
          verificationRetractable: false,
        },
      }),
    ).toBeNull();
  });

  it('permits retraction only after the evidence gate stops passing', () => {
    const context = {
      subject: subject({ state: 'VERIFIED' }),
      to: 'IN_REVIEW' as const,
      request: request({ to: 'IN_REVIEW', rationale: 'Evidence became stale.' }),
    };

    expect(
      evaluateTransitionGuards({
        ...context,
        evidenceGateSnapshot: {
          requiredEvidenceAndPassingVerification: true,
          verificationRetractable: false,
        },
      }),
    ).toMatchObject({ guard: 'VERIFICATION_RETRACTABLE' });
    expect(
      evaluateTransitionGuards({
        ...context,
        evidenceGateSnapshot: {
          requiredEvidenceAndPassingVerification: false,
          verificationRetractable: true,
        },
      }),
    ).toBeNull();
  });
});

describe('M1.1: required transition inputs', () => {
  it('demands blocker details, resolution summaries, reasons and rationales where the contract says so', () => {
    expect(requiredInputsFor('READY', 'BLOCKED')).toEqual(['blocker']);
    expect(requiredInputsFor('BLOCKED', 'READY')).toEqual(['blockerResolutionSummary']);
    expect(requiredInputsFor('BLOCKED', 'CANCELLED')).toEqual(['cancellationReason', 'rationale']);
    expect(requiredInputsFor('VERIFIED', 'IN_REVIEW')).toEqual(['rationale']);
    expect(requiredInputsFor('SUBMITTED', 'DRAFT')).toEqual(['rationale']);
    expect(requiredInputsFor('DRAFT', 'SUBMITTED')).toEqual([]);
    // Only the specific retraction and return edges demand a rationale: the
    // other edges leaving those same states must not.
    expect(requiredInputsFor('VERIFIED', 'CLOSED')).toEqual([]);
    expect(requiredInputsFor('SUBMITTED', 'TRIAGED')).toEqual([]);
    expect(requiredInputsFor('IN_REVIEW', 'COMPLETE')).toEqual([]);
    expect(requiredInputsFor('COMPLETE', 'IN_PROGRESS')).toEqual([]);
    expect(requiredInputsFor('IN_REVIEW', 'VERIFIED')).toEqual([]);
    // The retraction rationale follows the edge, not the Verified endpoint, so
    // it did not travel to the old target when the spine was reordered.
    expect(requiredInputsFor('VERIFIED', 'COMPLETE')).toEqual([]);
    // Nor does it attach to the In review endpoint: submitting work for review
    // and unblocking into review are ordinary edges, not retractions.
    expect(requiredInputsFor('COMPLETE', 'IN_REVIEW')).toEqual([]);
    expect(requiredInputsFor('BLOCKED', 'IN_REVIEW')).toEqual(['blockerResolutionSummary']);
    // Leaving BLOCKED for cancellation needs the cancellation inputs, not a
    // resolution summary.
    expect(requiredInputsFor('BLOCKED', 'IN_PROGRESS')).toEqual(['blockerResolutionSummary']);
    // The rationale requirement belongs to the specific edge, not to either
    // endpoint on its own.
    expect(requiredInputsFor('APPROVED', 'DRAFT')).toEqual([]);
    expect(requiredInputsFor('VERIFIED', 'IN_PROGRESS')).toEqual([]);
  });

  it('reports exactly which required inputs are absent', () => {
    expect(missingInputsFor('READY', 'BLOCKED', request({ to: 'BLOCKED' }))).toEqual(['blocker']);
    expect(missingInputsFor('READY', 'BLOCKED', request({ to: 'BLOCKED', blocker }))).toEqual([]);
    expect(
      missingInputsFor('VERIFIED' as WorkItemState, 'IN_REVIEW', request({ to: 'IN_REVIEW' })),
    ).toEqual(['rationale']);
    expect(
      missingInputsFor(
        'VERIFIED' as WorkItemState,
        'IN_REVIEW',
        request({ to: 'IN_REVIEW', rationale: 'Verification lapsed.' }),
      ),
    ).toEqual([]);
  });
});
