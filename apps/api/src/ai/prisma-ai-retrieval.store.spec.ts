// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaAiRetrievalStore } from './prisma-ai-retrieval.store';
import type { RetrievalCandidateRef } from './ai-retrieval.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const WORK_ID = '0190f000-0000-7000-8000-000000000002';
const REVISION_ID = '0190f000-0000-7000-8000-000000000003';
const REQUIREMENT_ID = '0190f000-0000-7000-8000-000000000004';
const REQUIREMENT_SET_ID = '0190f000-0000-7000-8000-000000000005';
const NARRATIVE_ID = '0190f000-0000-7000-8000-000000000007';
const NARRATIVE_REVISION_ID = '0190f000-0000-7000-8000-000000000008';
const UPDATED_AT = new Date('2026-08-16T12:00:00.000Z');
const CREATED_AT = new Date('2026-08-16T10:00:00.000Z');

function prismaWith(transaction: Record<string, unknown>): PrismaService {
  return {
    $transaction: vi.fn(async (callback: (client: unknown) => unknown) => callback(transaction)),
  } as unknown as PrismaService;
}

function workTransaction(overrides: { liveVersion?: number } = {}) {
  return {
    searchIndexState: {
      findUnique: vi.fn().mockResolvedValue({ permissionVersion: 7, status: 'READY' }),
    },
    workItem: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: WORK_ID,
          version: overrides.liveVersion ?? 3,
          securityClassification: 'UNCONTROLLED',
          updatedAt: UPDATED_AT,
        },
      ]),
    },
    workItemVersionSnapshot: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: REVISION_ID,
          workItemId: WORK_ID,
          version: 3,
          displayId: 'WORK-000001',
          title: 'Synthetic test article',
          description: 'Synthetic authorized description.',
          state: 'OPEN',
        },
      ]),
    },
  };
}

const catalogRef: RetrievalCandidateRef = {
  recordKind: 'WORK_ITEM',
  recordId: WORK_ID,
  revisionId: REVISION_ID,
  revisionVersion: 3,
  organizationId: ORGANIZATION_ID,
  permissionVersion: 7,
  securityClassification: 'UNCONTROLLED',
  sourceVersion: '3:2026-08-16T12:00:00.000Z',
};

