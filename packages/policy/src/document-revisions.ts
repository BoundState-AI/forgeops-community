// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import {
  DocumentRevisionStateSchema,
  RoleKeySchema,
  type DocumentRevisionState,
  type RoleKey,
} from '@forgeops/shared';

import { deny, type PolicyDecision } from './policy';

/**
 * §6.10 / §13 — who may move a document revision through its lifecycle.
 *
 * The same shape as `work-transitions.ts`: a declared rule per edge, and an edge
 * with no rule denies. Adding a legal transition without an authorization
 * decision therefore refuses everyone rather than admitting anyone, which is the
 * load-bearing half of invariant 3.
 */

interface RevisionActorRule {
  /** Any one of these directory roles authorizes the move. */
  roleKeys: readonly RoleKey[];
  /**
   * Separation of duties: the person who wrote the revision may not take this
   * step.
   *
   * Release is the act that makes a document govern real work, so a revision
   * released by its own author has been checked by nobody. This is [D-0023] and
   * [D-0031] applied to documents rather than to work items or directory roles —
   * the same principle in its third place, which is the pattern this project
   * has repeatedly found by fixing one instance and missing the class.
   */
  deniesAuthor?: boolean;
}

const AUTHOR_OR_CONTROLLER: RevisionActorRule = {
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN', 'ENGINEER', 'QUALITY_ENGINEER'],
};

/** Requesting changes is a review judgement, so an assigned functional manager
 * may return a revision to the draft state even though they cannot submit it
 * for review on the author's behalf. */
const REQUEST_CHANGES_REVISION: RevisionActorRule = {
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN', 'ENGINEER', 'QUALITY_ENGINEER', 'FUNCTIONAL_MANAGER'],
};

/** Approval is a judgement about somebody else's work. */
const APPROVE_REVISION: RevisionActorRule = {
  roleKeys: ['QUALITY_ENGINEER', 'FUNCTIONAL_MANAGER', 'DOCUMENT_CONTROLLER_ADMIN'],
  deniesAuthor: true,
};

/** Release is the act that makes a revision govern work. */
const RELEASE_REVISION: RevisionActorRule = {
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
  deniesAuthor: true,
};

/**
 * Withdrawal and archiving are document-control acts, not authorship ones. The
 * author is not excluded here: withdrawing a revision removes its authority
 * rather than conferring any, so the separation of duties that governs release
 * has nothing to protect against.
 */
const CONTROL_REVISION: RevisionActorRule = {
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
};

const REVISION_ACTOR_RULES: Readonly<Record<string, RevisionActorRule>> = Object.freeze({
  'DRAFT->UNDER_REVIEW': AUTHOR_OR_CONTROLLER,
  'DRAFT->ARCHIVED': CONTROL_REVISION,
  'UNDER_REVIEW->APPROVED': APPROVE_REVISION,
  'UNDER_REVIEW->DRAFT': REQUEST_CHANGES_REVISION,
  'UNDER_REVIEW->ARCHIVED': CONTROL_REVISION,
  'APPROVED->RELEASED': RELEASE_REVISION,
  'APPROVED->DRAFT': AUTHOR_OR_CONTROLLER,
  'APPROVED->ARCHIVED': CONTROL_REVISION,
  'RELEASED->OBSOLETE': CONTROL_REVISION,
  'RELEASED->ARCHIVED': CONTROL_REVISION,
  'OBSOLETE->ARCHIVED': CONTROL_REVISION,
});

export const RevisionTransitionAuthorizationInputSchema = z.object({
  from: DocumentRevisionStateSchema,
  to: DocumentRevisionStateSchema,
  actorRoleKeys: z.array(RoleKeySchema),
  /**
   * Whether this actor wrote the revision. Defaults to `true` so a caller that
   * omits it is denied on any edge that excludes the author, rather than waved
   * through — the fail-closed rule applies to the inputs of a decision and not
   * only to its outcome, as `actorPerformedExecution` does in
   * `work-transitions.ts`.
   */
  actorIsAuthor: z.boolean().default(true),
});
export type RevisionTransitionAuthorizationInput = z.infer<
  typeof RevisionTransitionAuthorizationInputSchema
>;

export function evaluateRevisionTransitionAuthorization(input: unknown): PolicyDecision {
  try {
    const parsed = RevisionTransitionAuthorizationInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('revision-transition-input-invalid');
    }

    const { from, to, actorRoleKeys, actorIsAuthor } = parsed.data;

    // One lookup, not two. An earlier version checked legality separately and
    // then checked for a missing rule — but every legal edge has a rule, so that
    // second branch could never be taken. A guard that cannot fire reads as
    // care and tests nothing.
    //
    // A missing rule is therefore "not allowed", which is also what it means: an
    // edge nobody has decided authorization for is not one anybody may take.
    // The table cannot silently lose an edge either, because a specification
    // asserts every legal transition has a rule.
    const rule = REVISION_ACTOR_RULES[`${from}->${to}`];

    if (!rule) {
      return deny('revision-transition-not-allowed');
    }

    if (rule.deniesAuthor === true && actorIsAuthor) {
      return deny('revision-separation-of-duties');
    }

    return rule.roleKeys.some((role) => actorRoleKeys.includes(role))
      ? { effect: 'ALLOW' }
      : deny('revision-actor-not-authorized');
  } catch {
    return deny('revision-transition-fault');
  }
}

/** Whether an edge is one the author is excluded from, derived from the table. */
export function revisionTransitionExcludesAuthor(
  from: DocumentRevisionState,
  to: DocumentRevisionState,
): boolean {
  return REVISION_ACTOR_RULES[`${from}->${to}`]?.deniesAuthor === true;
}
