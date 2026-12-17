// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { RoleAssignmentRequestSchema } from '@forgeops/shared';

import { createRoleAssignment, ForgeOpsApiError, revokeSession } from '../../lib/forgeops-api';

export interface RoleAssignmentActionState {
  status: 'idle' | 'success' | 'error';
  message: string;
}

export async function assignRoleAction(
  _previous: RoleAssignmentActionState,
  formData: FormData,
): Promise<RoleAssignmentActionState> {
  const request = RoleAssignmentRequestSchema.safeParse({
    personId: formData.get('personId'),
    roleId: formData.get('roleId'),
  });

  if (!request.success) {
    return {
      status: 'error',
      message: 'Select an active person and role.',
    };
  }

  const sessionToken = (await cookies()).get('forgeops_session')?.value;

  if (!sessionToken) {
    return {
      status: 'error',
      message: 'Your session has ended. Sign in again.',
    };
  }

  try {
    await createRoleAssignment(sessionToken, request.data.personId, request.data.roleId);
    revalidatePath('/directory');
  } catch (error) {
    return { status: 'error', message: assignmentMessageFor(error) };
  }

  // A role grant changes the authoritative directory snapshot. Redirect to
  // a distinct, non-sensitive marker URL after invalidating it so React cannot
  // discard this as a same-path navigation. Both hydrated submissions and the
  // browser's native progressive-enhancement submission therefore land on a
  // newly rendered server view.
  //
  // This must remain outside the try: Next implements redirect by throwing a
  // control-flow signal, which the assignment-error handler must not turn into
  // a false save failure.
  redirect('/directory?updated=role-assignment');
}

/**
 * The typed code carries what a status alone cannot.
 *
 * Collapsing every 403 into "your current role cannot administer assignments"
 * makes the wrong statement to the one caller who *can*: an administrator who
 * selected themselves is fully authorized to administer assignments and is being
 * refused for a different reason entirely (D-0031). Telling them their role is
 * insufficient sends them to look for a permission they already have, and hides
 * the one thing that would resolve it — that somebody else has to make the
 * grant.
 */
function assignmentMessageFor(error: unknown): string {
  if (!(error instanceof ForgeOpsApiError)) {
    return 'The role assignment could not be saved.';
  }

  if (error.code === 'ASSIGNMENT_NOT_AUTHORIZED') {
    // The API's sentence already names the requirement, so it is passed through
    // rather than paraphrased into something that could drift from the rule.
    return error.message;
  }

  if (error.status === 403) {
    return 'Your current role cannot administer assignments.';
  }

  return 'The role assignment could not be saved.';
}

export async function logoutAction(): Promise<never> {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get('forgeops_session')?.value;

  if (sessionToken) {
    try {
      await revokeSession(sessionToken);
    } catch {
      // The local cookie is still removed when the API session has already expired.
    }
  }

  cookieStore.delete('forgeops_session');
  redirect('/login');
}
