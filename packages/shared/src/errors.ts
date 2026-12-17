// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * The single error vocabulary crossing the API boundary. §7.13 requires a
 * transition contract to declare its rejection errors, and the repository
 * conventions require one consistent error shape produced by an exception
 * filter rather than raw throws.
 */
export const ForgeOpsErrorCodeSchema = z.enum([
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
  // Transition-contract rejections (§7.13).
  'TRANSITION_NOT_ALLOWED',
  'TRANSITION_GUARD_FAILED',
  'TRANSITION_NOT_AUTHORIZED',
  'MISSING_REQUIRED_INPUT',
  'VERSION_CONFLICT',
  'IDEMPOTENCY_KEY_REUSED',
  // Party-assignment rejections (§8 distinct parties, separation of duties).
  'ASSIGNMENT_NOT_AUTHORIZED',
  'PARTY_CONFLICT',
  'GATE_FAILED',
  'NON_COMPARABLE',
  'ARTIFACT_NOT_ELIGIBLE',
  'TRACE_LIMIT_EXCEEDED',
  'SEAT_VACANT',
  'EQUIVALENCE_REFUSED',
  'WORK_ITEM_SNAPSHOT_INTEGRITY',
]);
export type ForgeOpsErrorCode = z.infer<typeof ForgeOpsErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  statusCode: z.number().int().min(400).max(599),
  code: z.string().trim().min(1).max(100),
  message: z.string().trim().min(1).max(500),
  correlationId: z.string().trim().min(1).max(200).nullable(),
  /** Machine-readable rejection context; never carries record contents. */
  details: z.record(z.string(), z.json()).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const FORGEOPS_ERROR_STATUS: Readonly<Record<ForgeOpsErrorCode, number>> = Object.freeze({
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VALIDATION: 422,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL: 500,
  TRANSITION_NOT_ALLOWED: 409,
  TRANSITION_GUARD_FAILED: 409,
  TRANSITION_NOT_AUTHORIZED: 403,
  MISSING_REQUIRED_INPUT: 400,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  ASSIGNMENT_NOT_AUTHORIZED: 403,
  PARTY_CONFLICT: 409,
  GATE_FAILED: 409,
  NON_COMPARABLE: 409,
  ARTIFACT_NOT_ELIGIBLE: 409,
  TRACE_LIMIT_EXCEEDED: 400,
  SEAT_VACANT: 409,
  EQUIVALENCE_REFUSED: 409,
  WORK_ITEM_SNAPSHOT_INTEGRITY: 500,
});
