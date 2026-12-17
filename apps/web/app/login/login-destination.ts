// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
const DEFAULT_DESTINATION = '/command';
const INTERNAL_ORIGIN = 'https://forgeops.invalid';

export type LoginDestinationValue = string | readonly string[] | undefined;

/**
 * Returns a same-origin application path or the React Command cockpit.
 *
 * Directory remains available as an explicit destination for identity workflows,
 * but it is an administration module rather than the platform home.
 */
export function resolveLoginDestination(value: LoginDestinationValue): string {
  const candidate = Array.isArray(value) ? value[0] : value;

  if (
    typeof candidate !== 'string' ||
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    candidate.includes('\\') ||
    /[\u0000-\u001f\u007f]/u.test(candidate)
  ) {
    return DEFAULT_DESTINATION;
  }

  try {
    const destination = new URL(candidate, INTERNAL_ORIGIN);
    if (destination.origin !== INTERNAL_ORIGIN || destination.pathname === '/login') {
      return DEFAULT_DESTINATION;
    }

    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return DEFAULT_DESTINATION;
  }
}
