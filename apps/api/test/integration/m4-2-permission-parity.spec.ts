// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaSearchStore } from '../../src/search/prisma-search.store';
import { SearchService } from '../../src/search/search.service';
import { M42_LEAK_QUERY, M42_RESTRICTED_ID } from '../../src/search/synthetic-search-corpus';

const describeWithDatabase = process.env['DATABASE_URL'] ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const viewer: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: randomUUID(),
  displayName: 'Synthetic Viewer',
  email: 'viewer@synthetic.invalid',
  roleKeys: [],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

let prisma: PrismaService;
let search: SearchService;

beforeAll(() => {
  if (!process.env['DATABASE_URL']) {
    return;
  }
  prisma = new PrismaService();
  search = new SearchService(
    new PrismaSearchStore(prisma),
    new PolicyService(DEFAULT_POLICY_ENGINE),
  );
});

afterAll(async () => {
  await prisma?.$disconnect();
});

describeWithDatabase('M4.2: live Prisma FTS leak parity', () => {
  it('keeps the viewer page unchanged when a restricted narrative row is present in search_documents', async () => {
    const leakDocumentId = randomUUID();
    const query = { q: M42_LEAK_QUERY, mode: 'KEYWORD' as const, limit: 25, offset: 0 };
    const withoutRestricted = await search.query(viewer, query);
    const index = await prisma.searchIndexState.findUniqueOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      select: { permissionVersion: true },
    });

    await prisma.searchDocument.create({
      data: {
        id: leakDocumentId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        recordType: 'NARRATIVE_DOCUMENT',
        recordId: M42_RESTRICTED_ID,
        permissionVersion: index.permissionVersion,
        displayId: 'NARR-942001',
        title: 'Restricted synthetic narrative',
        searchText: `Only this restricted record contains ${M42_LEAK_QUERY}.`,
        projectId: SYNTHETIC_PROJECT_ID,
        sourceUpdatedAt: new Date('2026-08-16T00:00:00.000Z'),
      },
    });

    try {
      const withRestricted = await search.query(viewer, query);
      expect(withRestricted).toEqual(withoutRestricted);
      expect(JSON.stringify(withRestricted)).not.toContain(M42_RESTRICTED_ID);
      expect(JSON.stringify(withRestricted)).not.toContain(leakDocumentId);
      expect(withRestricted.items.every((item) => item.recordType === 'WORK_ITEM')).toBe(true);
    } finally {
      await prisma.searchDocument.delete({ where: { id: leakDocumentId } });
    }
  });
});
