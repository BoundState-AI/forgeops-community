// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaRelationshipsStore } from './prisma-relationships.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SOURCE_ID = '0190f000-0000-7000-8000-000000000003';
const TARGET_ID = '0190f000-0000-7000-8000-000000000004';

function createInput() {
  return {
    organizationId: ORGANIZATION_ID,
    type: 'RELATES_TO' as const,
    source: { objectType: 'WorkItem' as const, objectId: SOURCE_ID, revision: null },
    target: { objectType: 'WorkItem' as const, objectId: TARGET_ID, revision: null },
    createdByPersonId: PERSON_ID,
    actorSessionId: null,
    validFrom: new Date('2026-08-16T00:00:00.000Z'),
    validTo: null,
    confidence: null,
    sourceRationale: null,
  };
}

describe('Prisma relationships bounded reads', () => {
  it('filters both endpoint directions inside the tenant query', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const store = new PrismaRelationshipsStore(
      { relationship: { findMany } } as unknown as PrismaService,
      {} as AuditService,
    );
    const organizationId = ORGANIZATION_ID;
    const endpointId = '0190f000-0000-7000-8000-000000000002';

    await expect(
      store.list(organizationId, { endpointIds: [endpointId, endpointId] }),
    ).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId,
          OR: [{ sourceObjectId: { in: [endpointId] } }, { targetObjectId: { in: [endpointId] } }],
        },
      }),
    );
  });

  it('maps canonical duplicate writes to a clean conflict', async () => {
    const store = new PrismaRelationshipsStore(
      {
        $transaction: vi.fn().mockRejectedValue({ code: 'P2002' }),
      } as unknown as PrismaService,
      {} as AuditService,
    );

    await expect(store.create(createInput())).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'The authoritative relationship already exists.',
    });
  });

  it('maps AI acceptance trigger rejections to a version conflict', async () => {
    const store = new PrismaRelationshipsStore(
      {
        $transaction: vi
          .fn()
          .mockRejectedValue(new Error('Relationship AI proposal citation is stale')),
      } as unknown as PrismaService,
      {} as AuditService,
    );

    await expect(store.create(createInput())).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'The relationship proposal is stale, invalid, or already dispositioned.',
    });
  });
});
