// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import {
  isLegalWorkItemTransition,
  WorkItemStateSchema,
  type WorkItemActorRole,
} from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import {
  evaluateWorkPartyAssignmentAuthorization,
  evaluateWorkTransitionAuthorization,
  EXECUTION_PARTY_EDGES,
  hasDeclaredActorRule,
  isExecutionPartyEdge,
  transitionRequiresExecutionHistory,
  WorkPartyAssignmentAuthorizationInputSchema,
} from './work-transitions';

const states = WorkItemStateSchema.options;

/**
 * `actorPerformedExecution: false` is the explicit "this actor has not worked
 * the item" case, which is what most of these cases mean. It is stated rather
 * than defaulted because the schema default is `true` — a caller who forgets to
 * supply it must be denied, not waved through.
 */
function authorize(
  from: string,
  to: string,
  actorObjectRoles: WorkItemActorRole[],
  actorRoleKeys: string[] = [],
  actorPerformedExecution = false,
) {
  return evaluateWorkTransitionAuthorization({
    from,
    to,
    actorObjectRoles,
    actorRoleKeys,
    actorPerformedExecution,
  });
}

describe('M1.1: actor authorization is declared for every legal transition', () => {
  it('leaves no legal edge without an actor rule', () => {
    fc.assert(
      fc.property(fc.constantFrom(...states), fc.constantFrom(...states), (from, to) => {
        if (isLegalWorkItemTransition(from, to)) {
          expect(hasDeclaredActorRule(from, to), `${from} -> ${to} needs an actor rule`).toBe(true);
        }
      }),
    );
  });

  it('denies an edge that has no declared rule rather than permitting anyone', () => {
    expect(authorize('CLOSED', 'DRAFT', ['ACCOUNTABLE_OWNER'], ['FUNCTIONAL_MANAGER'])).toEqual({
      effect: 'DENY',
      reason: 'transition-actor-rule-missing',
    });
  });

  it('denies malformed input and never throws', () => {
    expect(evaluateWorkTransitionAuthorization(undefined)).toEqual({
      effect: 'DENY',
      reason: 'transition-authorization-input-invalid',
    });
    expect(evaluateWorkTransitionAuthorization({ from: 'NOPE', to: 'DRAFT' })).toEqual({
      effect: 'DENY',
      reason: 'transition-authorization-input-invalid',
    });
  });

  it('denies with a fault reason when reading the input itself throws', () => {
    const trapped = {
      get from(): never {
        throw new Error('adversarial getter');
      },
      to: 'SUBMITTED',
      actorObjectRoles: [],
      actorRoleKeys: [],
    };

    expect(evaluateWorkTransitionAuthorization(trapped)).toEqual({
      effect: 'DENY',
      reason: 'transition-authorization-fault',
    });
  });
});

