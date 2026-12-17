// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import {
  RoleKeySchema,
  WorkItemActorRoleSchema,
  WorkItemStateSchema,
  workTransitionEdge,
  type RoleKey,
  type WorkItemActorRole,
  type WorkItemState,
  type WorkTransitionEdge,
} from '@forgeops/shared';

import { deny, type PolicyDecision } from './policy';

/**
 * §7.13 element 1, "actor authorization required". Authorization for a state
 * change depends on the actor's roles *on the item* (§8's requester /
 * approver / accountable owner / executor / contributor / reviewer
 * distinction) as well as their directory roles, and on separation of duties.
 * Evaluated here so all authorization logic stays in the policy package.
 */
export const WorkTransitionAuthorizationInputSchema = z.object({
  from: WorkItemStateSchema,
  to: WorkItemStateSchema,
  actorObjectRoles: z.array(WorkItemActorRoleSchema),
  actorRoleKeys: z.array(RoleKeySchema),
  /**
   * Whether this actor has previously performed an execution-party transition
   * on this item, read from the immutable transition history. Defaults to
   * `true` so a caller that omits it is denied rather than waved through: the
   * fail-closed invariant applies to the inputs of a decision, not only to its
   * outcome.
   */
  actorPerformedExecution: z.boolean().default(true),
});
export type WorkTransitionAuthorizationInput = z.infer<
  typeof WorkTransitionAuthorizationInputSchema
>;

interface ActorRule {
  /** Any one of these object roles authorizes the transition. */
  objectRoles: readonly WorkItemActorRole[];
  /** Any one of these directory roles authorizes the transition. */
  roleKeys: readonly RoleKey[];
  /**
   * Separation of duties across time: the actor is disqualified if they have
   * previously performed an execution-party transition on this item, whatever
   * roles they hold now. Defeats role-shedding.
   */
  disqualifyingPriorExecution?: boolean;
  /**
   * Separation of duties: holding one of these object roles disqualifies the
   * actor even when they would otherwise be authorized.
   */
  disqualifyingObjectRoles?: readonly WorkItemActorRole[];
}

const OWNER_OR_MANAGER: ActorRule = {
  objectRoles: ['ACCOUNTABLE_OWNER'],
  roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
};

const REQUESTER_OR_OWNER: ActorRule = {
  objectRoles: ['REQUESTER', 'ACCOUNTABLE_OWNER'],
  roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
};

const EXECUTION_PARTY: ActorRule = {
  objectRoles: ['EXECUTOR', 'ACCOUNTABLE_OWNER', 'CONTRIBUTOR'],
  roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
};

const CANCEL_AFTER_TRIAGE: ActorRule = {
  objectRoles: ['APPROVER', 'ACCOUNTABLE_OWNER'],
  roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
};

/**
 * §7.4 — the accountable manager or authority accepts the work. An actor may
 * never approve their own request, which is the whole point of §8 keeping
 * requester and approver distinct.
 */
const APPROVE: ActorRule = {
  objectRoles: ['APPROVER'],
  roleKeys: ['FUNCTIONAL_MANAGER'],
  disqualifyingObjectRoles: ['REQUESTER'],
};

/**
 * §7.11 — "an authorized reviewer has confirmed objective completion". Whoever
 * did the work may not be the one who confirms it, on either route to Verified:
 * the reviewed path out of In review, or the review-skipping path out of
 * Complete for a type that does not require review.
 *
 * "Whoever did the work" is the whole EXECUTION_PARTY, not only the role named
 * executor. An accountable owner or a contributor can drive an item to Complete
 * (see the edges below), so disqualifying only EXECUTOR left two of the three
 * execution roles able to verify their own work — the M1.2 review finding.
 *
 * `disqualifyingPriorExecution` closes the same hole across time rather than
 * across roles: object roles are read from the item's current row, so an actor
 * could otherwise shed an execution role in the very PATCH that grants them
 * reviewer, and verify as though they had never touched it. The transition
 * history is immutable and records who actually acted.
 */
const VERIFY: ActorRule = {
  objectRoles: ['REVIEWER'],
  roleKeys: ['QUALITY_ENGINEER'],
  disqualifyingObjectRoles: ['EXECUTOR', 'CONTRIBUTOR', 'ACCOUNTABLE_OWNER'],
  disqualifyingPriorExecution: true,
};

/**
 * Retraction returns a verified item to examination rather than to the
 * executor's claim, because withdrawing a confirmation reopens the review, it
 * does not undo the work. Only a reviewer may retract a reviewer's finding.
 */
const RETRACT_VERIFICATION: ActorRule = {
  objectRoles: ['REVIEWER'],
  roleKeys: ['QUALITY_ENGINEER'],
};

const CLOSE: ActorRule = {
  objectRoles: ['ACCOUNTABLE_OWNER'],
  roleKeys: ['PROGRAM_PROJECT_MANAGER', 'DOCUMENT_CONTROLLER_ADMIN'],
};

