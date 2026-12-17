// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';
import { RoleKeySchema } from '@forgeops/shared';

import { deny, type PolicyDecision } from './policy';

/**
 * §5 directory role assignment — who may grant a directory role, and to whom.
 *
 * The coarse layer already requires DOCUMENT_CONTROLLER_ADMIN to use the
 * endpoint at all. What it cannot see is *who receives* the role, and that is
 * the whole question: a directory role is durable authority over every object in
 * the organization, so an administrator who may grant one to themselves can mint
 * any authority the platform has. Granting themselves FUNCTIONAL_MANAGER buys
 * approval; QUALITY_ENGINEER buys verification; PROGRAM_PROJECT_MANAGER buys
 * closure. The separation of duties enforced on work items would then be
 * decoration, because the roles it reads could be self-issued.
 *
 * This is [D-0028] one layer up, and strictly worse. There, an authority could
 * name itself into a party slot and gain authority over **one** work item; here
 * the same move gains it over **all of them**. That rule was written twice and
 * never checked where it mattered most.
 *
 * Granting a role to somebody else stays the normal, expected act. What is
 * refused is an administrator conferring authority on themselves — so a second
 * administrator is always the one who does it, which is what separation of
 * duties means. Unconditionally, and for the same reason as D-0028: an
 * equivalence that holds at this instant (the actor already being able to do the
 * thing) does not survive the revocation of the role that made it true.
 */
export const RoleAssignmentAuthorizationInputSchema = z.object({
  actorPersonId: z.uuid(),
  /** The person who would hold the role once the assignment is applied. */
  targetPersonId: z.uuid(),
  actorRoleKeys: z.array(RoleKeySchema),
});
export type RoleAssignmentAuthorizationInput = z.infer<
  typeof RoleAssignmentAuthorizationInputSchema
>;

export function evaluateRoleAssignmentAuthorization(input: unknown): PolicyDecision {
  try {
    const parsed = RoleAssignmentAuthorizationInputSchema.safeParse(input);

    if (!parsed.success) {
      return deny('role-assignment-input-invalid');
    }

    const { actorPersonId, targetPersonId } = parsed.data;

    if (actorPersonId === targetPersonId) {
      return deny('role-self-assignment');
    }

    return { effect: 'ALLOW' };
  } catch {
    return deny('role-assignment-fault');
  }
}
