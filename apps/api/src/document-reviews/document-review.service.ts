// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  OPERATIONAL_ANALYSIS_SCAN_CAP,
  type AuthenticatedPrincipal,
  type CreateDocumentReviewCommentRequest,
  type CreateDocumentReviewRequest,
  type DisposeDocumentReviewCommentRequest,
  type DocumentReview,
  type DocumentReviewList,
  type SubmitDocumentReviewDecisionRequest,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { DOCUMENT_REVIEW_STORE, type DocumentReviewStore } from './document-review.store';

@Injectable()
export class DocumentReviewService {
  constructor(
    @Inject(DOCUMENT_REVIEW_STORE)
    private readonly store: DocumentReviewStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async list(principal: AuthenticatedPrincipal): Promise<DocumentReviewList> {
    this.authorize(principal, 'document.reviews.read');
    return this.store.list(principal.organizationId);
  }

  async listForOperationalAnalysis(
    principal: AuthenticatedPrincipal,
  ): Promise<{ items: DocumentReviewList; scanTruncated: boolean }> {
    this.authorize(principal, 'document.reviews.read');
    const rows = await this.store.list(principal.organizationId, OPERATIONAL_ANALYSIS_SCAN_CAP + 1);
    return {
      items: rows.slice(0, OPERATIONAL_ANALYSIS_SCAN_CAP),
      scanTruncated: rows.length > OPERATIONAL_ANALYSIS_SCAN_CAP,
    };
  }

  /**
   * M3.4 read projection: authorized document anchors linked through reviews.
   * Returns document ids openable as relationship Document endpoints.
   */
  async listDocumentAnchors(principal: AuthenticatedPrincipal): Promise<
    ReadonlyArray<{
      documentId: string;
      documentRevisionId: string;
      documentNumber: string;
      title: string;
      revisionLabel: string;
    }>
  > {
    this.authorize(principal, 'document.reviews.read');
    return this.store.listDocumentAnchors(principal.organizationId);
  }

  async get(principal: AuthenticatedPrincipal, reviewId: string): Promise<DocumentReview> {
    this.authorize(principal, 'document.reviews.read');
    const review = await this.store.get(principal.organizationId, reviewId);
    if (!review) {
      throw new ForgeOpsError('NOT_FOUND', 'The document review is unavailable.');
    }
    return review;
  }

  async create(
    principal: AuthenticatedPrincipal,
    request: CreateDocumentReviewRequest,
  ): Promise<DocumentReview> {
    this.authorize(principal, 'document.reviews.create');
    return this.store.create(principal, request);
  }

  async decide(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: SubmitDocumentReviewDecisionRequest,
  ): Promise<DocumentReview> {
    this.authorize(principal, 'document.reviews.decide');
    return this.store.decide(principal, reviewId, request);
  }

  async comment(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: CreateDocumentReviewCommentRequest,
  ): Promise<DocumentReview> {
    this.authorize(principal, 'document.reviews.comment');
    return this.store.comment(principal, reviewId, request);
  }

  async disposeComment(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    commentId: string,
    request: DisposeDocumentReviewCommentRequest,
  ): Promise<DocumentReview> {
    this.authorize(principal, 'document.reviews.comment.disposition');
    return this.store.disposeComment(principal, reviewId, commentId, request);
  }

  private authorize(
    principal: AuthenticatedPrincipal,
    action:
      | 'document.reviews.read'
      | 'document.reviews.create'
      | 'document.reviews.decide'
      | 'document.reviews.comment'
      | 'document.reviews.comment.disposition',
  ): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }
}
