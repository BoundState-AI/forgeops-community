// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { describe, expect, it, vi } from 'vitest';

import { PrismaRisksStore } from './prisma-risks.store';
import type { RisksStore } from './risks.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const personId = '0190f000-0000-7000-8000-000000000003';
const riskId = '0190f000-0000-7000-8000-000000000004';
const predecessorRevisionId = '0190f000-0000-7000-8000-000000000005';
const timestamp = new Date('2026-08-15T12:00:00.000Z');

const createInput: Parameters<RisksStore['createRootAndFirstRevision']>[0] = {
  organizationId,
  projectId,
  createdByPersonId: personId,
  actorSessionId: null,
  title: 'Synthetic delivery risk',
  description: 'A synthetic dependency may miss its planned delivery window.',
  cause: 'Synthetic supplier delay',
  event: 'Synthetic component arrives late',
  consequence: 'Synthetic integration work is delayed',
  likelihood: 3,
  severity: 4,
  detectability: null,
  mitigationOwnerPersonId: personId,
  mitigationPlan: 'Track the synthetic delivery weekly.',
  residualLikelihood: 2,
  residualSeverity: 3,
  reviewDate: timestamp,
  state: 'OPEN',
  rationale: 'Initial synthetic risk assessment.',
  recordedByPersonId: personId,
};

function riskRow(id: string) {
  return {
    id,
    organizationId,
    projectId,
    displayId: 'RISK-000001',
    sequenceNumber: 1,
    createdByPersonId: personId,
    createdBySessionId: null,
    createdAt: timestamp,
    transactionId: 1n,
  };
}

function revisionRow(
  id: string,
  rootId: string,
  revisionNumber: number,
  predecessor: string | null,
) {
  return {
    id,
    organizationId,
    riskId: rootId,
    revisionNumber,
    title: createInput.title,
    description: createInput.description,
    cause: createInput.cause,
    event: createInput.event,
    consequence: createInput.consequence,
    likelihood: 3,
    severity: 4,
    detectability: null,
    riskScore: 12,
    mitigationOwnerPersonId: personId,
    mitigationPlan: createInput.mitigationPlan,
    residualLikelihood: 2,
    residualSeverity: 3,
    residualScore: 6,
    reviewDate: timestamp,
    state: 'OPEN' as const,
    rationale: createInput.rationale,
    recordedByPersonId: personId,
    recordedBySessionId: null,
    predecessorRevisionId: predecessor,
    createdAt: timestamp,
    transactionId: 1n,
  };
}

describe('Prisma risks store', () => {
  it('derives scores, allocates the sequence, and passes one transaction to both audits', async () => {
    const root = riskRow(riskId);
    const revision = revisionRow(predecessorRevisionId, riskId, 1, null);
    const transaction = {
      riskSequence: {
        upsert: vi.fn(),
        update: vi.fn().mockResolvedValue({ organizationId, nextValue: 2 }),
      },
      risk: { create: vi.fn().mockResolvedValue(root) },
      riskRevision: { create: vi.fn().mockResolvedValue(revision) },
    };
    const prisma = {
      $transaction: vi.fn(async (operation: (client: typeof transaction) => Promise<unknown>) =>
        operation(transaction),
      ),
    } as unknown as PrismaService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const store = new PrismaRisksStore(prisma, audit);

    await expect(store.createRootAndFirstRevision(createInput)).resolves.toMatchObject({
      risk: { displayId: 'RISK-000001' },
      revision: { riskScore: 12, residualScore: 6 },
    });

    expect(transaction.riskRevision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ riskScore: 12, residualScore: 6 }),
      }),
    );
    expect(audit.record).toHaveBeenCalledTimes(2);
    expect(audit.record).toHaveBeenNthCalledWith(1, transaction, expect.any(Object));
    expect(audit.record).toHaveBeenNthCalledWith(2, transaction, expect.any(Object));
  });

  it('locks the root and rejects a stale predecessor before writing', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ id: riskId }]);
    const create = vi.fn();
    const transaction = {
      $queryRaw: queryRaw,
      riskRevision: {
        findFirst: vi.fn().mockResolvedValue({
          id: predecessorRevisionId,
          revisionNumber: 2,
        }),
        create,
      },
    };
    const prisma = {
      $transaction: vi.fn(async (operation: (client: typeof transaction) => Promise<unknown>) =>
        operation(transaction),
      ),
    } as unknown as PrismaService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const store = new PrismaRisksStore(prisma, audit);

    await expect(
      store.appendRevision({
        ...createInput,
        riskId,
        expectedRevisionNumber: 2,
        predecessorRevisionId,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(queryRaw.mock.calls[0]?.[0].strings.join(' ')).toContain('FOR UPDATE');
    expect(create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('filters by the current revision state rather than historical state', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const store = new PrismaRisksStore(
      { risk: { findMany } } as unknown as PrismaService,
      { record: vi.fn() } as unknown as AuditService,
    );

    await store.listByProject(organizationId, projectId, 'CLOSED');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId,
          projectId,
          revisions: { some: { state: 'CLOSED', successor: null } },
        }),
      }),
    );
  });
});
