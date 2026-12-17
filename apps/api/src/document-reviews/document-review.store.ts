// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AuthenticatedPrincipal,
  CreateDocumentReviewCommentRequest,
  CreateDocumentReviewRequest,
  DisposeDocumentReviewCommentRequest,
  DocumentReview,
  DocumentReviewList,
  SubmitDocumentReviewDecisionRequest,
} from '@forgeops/shared';

export const DOCUMENT_REVIEW_STORE = Symbol('DOCUMENT_REVIEW_STORE');

export interface DocumentReviewDocumentAnchor {
  documentId: string;
  documentRevisionId: string;
  documentNumber: string;
  title: string;
  revisionLabel: string;
}

export interface DocumentReviewStore {
  list(organizationId: string, limit?: number): Promise<DocumentReviewList>;
  listDocumentAnchors(organizationId: string): Promise<readonly DocumentReviewDocumentAnchor[]>;
  get(organizationId: string, reviewId: string): Promise<DocumentReview | null>;
  create(
    principal: AuthenticatedPrincipal,
    request: CreateDocumentReviewRequest,
  ): Promise<DocumentReview>;
  decide(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: SubmitDocumentReviewDecisionRequest,
  ): Promise<DocumentReview>;
  comment(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    request: CreateDocumentReviewCommentRequest,
  ): Promise<DocumentReview>;
  disposeComment(
    principal: AuthenticatedPrincipal,
    reviewId: string,
    commentId: string,
    request: DisposeDocumentReviewCommentRequest,
  ): Promise<DocumentReview>;
}
