// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, tap, type Observable } from 'rxjs';
import type { Request, Response } from 'express';

import {
  currentCorrelationId,
  currentSpanId,
  currentTraceId,
} from '../correlation/correlation-context';
import { requestPathForTelemetry } from '../observability/secret-safe';
import { getTelemetryRuntime } from '../observability/telemetry.runtime';

export interface RequestLogLine {
  event: 'http_request';
  correlationId: string | null;
  traceId: string | null;
  spanId: string | null;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
}

@Injectable()
export class RequestLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('http');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const startedAt = Date.now();
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const path = requestPathForTelemetry(request.route?.path, request.baseUrl);
    const telemetry = getTelemetryRuntime();
    const span = telemetry.startSpan('http.server', {
      method: request.method,
      path,
    });
    let emitted = false;

    const emit = (statusCode: number): void => {
      if (emitted) {
        return;
      }
      emitted = true;
      const durationMs = Date.now() - startedAt;
      const line: RequestLogLine = {
        event: 'http_request',
        correlationId: currentCorrelationId(),
        traceId: currentTraceId(),
        spanId: currentSpanId(),
        method: request.method,
        path,
        statusCode,
        durationMs,
      };

      this.logger.log(JSON.stringify(line));
      telemetry.increment('forgeops.http.requests', 1, {
        method: line.method,
        path: line.path,
        statusCode,
      });
      if (statusCode >= 400) {
        telemetry.increment('forgeops.http.errors', 1, {
          method: line.method,
          path: line.path,
          statusCode,
        });
      }
      telemetry.record('forgeops.http.duration_ms', durationMs, 'histogram', {
        method: line.method,
        path: line.path,
        statusCode,
      });
      telemetry.log('http_request', {
        method: line.method,
        path: line.path,
        statusCode,
        durationMs,
      });
      span.end(statusCode >= 500 ? 'ERROR' : 'OK', { statusCode, durationMs });
    };

    return next.handle().pipe(
      tap(() => emit(response.statusCode)),
      catchError((error: unknown) => {
        emit(error instanceof HttpException ? error.getStatus() : 500);
        throw error;
      }),
    );
  }
}
