// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'reflect-metadata';

import type { AddressInfo } from 'node:net';

import { Body, Controller, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiErrorSchema } from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { correlationMiddleware } from '../correlation/correlation.middleware';
import { ForgeOpsExceptionFilter } from './forgeops-exception.filter';
import { API_JSON_BODY_LIMIT_BYTES, configureJsonBodyParser } from './json-body-parser';

const CORRELATION_ID = '0190f000-0000-7000-8000-000000000099';
const EMPTY_PAYLOAD_BODY_BYTES = Buffer.byteLength(JSON.stringify({ payload: '' }));
let handledBodies = 0;

@Controller('body-limit')
class JsonBodyLimitTestController {
  @Post()
  handle(@Body() body: Record<string, unknown>): { payloadLength: number } {
    handledBodies += 1;
    return {
      payloadLength: typeof body['payload'] === 'string' ? body['payload'].length : -1,
    };
  }
}

@Module({ controllers: [JsonBodyLimitTestController] })
// Nest modules use class-level metadata and intentionally need no class members.
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
class JsonBodyLimitTestModule {}

describe('API JSON body parser boundary', () => {
  let app: NestExpressApplication;
  let endpoint: string;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(JsonBodyLimitTestModule, {
      abortOnError: true,
      bodyParser: false,
      logger: false,
    });
    app.use(correlationMiddleware);
    configureJsonBodyParser(app);
    app.useGlobalFilters(new ForgeOpsExceptionFilter());
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as AddressInfo;
    endpoint = `http://127.0.0.1:${address.port}/body-limit`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('admits a valid JSON body above the parser default and at or below 1 MiB', async () => {
    const payload = 'x'.repeat(API_JSON_BODY_LIMIT_BYTES - EMPTY_PAYLOAD_BODY_BYTES);
    const requestBody = JSON.stringify({ payload });

    expect(Buffer.byteLength(requestBody)).toBeGreaterThan(100 * 1024);
    expect(Buffer.byteLength(requestBody)).toBe(API_JSON_BODY_LIMIT_BYTES);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: requestBody,
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ payloadLength: payload.length });
    expect(handledBodies).toBe(1);
  });

  it('rejects JSON above 1 MiB with a typed 413 before reaching the handler', async () => {
    const requestBody = JSON.stringify({
      payload: 'x'.repeat(API_JSON_BODY_LIMIT_BYTES - EMPTY_PAYLOAD_BODY_BYTES + 1),
    });
    expect(Buffer.byteLength(requestBody)).toBe(API_JSON_BODY_LIMIT_BYTES + 1);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-correlation-id': CORRELATION_ID,
      },
      body: requestBody,
    });

    expect(response.status).toBe(413);
    const body = ApiErrorSchema.parse(await response.json());
    expect(body).toEqual({
      statusCode: 413,
      code: 'BAD_REQUEST',
      message: 'The JSON request body exceeds the 1 MiB limit.',
      correlationId: CORRELATION_ID,
    });
    expect(handledBodies).toBe(1);
  });
});
