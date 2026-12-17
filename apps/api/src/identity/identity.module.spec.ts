// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'reflect-metadata';

import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { IdentityModule } from './identity.module';
import {
  SECURE_SESSION_TOKEN_FACTORY,
  SESSION_CLOCK,
  SESSION_ID_FACTORY,
  SESSION_TOKEN_FACTORY,
  SessionService,
  SYSTEM_CLOCK,
  UUID_V7_ID_FACTORY,
} from './session.service';

describe('identity module wiring', () => {
  let application: INestApplicationContext | undefined;

  afterEach(async () => {
    await application?.close();
    vi.unstubAllEnvs();
  });

  it('boots with explicit production session factories', async () => {
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://forgeops:forgeops_test_only@127.0.0.1:5432/forgeops?schema=public',
    );

    application = await NestFactory.createApplicationContext(IdentityModule, {
      logger: false,
    });

    expect(application.get(SessionService)).toBeInstanceOf(SessionService);
    expect(application.get(SESSION_CLOCK)).toBe(SYSTEM_CLOCK);
    expect(application.get(SESSION_ID_FACTORY)).toBe(UUID_V7_ID_FACTORY);
    expect(application.get(SESSION_TOKEN_FACTORY)).toBe(SECURE_SESSION_TOKEN_FACTORY);
  });
});
