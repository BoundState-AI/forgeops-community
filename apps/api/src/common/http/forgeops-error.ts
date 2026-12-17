// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { FORGEOPS_ERROR_STATUS, type ForgeOpsErrorCode } from '@forgeops/shared';

/**
 * The single typed error crossing the API boundary. §7.13 requires each
 * transition contract to declare its rejection errors; carrying the code
 * rather than a bare HTTP status is what lets tests distinguish "illegal
 * transition" from "guard failed" from "stale version".
 */
export class ForgeOpsError extends Error {
  readonly code: ForgeOpsErrorCode;
  readonly statusCode: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: ForgeOpsErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ForgeOpsError';
    this.code = code;
    this.statusCode = FORGEOPS_ERROR_STATUS[code];
    this.details = details;
  }
}
