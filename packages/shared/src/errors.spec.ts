// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ApiErrorSchema,
  FORGEOPS_ERROR_STATUS,
  ForgeOpsErrorCodeSchema,
  type ForgeOpsErrorCode,
} from './errors';

describe('FC-01: shared error vocabulary maps the contract status set', () => {
  it('pins authentication, denial, concealment, conflict, validation, unavailable, and internal statuses', () => {
    expect(FORGEOPS_ERROR_STATUS.UNAUTHENTICATED).toBe(401);
    expect(FORGEOPS_ERROR_STATUS.FORBIDDEN).toBe(403);
    expect(FORGEOPS_ERROR_STATUS.NOT_FOUND).toBe(404);
    expect(FORGEOPS_ERROR_STATUS.CONFLICT).toBe(409);
    expect(FORGEOPS_ERROR_STATUS.VERSION_CONFLICT).toBe(409);
    expect(FORGEOPS_ERROR_STATUS.IDEMPOTENCY_KEY_REUSED).toBe(409);
    expect(FORGEOPS_ERROR_STATUS.VALIDATION).toBe(422);
    expect(FORGEOPS_ERROR_STATUS.SERVICE_UNAVAILABLE).toBe(503);
    expect(FORGEOPS_ERROR_STATUS.INTERNAL).toBe(500);
  });

  it('keeps every declared code in the status map and rejects unknown codes', () => {
    for (const code of ForgeOpsErrorCodeSchema.options) {
      expect(FORGEOPS_ERROR_STATUS[code as ForgeOpsErrorCode]).toBeGreaterThanOrEqual(400);
      expect(FORGEOPS_ERROR_STATUS[code as ForgeOpsErrorCode]).toBeLessThanOrEqual(599);
    }

    expect(ForgeOpsErrorCodeSchema.safeParse('NOT_A_REAL_CODE').success).toBe(false);
  });

  it('accepts a schema-valid ApiError envelope for validation and unavailable failures', () => {
    expect(
      ApiErrorSchema.safeParse({
        statusCode: 422,
        code: 'VALIDATION',
        message: 'Invalid request.',
        correlationId: '0190f000-0000-7000-8000-000000000099',
      }).success,
    ).toBe(true);

    expect(
      ApiErrorSchema.safeParse({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'A required dependency is temporarily unavailable.',
        correlationId: null,
      }).success,
    ).toBe(true);
  });
});