describe('PrismaAiRetrievalStore', () => {
  it('catalogs the current work snapshot without selecting title or body content', async () => {
    const transaction = workTransaction();
    const store = new PrismaAiRetrievalStore(prismaWith(transaction));
    const catalog = await store.listCandidateRefs({
      organizationId: ORGANIZATION_ID,
      kinds: ['WORK_ITEM'],
      scope: { kind: 'ORGANIZATION' },
      candidateLimit: 25,
      includeControlled: false,
    });

    expect(catalog).toEqual({
      availability: 'READY',
      permissionVersion: 7,
      refs: [catalogRef],
    });
    const workSelect = transaction.workItem.findMany.mock.calls[0]?.[0].select;
    const snapshotSelect = transaction.workItemVersionSnapshot.findMany.mock.calls[0]?.[0].select;
    expect(workSelect).not.toHaveProperty('title');
    expect(workSelect).not.toHaveProperty('description');
    expect(snapshotSelect).not.toHaveProperty('title');
    expect(snapshotSelect).not.toHaveProperty('description');
  });

  it('fetches content only for the exact authorized immutable snapshot', async () => {
    const transaction = workTransaction();
    const store = new PrismaAiRetrievalStore(prismaWith(transaction));
    const batch = await store.fetchAuthorized({
      organizationId: ORGANIZATION_ID,
      permissionVersion: 7,
      refs: [catalogRef],
    });

    expect(batch).toEqual({
      availability: 'READY',
      candidates: [
        {
          recordKind: 'WORK_ITEM',
          recordId: WORK_ID,
          revisionId: REVISION_ID,
          organizationId: ORGANIZATION_ID,
          displayId: 'WORK-000001',
          title: 'Synthetic test article',
          text: 'Synthetic test article\nState: OPEN\nSynthetic authorized description.',
        },
      ],
    });
    expect(transaction.workItemVersionSnapshot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: ORGANIZATION_ID, id: { in: [REVISION_ID] } },
      }),
    );
  });

  it('filters caller work assignments and terminal states in the metadata query', async () => {
    const transaction = workTransaction();
    const store = new PrismaAiRetrievalStore(prismaWith(transaction));

    await store.listCandidateRefs({
      organizationId: ORGANIZATION_ID,
      kinds: ['WORK_ITEM'],
      scope: { kind: 'ORGANIZATION' },
      candidateLimit: 25,
      includeControlled: false,
      workAssigneePersonId: REQUIREMENT_ID,
    });

    expect(transaction.workItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ accountableOwnerPersonId: REQUIREMENT_ID }, { executorPersonId: REQUIREMENT_ID }],
          state: { notIn: ['COMPLETE', 'VERIFIED', 'CLOSED', 'CANCELLED'] },
        }),
      }),
    );
  });

  it('returns rebuilding instead of stale content when the live source version changes', async () => {
    const transaction = workTransaction({ liveVersion: 4 });
    const store = new PrismaAiRetrievalStore(prismaWith(transaction));

    await expect(
      store.fetchAuthorized({
        organizationId: ORGANIZATION_ID,
        permissionVersion: 7,
        refs: [catalogRef],
      }),
    ).resolves.toEqual({ availability: 'REBUILDING', candidates: [] });
  });

  it('returns rebuilding before catalog access when organization readiness is absent', async () => {
    const transaction = {
      searchIndexState: { findUnique: vi.fn().mockResolvedValue(null) },
      workItem: { findMany: vi.fn() },
    };
    const store = new PrismaAiRetrievalStore(prismaWith(transaction));

    await expect(
      store.listCandidateRefs({
        organizationId: ORGANIZATION_ID,
        kinds: ['WORK_ITEM'],
        scope: { kind: 'ORGANIZATION' },
        candidateLimit: 25,
        includeControlled: false,
      }),
    ).resolves.toEqual({ availability: 'REBUILDING', permissionVersion: 0, refs: [] });
    expect(transaction.workItem.findMany).not.toHaveBeenCalled();
  });

  it('catalogs and fetches an exact immutable source requirement revision', async () => {
    const catalogTransaction = {
      searchIndexState: {
        findUnique: vi.fn().mockResolvedValue({ permissionVersion: 7, status: 'READY' }),
      },
      sourceRequirement: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: REQUIREMENT_ID,
            requirementSetId: REQUIREMENT_SET_ID,
            documentRevisionId: REVISION_ID,
            createdAt: CREATED_AT,
          },
        ]),
      },
      documentRevision: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: REVISION_ID, version: 2, updatedAt: UPDATED_AT }]),
      },
    };
    const store = new PrismaAiRetrievalStore(prismaWith(catalogTransaction));
    const catalog = await store.listCandidateRefs({
      organizationId: ORGANIZATION_ID,
      kinds: ['SOURCE_REQUIREMENT'],
      scope: { kind: 'REQUIREMENT_SET', requirementSetId: REQUIREMENT_SET_ID },
      candidateLimit: 25,
      includeControlled: false,
    });
    const ref = catalog.refs[0];
    if (!ref) {
      throw new Error('Expected a source requirement catalog reference.');
    }
    expect(ref).toMatchObject({
      recordKind: 'SOURCE_REQUIREMENT',
      recordId: REQUIREMENT_ID,
      revisionId: REVISION_ID,
      revisionVersion: 2,
    });

    const fetchTransaction = {
      searchIndexState: catalogTransaction.searchIndexState,
      sourceRequirement: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: REQUIREMENT_ID,
            documentRevisionId: REVISION_ID,
            sourceTag: 'SYN-REQ-001',
            verbatimText: 'The fictional system shall retain synthetic evidence.',
            createdAt: CREATED_AT,
          },
        ]),
      },
      documentRevision: catalogTransaction.documentRevision,
    };
    const fetchStore = new PrismaAiRetrievalStore(prismaWith(fetchTransaction));

    await expect(
      fetchStore.fetchAuthorized({
        organizationId: ORGANIZATION_ID,
        permissionVersion: 7,
        refs: [ref],
      }),
    ).resolves.toMatchObject({
      availability: 'READY',
      candidates: [
        {
          recordKind: 'SOURCE_REQUIREMENT',
          recordId: REQUIREMENT_ID,
          revisionId: REVISION_ID,
          displayId: 'SYN-REQ-001',
        },
      ],
    });
  });

  it('catalogs and fetches the current narrative artifact without reading content in phase one', async () => {
    const catalogTransaction = {
      searchIndexState: {
        findUnique: vi.fn().mockResolvedValue({ permissionVersion: 7, status: 'READY' }),
      },
      $queryRaw: vi
        .fn()
        .mockResolvedValue([{ id: NARRATIVE_ID, version: 2, updatedAt: UPDATED_AT }]),
      narrativeDocumentArtifact: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: NARRATIVE_REVISION_ID,
            narrativeDocumentDraftId: NARRATIVE_ID,
            version: 2,
          },
        ]),
      },
    };
    const store = new PrismaAiRetrievalStore(prismaWith(catalogTransaction));
    const catalog = await store.listCandidateRefs({
      organizationId: ORGANIZATION_ID,
      kinds: ['NARRATIVE_DOCUMENT'],
      scope: { kind: 'ORGANIZATION' },
      candidateLimit: 25,
      includeControlled: false,
    });
    const ref = catalog.refs[0];
    if (!ref) {
      throw new Error('Expected a narrative document catalog reference.');
    }
    expect(ref).toMatchObject({
      recordKind: 'NARRATIVE_DOCUMENT',
      recordId: NARRATIVE_ID,
      revisionId: NARRATIVE_REVISION_ID,
      revisionVersion: 2,
    });
    const catalogQuery = catalogTransaction.$queryRaw.mock.calls[0]?.[0];
    expect(catalogQuery.strings.join(' ')).toContain('JOIN "matrix_revisions"');
    expect(catalogQuery.strings.join(' ')).toContain('LIMIT');
    expect(catalogQuery.strings.join(' ')).not.toContain('content');
    expect(catalogQuery.values).toContain(25);

    const fetchTransaction = {
      searchIndexState: catalogTransaction.searchIndexState,
      narrativeDocumentArtifact: catalogTransaction.narrativeDocumentArtifact,
      narrativeDocumentDraft: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: NARRATIVE_ID,
            version: 2,
            kind: 'IMPLEMENTATION_GUIDE',
            content: { kind: 'IMPLEMENTATION_GUIDE', title: 'Synthetic guide' },
            updatedAt: UPDATED_AT,
          },
        ]),
      },
    };
    const fetchStore = new PrismaAiRetrievalStore(prismaWith(fetchTransaction));

    await expect(
      fetchStore.fetchAuthorized({
        organizationId: ORGANIZATION_ID,
        permissionVersion: 7,
        refs: [ref],
      }),
    ).resolves.toMatchObject({
      availability: 'READY',
      candidates: [
        {
          recordKind: 'NARRATIVE_DOCUMENT',
          recordId: NARRATIVE_ID,
          revisionId: NARRATIVE_REVISION_ID,
          title: 'IMPLEMENTATION_GUIDE v2',
        },
      ],
    });
  });
});
