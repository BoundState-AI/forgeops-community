// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Body, Controller, Get, Inject, Param, Patch, Post } from '@nestjs/common';
import {
  CreateDocumentReviewCommentRequestSchema,
  CreateDocumentReviewRequestSchema,
  DisposeDocumentReviewCommentRequestSchema,
  DocumentReviewIdParamSchema,
  type AuthenticatedPrincipal,
  type CreateDocumentReviewCommentRequest,
  type CreateDocumentReviewRequest,
  type DisposeDocumentReviewCommentRequest,
  type DocumentReview,
  type DocumentReviewList,
  type SubmitDocumentReviewDecisionRequest,
  SubmitDocumentReviewDecisionRequestSchema,
} from '@forgeops/shared';

import { parseRequest } from '../common/http/request-validation';
import { CurrentPrincipal } from '../identity/current-principal.decorator';
import { RequireAction } from '../policy/require-action.decorator';
import { DocumentReviewService } from './document-review.service';

type DocumentReviewOperations = Pick<
  DocumentReviewService,
  'comment' | 'create' | 'decide' | 'disposeComment' | 'get' | 'list'
>;

@Controller('document-reviews')
export class DocumentReviewController {
  constructor(
    @Inject(DocumentReviewService)
    private readonly reviews: DocumentReviewOperations,
  ) {}

  @Get()
  @RequireAction('document.reviews.read')
  list(@CurrentPrincipal() principal: AuthenticatedPrincipal): Promise<DocumentReviewList> {
    return this.reviews.list(principal);
  }

  @Post()
  @RequireAction('document.reviews.create')
  create(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Body() body: unknown,
  ): Promise<DocumentReview> {
    return this.reviews.create(
      principal,
      parseRequest(CreateDocumentReviewRequestSchema, body) as CreateDocumentReviewRequest,
    );
  }

  @Get(':reviewId')
  @RequireAction('document.reviews.read')
  get(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('reviewId') reviewId: string,
  ): Promise<DocumentReview> {
    return this.reviews.get(principal, parseRequest(DocumentReviewIdParamSchema, reviewId));
  }

  @Post(':reviewId/decisions')
  @RequireAction('document.reviews.decide')
  decide(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('reviewId') reviewId: string,
    @Body() body: unknown,
  ): Promise<DocumentReview> {
    return this.reviews.decide(
      principal,
      parseRequest(DocumentReviewIdParamSchema, reviewId),
      parseRequest(
        SubmitDocumentReviewDecisionRequestSchema,
        body,
      ) as SubmitDocumentReviewDecisionRequest,
    );
  }

  @Post(':reviewId/comments')
  @RequireAction('document.reviews.comment')
  comment(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('reviewId') reviewId: string,
    @Body() body: unknown,
  ): Promise<DocumentReview> {
    return this.reviews.comment(
      principal,
      parseRequest(DocumentReviewIdParamSchema, reviewId),
      parseRequest(
        CreateDocumentReviewCommentRequestSchema,
        body,
      ) as CreateDocumentReviewCommentRequest,
    );
  }

  @Patch(':reviewId/comments/:commentId')
  @RequireAction('document.reviews.comment.disposition')
  disposeComment(
    @CurrentPrincipal() principal: AuthenticatedPrincipal,
    @Param('reviewId') reviewId: string,
    @Param('commentId') commentId: string,
    @Body() body: unknown,
  ): Promise<DocumentReview> {
    return this.reviews.disposeComment(
      principal,
      parseRequest(DocumentReviewIdParamSchema, reviewId),
      parseRequest(DocumentReviewIdParamSchema, commentId),
      parseRequest(
        DisposeDocumentReviewCommentRequestSchema,
        body,
      ) as DisposeDocumentReviewCommentRequest,
    );
  }
}
