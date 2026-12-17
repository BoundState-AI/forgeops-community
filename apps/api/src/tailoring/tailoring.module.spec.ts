// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'reflect-metadata';

import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExtractionService } from './extraction.service';
import { ORACLE_EXTRACTION_PROVIDER } from './oracle-extraction.provider';
import { PrismaTailoringStore } from './prisma-tailoring.store';
import { PrismaTailoringAssistantStore } from './prisma-tailoring-assistant.store';
import {
  OpenAITailoringAssistantProvider,
  TAILORING_ASSISTANT_PROVIDER,
} from './tailoring-assistant.provider';
import { TailoringAssistantService } from './tailoring-assistant.service';
import { TailoringModule } from './tailoring.module';
import { TailoringService } from './tailoring.service';

describe('tailoring module wiring', () => {
  let application: INestApplicationContext | undefined;

  afterEach(async () => {
    await application?.close();
    vi.unstubAllEnvs();
  });

  it('resolves the concrete Prisma store through Nest dependency injection', async () => {
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://forgeops:forgeops_test_only@127.0.0.1:5432/forgeops?schema=public',
    );
    vi.stubEnv('FORGEOPS_TAILORING_ASSISTANT_PROVIDER', 'openai');

    application = await NestFactory.createApplicationContext(TailoringModule, {
      logger: false,
    });

    expect(application.get(PrismaTailoringStore)).toBeInstanceOf(PrismaTailoringStore);
    expect(application.get(PrismaTailoringAssistantStore)).toBeInstanceOf(
      PrismaTailoringAssistantStore,
    );
    expect(application.get(TAILORING_ASSISTANT_PROVIDER)).toBeInstanceOf(
      OpenAITailoringAssistantProvider,
    );
    expect(application.get(TailoringAssistantService)).toBeInstanceOf(TailoringAssistantService);
    expect(application.get(TailoringService)).toBeInstanceOf(TailoringService);
    expect(application.get(ExtractionService)).toBeInstanceOf(ExtractionService);
    expect(application.get(ORACLE_EXTRACTION_PROVIDER)).toBeDefined();
  });
});