const ACTOR_RULES: Readonly<Partial<Record<WorkTransitionEdge, ActorRule>>> = Object.freeze({
  'DRAFT->SUBMITTED': REQUESTER_OR_OWNER,
  'DRAFT->CANCELLED': REQUESTER_OR_OWNER,
  'SUBMITTED->DRAFT': REQUESTER_OR_OWNER,
  'SUBMITTED->CANCELLED': REQUESTER_OR_OWNER,
  'SUBMITTED->TRIAGED': OWNER_OR_MANAGER,
  'TRIAGED->APPROVED': APPROVE,
  'TRIAGED->CANCELLED': CANCEL_AFTER_TRIAGE,
  'APPROVED->PLANNED': OWNER_OR_MANAGER,
  'APPROVED->TRIAGED': OWNER_OR_MANAGER,
  'APPROVED->CANCELLED': CANCEL_AFTER_TRIAGE,
  'PLANNED->READY': OWNER_OR_MANAGER,
  'PLANNED->BLOCKED': EXECUTION_PARTY,
  'PLANNED->CANCELLED': CANCEL_AFTER_TRIAGE,
  'READY->IN_PROGRESS': EXECUTION_PARTY,
  'READY->PLANNED': OWNER_OR_MANAGER,
  'READY->BLOCKED': EXECUTION_PARTY,
  'READY->CANCELLED': CANCEL_AFTER_TRIAGE,
  'IN_PROGRESS->COMPLETE': EXECUTION_PARTY,
  'IN_PROGRESS->READY': OWNER_OR_MANAGER,
  'IN_PROGRESS->BLOCKED': EXECUTION_PARTY,
  'IN_PROGRESS->CANCELLED': CANCEL_AFTER_TRIAGE,
  'BLOCKED->PLANNED': OWNER_OR_MANAGER,
  'BLOCKED->READY': OWNER_OR_MANAGER,
  'BLOCKED->IN_PROGRESS': EXECUTION_PARTY,
  'BLOCKED->COMPLETE': EXECUTION_PARTY,
  'BLOCKED->IN_REVIEW': EXECUTION_PARTY,
  'BLOCKED->CANCELLED': CANCEL_AFTER_TRIAGE,
  'COMPLETE->IN_REVIEW': EXECUTION_PARTY,
  'COMPLETE->VERIFIED': VERIFY,
  'COMPLETE->IN_PROGRESS': EXECUTION_PARTY,
  'COMPLETE->BLOCKED': EXECUTION_PARTY,
  'COMPLETE->CANCELLED': CANCEL_AFTER_TRIAGE,
  'IN_REVIEW->VERIFIED': VERIFY,
  'IN_REVIEW->COMPLETE': EXECUTION_PARTY,
  'IN_REVIEW->IN_PROGRESS': EXECUTION_PARTY,
  'IN_REVIEW->BLOCKED': EXECUTION_PARTY,
  'IN_REVIEW->CANCELLED': CANCEL_AFTER_TRIAGE,
  'VERIFIED->CLOSED': CLOSE,
  'VERIFIED->IN_REVIEW': RETRACT_VERIFICATION,
});

/**
 * Fail-closed: an edge with no declared actor rule is never authorized, so
 * adding a matrix edge without an authorization decision denies rather than
 * silently permitting anyone.
 */
export function evaluateWorkTransitionAuthorization(input: unknown): PolicyDecision {
  try {
    const parsed = WorkTransitionAuthorizationInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('transition-authorization-input-invalid');
    }

    const { from, to, actorObjectRoles, actorRoleKeys, actorPerformedExecution } = parsed.data;
    const rule = ACTOR_RULES[workTransitionEdge(from, to)];

    if (!rule) {
      return deny('transition-actor-rule-missing');
    }

    if (rule.disqualifyingObjectRoles?.some((role) => actorObjectRoles.includes(role))) {
      return deny('separation-of-duties');
    }

    if (rule.disqualifyingPriorExecution && actorPerformedExecution) {
      return deny('separation-of-duties-prior-execution');
    }

    const authorized =
      rule.objectRoles.some((role) => actorObjectRoles.includes(role)) ||
      rule.roleKeys.some((role) => actorRoleKeys.includes(role));

    return authorized ? { effect: 'ALLOW' } : deny('transition-actor-not-authorized');
  } catch {
    return deny('transition-authorization-fault');
  }
}

export function hasDeclaredActorRule(from: WorkItemState, to: WorkItemState): boolean {
  return ACTOR_RULES[workTransitionEdge(from, to)] !== undefined;
}

/**
 * Whether an edge is one only the execution party may take — that is, whether
 * taking it means having worked on the item. Derived from the rule table rather
 * than from a second hand-maintained list, so a new execution edge cannot be
 * added without also counting as execution for §7.11 purposes.
 */