describe('M1.1: separation of duties is enforced server-side', () => {
  it('refuses to let the requester approve their own request', () => {
    expect(authorize('TRIAGED', 'APPROVED', ['REQUESTER', 'APPROVER'])).toEqual({
      effect: 'DENY',
      reason: 'separation-of-duties',
    });
    expect(authorize('TRIAGED', 'APPROVED', ['REQUESTER'], ['FUNCTIONAL_MANAGER'])).toEqual({
      effect: 'DENY',
      reason: 'separation-of-duties',
    });
  });

  it('allows an approver who did not raise the request', () => {
    expect(authorize('TRIAGED', 'APPROVED', ['APPROVER'])).toEqual({ effect: 'ALLOW' });
    expect(authorize('TRIAGED', 'APPROVED', [], ['FUNCTIONAL_MANAGER'])).toEqual({
      effect: 'ALLOW',
    });
  });

  it('refuses to let the executor verify their own work, on either route to Verified', () => {
    for (const from of ['COMPLETE', 'IN_REVIEW']) {
      expect(authorize(from, 'VERIFIED', ['EXECUTOR', 'REVIEWER']), `${from}->VERIFIED`).toEqual({
        effect: 'DENY',
        reason: 'separation-of-duties',
      });
      expect(
        authorize(from, 'VERIFIED', ['EXECUTOR'], ['QUALITY_ENGINEER']),
        `${from}->VERIFIED via role key`,
      ).toEqual({
        effect: 'DENY',
        reason: 'separation-of-duties',
      });
    }
  });

  it('allows an independent reviewer to verify, on either route to Verified', () => {
    for (const from of ['COMPLETE', 'IN_REVIEW']) {
      expect(authorize(from, 'VERIFIED', ['REVIEWER']), `${from}->VERIFIED`).toEqual({
        effect: 'ALLOW',
      });
      expect(authorize(from, 'VERIFIED', [], ['QUALITY_ENGINEER']), `${from}->VERIFIED`).toEqual({
        effect: 'ALLOW',
      });
    }
  });

  it('denies an actor holding no qualifying role', () => {
    expect(authorize('READY', 'IN_PROGRESS', [], ['ENGINEER'])).toEqual({
      effect: 'DENY',
      reason: 'transition-actor-not-authorized',
    });
  });

  it('lets the execution parties move work through its active states', () => {
    for (const role of ['EXECUTOR', 'ACCOUNTABLE_OWNER', 'CONTRIBUTOR'] as const) {
      expect(authorize('READY', 'IN_PROGRESS', [role])).toEqual({ effect: 'ALLOW' });
    }
  });

  it('restricts closure and verification retraction to their authorities', () => {
    expect(authorize('VERIFIED', 'CLOSED', ['ACCOUNTABLE_OWNER'])).toEqual({ effect: 'ALLOW' });
    expect(authorize('VERIFIED', 'CLOSED', ['EXECUTOR'])).toEqual({
      effect: 'DENY',
      reason: 'transition-actor-not-authorized',
    });
    // Retraction returns the item to examination, not to the executor's claim.
    expect(authorize('VERIFIED', 'IN_REVIEW', [], ['QUALITY_ENGINEER'])).toEqual({
      effect: 'ALLOW',
    });
    expect(authorize('VERIFIED', 'IN_REVIEW', ['ACCOUNTABLE_OWNER'])).toEqual({
      effect: 'DENY',
      reason: 'transition-actor-not-authorized',
    });
    // Unlike verification, retraction does not disqualify the executor: a
    // reviewer who also executed may still withdraw a finding they made.
    expect(authorize('VERIFIED', 'IN_REVIEW', ['EXECUTOR', 'REVIEWER'])).toEqual({
      effect: 'ALLOW',
    });
  });

  it('honours every object role and directory role each rule declares, individually', () => {
    // One representative edge per distinct actor rule. Each role listed by the
    // rule must authorize on its own — an actor never needs to hold two.
    const rules: Array<{
      edge: [string, string];
      objectRoles: WorkItemActorRole[];
      roleKeys: string[];
    }> = [
      {
        edge: ['SUBMITTED', 'TRIAGED'],
        objectRoles: ['ACCOUNTABLE_OWNER'],
        roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
      },
      {
        edge: ['DRAFT', 'SUBMITTED'],
        objectRoles: ['REQUESTER', 'ACCOUNTABLE_OWNER'],
        roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
      },
      {
        edge: ['READY', 'IN_PROGRESS'],
        objectRoles: ['EXECUTOR', 'ACCOUNTABLE_OWNER', 'CONTRIBUTOR'],
        roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
      },
      {
        edge: ['APPROVED', 'CANCELLED'],
        objectRoles: ['APPROVER', 'ACCOUNTABLE_OWNER'],
        roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
      },
      {
        edge: ['TRIAGED', 'APPROVED'],
        objectRoles: ['APPROVER'],
        roleKeys: ['FUNCTIONAL_MANAGER'],
      },
      { edge: ['COMPLETE', 'VERIFIED'], objectRoles: ['REVIEWER'], roleKeys: ['QUALITY_ENGINEER'] },
      {
        edge: ['VERIFIED', 'IN_REVIEW'],
        objectRoles: ['REVIEWER'],
        roleKeys: ['QUALITY_ENGINEER'],
      },
      {
        edge: ['VERIFIED', 'CLOSED'],
        objectRoles: ['ACCOUNTABLE_OWNER'],
        roleKeys: ['PROGRAM_PROJECT_MANAGER', 'DOCUMENT_CONTROLLER_ADMIN'],
      },
    ];

    for (const { edge, objectRoles, roleKeys } of rules) {
      const [from, to] = edge;

      for (const role of objectRoles) {
        expect(authorize(from, to, [role]), `${from}->${to} via object role ${role}`).toEqual({
          effect: 'ALLOW',
        });
      }

      for (const roleKey of roleKeys) {
        expect(
          authorize(from, to, [], [roleKey]),
          `${from}->${to} via role key ${roleKey}`,
        ).toEqual({ effect: 'ALLOW' });
      }

      // An actor holding none of the declared roles is denied on that edge.
      expect(authorize(from, to, [], ['TECHNICIAN_OPERATOR']), `${from}->${to} unrelated`).toEqual({
        effect: 'DENY',
        reason: 'transition-actor-not-authorized',
      });
    }
  });

  it('reports which edges carry a declared actor rule', () => {
    expect(hasDeclaredActorRule('TRIAGED', 'APPROVED')).toBe(true);
    expect(hasDeclaredActorRule('CLOSED', 'DRAFT')).toBe(false);
    expect(hasDeclaredActorRule('DRAFT', 'VERIFIED')).toBe(false);
  });

  it('carries no stale rule for an edge the reordered spine removed', () => {
    // Work no longer enters review straight from In progress, and verification
    // is no longer retracted to Complete. A rule left behind on either would
    // authorize an edge the matrix rejects.
    expect(hasDeclaredActorRule('IN_PROGRESS', 'IN_REVIEW')).toBe(false);
    expect(hasDeclaredActorRule('VERIFIED', 'COMPLETE')).toBe(false);
  });

  it('declares an actor rule only for edges the matrix permits', () => {
    fc.assert(
      fc.property(fc.constantFrom(...states), fc.constantFrom(...states), (from, to) => {
        if (hasDeclaredActorRule(from, to)) {
          expect(
            isLegalWorkItemTransition(from, to),
            `${from} -> ${to} has an actor rule but is not a legal edge`,
          ).toBe(true);
        }
      }),
    );
  });

  it('lets the requester withdraw their own work before triage', () => {
    expect(authorize('DRAFT', 'CANCELLED', ['REQUESTER'])).toEqual({ effect: 'ALLOW' });
    // After triage, cancellation authority sits with the approver or a manager.
    expect(authorize('APPROVED', 'CANCELLED', ['REQUESTER'])).toEqual({
      effect: 'DENY',
      reason: 'transition-actor-not-authorized',
    });
  });
});

