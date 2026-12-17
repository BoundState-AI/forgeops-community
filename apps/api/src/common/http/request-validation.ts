// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForgeOpsError } from './forgeops-error';

interface RequestSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

/**
 * Strict transport-boundary parsing. Unknown, malformed, or semantically
 * invalid payloads fail closed as HTTP 422 before service/persistence/audit.
 */
export function parseRequest<T>(schema: RequestSchema<T>, input: unknown): T {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new ForgeOpsError('VALIDATION', 'Invalid request.');
  }

  return result.data;
}
