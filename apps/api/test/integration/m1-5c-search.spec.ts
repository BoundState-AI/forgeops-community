// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type SearchQuery,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { Prisma, PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaSearchStore } from '../../src/search/prisma-search.store';
import { SearchService } from '../../src/search/search.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import { WorkService } from '../../src/work/work.service';

const describeM15c = process.env['DATABASE_URL'] ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const marker = `m15c-${randomUUID().replace(/-/g, '').slice(0, 12)}`;

const engineer: AuthenticatedPrincipal = {
  organizationId,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const otherOrganizationPrincipal: AuthenticatedPrincipal = {
  ...engineer,
  organizationId: '0190f000-0000-7000-8000-000000000002',
};

let prisma: PrismaService;
let work: WorkService;
let search: SearchService;

beforeAll(() => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  work = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
  );
  search = new SearchService(new PrismaSearchStore(prisma), policy);
}, 60_000);

afterAll(async () => {
  await prisma?.$disconnect();
}, 60_000);

async function createFixture(title: string, description: string) {
  return work.create(engineer, {
    title: `${marker} ${title}`,
    description,
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
    initialState: 'SUBMITTED',
  });
}

describeM15c('M1.5c: search is bounded, tenant-scoped, and fail-closed', () => {
  it('M1.5c: keyword search finds matching work records', async () => {
    const first = await createFixture(
      'Thermal qualification evidence',
      'The thermal qualification evidence package is waiting for review.',
    );
    const second = await createFixture(
      'Thermal controls',
      'Qualification evidence is collected after the controls check.',
    );

    const result = await search.query(engineer, {
      q: `${marker} qualification evidence`,
      mode: 'KEYWORD',
      limit: 1,
      offset: 0,
    });

    expect(result.indexStatus).toBe('READY');
    expect(result.total).toBeGreaterThanOrEqual(2);
    expect(result.items).toHaveLength(1);
    expect([first.id, second.id]).toContain(result.items[0]?.id);
    expect(result.items[0]?.organizationId).toBe(organizationId);
    expect(result.hasMore).toBe(true);
  });

  it('M1.5c: exact phrase search does not treat separated words as a phrase', async () => {
    const first = await createFixture(
      'Phrase anchor',
      'Quasar qualification evidence is the exact phrase fixture.',
    );
    await createFixture(
      'Phrase separator',
      'Quasar controls are checked before qualification evidence is recorded.',
    );

    const result = await search.query(engineer, {
      q: 'quasar qualification',
      mode: 'PHRASE',
      limit: 25,
      offset: 0,
    });

    expect(result.items.some((item) => item.id === first.id)).toBe(true);
    expect(result.items.every((item) => item.title.includes('Phrase anchor'))).toBe(true);
  });

  it('M1.5c: metadata filters narrow the same permission-filtered result set', async () => {
    const item = await createFixture(
      'Filterable qualification record',
      'The filter marker is unique to this work item.',
    );

    const query: SearchQuery = {
      q: marker,
      mode: 'KEYWORD',
      projectId: SYNTHETIC_PROJECT_ID,
      state: 'SUBMITTED',
      type: 'TASK',
      limit: 25,
      offset: 0,
    };
    const result = await search.query(engineer, query);

    expect(result.items.some((candidate) => candidate.id === item.id)).toBe(true);
    expect(result.items.every((candidate) => candidate.projectId === SYNTHETIC_PROJECT_ID)).toBe(
      true,
    );
    expect(result.items.every((candidate) => candidate.state === 'SUBMITTED')).toBe(true);
  });

  it('M1.5c: search cannot cross an organization boundary', async () => {
    const result = await search.query(otherOrganizationPrincipal, {
      q: marker,
      mode: 'KEYWORD',
      limit: 25,
      offset: 0,
    });

    expect(result.organizationId).toBe(otherOrganizationPrincipal.organizationId);
    expect(result.items).toEqual([]);
    expect(result.indexStatus).toBe('REBUILDING');
  });

  it('M1.5c: rebuilding or stale-permission indexes fail closed with visible status', async () => {
    await prisma.searchIndexState.update({
      where: { organizationId },
      data: { status: 'REBUILDING' },
    });

    try {
      const rebuilding = await search.query(engineer, {
        q: marker,
        mode: 'KEYWORD',
        limit: 25,
        offset: 0,
      });
      expect(rebuilding).toMatchObject({ indexStatus: 'REBUILDING', items: [], total: 0 });
    } finally {
      await prisma.searchIndexState.update({
        where: { organizationId },
        data: { status: 'READY' },
      });
    }

    await prisma.searchIndexState.update({
      where: { organizationId },
      data: { permissionVersion: 2 },
    });

    try {
      const stale = await search.query(engineer, {
        q: marker,
        mode: 'KEYWORD',
        limit: 25,
        offset: 0,
      });
      expect(stale).toMatchObject({ indexStatus: 'REBUILDING', items: [], total: 0 });
    } finally {
      await prisma.searchIndexState.update({
        where: { organizationId },
        data: { permissionVersion: 1 },
      });
    }
  });

  it('M1.5c: an orphaned project reference fails closed instead of skewing the page count', async () => {
    const item = await createFixture(
      'Project boundary fixture',
      'This record verifies that rows and counts share the same project boundary.',
    );
    const missingProjectId = randomUUID();

    await prisma.$executeRaw(
      Prisma.sql`
        UPDATE "search_documents"
           SET "project_id" = ${missingProjectId}::uuid
         WHERE "organization_id" = ${organizationId}::uuid
           AND "record_type" = 'WORK_ITEM'
           AND "record_id" = ${item.id}::uuid
      `,
    );

    try {
      const result = await search.query(engineer, {
        q: 'Project boundary fixture',
        mode: 'KEYWORD',
        limit: 25,
        offset: 0,
      });

      expect(result).toMatchObject({ indexStatus: 'REBUILDING', items: [], total: 0 });
      expect(result.hasMore).toBe(false);
    } finally {
      await prisma.$executeRaw(
        Prisma.sql`
          UPDATE "search_documents"
             SET "project_id" = ${SYNTHETIC_PROJECT_ID}::uuid
           WHERE "organization_id" = ${organizationId}::uuid
             AND "record_type" = 'WORK_ITEM'
             AND "record_id" = ${item.id}::uuid
        `,
      );
    }
  });
});