describe('M1.1 (fix D-0014): party assignment is a privileged act', () => {
  function assign(
    actorObjectRoles: WorkItemActorRole[],
    actorRoleKeys: string[] = [],
    newlyGainedAuthorizingSlots: string[] = [],
  ) {
    return evaluateWorkPartyAssignmentAuthorization({
      actorObjectRoles,
      actorRoleKeys,
      newlyGainedAuthorizingSlots,
    });
  }

  it('lets the accountable owner or a manager assign parties', () => {
    expect(assign(['ACCOUNTABLE_OWNER'])).toEqual({ effect: 'ALLOW' });
    expect(assign([], ['FUNCTIONAL_MANAGER'])).toEqual({ effect: 'ALLOW' });
    expect(assign([], ['PROGRAM_PROJECT_MANAGER'])).toEqual({ effect: 'ALLOW' });
  });

  it('lets an accountable owner retain assignment authority alongside other object roles', () => {
    expect(assign(['ACCOUNTABLE_OWNER', 'EXECUTOR'])).toEqual({ effect: 'ALLOW' });
  });

  it('denies a plain executor, contributor, reviewer, or unroled member', () => {
    for (const role of ['EXECUTOR', 'CONTRIBUTOR', 'REVIEWER', 'REQUESTER'] as const) {
      expect(assign([role]), role).toEqual({
        effect: 'DENY',
        reason: 'party-assignment-not-authorized',
      });
    }
    expect(assign([], ['ENGINEER'])).toEqual({
      effect: 'DENY',
      reason: 'party-assignment-not-authorized',
    });
  });

  it('denies malformed input and internal faults instead of throwing', () => {
    expect(evaluateWorkPartyAssignmentAuthorization(undefined)).toEqual({
      effect: 'DENY',
      reason: 'party-assignment-input-invalid',
    });
    const trapped = {
      get actorObjectRoles(): never {
        throw new Error('adversarial getter');
      },
      actorRoleKeys: [],
    };
    expect(evaluateWorkPartyAssignmentAuthorization(trapped)).toEqual({
      effect: 'DENY',
      reason: 'party-assignment-fault',
    });
  });

  it('defaults an omitted self-assignment calculation to the non-empty deny sentinel', () => {
    expect(
      WorkPartyAssignmentAuthorizationInputSchema.parse({
        actorObjectRoles: ['ACCOUNTABLE_OWNER'],
        actorRoleKeys: [],
      }).newlyGainedAuthorizingSlots,
    ).toEqual(['unknown']);
  });
});

