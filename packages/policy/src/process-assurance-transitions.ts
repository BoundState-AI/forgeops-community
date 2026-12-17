// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import {
  ApplicationCaseStateSchema,
  FeasibilityOutcomeSchema,
  GateStatusSchema,
  ProcessAssuranceGapOriginSchema,
  ProcessEnvelopeStateSchema,
  type ApplicationAssumption,
  type ApplicationCaseState,
  type FeasibilityOutcome,
  type GateStatus,
  type ProcessEnvelopeState,
} from '@forgeops/shared';

import { allowedEnvelopeStates, evaluateEnvelopePromotion } from './process-assurance-process';

import { deny, type PolicyDecision } from './policy';

const CaseTransitionInputSchema = z.object({
  from: ApplicationCaseStateSchema,
  to: ApplicationCaseStateSchema,
});

const DispositionEligibilityInputSchema = z.object({
  caseState: ApplicationCaseStateSchema,
  outcome: FeasibilityOutcomeSchema,
  g0Status: GateStatusSchema.nullable(),
  technicalSeatOccupied: z.boolean(),
  actorHoldsTechnicalSeat: z.boolean(),
  citedUnverifiedAssumptions: z.boolean(),
  citedIssueUnverified: z.boolean(),
});

const GapOriginInputSchema = z.object({
  origin: ProcessAssuranceGapOriginSchema.or(z.literal('AI')),
});

export function evaluateApplicationCaseTransition(input: unknown): PolicyDecision {
  try {
    const parsed = CaseTransitionInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('case-transition-input-invalid');
    }

    const allowed = allowedCaseTransitions(parsed.data.from);

    if (!allowed.includes(parsed.data.to)) {
      return deny('case-transition-not-allowed');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('case-transition-fault');
  }
}

export function allowedCaseTransitions(from: ApplicationCaseState): ApplicationCaseState[] {
  if (from === 'DRAFT') {
    return ['FROZEN'];
  }

  if (from === 'FROZEN') {
    return ['INVALIDATED', 'SUPERSEDED'];
  }

  return [];
}

export function evaluateFeasibilityDisposition(input: unknown): PolicyDecision {
  try {
    const parsed = DispositionEligibilityInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('disposition-input-invalid');
    }

    if (parsed.data.caseState !== 'FROZEN') {
      return deny('disposition-requires-frozen-case');
    }

    if (parsed.data.outcome !== 'FEASIBLE') {
      return { effect: 'ALLOW' };
    }

    if (parsed.data.g0Status !== 'PASS') {
      return deny('feasible-requires-g0-pass');
    }

    if (!parsed.data.technicalSeatOccupied) {
      return deny('seat-vacant');
    }

    if (!parsed.data.actorHoldsTechnicalSeat) {
      return deny('feasible-requires-technical-seat');
    }

    if (parsed.data.citedUnverifiedAssumptions) {
      return deny('feasible-unverified-assumption');
    }

    if (parsed.data.citedIssueUnverified) {
      return deny('feasible-issue-unverified');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('disposition-fault');
  }
}

export function evaluateGapOrigin(input: unknown): PolicyDecision {
  try {
    const parsed = GapOriginInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('gap-origin-input-invalid');
    }

    if (parsed.data.origin === 'AI') {
      return deny('ai-cannot-create-authoritative-gap');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('gap-origin-fault');
  }
}

export function citedUnverifiedAssumptions(assumptions: readonly ApplicationAssumption[]): boolean {
  return assumptions.some((assumption) => assumption.verificationState === 'UNVERIFIED');
}

export function isPreliminaryDisposition(outcome: FeasibilityOutcome): boolean {
  return outcome === 'DEVELOPMENT_REQUIRED' || outcome === 'UNSUPPORTED';
}

export function isPassingG0(status: GateStatus | null): boolean {
  return status === 'PASS';
}

export function evaluateProcessEnvelopeTransition(
  input: unknown,
): ReturnType<typeof evaluateEnvelopePromotion> {
  return evaluateEnvelopePromotion(input);
}

export function allowedProcessEnvelopeTransitions(
  from: ProcessEnvelopeState | null,
): ProcessEnvelopeState[] {
  const parsed = ProcessEnvelopeStateSchema.nullable().safeParse(from);
  if (!parsed.success) {
    return [];
  }
  return allowedEnvelopeStates(parsed.data);
}
