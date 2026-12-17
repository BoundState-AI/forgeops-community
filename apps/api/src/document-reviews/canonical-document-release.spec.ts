// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
vi.mock('../infrastructure/database/prisma.service', async () => {
  const { sqltag } = await import('@prisma/client/runtime/client');
  return { Prisma: { sql: sqltag } };
});
import { releaseCanonicalDocument } from './canonical-document-release';

const input = {
  organizationId: '018f4d9a-7b2c-7e31-8f43-100000000001',
  actorPersonId: '018f4d9a-7b2c-7e31-8f43-100000000002',
  createdSessionId: '018f4d9a-7b2c-7e31-8f43-100000000003',
  documentRevisionId: '018f4d9a-7b2c-7e31-8f43-100000000004',
  expectedDocumentVersion: 3,
  originalSha256: 'a'.repeat(64),
  canonicalSourceArtifactId: '018f4d9a-7b2c-7e31-8f43-100000000005',
};

function fixture(failure: string = '') {
  const query = vi.fn(async (sql: { strings: string[] }) => {
    const text = sql.strings.join(' ');
    if (text.includes('FROM "document_revisions"'))
      return [
        {
          state: failure === 'draft' ? 'DRAFT' : 'APPROVED',
          version: failure === 'stale' ? 4 : 3,
          authorId: failure === 'author' ? input.actorPersonId : 'synthetic-author',
          digest: input.originalSha256,
        },
      ];
    if (text.includes('FROM "document_reviews"'))
      return failure === 'missing'
        ? []
        : [{ id: 'synthetic-review', mode: 'PARALLEL', quorum: null }];
    if (text.includes('FROM "document_review_requirements"'))
      return [
        {
          assignmentId: 'slot',
          decision:
            failure === 'quorum' ? null : failure === 'changes' ? 'REQUEST_CHANGES' : 'APPROVE',
          version: failure === 'evidence' ? 2 : 3,
          reviewerId: 'synthetic-reviewer',
          matched: failure !== 'assignment',
        },
      ];
    if (text.includes('FROM "document_review_comments"'))
      return [{ count: failure === 'comments' ? 1n : 0n }];
    throw new Error(text);
  });
  const transaction = {
    $queryRaw: query,
    $executeRaw: vi.fn().mockResolvedValue(failure === 'cas' ? 0 : 1),
    activityEvent: { create: vi.fn() },
  };
  const audit = {
    record:
      failure === 'audit'
        ? vi.fn().mockRejectedValue(new Error('audit unavailable'))
        : vi.fn().mockResolvedValue(undefined),
  };
  return { transaction, audit };
}

describe('TAIL-02: only independently approved exact source revisions can be released', () => {
  it('CAS-releases the approved version and writes audit in the same transaction', async () => {
    const { transaction, audit } = fixture();
    await releaseCanonicalDocument(transaction as never, audit as unknown as AuditService, input);
    expect(transaction.$executeRaw).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        action: 'document.revision.released',
        objectId: input.documentRevisionId,
        details: expect.objectContaining({ documentVersion: 3 }),
      }),
    );
  });
  it.each([
    'author',
    'draft',
    'stale',
    'missing',
    'quorum',
    'evidence',
    'assignment',
    'comments',
    'changes',
  ])('rejects %s release before any revision mutation', async (failure) => {
    const { transaction, audit } = fixture(failure);
    await expect(
      releaseCanonicalDocument(transaction as never, audit as unknown as AuditService, input),
    ).rejects.toBeDefined();
    expect(transaction.$executeRaw).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
  it.each(['cas', 'audit'])(
    'propagates %s failure to roll back the enclosing transaction',
    async (failure) => {
      const { transaction, audit } = fixture(failure);
      await expect(
        releaseCanonicalDocument(transaction as never, audit as unknown as AuditService, input),
      ).rejects.toBeDefined();
    },
  );
});