describe('M1.2 remediation: §7.11 disqualifies whoever did the work, not only the executor role', () => {
  it('denies every member of the execution party from verifying', () => {
    // ACCOUNTABLE_OWNER and CONTRIBUTOR can both drive an item to Complete, so
    // both are "whoever did the work" for §7.11 purposes. Only EXECUTOR was
    // disqualified before, which let the other two verify their own work.
    for (const role of ['EXECUTOR', 'CONTRIBUTOR', 'ACCOUNTABLE_OWNER'] as const) {
      for (const from of ['COMPLETE', 'IN_REVIEW']) {
        expect(authorize(from, 'VERIFIED', ['REVIEWER', role]), `${from} as ${role}`).toEqual({
          effect: 'DENY',
          reason: 'separation-of-duties',
        });
      }
    }
  });

  it('denies a verifier who previously took an execution transition, whatever roles they now hold', () => {
    // The role-shedding vector: drop the execution role in the same request
    // that grants reviewer, and the current row looks innocent. History does
    // not.
    expect(authorize('IN_REVIEW', 'VERIFIED', ['REVIEWER'], [], true)).toEqual({
      effect: 'DENY',
      reason: 'separation-of-duties-prior-execution',
    });
    expect(authorize('IN_REVIEW', 'VERIFIED', [], ['QUALITY_ENGINEER'], true)).toEqual({
      effect: 'DENY',
      reason: 'separation-of-duties-prior-execution',
    });
  });

  it('denies verification when the caller omits the execution history entirely', () => {
    // Fail-closed applies to the inputs of a decision, not only its outcome: a
    // caller that forgets to supply the history must not thereby pass.
    expect(
      evaluateWorkTransitionAuthorization({
        from: 'IN_REVIEW',
        to: 'VERIFIED',
        actorObjectRoles: ['REVIEWER'],
        actorRoleKeys: [],
      }),
    ).toEqual({ effect: 'DENY', reason: 'separation-of-duties-prior-execution' });
  });

  it('still allows an independent reviewer who never touched the work', () => {
    expect(authorize('IN_REVIEW', 'VERIFIED', ['REVIEWER'], [], false)).toEqual({
      effect: 'ALLOW',
    });
  });

  it('leaves non-verification edges unaffected by prior execution', () => {
    // The disqualification belongs to VERIFY alone; an executor who worked the
    // item must still be able to keep working it.
    expect(authorize('READY', 'IN_PROGRESS', ['EXECUTOR'], [], true)).toEqual({ effect: 'ALLOW' });
    expect(authorize('VERIFIED', 'CLOSED', ['ACCOUNTABLE_OWNER'], [], true)).toEqual({
      effect: 'ALLOW',
    });
  });

  it('reports every execution edge as such, and no other edge', () => {
    expect(isExecutionPartyEdge('READY', 'IN_PROGRESS')).toBe(true);
    expect(isExecutionPartyEdge('IN_PROGRESS', 'COMPLETE')).toBe(true);
    expect(isExecutionPartyEdge('COMPLETE', 'IN_REVIEW')).toBe(true);
    expect(isExecutionPartyEdge('IN_REVIEW', 'VERIFIED')).toBe(false);
    expect(isExecutionPartyEdge('SUBMITTED', 'TRIAGED')).toBe(false);
    expect(isExecutionPartyEdge('VERIFIED', 'CLOSED')).toBe(false);
  });
});