export function isExecutionPartyEdge(from: WorkItemState, to: WorkItemState): boolean {
  return ACTOR_RULES[workTransitionEdge(from, to)] === EXECUTION_PARTY;
}

/**
 * Every execution edge as an ordered pair, so a store can ask the database
 * "did this person take any of these?" instead of loading a person's whole
 * transition history to answer a boolean.
 */
export const EXECUTION_PARTY_EDGES: ReadonlyArray<{ from: WorkItemState; to: WorkItemState }> =
  Object.freeze(
    Object.entries(ACTOR_RULES)
      .filter(([, rule]) => rule === EXECUTION_PARTY)
      .map(([edge]) => {
        const [from, to] = edge.split('->');

        return Object.freeze({ from: from as WorkItemState, to: to as WorkItemState });
      }),
  );

/**
 * Whether deciding this edge needs the actor's execution history at all. Read
 * from the same rule table as the disqualification itself, so a rule that later
 * gains `disqualifyingPriorExecution` automatically starts requiring the
 * lookup — a hand-maintained second list could drift into silently skipping it.
 */
export function transitionRequiresExecutionHistory(
  from: WorkItemState,
  to: WorkItemState,
): boolean {
  return ACTOR_RULES[workTransitionEdge(from, to)]?.disqualifyingPriorExecution === true;
}

/**
 * §8 party assignment — who may set or change the requester/approver/owner/
 * executor/contributor/reviewer roles on an item. Only the accountable owner
 * or a functional / program-project manager may. This is what stops the C1
 * bypass: a plain executor cannot PATCH themselves into the reviewer slot (or
 * shed their executor role) to defeat the verification separation of duties,
 * because the assignment itself is a privileged act. Descriptive record edits
 * remain open to any member with `work.item.update`. (Fix D-0014.)
 */
const ASSIGN_PARTIES: ActorRule = {
  objectRoles: ['ACCOUNTABLE_OWNER'],
  roleKeys: ['FUNCTIONAL_MANAGER', 'PROGRAM_PROJECT_MANAGER'],
};

export const WorkPartyAssignmentAuthorizationInputSchema = z.object({
  actorObjectRoles: z.array(WorkItemActorRoleSchema),
  actorRoleKeys: z.array(RoleKeySchema),
  /**
   * Authorizing slots (§8 approver / accountable owner / reviewer) this actor
   * would newly occupy as a result of the assignment. Empty means the
   * assignment grants the actor nothing they did not already hold. Defaults to
   * a sentinel that denies, so a caller that forgets to compute it fails
   * closed instead of bypassing the check.
   */
  newlyGainedAuthorizingSlots: z.array(z.string()).default(['unknown']),
});
export type WorkPartyAssignmentAuthorizationInput = z.infer<
  typeof WorkPartyAssignmentAuthorizationInputSchema
>;

/**
 * Holding assignment authority is necessary but not sufficient.
 *
 * The §8 slots are authorization credentials for later transitions: reviewer
 * authorizes Verified, approver authorizes Approved, accountable owner
 * authorizes Closed. An actor with ASSIGN_PARTIES who may write their own
 * person id into those slots can therefore mint whatever authority they lack —
 * a functional manager granting themselves accountable owner to close an item,
 * or an owner granting themselves reviewer to verify one. Both were reachable
 * in two ordinary requests before this check existed.
 *
 * Assigning *another* person is the normal act and stays allowed. Naming
 * oneself into an authorizing slot is refused — always, and regardless of what
 * the actor's directory roles currently permit.
 *
 * That last clause was once an exception, and the exception was wrong. The
 * argument for it was that a programme manager naming themselves accountable
 * owner "gains nothing", since the directory role already carries closure. But
 * transition authorization accepts an object role **or** a directory role
 * independently, and the two do not expire together: directory roles are
 * revocable, object roles persist on the row. Self-assignment therefore
 * converts revocable authority into durable authority, which the person
 * granted to themselves. Equivalence at one instant is not equivalence over
 * time, and separation of duties is a claim about who conferred a power, not
 * about whether it was momentarily redundant.
 */
export function evaluateWorkPartyAssignmentAuthorization(input: unknown): PolicyDecision {
  try {
    const parsed = WorkPartyAssignmentAuthorizationInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('party-assignment-input-invalid');
    }

    const { actorObjectRoles, actorRoleKeys, newlyGainedAuthorizingSlots } = parsed.data;
    const authorized =
      actorObjectRoles.some((role) => ASSIGN_PARTIES.objectRoles.includes(role)) ||
      ASSIGN_PARTIES.roleKeys.some((role) => actorRoleKeys.includes(role));

    if (!authorized) {
      return deny('party-assignment-not-authorized');
    }

    if (newlyGainedAuthorizingSlots.length > 0) {
      return deny('party-self-assignment');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('party-assignment-fault');
  }
}
