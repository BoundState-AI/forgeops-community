// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { evaluateRevisionTransitionAuthorization } from '@forgeops/policy';
import { evaluateDocumentReviewProgress, type DocumentReviewMode } from '@forgeops/shared';
import type { AuditService, AuditTransaction } from '../audit/audit.service';
import { Prisma } from '../infrastructure/database/prisma.service';
import { ForgeOpsError } from '../common/http/forgeops-error';

export interface CanonicalDocumentRelease {
  organizationId: string;
  actorPersonId: string;
  createdSessionId: string;
  documentRevisionId: string;
  expectedDocumentVersion: number;
  originalSha256: string;
  canonicalSourceArtifactId: string;
}
type Transaction = AuditTransaction & {
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
  $executeRaw(query: Prisma.Sql): Promise<number>;
};

/** The caller must revalidate the current controller session and project membership in this transaction. */
export async function releaseCanonicalDocument(
  transaction: Transaction,
  audit: AuditService,
  input: CanonicalDocumentRelease,
): Promise<void> {
  const rows = await transaction.$queryRaw<
    { state: string; version: number; authorId: string; digest: string }[]
  >(Prisma.sql`
    SELECT "state", "version", "authored_by_person_id" AS "authorId", "content_hash_digest" AS "digest"
    FROM "document_revisions" WHERE "organization_id" = ${input.organizationId}::uuid
      AND "document_revision_id" = ${input.documentRevisionId}::uuid FOR UPDATE
  `);
  const revision = rows[0];
  if (
    !revision ||
    revision.version !== input.expectedDocumentVersion ||
    revision.digest !== input.originalSha256
  )
    throw new ForgeOpsError(
      'VERSION_CONFLICT',
      'The reviewed document version or source digest changed.',
    );
  const transition = evaluateRevisionTransitionAuthorization({
    from: revision.state,
    to: 'RELEASED',
    actorRoleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
    actorIsAuthor: revision.authorId === input.actorPersonId,
  });
  if (transition.effect !== 'ALLOW')
    throw new ForgeOpsError(
      'TRANSITION_NOT_AUTHORIZED',
      'Release requires an approved revision and an independent document controller.',
    );
  const reviews = await transaction.$queryRaw<
    { id: string; mode: DocumentReviewMode; quorum: number | null }[]
  >(Prisma.sql`
    SELECT "document_review_id" AS "id", "review_mode" AS "mode", "quorum"
    FROM "document_reviews" WHERE "organization_id" = ${input.organizationId}::uuid
      AND "document_revision_id" = ${input.documentRevisionId}::uuid
      AND "target_document_version" = ${input.expectedDocumentVersion}
      AND "status" = 'APPROVED' AND "approved_at" IS NOT NULL
    ORDER BY "approved_at" DESC LIMIT 1 FOR UPDATE
  `);
  const review = reviews[0];
  if (!review)
    throw new ForgeOpsError('CONFLICT', 'Release requires current approved review evidence.');
  const evidence = await transaction.$queryRaw<
    {
      assignmentId: string;
      decision: 'APPROVE' | 'REQUEST_CHANGES' | null;
      version: number | null;
      reviewerId: string | null;
      matched: boolean;
    }[]
  >(Prisma.sql`
    SELECT assignment."document_review_requirement_id" AS "assignmentId", decision."decision", decision."reviewed_document_version" AS "version", decision."reviewer_person_id" AS "reviewerId",
      (assignment."person_id" = decision."reviewer_person_id" OR assignment."role_key" IS NOT NULL AND decision."authentication_context"->'roleKeys' ? assignment."role_key") AS "matched"
    FROM "document_review_requirements" assignment
    LEFT JOIN "document_review_decisions" decision ON decision."organization_id" = assignment."organization_id" AND decision."document_review_id" = assignment."document_review_id" AND decision."document_review_requirement_id" = assignment."document_review_requirement_id"
    WHERE assignment."organization_id" = ${input.organizationId}::uuid AND assignment."document_review_id" = ${review.id}::uuid
    ORDER BY assignment."sequence"
  `);
  const comments = await transaction.$queryRaw<{ count: bigint }[]>(Prisma.sql`
    SELECT COUNT(*) AS "count" FROM "document_review_comments"
    WHERE "organization_id" = ${input.organizationId}::uuid AND "document_review_id" = ${review.id}::uuid AND "disposition" = 'OPEN'
  `);
  const decisions = evidence.filter((row) => row.decision !== null);
  if (
    decisions.some(
      (row) =>
        row.decision !== 'APPROVE' ||
        row.version !== input.expectedDocumentVersion ||
        row.reviewerId === revision.authorId ||
        row.matched !== true,
    )
  )
    throw new ForgeOpsError(
      'CONFLICT',
      'Review decisions do not prove independent approval of this document version.',
    );
  const progress = evaluateDocumentReviewProgress({
    mode: review.mode,
    quorum: review.quorum,
    assignmentCount: evidence.length,
    decisions: decisions.flatMap((row) => (row.decision === null ? [] : [row.decision])),
    openCommentCount: Number(comments[0]?.count ?? 0),
  });
  if (!progress.complete || evidence.length === 0)
    throw new ForgeOpsError(
      'CONFLICT',
      'The approved review no longer satisfies its approval requirements.',
    );
  const changed = await transaction.$executeRaw(Prisma.sql`
    UPDATE "document_revisions" SET "state" = 'RELEASED', "released_at" = NOW(), "updated_at" = NOW()
    WHERE "organization_id" = ${input.organizationId}::uuid AND "document_revision_id" = ${input.documentRevisionId}::uuid
      AND "version" = ${input.expectedDocumentVersion} AND "state" = 'APPROVED'
  `);
  if (changed !== 1)
    throw new ForgeOpsError('VERSION_CONFLICT', 'The approved document changed during release.');
  await audit.record(transaction, {
    organizationId: input.organizationId,
    actorPersonId: input.actorPersonId,
    actorSessionId: input.createdSessionId,
    action: 'document.revision.released',
    objectType: 'DocumentRevision',
    objectId: input.documentRevisionId,
    summary: 'An independent document controller released the reviewed canonical source revision.',
    details: {
      reviewId: review.id,
      documentVersion: input.expectedDocumentVersion,
      canonicalSourceArtifactId: input.canonicalSourceArtifactId,
    },
  });
}
