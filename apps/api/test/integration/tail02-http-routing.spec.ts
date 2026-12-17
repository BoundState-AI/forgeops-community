// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  SourceCanonicalizationCollectionSchema,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../src/app.module';
import { correlationMiddleware } from '../../src/common/correlation/correlation.middleware';
import { ForgeOpsExceptionFilter } from '../../src/common/http/forgeops-exception.filter';
import { sameOriginMiddleware } from '../../src/common/http/same-origin.middleware';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';

describe('TAIL-02 full application HTTP route precedence', () => {
  let app: NestExpressApplication | undefined;
  let baseUrl: string;
  let cookie: string;
  let sessionId: string | undefined;

  beforeAll(async () => {
    if (process.env['FORGEOPS_TEST_DATABASE_DISPOSABLE'] !== 'true') {
      throw new Error('TAIL-02 HTTP routing requires an explicitly disposable database.');
    }
    vi.stubEnv('FORGEOPS_CREDENTIALS_ENABLED', 'true');
    vi.stubEnv('FORGEOPS_NOTIFICATIONS_WORKER_ENABLED', 'false');
    app = await NestFactory.create<NestExpressApplication>(AppModule, {
      abortOnError: true,
      bodyParser: false,
      logger: false,
    });
    app.use(correlationMiddleware);
    app.use(sameOriginMiddleware);
    app.useBodyParser('json');
    app.useGlobalFilters(new ForgeOpsExceptionFilter());
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    const login = await fetch(`${baseUrl}/auth/credentials/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.email,
        password: process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me',
      }),
    });
    expect(login.status).toBe(201);
    const principal = (await login.json()) as { sessionId: string };
    sessionId = principal.sessionId;
    const issuedCookie = login.headers.get('set-cookie')?.split(';')[0];
    if (!issuedCookie) throw new Error('The actual synthetic login must issue a session cookie.');
    cookie = issuedCookie;
  }, 60_000);

  afterAll(async () => {
    try {
      if (app && sessionId) {
        await app.get(PrismaService).authSession.update({
          where: { id: sessionId },
          data: { revokedAt: new Date() },
        });
      }
    } finally {
      try {
        await app?.close();
      } finally {
        vi.unstubAllEnvs();
      }
    }
  }, 60_000);

  it('dispatches the literal canonicalizations collection, not the source-ID detail handler', async () => {
    const response = await fetch(
      `${baseUrl}/projects/${SYNTHETIC_PROJECT_ID}/source-intakes/canonicalizations`,
      { headers: { cookie } },
    );
    const body: unknown = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    expect(SourceCanonicalizationCollectionSchema.parse(body)).toMatchObject({
      items: expect.any(Array),
      complete: expect.any(Boolean),
    });
  });

  it('retains authentication and ordinary UUID detail dispatch', async () => {
    const collectionPath = `${baseUrl}/projects/${SYNTHETIC_PROJECT_ID}/source-intakes`;
    const unauthenticated = await fetch(`${collectionPath}/canonicalizations`);
    expect(unauthenticated.status).toBe(401);
    const missingSource = await fetch(`${collectionPath}/${randomUUID()}`, {
      headers: { cookie },
    });
    expect(missingSource.status).toBe(404);
    const malformedSource = await fetch(`${collectionPath}/not-a-uuid`, {
      headers: { cookie },
    });
    expect(malformedSource.status).toBe(422);
  });
});
