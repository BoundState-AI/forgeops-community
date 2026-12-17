// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'server-only';

const WEB_COMMIT_ENVIRONMENT_KEYS = [
  'VERCEL_GIT_COMMIT_SHA',
  'GIT_COMMIT_SHA',
  'FORGEOPS_WEB_COMMIT_SHA',
] as const;

export function resolveWebCommitId(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  for (const key of WEB_COMMIT_ENVIRONMENT_KEYS) {
    const candidate = environment[key]?.trim().toLowerCase();
    if (candidate !== undefined && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(candidate)) {
      return candidate;
    }
  }

  return null;
}
