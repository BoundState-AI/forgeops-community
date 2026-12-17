// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CreateDocumentReviewRequestSchema,
  evaluateDocumentReviewProgress,
  SubmitDocumentReviewDecisionRequestSchema,
} from './reviews';

const UUID = '0190f000-0000-7000-8000-000000000001';

describe('M2.2: review workflow contracts', () => {
  it('requires people for named workflows and roles for role-based workflows', () => {
    expect(
      CreateDocumentReviewRequestSchema.safeParse({
        documentRevisionId: UUID,
        mode: 'PARALLEL',
        assignments: [{ sequence: 1, roleKey: 'QUALITY_ENGINEER' }],
      }).success,
    ).toBe(false);
    expect(
      CreateDocumentReviewRequestSchema.safeParse({
        documentRevisionId: UUID,
        mode: 'ROLE_BASED',
        assignments: [{ sequence: 1, personId: UUID }],
      }).success,
    ).toBe(false);
  });

  it('enforces quorum and sequential assignment shape contracts', () => {
    const quorumAssignments = [
      { sequence: 1, personId: UUID },
      { sequence: 2, personId: '0190f000-0000-7000-8000-000000000002' },
    ];

    expect(
      CreateDocumentReviewRequestSchema.safeParse({
        documentRevisionId: UUID,
        mode: 'QUORUM',
        assignments: quorumAssignments,
      }).success,
    ).toBe(false);
    expect(
      CreateDocumentReviewRequestSchema.safeParse({
        documentRevisionId: UUID,
        mode: 'QUORUM',
        quorum: 3,
        assignments: quorumAssignments,
      }).success,
    ).toBe(false);
    expect(
      CreateDocumentReviewRequestSchema.safeParse({
        documentRevisionId: UUID,
        mode: 'PARALLEL',
        quorum: 1,
        assignments: [{ sequence: 1, personId: UUID }],
      }).success,
    ).toBe(false);
    expect(
      CreateDocumentReviewRequestSchema.safeParse({
        documentRevisionId: UUID,
        mode: 'SEQUENTIAL',
        assignments: [
          { sequence: 1, personId: UUID },
          { sequence: 3, personId: '0190f000-0000-7000-8000-000000000002' },
        ],
      }).success,
    ).toBe(false);
  });

  it('requires a rationale when a reviewer requests changes', () => {
    expect(
      SubmitDocumentReviewDecisionRequestSchema.safeParse({
        expectedReviewVersion: 1,
        decision: 'REQUEST_CHANGES',
      }).success,
    ).toBe(false);
    expect(
      SubmitDocumentReviewDecisionRequestSchema.safeParse({
        expectedReviewVersion: 1,
        decision: 'REQUEST_CHANGES',
        comment: 'The evidence link does not identify the revision under review.',
      }).success,
    ).toBe(true);
  });

  it('completes a quorum only at quorum and never with an open comment', () => {
    expect(
      evaluateDocumentReviewProgress({
        mode: 'QUORUM',
        quorum: 2,
        assignmentCount: 3,
        decisions: ['APPROVE'],
        openCommentCount: 0,
      }).complete,
    ).toBe(false);
    expect(
      evaluateDocumentReviewProgress({
        mode: 'QUORUM',
        quorum: 2,
        assignmentCount: 3,
        decisions: ['APPROVE', 'APPROVE'],
        openCommentCount: 1,
      }).complete,
    ).toBe(false);
    expect(
      evaluateDocumentReviewProgress({
        mode: 'QUORUM',
        quorum: 2,
        assignmentCount: 3,
        decisions: ['APPROVE', 'APPROVE'],
        openCommentCount: 0,
      }).complete,
    ).toBe(true);
  });

  it('never reports a non-quorum workflow complete with fewer approvals than assignments', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 8 }), (assignmentCount) => {
        const progress = evaluateDocumentReviewProgress({
          mode: 'PARALLEL',
          quorum: null,
          assignmentCount,
          decisions: Array.from({ length: Math.max(0, assignmentCount - 1) }, () => 'APPROVE'),
          openCommentCount: 0,
        });
        expect(progress.complete).toBe(false);
      }),
    );
  });
});
