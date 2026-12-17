// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export const SESSION_COOKIE_NAME = 'forgeops_session';

export function readSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) {
    return null;
  }

  for (const entry of cookieHeader.split(';')) {
    const separator = entry.indexOf('=');

    if (separator === -1) {
      continue;
    }

    const name = entry.slice(0, separator).trim();

    if (name === SESSION_COOKIE_NAME) {
      const value = entry.slice(separator + 1).trim();
      return value.length > 0 ? value : null;
    }
  }

  return null;
}
