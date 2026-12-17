// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { describe, expect, it, vi } from 'vitest';

import { PrismaDecisionsStore } from './prisma-decisions.store';
import type { DecisionsStore } from './decisions.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const personId = '0190f000-0000-7000-8000-000000000003';
const ownerId = '0190f000-0000-7000-8000-000000000004';
const authorityId = '0190f000-0000-7000-8000-000000000005';
const consultedId = '0190f000-0000-7000-8000-000000000006';
const decisionId = '0190f000-0000-7000-8000-000000000007';
const predecessorRevisionId = '0190f000-0000-7000-8000-000000000008';
const proposalId = '0190f000-0000-7000-8000-000000000011';
const aiExecutionRecordId = '0190f000-0000-7000-8000-000000000012';
const timestamp = new Date('2026-08-15T12:00:00.000Z');

const createInput: Parameters<DecisionsStore['createRootAndFirstRevision']>[0] = {
  organizationId,
  projectId,
  createdByPersonId: personId,
  actorSessionId: null,
  question: 'Which synthetic route should the project use?',
  context: null,
  constraints: null,
  selectedOption: 'Route A',
  rationale: 'Route A minimizes synthetic integration risk.',
  evidenceSummary: null,
  dissentOrUncertainty: null,
  decisionOwnerPersonId: ownerId,
  decisionAuthorityPersonId: authorityId,
  decisionDate: timestamp,
  reconsiderationTrigger: null,
  reviewDate: null,
  recordedByPersonId: personId,
  alternatives: [{ label: 'Route A', description: null, selected: true }],
  consultedPersonIds: [consultedId],
};

function decisionRow(id: string) {
  return {
    id,
    organizationId,
    projectId,
    displayId: 'DEC-000001',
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
    decisionId: rootId,
    revisionNumber,
    question: createInput.question,
    context: null,
    constraints: null,
    selectedOption: createInput.selectedOption,
    rationale: createInput.rationale,
    evidenceSummary: null,
    dissentOrUncertainty: null,
    decisionOwnerPersonId: ownerId,
    decisionAuthorityPersonId: authorityId,
    decisionDate: timestamp,
    reconsiderationTrigger: null,
    reviewDate: null,
    recordedByPersonId: personId,
    recordedBySessionId: null,
    predecessorRevisionId: predecessor,
    originatingAiExecutionRecordId: null,
    originatingAiProposalId: null,
    createdAt: timestamp,
    transactionId: 1n,
  };
}

describe('Prisma decisions store', () => {
  it('allocates the display sequence and writes root, revision, children, and audits atomically', async () => {
    const root = decisionRow(decisionId);
    const revision = revisionRow(predecessorRevisionId, decisionId, 1, null);
    const transaction = {
      decisionSequence: {
        upsert: vi.fn(),
        update: vi.fn().mockResolvedValue({ organizationId, nextValue: 2 }),
      },
      decision: { create: vi.fn().mockResolvedValue(root) },
      decisionRevision: { create: vi.fn().mockResolvedValue(revision) },
      decisionAlternative: {
        create: vi
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ ...data, id: '0190f000-0000-7000-8000-000000000009' }),
          ),
      },
      decisionConsultedParticipant: {
        create: vi
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ ...data, id: '0190f000-0000-7000-8000-000000000010' }),
          ),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (operation: (client: typeof transaction) => Promise<unknown>) =>
        operation(transaction),
      ),
    } as unknown as PrismaService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const store = new PrismaDecisionsStore(prisma, audit);

    await expect(store.createRootAndFirstRevision(createInput)).resolves.toMatchObject({
      decision: { displayId: 'DEC-000001' },
      revision: { revisionNumber: 1 },
    });

    expect(transaction.decision.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ sequenceNumber: 1 }) }),
    );
    expect(audit.record).toHaveBeenCalledTimes(2);
    expect(audit.record).toHaveBeenNthCalledWith(1, transaction, expect.any(Object));
    expect(audit.record).toHaveBeenNthCalledWith(2, transaction, expect.any(Object));
  });

  it('locks the root and rejects a stale predecessor before writing', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ id: decisionId }]);
    const create = vi.fn();
    const transaction = {
      $queryRaw: queryRaw,
      decisionRevision: {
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
    const store = new PrismaDecisionsStore(prisma, audit);

    await expect(
      store.appendRevision({
        ...createInput,
        decisionId,
        expectedRevisionNumber: 2,
        predecessorRevisionId,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(queryRaw.mock.calls[0]?.[0].strings.join(' ')).toContain('FOR UPDATE');
    expect(create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('locks an undisposed AI proposal and writes both provenance links atomically', async () => {
    const root = decisionRow(decisionId);
    const revision = {
      ...revisionRow(predecessorRevisionId, decisionId, 1, null),
      originatingAiExecutionRecordId: aiExecutionRecordId,
      originatingAiProposalId: proposalId,
    };
    const transaction = {
      $queryRaw: vi
        .fn()
        .mockResolvedValue([{ aiExecutionRecordId, acceptedRevisionId: null, rejectionId: null }]),
      decisionSequence: {
        upsert: vi.fn(),
        update: vi.fn().mockResolvedValue({ organizationId, nextValue: 2 }),
      },
      decision: { create: vi.fn().mockResolvedValue(root) },
      decisionRevision: { create: vi.fn().mockResolvedValue(revision) },
      decisionAlternative: {
        create: vi
          .fn()
          .mockImplementation(({ data }) => Promise.resolve({ ...data, id: decisionId })),
      },
      decisionConsultedParticipant: {
        create: vi
          .fn()
          .mockImplementation(({ data }) => Promise.resolve({ ...data, id: projectId })),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (operation: (client: typeof transaction) => Promise<unknown>) =>
        operation(transaction),
      ),
    } as unknown as PrismaService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const store = new PrismaDecisionsStore(prisma, audit);

    await expect(
      store.createRootAndFirstRevision({
        ...createInput,
        originatingAiExecutionRecordId: aiExecutionRecordId,
        originatingAiProposalId: proposalId,
      }),
    ).resolves.toMatchObject({
      revision: {
        originatingAiExecutionRecordId: aiExecutionRecordId,
        originatingAiProposalId: proposalId,
      },
    });
    expect(transaction.$queryRaw.mock.calls[0]?.[0].strings.join(' ')).toContain(
      'FOR UPDATE OF proposal',
    );
    expect(transaction.decisionRevision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          originatingAiExecutionRecordId: aiExecutionRecordId,
          originatingAiProposalId: proposalId,
        }),
      }),
    );
  });

  it('rejects an already accepted or rejected AI proposal before allocating a decision id', async () => {
    const transaction = {
      $queryRaw: vi
        .fn()
        .mockResolvedValue([
          { aiExecutionRecordId, acceptedRevisionId: predecessorRevisionId, rejectionId: null },
        ]),
      decisionSequence: { upsert: vi.fn(), update: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (operation: (client: typeof transaction) => Promise<unknown>) =>
        operation(transaction),
      ),
    } as unknown as PrismaService;
    const store = new PrismaDecisionsStore(prisma, { record: vi.fn() } as unknown as AuditService);

    await expect(
      store.createRootAndFirstRevision({
        ...createInput,
        originatingAiExecutionRecordId: aiExecutionRecordId,
        originatingAiProposalId: proposalId,
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(transaction.decisionSequence.upsert).not.toHaveBeenCalled();
  });
});
