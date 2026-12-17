// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import type { AddressInfo } from 'node:net';

import type { INestApplication, LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  SYNTHETIC_ADMIN_EMAIL,
  SYNTHETIC_ENGINEER_PERSON_ID,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_IDS,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../src/app.module';
import { correlationMiddleware } from '../../src/common/correlation/correlation.middleware';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';

const correlationId = `integration-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const capturedLogLines: string[] = [];

const capturingLogger: LoggerService = {
  log(message: unknown) {
    capturedLogLines.push(String(message));
  },
  error(message: unknown) {
    capturedLogLines.push(String(message));
  },
  warn(message: unknown) {
    capturedLogLines.push(String(message));
  },
};

let app: INestApplication;
let baseUrl: string;
let prisma: PrismaService;

beforeAll(async () => {
  process.env['FORGEOPS_CREDENTIALS_ENABLED'] = 'true';

  app = await NestFactory.create(AppModule, {
    logger: capturingLogger,
  });
  app.use(correlationMiddleware);
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');

  const address = app.getHttpServer().address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
  prisma = new PrismaService();
}, 60_000);

afterAll(async () => {
  await prisma.roleAssignment.deleteMany({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      personId: SYNTHETIC_ENGINEER_PERSON_ID,
      roleId: SYNTHETIC_ROLE_IDS.EXECUTIVE,
    },
  });
  await prisma.$disconnect();
  await app.close();
});

describe("M0.3: a request's correlation ID appears in the API log, the activity event, and the response header", () => {
  it('carries one identifier across all three records for an audited mutation', async () => {
    const login = await fetch(`${baseUrl}/auth/credentials/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: SYNTHETIC_ADMIN_EMAIL,
        password: process.env['FORGEOPS_SEED_ADMIN_PASSWORD'] ?? 'synthetic-only-change-me',
      }),
    });

    expect(login.status).toBe(201);
    const sessionCookie = login.headers.get('set-cookie')?.split(';')[0];
    expect(sessionCookie).toBeTruthy();

    const response = await fetch(`${baseUrl}/directory/role-assignments`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: sessionCookie as string,
        'x-correlation-id': correlationId,
      },
      body: JSON.stringify({
        personId: SYNTHETIC_ENGINEER_PERSON_ID,
        roleId: SYNTHETIC_ROLE_IDS.EXECUTIVE,
      }),
    });

    expect(response.status).toBe(201);

    // 1. The response header echoes the inbound identifier.
    expect(response.headers.get('x-correlation-id')).toBe(correlationId);

    // 2. The activity event recorded in the database carries it.
    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        correlationId,
      },
    });
    expect(event).toMatchObject({
      action: 'directory.role_assignment.assign',
      objectType: 'RoleAssignment',
    });

    // 3. The structured API log line carries it.
    const logLine = capturedLogLines
      .map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .find((line) => line?.['correlationId'] === correlationId);
    expect(logLine).toMatchObject({
      event: 'http_request',
      method: 'POST',
      statusCode: 201,
    });
  }, 30_000);

  it('assigns a fresh identifier when the inbound header is malformed', async () => {
    const response = await fetch(`${baseUrl}/health/live`, {
      headers: {
        'x-correlation-id': 'not valid!',
      },
    });

    const assigned = response.headers.get('x-correlation-id');
    expect(response.status).toBe(200);
    expect(assigned).toBeTruthy();
    expect(assigned).not.toBe('not valid!');
  });
});
