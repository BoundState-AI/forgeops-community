// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { CanonicalizeSourceIntakeRequestSchema } from '@forgeops/shared';

export function canonicalizationBody(value: string): string | Response {
  let decoded: unknown;
  try {
    decoded = JSON.parse(value) as unknown;
  } catch {
    return invalidRequest('Canonicalization metadata must be valid JSON.');
  }
  const parsed = CanonicalizeSourceIntakeRequestSchema.safeParse(decoded);
  if (!parsed.success) {
    return invalidRequest(
      'Choose exactly one document revision: bind an existing revision or define a new one.',
    );
  }
  return JSON.stringify(parsed.data);
}

function invalidRequest(message: string): Response {
  return Response.json(
    { code: 'BAD_REQUEST', message },
    { status: 400, headers: { 'cache-control': 'private, no-store' } },
  );
}
