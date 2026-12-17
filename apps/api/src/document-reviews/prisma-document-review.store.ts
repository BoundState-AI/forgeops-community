// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  evaluateDocumentReviewProgress,
  type AuthenticatedPrincipal,
  type CreateDocumentReviewCommentRequest,
  type CreateDocumentReviewRequest,
  type DisposeDocumentReviewCommentRequest,
  DocumentReviewSchema,
  type DocumentReview,
  type DocumentReviewDecisionRecord,
  type DocumentReviewList,
  type RoleKey,
  type SubmitDocumentReviewDecisionRequest,
} from '@forgeops/shared';
import { evaluateRevisionTransitionAuthorization } from '@forgeops/policy';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { type Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type { DocumentReviewDocumentAnchor, DocumentReviewStore } from './document-review.store';

const REVIEW_INCLUDE = {
  documentRevision: true,
  assignments: {
    orderBy: { sequence: 'asc' },
    include: { decisions: { orderBy: { createdAt: 'asc' } } },
  },
  decisions: { orderBy: { createdAt: 'asc' } },
  comments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.DocumentReviewInclude;

type ReviewRow = Prisma.DocumentReviewGetPayload<{ include: typeof REVIEW_INCLUDE }>;
type ReviewTransaction = Prisma.TransactionClient;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function mapDecision(row: ReviewRow['decisions'][number]): DocumentReviewDecisionRecord {
  return {
    id: row.id,
    reviewId: row.reviewId,
    requirementId: row.requirementId,
    reviewerPersonId: row.reviewerPersonId,
    decision: row.decision,
    reviewedDocumentVersion: row.reviewedDocumentVersion,
    reviewVersion: row.reviewVersion,
    authenticationContext: row.authenticationContext as {
      sessionId: string;
      roleKeys: string[];
    },
    comment: row.comment,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapReview(row: ReviewRow): DocumentReview {
  const decisions = row.decisions.map(mapDecision);
  const decisionByRequirement = new Map(
    decisions.map((decision) => [decision.requirementId, decision]),
  );
  const comments = row.comments.map((comment) => ({
    id: comment.id,
    reviewId: comment.reviewId,
    authorPersonId: comment.authorPersonId,
    body: comment.body,
    disposition: comment.disposition,
    dispositionRationale: comment.dispositionRationale,
    disposedByPersonId: comment.disposedByPersonId,
    disposedAt: comment.disposedAt?.toISOString() ?? null,
    createdAt: comment.createdAt.toISOString(),
  }));
  const openCommentCount = comments.filter((comment) => comment.disposition === 'OPEN').length;
  const progress = evaluateDocumentReviewProgress({
    mode: row.mode,
    quorum: row.quorum,
    assignmentCount: row.assignments.length,
    decisions: decisions.map((decision) => decision.decision),
    openCommentCount,
  });
  const stale = row.documentRevision.version !== row.targetDocumentVersion;
  const status = stale && ['OPEN', 'APPROVED'].includes(row.status) ? 'SUPERSEDED' : row.status;

  return DocumentReviewSchema.parse({
    id: row.id,
    organizationId: row.organizationId,
    documentRevisionId: row.documentRevisionId,
    revisionLabel: row.documentRevision.revisionLabel,
    documentRevisionState: row.documentRevision.state,
    targetDocumentVersion: row.targetDocumentVersion,
    mode: row.mode,
    quorum: row.quorum,
    status,
    version: row.version,
    createdByPersonId: row.createdByPersonId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    assignments: row.assignments.map((assignment) => {
      const decision = decisionByRequirement.get(assignment.id) ?? null;
      return {
        id: assignment.id,
        sequence: assignment.sequence,
        personId: assignment.personId,
        roleKey: assignment.roleKey,
        decision: decision?.decision ?? null,
        decidedByPersonId: decision?.reviewerPersonId ?? null,
        decidedAt: decision?.createdAt ?? null,
      };
    }),
    decisions,
    comments,
    approvedCount: progress.approvedCount,
    requiredApprovalCount: progress.requiredApprovalCount,
    openCommentCount,
  });
}

function transitionIsAllowed(
  principal: AuthenticatedPrincipal,
  revision: { state: string; authoredByPersonId: string },
  to: 'UNDER_REVIEW' | 'APPROVED' | 'DRAFT',
): boolean {
  const decision = evaluateRevisionTransitionAuthorization({
    from: revision.state,
    to,
    actorRoleKeys: principal.roleKeys,
    actorIsAuthor: revision.authoredByPersonId === principal.personId,
  });
  return decision.effect === 'ALLOW';
}

function throwTransitionDenied(to: 'UNDER_REVIEW' | 'APPROVED' | 'DRAFT'): never {
  throw new ForgeOpsError(
    'TRANSITION_NOT_AUTHORIZED',
    `The actor is not authorized to move the document revision to ${to}.`,
  );
}

@Injectable()
export class PrismaDocumentReviewStore implements DocumentReviewStore {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(organizationId: string, limit?: number): Promise<DocumentReviewList> {
    const rows = await this.prisma.documentReview.findMany({
      where: { organizationId },
      include: REVIEW_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(limit === undefined ? {} : { take: limit }),
    });
    return rows.map(mapReview);
  }

  async listDocumentAnchors(
    organizationId: string,
  ): Promise<readonly DocumentReviewDocumentAnchor[]> {
    const rows = await this.prisma.document.findMany({
      where: { organizationId },
      include: {
        revisions: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          include: { reviews: { select: { id: true }, take: 1 } },
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    const anchors: DocumentReviewDocumentAnchor[] = [];
    for (const row of rows) {
      const revision = row.revisions[0];
      if (!revision || revision.reviews.length === 0) continue;
      anchors.push({
        documentId: row.id,
        documentRevisionId: revision.id,
        documentNumber: row.documentNumber,
        title: row.title,
        revisionLabel: revision.revisionLabel,
      });
    }
    return anchors;
  }

  async get(organizationId: string, reviewId: string): Promise<DocumentReview | null> {
    const row = await this.prisma.documentReview.findFirst({
      where: { organizationId, id: reviewId },
      include: REVIEW_INCLUDE,
    });
    return row ? mapReview(row) : null;
  }

  async create(
    principal: AuthenticatedPrincipal,
    request: CreateDocumentReviewRequest,
  ): Promise<DocumentReview> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const revision = await transaction.documentRevision.findFirst({
          where: { organizationId: principal.organizationId, id: request.documentRevisionId },
        });
        if (!revision) {
          throw new ForgeOpsError('NOT_FOUND', 'The document revision is unavailable.');
        }
        if (revision.state !== 'DRAFT') {
          throw new ForgeOpsError('CONFLICT', 'Only a DRAFT document revision may enter review.');
        }
        if (!transitionIsAllowed(principal, revision, 'UNDER_REVIEW')) {
          throwTransitionDenied('UNDER_REVIEW');
        }

        await this.validateAssignmentTargets(transaction, principal.organizationId, request);

        const existing = await transaction.documentReview.findFirst({
          where: {
            organizationId: principal.organizationId,
            documentRevisionId: request.documentRevisionId,
            status: 'OPEN',
          },
        });
        if (existing) {
          if (existing.targetDocumentVersion === revision.version) {
            throw new ForgeOpsError(
              'CONFLICT',
              'This document revision already has an open review.',
            );
          }
          await transaction.documentReview.update({
            where: { id: existing.id },
            data: { status: 'SUPERSEDED', version: { increment: 1 } },
          });
          await this.audit.record(transaction, {
            organizationId: principal.organizationId,
            actorPersonId: principal.personId,
            actorSessionId: principal.sessionId,
            action: 'document.review.superseded',
            objectType: 'DocumentReview',
            objectId: existing.id,
            summary: 'A document review was superseded by a newer revision version.',
            details: {
              documentRevisionId: request.documentRevisionId,
              previousTargetDocumentVersion: existing.targetDocumentVersion,
              currentDocumentVersion: revision.version,
            },
          });
        }

        const reviewId = uuidv7();
        await transaction.documentReview.create({
          data: {
            id: reviewId,
            organizationId: principal.organizationId,
            documentRevisionId: request.documentRevisionId,
            targetDocumentVersion: revision.version,
            mode: request.mode,
            quorum: request.quorum ?? null,
            createdByPersonId: principal.personId,
          },
        });
        await transaction.documentReviewRequirement.createMany({
          data: request.assignments.map((assignment) => ({
            id: uuidv7(),
            organizationId: principal.organizationId,
            reviewId,
            sequence: assignment.sequence,
            personId: assignment.personId ?? null,
            roleKey: assignment.roleKey ?? null,
          })),
        });

        const revisionUpdate = await transaction.documentRevision.updateMany({
          where: {
            organizationId: principal.organizationId,
            id: request.documentRevisionId,
            state: 'DRAFT',
            version: revision.version,
          },
          data: { state: 'UNDER_REVIEW' },
        });
        if (revisionUpdate.count !== 1) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The document revision changed while its review was being opened.',
          );
        }

        await this.audit.record(transaction, {
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
          action: 'document.review.created',
          objectType: 'DocumentReview',
          objectId: reviewId,
          summary: 'A document revision review was opened.',
          details: {
            documentRevisionId: request.documentRevisionId,
            targetDocumentVersion: revision.version,
            mode: request.mode,
            assignmentCount: request.assignments.length,
            quorum: request.quorum ?? null,
          },
        });
        await this.audit.record(transaction, {
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
          action: 'document.revision.transitioned',
          objectType: 'DocumentRevision',
          objectId: request.documentRevisionId,
          summary: 'A document revision entered review.',
          details: { from: 'DRAFT', to: 'UNDER_REVIEW', reviewId },
        });

        const row = await this.load(transaction, principal.organizationId, reviewId);
        if (!row) {
          throw new ForgeOpsError('INTERNAL', 'The opened document review could not be reloaded.');
        }
        return mapReview(row);
      });
    } catch (error) {
      if (error instanceof ForgeOpsError) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new ForgeOpsError('CONFLICT', 'This document revision already has an open review.');
      }
      throw error;
    }
  }

  async decide(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: SubmitDocumentReviewDecisionRequest,
  ): Promise<DocumentReview> {
    return this.prisma.$transaction(async (transaction) => {
      const review = await this.load(transaction, principal.organizationId, reviewId);
      if (!review) {
        throw new ForgeOpsError('NOT_FOUND', 'The document review is unavailable.');
      }
      this.requireOpenReview(review, request.expectedReviewVersion);

      const revision = review.documentRevision;
      this.requireActiveRevision(review);

      const decidedRequirementIds = new Set(
        review.decisions.map((decision) => decision.requirementId),
      );
      const available = review.assignments.filter(
        (assignment) => !decidedRequirementIds.has(assignment.id),
      );
      const eligible = available.filter((assignment) =>
        this.assignmentMatchesPrincipal(assignment, principal),
      );
      const assignment = this.chooseAssignment(review.mode, available, eligible);
      if (!assignment) {
        throw new ForgeOpsError(
          'ASSIGNMENT_NOT_AUTHORIZED',
          'The principal is not the next eligible reviewer for this review.',
        );
      }

      // An author may not submit an approval, even when the approval is
      // an intermediate slot in a multi-reviewer review. Do not call the full
      // revision transition policy here: assigned ENGINEER reviewers may record
      // intermediate approvals, while only the final transition is role-gated.
      if (request.decision === 'APPROVE' && revision.authoredByPersonId === principal.personId) {
        throwTransitionDenied('APPROVED');
      }

      const openCommentCount = review.comments.filter(
        (comment) => comment.disposition === 'OPEN',
      ).length;
      if (request.decision === 'APPROVE' && openCommentCount > 0) {
        throw new ForgeOpsError(
          'CONFLICT',
          'All review comments must be dispositioned before approval can complete.',
        );
      }

      const decisionId = uuidv7();
      await transaction.documentReviewDecision.create({
        data: {
          id: decisionId,
          organizationId: principal.organizationId,
          reviewId,
          requirementId: assignment.id,
          reviewerPersonId: principal.personId,
          decision: request.decision,
          reviewedDocumentVersion: review.targetDocumentVersion,
          reviewVersion: review.version,
          authenticationContext: asJson({
            sessionId: principal.sessionId,
            roleKeys: principal.roleKeys,
          }),
          comment: request.comment ?? null,
        },
      });

      const progress = evaluateDocumentReviewProgress({
        mode: review.mode,
        quorum: review.quorum,
        assignmentCount: review.assignments.length,
        decisions: [...review.decisions.map((decision) => decision.decision), request.decision],
        openCommentCount,
      });
      const finalApproval = request.decision === 'APPROVE' && progress.complete;
      const targetState = request.decision === 'REQUEST_CHANGES' ? 'DRAFT' : 'APPROVED';

      if (request.decision === 'REQUEST_CHANGES' || finalApproval) {
        if (!transitionIsAllowed(principal, revision, targetState)) {
          throwTransitionDenied(targetState);
        }
        const revisionUpdate = await transaction.documentRevision.updateMany({
          where: {
            organizationId: principal.organizationId,
            id: review.documentRevisionId,
            state: 'UNDER_REVIEW',
            version: review.targetDocumentVersion,
          },
          data: { state: targetState },
        });
        if (revisionUpdate.count !== 1) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The document revision changed while the review decision was being recorded.',
          );
        }
      }

      const updated = await transaction.documentReview.updateMany({
        where: {
          organizationId: principal.organizationId,
          id: reviewId,
          status: 'OPEN',
          version: request.expectedReviewVersion,
        },
        data: {
          version: { increment: 1 },
          ...(request.decision === 'REQUEST_CHANGES'
            ? { status: 'CHANGES_REQUESTED' as const }
            : finalApproval
              ? { status: 'APPROVED' as const, approvedAt: new Date() }
              : {}),
        },
      });
      if (updated.count !== 1) {
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The review version is stale; reload before deciding.',
        );
      }

      await this.audit.record(transaction, {
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        action: 'document.review.decision.recorded',
        objectType: 'DocumentReviewDecision',
        objectId: decisionId,
        summary: `A document review decision was recorded: ${request.decision}.`,
        details: {
          reviewId,
          requirementId: assignment.id,
          decision: request.decision,
          reviewedDocumentVersion: review.targetDocumentVersion,
          reviewVersion: review.version,
          authenticationContext: { sessionId: principal.sessionId, roleKeys: principal.roleKeys },
        },
      });
      if (request.decision === 'REQUEST_CHANGES' || finalApproval) {
        await this.audit.record(transaction, {
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
          action: 'document.review.status.changed',
          objectType: 'DocumentReview',
          objectId: reviewId,
          summary: `The document review moved to ${request.decision === 'REQUEST_CHANGES' ? 'changes requested' : 'approved'}.`,
          details: {
            from: 'OPEN',
            to: request.decision === 'REQUEST_CHANGES' ? 'CHANGES_REQUESTED' : 'APPROVED',
          },
        });
        await this.audit.record(transaction, {
          organizationId: principal.organizationId,
          actorPersonId: principal.personId,
          actorSessionId: principal.sessionId,
          action: 'document.revision.transitioned',
          objectType: 'DocumentRevision',
          objectId: review.documentRevisionId,
          summary: `The document revision moved to ${targetState}.`,
          details: { from: 'UNDER_REVIEW', to: targetState, reviewId },
        });
      }

      const refreshed = await this.load(transaction, principal.organizationId, reviewId);
      if (!refreshed) {
        throw new ForgeOpsError('INTERNAL', 'The document review decision could not be reloaded.');
      }
      return mapReview(refreshed);
    });
  }

  async comment(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: CreateDocumentReviewCommentRequest,
  ): Promise<DocumentReview> {
    return this.prisma.$transaction(async (transaction) => {
      const review = await this.load(transaction, principal.organizationId, reviewId);
      if (!review) {
        throw new ForgeOpsError('NOT_FOUND', 'The document review is unavailable.');
      }
      this.requireOpenReview(review, request.expectedReviewVersion);
      this.requireActiveRevision(review);

      const commentId = uuidv7();
      await transaction.documentReviewComment.create({
        data: {
          id: commentId,
          organizationId: principal.organizationId,
          reviewId,
          authorPersonId: principal.personId,
          body: request.body,
          disposition: 'OPEN',
        },
      });
      await this.bumpReviewVersion(
        transaction,
        principal.organizationId,
        reviewId,
        request.expectedReviewVersion,
      );
      await this.audit.record(transaction, {
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        action: 'document.review.comment.created',
        objectType: 'DocumentReviewComment',
        objectId: commentId,
        summary: 'A document review comment was opened.',
        details: {
          reviewId,
          bodyLength: request.body.length,
          reviewVersion: request.expectedReviewVersion,
        },
      });

      const refreshed = await this.load(transaction, principal.organizationId, reviewId);
      if (!refreshed) {
        throw new ForgeOpsError('INTERNAL', 'The document review comment could not be reloaded.');
      }
      return mapReview(refreshed);
    });
  }

  async disposeComment(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    commentId: string,
    request: DisposeDocumentReviewCommentRequest,
  ): Promise<DocumentReview> {
    return this.prisma.$transaction(async (transaction) => {
      const review = await this.load(transaction, principal.organizationId, reviewId);
      if (!review) {
        throw new ForgeOpsError('NOT_FOUND', 'The document review is unavailable.');
      }
      this.requireOpenReview(review, request.expectedReviewVersion);
      this.requireActiveRevision(review);

      const comment = review.comments.find((candidate) => candidate.id === commentId);
      if (!comment) {
        throw new ForgeOpsError('NOT_FOUND', 'The review comment is unavailable.');
      }
      if (comment.disposition !== 'OPEN') {
        throw new ForgeOpsError('CONFLICT', 'The review comment has already been dispositioned.');
      }

      const disposedAt = new Date();
      const updatedComment = await transaction.documentReviewComment.updateMany({
        where: {
          organizationId: principal.organizationId,
          id: commentId,
          reviewId,
          disposition: 'OPEN',
        },
        data: {
          disposition: request.disposition,
          dispositionRationale: request.rationale,
          disposedByPersonId: principal.personId,
          disposedAt,
        },
      });
      if (updatedComment.count !== 1) {
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The review comment changed; reload before dispositioning.',
        );
      }
      await this.bumpReviewVersion(
        transaction,
        principal.organizationId,
        reviewId,
        request.expectedReviewVersion,
      );
      await this.audit.record(transaction, {
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        action: 'document.review.comment.dispositioned',
        objectType: 'DocumentReviewComment',
        objectId: commentId,
        summary: `A document review comment was marked ${request.disposition}.`,
        details: {
          reviewId,
          disposition: request.disposition,
          rationaleLength: request.rationale.length,
        },
      });

      const refreshed = await this.load(transaction, principal.organizationId, reviewId);
      if (!refreshed) {
        throw new ForgeOpsError(
          'INTERNAL',
          'The dispositioned review comment could not be reloaded.',
        );
      }
      return mapReview(refreshed);
    });
  }

  private async load(
    transaction: PrismaService | ReviewTransaction,
    organizationId: string,
    reviewId: string,
  ): Promise<ReviewRow | null> {
    return transaction.documentReview.findFirst({
      where: { organizationId, id: reviewId },
      include: REVIEW_INCLUDE,
    });
  }

  private async validateAssignmentTargets(
    transaction: ReviewTransaction,
    organizationId: string,
    request: CreateDocumentReviewRequest,
  ): Promise<void> {
    for (const assignment of request.assignments) {
      if (assignment.personId) {
        const person = await transaction.person.findFirst({
          where: { organizationId, id: assignment.personId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!person) {
          throw new ForgeOpsError(
            'BAD_REQUEST',
            'Every person assignment must name an active organization member.',
          );
        }
      }
      if (assignment.roleKey) {
        const role = await transaction.role.findFirst({
          where: { organizationId, key: assignment.roleKey, active: true },
          select: { id: true },
        });
        if (!role) {
          throw new ForgeOpsError(
            'BAD_REQUEST',
            'Every role assignment must name an active organization role.',
          );
        }
      }
    }
  }

  private requireOpenReview(review: ReviewRow, expectedReviewVersion: number): void {
    if (review.status !== 'OPEN') {
      throw new ForgeOpsError('CONFLICT', 'The document review is no longer open.');
    }
    if (review.version !== expectedReviewVersion) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The review version is stale; reload before changing it.',
        {
          currentReviewVersion: review.version,
        },
      );
    }
  }

  private requireCurrentRevision(review: ReviewRow): void {
    if (review.documentRevision.version !== review.targetDocumentVersion) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The document revision changed; this review must be reopened against the new version.',
        {
          targetDocumentVersion: review.targetDocumentVersion,
          currentDocumentVersion: review.documentRevision.version,
        },
      );
    }
  }

  private requireActiveRevision(review: ReviewRow): void {
    this.requireCurrentRevision(review);
    if (review.documentRevision.state !== 'UNDER_REVIEW') {
      throw new ForgeOpsError('CONFLICT', 'The document revision is not currently in review.');
    }
  }

  private assignmentMatchesPrincipal(
    assignment: ReviewRow['assignments'][number],
    principal: AuthenticatedPrincipal,
  ): boolean {
    return (
      (assignment.personId !== null && assignment.personId === principal.personId) ||
      (assignment.roleKey !== null && principal.roleKeys.includes(assignment.roleKey as RoleKey))
    );
  }

  private chooseAssignment(
    mode: ReviewRow['mode'],
    available: ReviewRow['assignments'],
    eligible: ReviewRow['assignments'],
  ): ReviewRow['assignments'][number] | null {
    if (mode === 'SEQUENTIAL') {
      const next = available.slice().sort((left, right) => left.sequence - right.sequence)[0];
      return next && eligible.some((candidate) => candidate.id === next.id) ? next : null;
    }
    return eligible[0] ?? null;
  }

  private async bumpReviewVersion(
    transaction: ReviewTransaction,
    organizationId: string,
    reviewId: string,
    expectedVersion: number,
  ): Promise<void> {
    const updated = await transaction.documentReview.updateMany({
      where: { organizationId, id: reviewId, status: 'OPEN', version: expectedVersion },
      data: { version: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The review version is stale; reload before changing it.',
      );
    }
  }
}
