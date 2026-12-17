// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  allowedCaseTransitions,
  citedUnverifiedAssumptions,
  evaluateApplicationCaseTransition,
  evaluateFeasibilityDisposition,
  evaluateGapOrigin,
  isPassingG0,
  isPreliminaryDisposition,
} from './process-assurance-transitions';

describe('CS1: application case transitions', () => {
  it('allows draft to frozen and refuses a return to draft', () => {
    expect(evaluateApplicationCaseTransition({ from: 'DRAFT', to: 'FROZEN' })).toEqual({
      effect: 'ALLOW',
    });
    expect(evaluateApplicationCaseTransition({ from: 'FROZEN', to: 'DRAFT' }).effect).toBe('DENY');
    expect(evaluateApplicationCaseTransition({ from: 'INVALIDATED', to: 'FROZEN' }).effect).toBe(
      'DENY',
    );
    expect(evaluateApplicationCaseTransition({ from: 'FROZEN', to: 'INVALIDATED' })).toEqual({
      effect: 'ALLOW',
    });
    expect(evaluateApplicationCaseTransition({ from: 'FROZEN', to: 'SUPERSEDED' })).toEqual({
      effect: 'ALLOW',
    });
    expect(evaluateApplicationCaseTransition({ from: 'invalid', to: 'FROZEN' })).toEqual({
      effect: 'DENY',
      reason: 'case-transition-input-invalid',
    });
    expect(allowedCaseTransitions('SUPERSEDED')).toEqual([]);
  });

  it('fails closed if parsing itself faults', () => {
    const throwing = Object.defineProperty({}, 'from', {
      get() {
        throw new Error('synthetic getter fault');
      },
    });
    expect(evaluateApplicationCaseTransition(throwing)).toEqual({
      effect: 'DENY',
      reason: 'case-transition-fault',
    });
  });
});

describe('CS1: FEASIBLE cannot rest on vacant seats or unverified assumptions', () => {
  it('allows DEVELOPMENT_REQUIRED on a frozen case without TECHNICAL approval', () => {
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'FROZEN',
        outcome: 'DEVELOPMENT_REQUIRED',
        g0Status: 'FAIL',
        technicalSeatOccupied: false,
        actorHoldsTechnicalSeat: false,
        citedUnverifiedAssumptions: true,
        citedIssueUnverified: true,
      }),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('refuses FEASIBLE without a current TECHNICAL seat and G0 pass', () => {
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'FROZEN',
        outcome: 'FEASIBLE',
        g0Status: 'FAIL',
        technicalSeatOccupied: true,
        actorHoldsTechnicalSeat: true,
        citedUnverifiedAssumptions: false,
        citedIssueUnverified: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'feasible-requires-g0-pass' });
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'FROZEN',
        outcome: 'FEASIBLE',
        g0Status: 'PASS',
        technicalSeatOccupied: false,
        actorHoldsTechnicalSeat: false,
        citedUnverifiedAssumptions: false,
        citedIssueUnverified: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'seat-vacant' });
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'FROZEN',
        outcome: 'FEASIBLE',
        g0Status: 'PASS',
        technicalSeatOccupied: true,
        actorHoldsTechnicalSeat: true,
        citedUnverifiedAssumptions: true,
        citedIssueUnverified: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'feasible-unverified-assumption' });
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'FROZEN',
        outcome: 'FEASIBLE',
        g0Status: 'PASS',
        technicalSeatOccupied: true,
        actorHoldsTechnicalSeat: false,
        citedUnverifiedAssumptions: false,
        citedIssueUnverified: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'feasible-requires-technical-seat' });
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'FROZEN',
        outcome: 'FEASIBLE',
        g0Status: 'PASS',
        technicalSeatOccupied: true,
        actorHoldsTechnicalSeat: true,
        citedUnverifiedAssumptions: false,
        citedIssueUnverified: true,
      }),
    ).toEqual({ effect: 'DENY', reason: 'feasible-issue-unverified' });
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'FROZEN',
        outcome: 'FEASIBLE',
        g0Status: 'PASS',
        technicalSeatOccupied: true,
        actorHoldsTechnicalSeat: true,
        citedUnverifiedAssumptions: false,
        citedIssueUnverified: false,
      }),
    ).toEqual({ effect: 'ALLOW' });
  });

  it('rejects invalid, non-frozen, and faulting disposition inputs', () => {
    expect(evaluateFeasibilityDisposition({})).toEqual({
      effect: 'DENY',
      reason: 'disposition-input-invalid',
    });
    expect(
      evaluateFeasibilityDisposition({
        caseState: 'DRAFT',
        outcome: 'DEVELOPMENT_REQUIRED',
        g0Status: null,
        technicalSeatOccupied: false,
        actorHoldsTechnicalSeat: false,
        citedUnverifiedAssumptions: false,
        citedIssueUnverified: false,
      }),
    ).toEqual({ effect: 'DENY', reason: 'disposition-requires-frozen-case' });
    const throwing = Object.defineProperty({}, 'caseState', {
      get() {
        throw new Error('synthetic getter fault');
      },
    });
    expect(evaluateFeasibilityDisposition(throwing)).toEqual({
      effect: 'DENY',
      reason: 'disposition-fault',
    });
  });
});

describe('CS1: AI cannot create an authoritative gap', () => {
  it('allows gate and human origins and denies AI', () => {
    expect(evaluateGapOrigin({ origin: 'GATE_EVALUATION' })).toEqual({ effect: 'ALLOW' });
    expect(evaluateGapOrigin({ origin: 'HUMAN_COMMAND' })).toEqual({ effect: 'ALLOW' });
    expect(evaluateGapOrigin({ origin: 'AI' })).toEqual({
      effect: 'DENY',
      reason: 'ai-cannot-create-authoritative-gap',
    });
    expect(evaluateGapOrigin({})).toEqual({
      effect: 'DENY',
      reason: 'gap-origin-input-invalid',
    });
    const throwing = Object.defineProperty({}, 'origin', {
      get() {
        throw new Error('synthetic getter fault');
      },
    });
    expect(evaluateGapOrigin(throwing)).toEqual({
      effect: 'DENY',
      reason: 'gap-origin-fault',
    });
  });

  it('classifies assumption, preliminary, and gate helpers explicitly', () => {
    expect(citedUnverifiedAssumptions([])).toBe(false);
    expect(
      citedUnverifiedAssumptions([
        {
          key: 'verified',
          value: 'synthetic',
          rationale: 'Synthetic helper branch.',
          owner: 'technical',
          verificationState: 'VERIFIED',
          intendedUse: 'Unit test',
          replacementTrigger: 'None',
        },
      ]),
    ).toBe(false);
    expect(
      citedUnverifiedAssumptions([
        {
          key: 'unknown',
          value: 'synthetic',
          rationale: 'Synthetic helper branch.',
          owner: 'technical',
          verificationState: 'UNVERIFIED',
          intendedUse: 'Unit test',
          replacementTrigger: 'Approved evidence',
        },
      ]),
    ).toBe(true);
    expect(isPreliminaryDisposition('DEVELOPMENT_REQUIRED')).toBe(true);
    expect(isPreliminaryDisposition('UNSUPPORTED')).toBe(true);
    expect(isPreliminaryDisposition('FEASIBLE')).toBe(false);
    expect(isPassingG0('PASS')).toBe(true);
    expect(isPassingG0('FAIL')).toBe(false);
    expect(isPassingG0(null)).toBe(false);
  });
});
