// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaEvidenceStore } from './prisma-evidence.store';

describe('Prisma evidence bounded trace reads', () => {
  it('loads direct subjects and relationship-referenced objects in one tenant scope', async () => {
    const organizationId = '0190f000-0000-7000-8000-000000000001';
    const subjectId = '0190f000-0000-7000-8000-000000000002';
    const recordId = '0190f000-0000-7000-8000-000000000003';
    const bundleId = '0190f000-0000-7000-8000-000000000004';
    const personId = '0190f000-0000-7000-8000-000000000005';
    const capturedAt = new Date('2026-08-15T00:00:00.000Z');
    const recordFindMany = vi.fn().mockResolvedValue([
      {
        id: recordId,
        organizationId,
        kind: 'Synthetic result',
        contentHash: 'a'.repeat(64),
        originatingSystem: 'Synthetic harness',
        dataReference: 'synthetic://result',
        validityConditions: null,
        capturedAt,
        capturedByPersonId: personId,
        linkedRequirementId: subjectId,
        linkedWorkItemId: null,
      },
    ]);
    const bundleFindMany = vi.fn().mockResolvedValue([
      {
        id: bundleId,
        organizationId,
        linkedRequirementId: null,
        linkedWorkItemId: subjectId,
        createdAt: capturedAt,
      },
    ]);
    const store = new PrismaEvidenceStore(
      {
        evidenceRecord: { findMany: recordFindMany },
        evidenceBundle: { findMany: bundleFindMany },
      } as unknown as PrismaService,
      {} as AuditService,
    );

    await expect(store.listTraceObjects(organizationId, [subjectId], [recordId])).resolves.toEqual({
      records: [expect.objectContaining({ id: recordId, linkedRequirementId: subjectId })],
      bundles: [expect.objectContaining({ id: bundleId, linkedWorkItemId: subjectId })],
    });
    expect(recordFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId,
          OR: [
            { id: { in: [recordId] } },
            { linkedRequirementId: { in: [subjectId] } },
            { linkedWorkItemId: { in: [subjectId] } },
          ],
        },
      }),
    );
  });
});