describe('M1.2 remediation: assignment authority may not name itself', () => {
  function assign(
    actorObjectRoles: WorkItemActorRole[],
    actorRoleKeys: string[] = [],
    newlyGainedAuthorizingSlots: string[] = [],
  ) {
    return evaluateWorkPartyAssignmentAuthorization({
      actorObjectRoles,
      actorRoleKeys,
      newlyGainedAuthorizingSlots,
    });
  }

  it('denies an authority who would newly occupy an authorizing slot', () => {
    for (const slot of ['approverPersonId', 'accountableOwnerPersonId', 'reviewerPersonIds']) {
      expect(assign(['ACCOUNTABLE_OWNER'], [], [slot]), slot).toEqual({
        effect: 'DENY',
        reason: 'party-self-assignment',
      });
    }
  });

  it('denies self-assignment even when the directory role already grants that authority', () => {
    // This case was once allowed, on the argument that the actor "gains
    // nothing". Transition authorization accepts an object role OR a directory
    // role independently, and the two do not expire together — directory roles
    // are revocable, object roles persist on the row. So the self-assignment
    // converts revocable authority into durable authority. Equivalence at one
    // instant is not equivalence over time.
    expect(assign([], ['PROGRAM_PROJECT_MANAGER'], ['accountableOwnerPersonId'])).toEqual({
      effect: 'DENY',
      reason: 'party-self-assignment',
    });
    expect(assign([], ['FUNCTIONAL_MANAGER'], ['approverPersonId'])).toEqual({
      effect: 'DENY',
      reason: 'party-self-assignment',
    });
    expect(assign([], ['QUALITY_ENGINEER', 'FUNCTIONAL_MANAGER'], ['reviewerPersonIds'])).toEqual({
      effect: 'DENY',
      reason: 'party-self-assignment',
    });
  });

  it('denies an unrecognized slot name too, since the rule is unconditional', () => {
    expect(assign(['ACCOUNTABLE_OWNER'], ['PROGRAM_PROJECT_MANAGER'], ['someFutureSlot'])).toEqual({
      effect: 'DENY',
      reason: 'party-self-assignment',
    });
  });

  it('denies when the caller omits the computed slots entirely', () => {
    expect(
      evaluateWorkPartyAssignmentAuthorization({
        actorObjectRoles: ['ACCOUNTABLE_OWNER'],
        actorRoleKeys: [],
      }),
    ).toEqual({ effect: 'DENY', reason: 'party-self-assignment' });
  });

  it('checks assignment authority before self-assignment, so an unauthorized actor hears that first', () => {
    expect(assign(['EXECUTOR'], [], ['reviewerPersonIds'])).toEqual({
      effect: 'DENY',
      reason: 'party-assignment-not-authorized',
    });
  });

  it('still allows an authority to assign someone else', () => {
    expect(assign(['ACCOUNTABLE_OWNER'], [], [])).toEqual({ effect: 'ALLOW' });
  });
});

describe('M1.2 remediation: the execution-history lookup is derived, not hand-maintained', () => {
  it('names every execution edge and nothing else', () => {
    expect(EXECUTION_PARTY_EDGES.length).toBeGreaterThan(0);

    for (const { from, to } of EXECUTION_PARTY_EDGES) {
      expect(isExecutionPartyEdge(from, to), `${from}->${to}`).toBe(true);
    }

    // Both views of the rule table must agree, in both directions, or the
    // store's existence query would silently miss an execution edge.
    const named = new Set(EXECUTION_PARTY_EDGES.map(({ from, to }) => `${from}->${to}`));

    for (const from of states) {
      for (const to of states) {
        if (isExecutionPartyEdge(from, to)) {
          expect(named.has(`${from}->${to}`), `${from}->${to} is missing`).toBe(true);
        }
      }
    }
  });

  it('requires the history only where a rule actually disqualifies prior execution', () => {
    expect(transitionRequiresExecutionHistory('COMPLETE', 'VERIFIED')).toBe(true);
    expect(transitionRequiresExecutionHistory('IN_REVIEW', 'VERIFIED')).toBe(true);

    // Everything else must not pay for the lookup.
    for (const [from, to] of [
      ['READY', 'IN_PROGRESS'],
      ['IN_PROGRESS', 'COMPLETE'],
      ['VERIFIED', 'CLOSED'],
      ['SUBMITTED', 'TRIAGED'],
      ['TRIAGED', 'APPROVED'],
      ['VERIFIED', 'IN_REVIEW'],
    ] as const) {
      expect(transitionRequiresExecutionHistory(from, to), `${from}->${to}`).toBe(false);
    }
  });

  it('returns false for an edge with no declared actor rule', () => {
    expect(transitionRequiresExecutionHistory('CLOSED', 'DRAFT')).toBe(false);
  });

  it('agrees exactly with the edges that deny on prior execution', () => {
    // The predicate and the disqualification must be the same rule read twice,
    // so a rule that later gains the disqualification starts requiring the
    // lookup on its own rather than being silently skipped.
    for (const from of states) {
      for (const to of states) {
        if (!hasDeclaredActorRule(from, to)) {
          continue;
        }

        const deniesOnHistory =
          authorize(from, to, ['REVIEWER'], ['QUALITY_ENGINEER'], true).effect === 'DENY' &&
          authorize(from, to, ['REVIEWER'], ['QUALITY_ENGINEER'], false).effect === 'ALLOW';

        expect(transitionRequiresExecutionHistory(from, to), `${from}->${to}`).toBe(
          deniesOnHistory,
        );
      }
    }
  });
});
