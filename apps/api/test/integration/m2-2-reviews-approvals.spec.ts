// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type DocumentReview,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import {
  AuditService,
  SYSTEM_AUDIT_CLOCK,
  UUID_V7_AUDIT_ID_FACTORY,
} from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaDocumentReviewStore } from '../../src/document-reviews/prisma-document-review.store';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const engineerId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const qualityEngineerId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;
const functionalManagerId = SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId;
const documentControllerId = SYNTHETIC_ROLE_PEOPLE.DOCUMENT_CONTROLLER_ADMIN.personId;

let prisma: PrismaService;
let store: PrismaDocumentReviewStore;
const createdDocumentIds: string[] = [];
const createdRevisionIds: string[] = [];
const createdReviewIds: string[] = [];

beforeAll(() => {
  prisma = new PrismaService();
  store = new PrismaDocumentReviewStore(
    prisma,
    new AuditService(SYSTEM_AUDIT_CLOCK, UUID_V7_AUDIT_ID_FACTORY),
  );
});

afterAll(async () => {
  await prisma.$transaction(async (transaction) => {
    // Review evidence and ActivityEvents are deliberately append-only in the
    // product. Test teardown is the one explicit, transactional exception and
    // disables only the user triggers while it removes this test's UUIDs.
    for (const table of [
      'document_review_comments',
      'document_review_decisions',
      'document_review_requirements',
      'document_reviews',
      'activity_events',
      'document_revisions',
    ]) {
      await transaction.$executeRawUnsafe(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
    }

    if (createdReviewIds.length > 0) {
      await transaction.$executeRawUnsafe(
        `DELETE FROM activity_events
          WHERE organization_id = $1
            AND (object_id = ANY($2::uuid[]) OR details ->> 'reviewId' = ANY($2::text[]))`,
        organizationId,
        createdReviewIds,
      );
      await transaction.$executeRawUnsafe(
        'DELETE FROM document_reviews WHERE organization_id = $1 AND document_review_id = ANY($2::uuid[])',
        organizationId,
        createdReviewIds,
      );
    }
    if (createdRevisionIds.length > 0) {
      await transaction.$executeRawUnsafe(
        'DELETE FROM document_revisions WHERE organization_id = $1 AND document_revision_id = ANY($2::uuid[])',
        organizationId,
        createdRevisionIds,
      );
    }
    if (createdDocumentIds.length > 0) {
      await transaction.$executeRawUnsafe(
        'DELETE FROM documents WHERE organization_id = $1 AND document_id = ANY($2::uuid[])',
        organizationId,
        createdDocumentIds,
      );
    }

    for (const table of [
      'document_revisions',
      'activity_events',
      'document_reviews',
      'document_review_requirements',
      'document_review_decisions',
      'document_review_comments',
    ]) {
      await transaction.$executeRawUnsafe(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
    }
  });
  await prisma.$disconnect();
}, 60_000);

async function principal(
  personId: string,
  roleKeys: AuthenticatedPrincipal['roleKeys'],
): Promise<AuthenticatedPrincipal> {
  const person = await prisma.person.findFirstOrThrow({ where: { organizationId, id: personId } });
  return {
    organizationId,
    personId,
    sessionId: uuidv7(),
    displayName: person.displayName,
    email: person.email,
    roleKeys,
    expiresAt: '2099-01-01T00:00:00.000Z',
  };
}

async function makeRevision(): Promise<{ documentId: string; revisionId: string }> {
  const documentId = uuidv7();
  const revisionId = uuidv7();
  await prisma.document.create({
    data: {
      id: documentId,
      organizationId,
      documentNumber: `M22-${documentId.slice(-8)}`,
      title: 'Synthetic M2.2 review fixture',
    },
  });
  await prisma.documentRevision.create({
    data: {
      id: revisionId,
      organizationId,
      documentId,
      revisionLabel: 'A',
      contentHashAlgorithm: 'SHA-256',
      contentHashDigest: 'a'.repeat(64),
      authoredByPersonId: engineerId,
    },
  });
  createdDocumentIds.push(documentId);
  createdRevisionIds.push(revisionId);
  return { documentId, revisionId };
}

async function openReview(
  revisionId: string,
  request: Parameters<PrismaDocumentReviewStore['create']>[1],
  actor?: AuthenticatedPrincipal,
): Promise<{ review: DocumentReview; actor: AuthenticatedPrincipal }> {
  const principalToUse = actor ?? (await principal(engineerId, ['ENGINEER']));
  const review = await store.create(principalToUse, { documentRevisionId: revisionId, ...request });
  createdReviewIds.push(review.id);
  return { review, actor: principalToUse };
}

describe('M2.2: review modes and approval evidence', () => {
  it('enforces sequential order and records a reconstructable final approval', async () => {
    const { revisionId } = await makeRevision();
    const engineer = await principal(engineerId, ['ENGINEER']);
    const quality = await principal(qualityEngineerId, ['QUALITY_ENGINEER']);
    const manager = await principal(functionalManagerId, ['FUNCTIONAL_MANAGER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'SEQUENTIAL',
        assignments: [
          { sequence: 1, personId: qualityEngineerId },
          { sequence: 2, personId: functionalManagerId },
        ],
      },
      engineer,
    );

    await expect(
      store.decide(engineer, review.id, {
        expectedReviewVersion: 1,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'ASSIGNMENT_NOT_AUTHORIZED' });

    const afterQuality = await store.decide(quality, review.id, {
      expectedReviewVersion: 1,
      decision: 'APPROVE',
    });
    expect(afterQuality.status).toBe('OPEN');
    expect(afterQuality.version).toBe(2);

    const approved = await store.decide(manager, review.id, {
      expectedReviewVersion: 2,
      decision: 'APPROVE',
      comment: 'The controlled record is complete and ready for approval.',
    });
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedCount).toBe(2);
    expect(approved.assignments.map((assignment) => assignment.decision)).toEqual([
      'APPROVE',
      'APPROVE',
    ]);
    expect(approved.decisions[1]?.authenticationContext).toEqual({
      sessionId: manager.sessionId,
      roleKeys: ['FUNCTIONAL_MANAGER'],
    });

    const events = await prisma.activityEvent.findMany({
      where: {
        organizationId,
        objectId: {
          in: [review.id, revisionId, ...approved.decisions.map((decision) => decision.id)],
        },
      },
      orderBy: { occurredAt: 'asc' },
    });
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining([
        'document.review.created',
        'document.review.decision.recorded',
        'document.review.status.changed',
        'document.revision.transitioned',
      ]),
    );
    expect(
      events.filter((event) => event.action === 'document.review.decision.recorded'),
    ).toHaveLength(2);
  });

  it('blocks final approval behind open comments and supports append-only disposition', async () => {
    const { revisionId } = await makeRevision();
    const engineer = await principal(engineerId, ['ENGINEER']);
    const quality = await principal(qualityEngineerId, ['QUALITY_ENGINEER']);
    const manager = await principal(functionalManagerId, ['FUNCTIONAL_MANAGER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'PARALLEL',
        assignments: [
          { sequence: 1, personId: qualityEngineerId },
          { sequence: 2, personId: functionalManagerId },
        ],
      },
      engineer,
    );

    const withComment = await store.comment(quality, review.id, {
      expectedReviewVersion: 1,
      body: 'Please attach the final inspection evidence before approval.',
    });
    const commentId = withComment.comments[0]?.id;
    expect(commentId).toBeDefined();

    await expect(
      store.decide(quality, review.id, {
        expectedReviewVersion: 2,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const disposed = await store.disposeComment(manager, review.id, commentId!, {
      expectedReviewVersion: 2,
      disposition: 'ADDRESSED',
      rationale: 'The inspection evidence is now attached to the controlled record.',
    });
    expect(disposed.openCommentCount).toBe(0);

    const afterQuality = await store.decide(quality, review.id, {
      expectedReviewVersion: 3,
      decision: 'APPROVE',
    });
    const approved = await store.decide(manager, review.id, {
      expectedReviewVersion: afterQuality.version,
      decision: 'APPROVE',
    });
    expect(approved.status).toBe('APPROVED');
    expect(approved.comments[0]?.disposition).toBe('ADDRESSED');

    await expect(
      prisma.documentReviewComment.update({
        where: { id: commentId },
        data: { body: 'attempted rewrite' },
      }),
    ).rejects.toThrow(/content is immutable/i);
  });

  it('completes a quorum with only the required approvals', async () => {
    const { revisionId } = await makeRevision();
    const engineer = await principal(engineerId, ['ENGINEER']);
    const quality = await principal(qualityEngineerId, ['QUALITY_ENGINEER']);
    const manager = await principal(functionalManagerId, ['FUNCTIONAL_MANAGER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'QUORUM',
        quorum: 2,
        assignments: [
          { sequence: 1, personId: qualityEngineerId },
          { sequence: 2, personId: functionalManagerId },
          { sequence: 3, personId: documentControllerId },
        ],
      },
      engineer,
    );

    const afterQuality = await store.decide(quality, review.id, {
      expectedReviewVersion: 1,
      decision: 'APPROVE',
    });
    const approved = await store.decide(manager, review.id, {
      expectedReviewVersion: afterQuality.version,
      decision: 'APPROVE',
    });
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedCount).toBe(2);
    expect(approved.assignments[2]?.decision).toBeNull();
  });

  it('authorizes role-based slots, rejects stale versions, and reopens after a material change', async () => {
    const { revisionId } = await makeRevision();
    const engineer = await principal(engineerId, ['ENGINEER']);
    const quality = await principal(qualityEngineerId, ['QUALITY_ENGINEER']);
    const manager = await principal(functionalManagerId, ['FUNCTIONAL_MANAGER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'ROLE_BASED',
        assignments: [
          { sequence: 1, roleKey: 'QUALITY_ENGINEER' },
          { sequence: 2, roleKey: 'FUNCTIONAL_MANAGER' },
        ],
      },
      engineer,
    );

    const changed = await prisma.documentRevision.update({
      where: { id: revisionId },
      data: { version: 2, state: 'DRAFT' },
    });
    expect(changed.version).toBe(2);
    expect((await store.get(organizationId, review.id))?.status).toBe('SUPERSEDED');

    await expect(
      store.decide(quality, review.id, {
        expectedReviewVersion: 1,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    const reopened = await store.create(engineer, {
      documentRevisionId: revisionId,
      mode: 'ROLE_BASED',
      assignments: [
        { sequence: 1, roleKey: 'QUALITY_ENGINEER' },
        { sequence: 2, roleKey: 'FUNCTIONAL_MANAGER' },
      ],
    });
    createdReviewIds.push(reopened.id);
    expect(reopened.targetDocumentVersion).toBe(2);
    expect(reopened.status).toBe('OPEN');

    const afterQuality = await store.decide(quality, reopened.id, {
      expectedReviewVersion: 1,
      decision: 'APPROVE',
    });
    const approved = await store.decide(manager, reopened.id, {
      expectedReviewVersion: afterQuality.version,
      decision: 'APPROVE',
    });
    expect(approved.status).toBe('APPROVED');
  });

  it('allows an assigned functional manager to request changes', async () => {
    const { revisionId } = await makeRevision();
    const engineer = await principal(engineerId, ['ENGINEER']);
    const manager = await principal(functionalManagerId, ['FUNCTIONAL_MANAGER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'ROLE_BASED',
        assignments: [{ sequence: 1, roleKey: 'FUNCTIONAL_MANAGER' }],
      },
      engineer,
    );

    const changed = await store.decide(manager, review.id, {
      expectedReviewVersion: 1,
      decision: 'REQUEST_CHANGES',
      comment: 'The controlled record needs correction before approval.',
    });

    expect(changed.status).toBe('CHANGES_REQUESTED');
    expect(changed.documentRevisionState).toBe('DRAFT');
    expect(changed.version).toBe(2);
    expect(changed.decisions).toHaveLength(1);
    expect(changed.decisions[0]?.decision).toBe('REQUEST_CHANGES');

    const persistedRevision = await prisma.documentRevision.findUniqueOrThrow({
      where: { id: revisionId },
    });
    expect(persistedRevision.state).toBe('DRAFT');
  });

  it('rolls back decision evidence and audit when the final transition is unauthorized', async () => {
    const { revisionId } = await makeRevision();
    const author = await principal(engineerId, ['ENGINEER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'ROLE_BASED',
        assignments: [{ sequence: 1, roleKey: 'ENGINEER' }],
      },
      author,
    );

    await expect(
      store.decide(author, review.id, {
        expectedReviewVersion: 1,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });

    const persisted = await prisma.documentReview.findUniqueOrThrow({ where: { id: review.id } });
    expect(persisted.status).toBe('OPEN');
    expect(persisted.version).toBe(1);
    expect(
      await prisma.documentReviewDecision.count({ where: { organizationId, reviewId: review.id } }),
    ).toBe(0);
    expect(
      await prisma.activityEvent.count({
        where: {
          organizationId,
          objectType: 'DocumentReviewDecision',
          details: { path: ['reviewId'], equals: review.id },
        },
      }),
    ).toBe(0);
  });

  it('rejects an author approval before it can count toward a multi-slot review', async () => {
    const { revisionId } = await makeRevision();
    const author = await principal(engineerId, ['QUALITY_ENGINEER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'PARALLEL',
        assignments: [
          { sequence: 1, personId: engineerId },
          { sequence: 2, personId: functionalManagerId },
        ],
      },
      author,
    );

    await expect(
      store.decide(author, review.id, {
        expectedReviewVersion: 1,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });

    const persisted = await prisma.documentReview.findUniqueOrThrow({
      where: { id: review.id },
    });
    expect(persisted.status).toBe('OPEN');
    expect(persisted.version).toBe(1);
    expect(
      await prisma.documentReviewDecision.count({ where: { organizationId, reviewId: review.id } }),
    ).toBe(0);
  });

  it('allows a non-author ENGINEER to record an intermediate approval', async () => {
    const { revisionId } = await makeRevision();
    const author = await principal(engineerId, ['ENGINEER']);
    const assignedEngineer = await principal(qualityEngineerId, ['ENGINEER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'PARALLEL',
        assignments: [
          { sequence: 1, personId: qualityEngineerId },
          { sequence: 2, personId: functionalManagerId },
        ],
      },
      author,
    );

    const afterEngineer = await store.decide(assignedEngineer, review.id, {
      expectedReviewVersion: 1,
      decision: 'APPROVE',
    });
    expect(afterEngineer.status).toBe('OPEN');
    expect(afterEngineer.version).toBe(2);
    expect(afterEngineer.approvedCount).toBe(1);
  });

  it('keeps completion, deletion, and truncation guarded outside the service', async () => {
    const { revisionId } = await makeRevision();
    const engineer = await principal(engineerId, ['ENGINEER']);
    const { review } = await openReview(
      revisionId,
      {
        mode: 'PARALLEL',
        assignments: [{ sequence: 1, personId: qualityEngineerId }],
      },
      engineer,
    );

    await expect(
      prisma.documentReview.update({ where: { id: review.id }, data: { status: 'APPROVED' } }),
    ).rejects.toThrow(/approval or comment-disposition requirements/i);
    await expect(
      prisma.documentReview.create({
        data: {
          id: uuidv7(),
          organizationId,
          documentRevisionId: revisionId,
          targetDocumentVersion: 1,
          mode: 'PARALLEL',
          status: 'APPROVED',
          createdByPersonId: engineerId,
        },
      }),
    ).rejects.toThrow(/must start OPEN/i);
    await expect(prisma.documentReview.delete({ where: { id: review.id } })).rejects.toThrow(
      /immutable history/i,
    );
    await expect(prisma.$executeRawUnsafe('TRUNCATE document_reviews CASCADE')).rejects.toThrow(
      /cannot be truncated/i,
    );
  });

  it('keeps review foreign keys tenant-carrying', async () => {
    const rows = await prisma.$queryRawUnsafe<{ conname: string; definition: string }[]>(
      `SELECT conname, pg_get_constraintdef(oid) AS definition
         FROM pg_constraint
        WHERE contype = 'f'
          AND conrelid IN ('document_reviews'::regclass, 'document_review_requirements'::regclass,
                           'document_review_decisions'::regclass, 'document_review_comments'::regclass)`,
    );
    expect(rows).not.toHaveLength(0);
    expect(rows.filter((row) => !row.definition.includes('organization_id'))).toEqual([]);
    expect(rows.map((row) => row.conname)).toEqual(
      expect.arrayContaining([
        'document_reviews_revision_fkey',
        'document_review_decisions_requirement_fkey',
        'document_review_comments_author_fkey',
      ]),
    );
  });
});
