// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaAiCitationResolver } from '../../src/ai/ai-citation.resolver';
import { DeterministicAiRetrievalRanker } from '../../src/ai/ai-retrieval.ranker';
import { AiRetrievalService } from '../../src/ai/ai-retrieval.service';
import { PrismaAiRetrievalStore } from '../../src/ai/prisma-ai-retrieval.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';

const describeWithDatabase = process.env['DATABASE_URL'] ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-000000000099',
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

let prisma: PrismaService;
let retrieval: AiRetrievalService;

beforeAll(() => {
  prisma = new PrismaService();
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  retrieval = new AiRetrievalService(
    new PrismaAiRetrievalStore(prisma),
    new DeterministicAiRetrievalRanker(),
    new PrismaAiCitationResolver(prisma, policy),
    policy,
    { enabled: true, controlledDataAdmitted: false },
  );
});

afterAll(async () => {
  await prisma?.$disconnect();
});

describeWithDatabase('M3.2: production retrieval store', () => {
  it('returns the current immutable snapshot and a citation the caller can open', async () => {
    const workItem = await prisma.workItem.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        securityClassification: 'UNCONTROLLED',
      },
      select: { id: true, title: true, version: true },
      orderBy: { id: 'asc' },
    });
    const snapshot = await prisma.workItemVersionSnapshot.findUniqueOrThrow({
      where: {
        organizationId_workItemId_version: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          workItemId: workItem.id,
          version: workItem.version,
        },
      },
      select: { id: true },
    });

    const result = await retrieval.retrieve(principal, {
      q: workItem.title,
      kinds: ['WORK_ITEM'],
      limit: 50,
    });
    const returned = result.items.find((item) => item.recordId === workItem.id);

    expect(result.availability).toBe('READY');
    expect(returned).toMatchObject({
      recordKind: 'WORK_ITEM',
      recordId: workItem.id,
      revisionId: snapshot.id,
    });
    expect(result.citations).toContainEqual({
      recordKind: 'WORK_ITEM',
      recordId: workItem.id,
      revisionId: snapshot.id,
    });
  });

  it('returns only static rebuilding state for an organization without retrieval readiness', async () => {
    const otherOrganizationPrincipal = {
      ...principal,
      organizationId: '0190f000-0000-7000-8000-000000000098',
    };

    await expect(
      retrieval.retrieve(otherOrganizationPrincipal, {
        q: 'synthetic',
        kinds: ['WORK_ITEM'],
      }),
    ).resolves.toMatchObject({
      organizationId: otherOrganizationPrincipal.organizationId,
      availability: 'REBUILDING',
      items: [],
      citations: [],
      total: 0,
    });
  });
});
