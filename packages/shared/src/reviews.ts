// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { RoleKeySchema, type RoleKey } from './directory';

/** M2.2 review orchestration modes. */
export const DocumentReviewModeSchema = z.enum(['SEQUENTIAL', 'PARALLEL', 'QUORUM', 'ROLE_BASED']);
export type DocumentReviewMode = z.infer<typeof DocumentReviewModeSchema>;

export const DocumentReviewStatusSchema = z.enum([
  'OPEN',
  'APPROVED',
  'CHANGES_REQUESTED',
  'SUPERSEDED',
]);
export type DocumentReviewStatus = z.infer<typeof DocumentReviewStatusSchema>;

export const DocumentReviewDecisionSchema = z.enum(['APPROVE', 'REQUEST_CHANGES']);
export type DocumentReviewDecision = z.infer<typeof DocumentReviewDecisionSchema>;

export const DocumentReviewCommentDispositionSchema = z.enum([
  'OPEN',
  'ADDRESSED',
  'REJECTED',
  'WONT_FIX',
]);
export type DocumentReviewCommentDisposition = z.infer<
  typeof DocumentReviewCommentDispositionSchema
>;

export const DocumentReviewIdParamSchema = z.uuid();

/** One person or one directory role is required for every approval slot. */
export const DocumentReviewAssignmentInputSchema = z.object({
  sequence: z.number().int().min(1).max(100),
  personId: z.uuid().optional(),
  roleKey: RoleKeySchema.optional(),
});
export type DocumentReviewAssignmentInput = z.infer<typeof DocumentReviewAssignmentInputSchema>;

export const CreateDocumentReviewRequestSchema = z
  .object({
    documentRevisionId: z.uuid(),
    mode: DocumentReviewModeSchema,
    quorum: z.number().int().min(1).max(100).optional(),
    assignments: z.array(DocumentReviewAssignmentInputSchema).min(1).max(100),
  })
  .superRefine((request, context) => {
    const sequences = request.assignments.map((assignment) => assignment.sequence);
    if (new Set(sequences).size !== sequences.length) {
      context.addIssue({
        code: 'custom',
        path: ['assignments'],
        message: 'Review assignment sequence values must be unique.',
      });
    }

    const expectedExclusiveField = request.mode === 'ROLE_BASED' ? 'roleKey' : 'personId';
    const seen = new Set<string>();

    for (const [index, assignment] of request.assignments.entries()) {
      const hasPerson = assignment.personId !== undefined;
      const hasRole = assignment.roleKey !== undefined;

      if (hasPerson === hasRole) {
        context.addIssue({
          code: 'custom',
          path: ['assignments', index],
          message: 'Each review assignment must name exactly one person or role.',
        });
        continue;
      }

      if (
        (expectedExclusiveField === 'personId' && !hasPerson) ||
        (expectedExclusiveField === 'roleKey' && !hasRole)
      ) {
        context.addIssue({
          code: 'custom',
          path: ['assignments', index],
          message: `${request.mode} reviews require ${expectedExclusiveField} assignments.`,
        });
      }

      const key = assignment.personId ?? assignment.roleKey;
      if (key && seen.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['assignments', index],
          message: 'A review assignment target may appear only once.',
        });
      }
      if (key) {
        seen.add(key);
      }
    }

    if (request.mode === 'QUORUM') {
      if (request.quorum === undefined || request.quorum > request.assignments.length) {
        context.addIssue({
          code: 'custom',
          path: ['quorum'],
          message: 'A quorum must be between one and the number of assignments.',
        });
      }
    } else if (request.quorum !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['quorum'],
        message: 'Only QUORUM reviews may specify a quorum.',
      });
    }

    if (request.mode === 'SEQUENTIAL') {
      const sorted = [...sequences].sort((left, right) => left - right);
      if (sorted.some((sequence, index) => sequence !== index + 1)) {
        context.addIssue({
          code: 'custom',
          path: ['assignments'],
          message: 'Sequential review assignments must be numbered from one without gaps.',
        });
      }
    }
  });
export type CreateDocumentReviewRequest = z.infer<typeof CreateDocumentReviewRequestSchema>;

export const SubmitDocumentReviewDecisionRequestSchema = z
  .object({
    expectedReviewVersion: z.number().int().positive(),
    decision: DocumentReviewDecisionSchema,
    comment: z.string().trim().min(20).max(2000).optional(),
  })
  .superRefine((request, context) => {
    if (request.decision === 'REQUEST_CHANGES' && request.comment === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['comment'],
        message: 'Requesting changes requires a rationale of at least twenty characters.',
      });
    }
  });
export type SubmitDocumentReviewDecisionRequest = z.infer<
  typeof SubmitDocumentReviewDecisionRequestSchema
>;

