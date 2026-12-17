// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
  type ArgumentsHost,
} from '@nestjs/common';
import { ApiErrorSchema } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { correlationStorage } from '../correlation/correlation-context';
import { ForgeOpsError } from './forgeops-error';
import { ForgeOpsExceptionFilter } from './forgeops-exception.filter';

const correlationId = '0190f000-0000-7000-8000-000000000099';

function makeHost() {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: vi.fn(),
      getNext: vi.fn(),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('M1.1: every failure leaves the API in one consistent error shape', () => {
  it('renders a typed contract rejection with its code, details and correlation identifier', () => {
    const { host, status, json } = makeHost();

    correlationStorage.run({ correlationId }, () => {
      new ForgeOpsExceptionFilter().catch(
        new ForgeOpsError(
          'TRANSITION_NOT_ALLOWED',
          'A work item cannot move from DRAFT to CLOSED.',
          {
            fromState: 'DRAFT',
            toState: 'CLOSED',
          },
        ),
        host,
      );
    });

    expect(status).toHaveBeenCalledWith(409);
    const body = json.mock.calls[0]?.[0] as unknown;
    expect(ApiErrorSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({
      statusCode: 409,
      code: 'TRANSITION_NOT_ALLOWED',
      correlationId,
      details: { fromState: 'DRAFT', toState: 'CLOSED' },
    });
  });

  it('omits the details key when a typed error carries none', () => {
    const { host, json } = makeHost();

    new ForgeOpsExceptionFilter().catch(new ForgeOpsError('NOT_FOUND', 'Gone.'), host);

    const body = json.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(body['correlationId']).toBeNull();
    expect(body).not.toHaveProperty('details');
  });

  it('maps framework exceptions onto the same shape', () => {
    const { host, status, json } = makeHost();
    const filter = new ForgeOpsExceptionFilter();

    filter.catch(new BadRequestException('Invalid request.'), host);
    expect(status).toHaveBeenCalledWith(400);
    expect(json.mock.calls[0]?.[0]).toMatchObject({ code: 'BAD_REQUEST' });

    filter.catch(new NotFoundException('Missing.'), host);
    expect(json.mock.calls[1]?.[0]).toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });
  });

  it.each([
    {
      exception: new UnauthorizedException('Authentication required.'),
      statusCode: 401,
      code: 'UNAUTHENTICATED',
    },
    { exception: new ForbiddenException('Not permitted.'), statusCode: 403, code: 'FORBIDDEN' },
    { exception: new NotFoundException('Unavailable.'), statusCode: 404, code: 'NOT_FOUND' },
    { exception: new ConflictException('Stale version.'), statusCode: 409, code: 'CONFLICT' },
    {
      exception: new UnprocessableEntityException('Invalid request.'),
      statusCode: 422,
      code: 'VALIDATION',
    },
  ])(
    'maps expected client failures onto status $statusCode and code $code',
    ({ exception, statusCode, code }) => {
      const { host, status, json } = makeHost();

      new ForgeOpsExceptionFilter().catch(exception, host);

      expect(status).toHaveBeenCalledWith(statusCode);
      expect(json.mock.calls[0]?.[0]).toMatchObject({ statusCode, code });
    },
  );

  it('maps dependency outages to a sanitized retryable 503', () => {
    const { host, status, json } = makeHost();

    new ForgeOpsExceptionFilter().catch(
      new ServiceUnavailableException('postgres://user:secret@host/db'),
      host,
    );

    expect(status).toHaveBeenCalledWith(503);
    const body = json.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(body).toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'A required service is temporarily unavailable.',
    });
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('normalizes parser payload-limit failures into a typed and sanitized 413', () => {
    const { host, status, json } = makeHost();

    correlationStorage.run({ correlationId }, () => {
      new ForgeOpsExceptionFilter().catch(
        Object.assign(new Error('request entity too large: internal parser detail'), {
          status: HttpStatus.PAYLOAD_TOO_LARGE,
          statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
          type: 'entity.too.large',
        }),
        host,
      );
    });

    expect(status).toHaveBeenCalledWith(HttpStatus.PAYLOAD_TOO_LARGE);
    const body = json.mock.calls[0]?.[0] as unknown;
    expect(ApiErrorSchema.safeParse(body).success).toBe(true);
    expect(body).toEqual({
      statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
      code: 'BAD_REQUEST',
      message: 'The JSON request body exceeds the 1 MiB limit.',
      correlationId,
    });
    expect(JSON.stringify(body)).not.toContain('internal parser detail');
  });

  it('classifies database connectivity failures as sanitized 503 responses', () => {
    const { host, status, json } = makeHost();

    new ForgeOpsExceptionFilter().catch(
      Object.assign(new Error('connect ECONNREFUSED postgres://user:secret@host/db'), {
        code: 'P1001',
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(503);
    expect(json.mock.calls[0]?.[0]).toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
    expect(JSON.stringify(json.mock.calls[0]?.[0])).not.toContain('secret');
  });

  it('reports an unexpected failure without leaking its message', () => {
    const { host, status, json } = makeHost();

    new ForgeOpsExceptionFilter().catch(
      new Error('connection string postgres://user:secret@host/db'),
      host,
    );

    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(body['code']).toBe('INTERNAL');
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('sanitizes framework and typed 500 failures, including details', () => {
    const filter = new ForgeOpsExceptionFilter();
    const framework = makeHost();
    const typed = makeHost();

    filter.catch(
      new InternalServerErrorException('postgres://user:secret@host/db'),
      framework.host,
    );
    filter.catch(
      new ForgeOpsError('INTERNAL', 'postgres://user:secret@host/db', {
        connection: 'postgres://user:secret@host/db',
      }),
      typed.host,
    );

    for (const body of [framework.json.mock.calls[0]?.[0], typed.json.mock.calls[0]?.[0]]) {
      expect(body).toMatchObject({
        statusCode: 500,
        code: 'INTERNAL',
        message: 'The request could not be completed.',
      });
      expect(body).not.toHaveProperty('details');
      expect(JSON.stringify(body)).not.toContain('secret');
    }
  });

  it('falls back to INTERNAL for an unmapped HTTP status', () => {
    const { host, status, json } = makeHost();

    new ForgeOpsExceptionFilter().catch(new HttpException('I am a teapot', 418), host);

    expect(status).toHaveBeenCalledWith(418);
    expect(json.mock.calls[0]?.[0]).toMatchObject({ statusCode: 418, code: 'INTERNAL' });
  });
});
