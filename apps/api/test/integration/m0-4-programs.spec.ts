// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROGRAM_ID,
  SYNTHETIC_PROJECT_ID,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';

let prisma: PrismaService;

beforeAll(() => {
  prisma = new PrismaService();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('M0.4: the seeded portfolio reads back organization-scoped', () => {
  it('returns the pilot-shaped project inside its program for the synthetic organization', async () => {
    const store = new PrismaProgramsStore(prisma);
    const portfolio = await store.portfolio(SYNTHETIC_ORGANIZATION_ID);

    const program = portfolio.programs.find(({ id }) => id === SYNTHETIC_PROGRAM_ID);

    expect(program).toBeDefined();
    expect(program?.organizationId).toBe(SYNTHETIC_ORGANIZATION_ID);
    expect(program?.projects.some(({ id }) => id === SYNTHETIC_PROJECT_ID)).toBe(true);
  });

  it('returns nothing for a foreign organization', async () => {
    const store = new PrismaProgramsStore(prisma);
    const portfolio = await store.portfolio('0190f000-0000-7000-8000-0000000000ff');

    expect(portfolio.programs).toEqual([]);
  });
});