export const CreateDocumentReviewCommentRequestSchema = z.object({
  expectedReviewVersion: z.number().int().positive(),
  body: z.string().trim().min(1).max(2000),
});
export type CreateDocumentReviewCommentRequest = z.infer<
  typeof CreateDocumentReviewCommentRequestSchema
>;

export const DisposeDocumentReviewCommentRequestSchema = z.object({
  expectedReviewVersion: z.number().int().positive(),
  disposition: DocumentReviewCommentDispositionSchema.exclude(['OPEN']),
  rationale: z.string().trim().min(20).max(1000),
});
export type DisposeDocumentReviewCommentRequest = z.infer<
  typeof DisposeDocumentReviewCommentRequestSchema
>;

export const DocumentReviewAssignmentSchema = z.object({
  id: z.uuid(),
  sequence: z.number().int().positive(),
  personId: z.uuid().nullable(),
  roleKey: RoleKeySchema.nullable(),
  decision: DocumentReviewDecisionSchema.nullable(),
  decidedByPersonId: z.uuid().nullable(),
  decidedAt: z.iso.datetime().nullable(),
});
export type DocumentReviewAssignment = z.infer<typeof DocumentReviewAssignmentSchema>;

export const DocumentReviewDecisionRecordSchema = z.object({
  id: z.uuid(),
  reviewId: z.uuid(),
  requirementId: z.uuid(),
  reviewerPersonId: z.uuid(),
  decision: DocumentReviewDecisionSchema,
  reviewedDocumentVersion: z.number().int().positive(),
  reviewVersion: z.number().int().positive(),
  authenticationContext: z.object({
    sessionId: z.uuid(),
    roleKeys: z.array(RoleKeySchema),
  }),
  comment: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type DocumentReviewDecisionRecord = z.infer<typeof DocumentReviewDecisionRecordSchema>;

export const DocumentReviewCommentSchema = z.object({
  id: z.uuid(),
  reviewId: z.uuid(),
  authorPersonId: z.uuid(),
  body: z.string().trim().min(1).max(2000),
  disposition: DocumentReviewCommentDispositionSchema,
  dispositionRationale: z.string().nullable(),
  disposedByPersonId: z.uuid().nullable(),
  disposedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type DocumentReviewComment = z.infer<typeof DocumentReviewCommentSchema>;

export const DocumentReviewSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  documentRevisionId: z.uuid(),
  revisionLabel: z.string().trim().min(1).max(60),
  documentRevisionState: z.enum([
    'DRAFT',
    'UNDER_REVIEW',
    'APPROVED',
    'RELEASED',
    'OBSOLETE',
    'ARCHIVED',
  ]),
  targetDocumentVersion: z.number().int().positive(),
  mode: DocumentReviewModeSchema,
  quorum: z.number().int().positive().nullable(),
  status: DocumentReviewStatusSchema,
  version: z.number().int().positive(),
  createdByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  approvedAt: z.iso.datetime().nullable(),
  assignments: z.array(DocumentReviewAssignmentSchema),
  decisions: z.array(DocumentReviewDecisionRecordSchema),
  comments: z.array(DocumentReviewCommentSchema),
  approvedCount: z.number().int().min(0),
  requiredApprovalCount: z.number().int().positive(),
  openCommentCount: z.number().int().min(0),
});
export type DocumentReview = z.infer<typeof DocumentReviewSchema>;

export const DocumentReviewListSchema = z.array(DocumentReviewSchema);
export type DocumentReviewList = z.infer<typeof DocumentReviewListSchema>;

export interface ReviewProgress {
  approvedCount: number;
  requiredApprovalCount: number;
  openCommentCount: number;
  complete: boolean;
}

/**
 * Pure completion logic shared by the API and its tests. A request-changes
 * decision never counts toward approval, and every mode fails closed while a
 * comment remains open.
 */
export function evaluateDocumentReviewProgress(input: {
  mode: DocumentReviewMode;
  quorum: number | null;
  assignmentCount: number;
  decisions: readonly DocumentReviewDecision[];
  openCommentCount: number;
}): ReviewProgress {
  const approvedCount = input.decisions.filter((decision) => decision === 'APPROVE').length;
  const requiredApprovalCount =
    input.mode === 'QUORUM' ? (input.quorum ?? Infinity) : input.assignmentCount;
  const allRequiredAssignmentsApproved =
    input.mode === 'QUORUM'
      ? approvedCount >= requiredApprovalCount
      : approvedCount === input.assignmentCount && input.decisions.length === input.assignmentCount;

  return {
    approvedCount,
    requiredApprovalCount: Number.isFinite(requiredApprovalCount)
      ? requiredApprovalCount
      : input.assignmentCount,
    openCommentCount: input.openCommentCount,
    complete: allRequiredAssignmentsApproved && input.openCommentCount === 0,
  };
}

/** Keep role-key references visibly tied to the directory vocabulary. */
export type ReviewRoleTarget = RoleKey;
