// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  Catch,
  HttpException,
  HttpStatus,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { ApiError } from '@forgeops/shared';
import type { Response } from 'express';

import { currentCorrelationId } from '../correlation/correlation-context';
import { toServiceUnavailableError } from './dependency-failure';
import { ForgeOpsError } from './forgeops-error';

const HTTP_STATUS_CODES: Readonly<Record<number, string>> = Object.freeze({
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION',
  503: 'SERVICE_UNAVAILABLE',
});

const JSON_BODY_TOO_LARGE_MESSAGE = 'The JSON request body exceeds the 1 MiB limit.';

/**
 * Produces the one consistent error shape for every failure leaving the API.
 * Internal failures are reported without their message so an unexpected
 * exception cannot leak record contents or connection details.
 */
@Catch()
export class ForgeOpsExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const body = toApiError(exception);

    response.status(body.statusCode).json(body);
  }
}

function toApiError(exception: unknown): ApiError {
  const correlationId = currentCorrelationId();
  const normalized = toServiceUnavailableError(exception) ?? exception;

  if (isPayloadTooLarge(normalized)) {
    return {
      statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
      code: 'BAD_REQUEST',
      message: JSON_BODY_TOO_LARGE_MESSAGE,
      correlationId,
    };
  }

  if (normalized instanceof ForgeOpsError) {
    const serverFailure = normalized.statusCode >= 500;
    return {
      statusCode: normalized.statusCode,
      code: normalized.code,
      message: serverFailure ? serverFailureMessage(normalized.statusCode) : normalized.message,
      correlationId,
      ...(!serverFailure && normalized.details
        ? { details: normalized.details as ApiError['details'] }
        : {}),
    };
  }

  if (normalized instanceof HttpException) {
    const statusCode = normalized.getStatus();

    return {
      statusCode,
      code: HTTP_STATUS_CODES[statusCode] ?? 'INTERNAL',
      message: statusCode >= 500 ? serverFailureMessage(statusCode) : normalized.message,
      correlationId,
    };
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    code: 'INTERNAL',
    message: 'The request could not be completed.',
    correlationId,
  };
}

function isPayloadTooLarge(exception: unknown): boolean {
  if (typeof exception !== 'object' || exception === null) return false;

  const candidate = exception as { status?: unknown; statusCode?: unknown };
  return (
    candidate.status === HttpStatus.PAYLOAD_TOO_LARGE ||
    candidate.statusCode === HttpStatus.PAYLOAD_TOO_LARGE
  );
}

function serverFailureMessage(statusCode: number): string {
  return statusCode === HttpStatus.SERVICE_UNAVAILABLE
    ? 'A required service is temporarily unavailable.'
    : 'The request could not be completed.';
}
