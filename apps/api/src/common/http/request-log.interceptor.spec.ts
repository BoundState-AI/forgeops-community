// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { BadRequestException, Logger, type ExecutionContext } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { correlationStorage } from '../correlation/correlation-context';
import { RequestLogInterceptor } from './request-log.interceptor';

const correlationId = '0190f000-0000-7000-8000-000000000099';

function makeContext(
  statusCode: number,
  originalUrl?: string,
  routePath = '/api/v1/directory/role-assignments',
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'POST',
        originalUrl,
        url: '/api/v1/directory/role-assignments',
        baseUrl: '',
        route: { path: routePath },
      }),
      getResponse: () => ({
        statusCode,
      }),
      getNext: vi.fn(),
    }),
  } as unknown as ExecutionContext;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("M0.3: a request's correlation ID appears in the API log", () => {
  it('emits one structured line carrying the ambient correlation identifier', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const interceptor = new RequestLogInterceptor();

    await correlationStorage.run({ correlationId }, () =>
      firstValueFrom(
        interceptor.intercept(makeContext(201, '/api/v1/directory/role-assignments'), {
          handle: () => of('created'),
        }),
      ),
    );

    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.parse(log.mock.calls[0]?.[0] as string) as Record<string, unknown>;
    expect(line).toMatchObject({
      event: 'http_request',
      correlationId,
      method: 'POST',
      path: '/api/v1/directory/role-assignments',
      statusCode: 201,
    });
    expect(typeof line['durationMs']).toBe('number');
    expect(line['traceId']).toBe(correlationId);
    expect(line['spanId']).toEqual(expect.any(String));
    expect(line['spanId']).not.toBe(correlationId);
  });

  it('strips query strings so search text and tokens never enter the request log', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const interceptor = new RequestLogInterceptor();

    await firstValueFrom(
      interceptor.intercept(
        makeContext(200, '/api/v1/search?q=secret-customer-text&token=abc', '/api/v1/search'),
        {
          handle: () => of('ok'),
        },
      ),
    );

    const line = JSON.parse(log.mock.calls[0]?.[0] as string) as Record<string, unknown>;
    expect(line['path']).toBe('/api/v1/search');
    expect(JSON.stringify(line)).not.toContain('secret-customer-text');
    expect(JSON.stringify(line)).not.toContain('token=abc');
  });

  it('logs a route template rather than customer-associated path values', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const interceptor = new RequestLogInterceptor();

    await firstValueFrom(
      interceptor.intercept(
        makeContext(
          200,
          '/api/v1/projects/0190f000-0000-7000-8000-000000000777',
          '/api/v1/projects/:projectId',
        ),
        { handle: () => of('ok') },
      ),
    );

    const line = JSON.parse(log.mock.calls[0]?.[0] as string) as Record<string, unknown>;
    expect(line['path']).toBe('/api/v1/projects/:projectId');
    expect(JSON.stringify(line)).not.toContain('0190f000-0000-7000-8000-000000000777');
  });

  it('logs the failure status and rethrows when the handler errors', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const interceptor = new RequestLogInterceptor();

    await expect(
      firstValueFrom(
        interceptor.intercept(makeContext(200), {
          handle: () => throwError(() => new BadRequestException('Invalid request.')),
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      firstValueFrom(
        interceptor.intercept(makeContext(200), {
          handle: () => throwError(() => new Error('unexpected fault')),
        }),
      ),
    ).rejects.toThrow('unexpected fault');

    const badRequestLine = JSON.parse(log.mock.calls[0]?.[0] as string) as Record<string, unknown>;
    const faultLine = JSON.parse(log.mock.calls[1]?.[0] as string) as Record<string, unknown>;
    expect(badRequestLine['statusCode']).toBe(400);
    expect(badRequestLine['correlationId']).toBeNull();
    expect(badRequestLine['path']).toBe('/api/v1/directory/role-assignments');
    expect(faultLine['statusCode']).toBe(500);
  });
});
