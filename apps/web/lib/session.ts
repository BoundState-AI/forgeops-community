// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'server-only';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { ForgeOpsApiError } from './forgeops-api';

/**
 * The session-cookie guard every authenticated page needs. It existed as a
 * verbatim copy in each page; M1.2 adds two more pages, and a fourth and fifth
 * copy of a redirect-on-401 block is how one of them eventually forgets to
 * redirect.
 */
function loginHref(returnTo?: string): string {
  return returnTo === undefined ? '/login' : `/login?next=${encodeURIComponent(returnTo)}`;
}

export async function requireSessionToken(returnTo?: string): Promise<string> {
  const sessionToken = (await cookies()).get('forgeops_session')?.value;

  if (!sessionToken) {
    redirect(loginHref(returnTo));
  }

  return sessionToken;
}

/**
 * Runs an API call, sending an expired or rejected session back to the login
 * page instead of surfacing a 401 as a crash. Any other failure is rethrown —
 * a page that swallowed them would render a confidently empty screen.
 */
export async function withSession<T>(
  load: (sessionToken: string) => Promise<T>,
  returnTo?: string,
): Promise<T> {
  const sessionToken = await requireSessionToken(returnTo);

  try {
    return await load(sessionToken);
  } catch (error) {
    if (error instanceof ForgeOpsApiError && error.status === 401) {
      redirect(loginHref(returnTo));
    }

    throw error;
  }
}
