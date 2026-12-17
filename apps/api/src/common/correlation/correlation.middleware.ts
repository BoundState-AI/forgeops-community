// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { CORRELATION_ID_HEADER } from '@forgeops/shared';
import { TELEMETRY_TRACE_ID_HEADER } from '@forgeops/shared/observability';
import type { NextFunction, Request, Response } from 'express';

import { correlationStorage, resolveCorrelationId } from './correlation-context';

export function correlationMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const correlationId = resolveCorrelationId(request.headers[CORRELATION_ID_HEADER]);
  const traceId = resolveCorrelationId(request.headers[TELEMETRY_TRACE_ID_HEADER] ?? correlationId);

  response.setHeader(CORRELATION_ID_HEADER, correlationId);
  response.setHeader(TELEMETRY_TRACE_ID_HEADER, traceId);
  correlationStorage.run({ correlationId, traceId }, next);
}
