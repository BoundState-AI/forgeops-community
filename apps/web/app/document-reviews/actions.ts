// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  CreateDocumentReviewCommentRequestSchema,
  DisposeDocumentReviewCommentRequestSchema,
  DocumentReviewIdParamSchema,
  SubmitDocumentReviewDecisionRequestSchema,
} from '@forgeops/shared';

import {
  addDocumentReviewComment,
  disposeDocumentReviewComment,
  ForgeOpsApiError,
  submitDocumentReviewDecision,
} from '../../lib/forgeops-api';
import { requireSessionToken } from '../../lib/session';

function formString(formData: FormData, key: string): string {
  return `${formData.get(key) ?? ''}`;
}

function formNumber(formData: FormData, key: string): number {
  return Number(formString(formData, key));
}

async function withAuthRedirect(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    if (error instanceof ForgeOpsApiError && error.status === 401) {
      redirect('/login');
    }
    throw error;
  }
  revalidatePath('/document-reviews');
}

export async function submitDocumentReviewDecisionAction(formData: FormData): Promise<void> {
  const reviewId = DocumentReviewIdParamSchema.parse(formString(formData, 'reviewId'));
  const request = SubmitDocumentReviewDecisionRequestSchema.parse({
    expectedReviewVersion: formNumber(formData, 'expectedReviewVersion'),
    decision: formString(formData, 'decision'),
    ...(formString(formData, 'comment') ? { comment: formString(formData, 'comment') } : {}),
  });

  await withAuthRedirect(async () => {
    await submitDocumentReviewDecision(await requireSessionToken(), reviewId, request);
  });
}

export async function addDocumentReviewCommentAction(formData: FormData): Promise<void> {
  const reviewId = DocumentReviewIdParamSchema.parse(formString(formData, 'reviewId'));
  const request = CreateDocumentReviewCommentRequestSchema.parse({
    expectedReviewVersion: formNumber(formData, 'expectedReviewVersion'),
    body: formString(formData, 'body'),
  });

  await withAuthRedirect(async () => {
    await addDocumentReviewComment(await requireSessionToken(), reviewId, request);
  });
}

export async function disposeDocumentReviewCommentAction(formData: FormData): Promise<void> {
  const reviewId = DocumentReviewIdParamSchema.parse(formString(formData, 'reviewId'));
  const commentId = DocumentReviewIdParamSchema.parse(formString(formData, 'commentId'));
  const request = DisposeDocumentReviewCommentRequestSchema.parse({
    expectedReviewVersion: formNumber(formData, 'expectedReviewVersion'),
    disposition: formString(formData, 'disposition'),
    rationale: formString(formData, 'rationale'),
  });

  await withAuthRedirect(async () => {
    await disposeDocumentReviewComment(await requireSessionToken(), reviewId, commentId, request);
  });
}
