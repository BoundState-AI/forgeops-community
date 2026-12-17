// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, DocumentReview } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import type { DocumentReviewService } from './document-review.service';
import { DocumentReviewController } from './document-review.controller';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};
const reviewId = '0190f000-0000-7000-8000-0000000000a0';
const revisionId = '0190f000-0000-7000-8000-0000000000a1';
const commentId = '0190f000-0000-7000-8000-0000000000a2';
const result = {} as DocumentReview;

function makeController() {
  const service = {
    list: vi.fn().mockResolvedValue([]),
    get: vi.fn().mockResolvedValue(result),
    create: vi.fn().mockResolvedValue(result),
    decide: vi.fn().mockResolvedValue(result),
    comment: vi.fn().mockResolvedValue(result),
    disposeComment: vi.fn().mockResolvedValue(result),
  } as unknown as DocumentReviewService;

  return { service, controller: new DocumentReviewController(service) };
}

describe('document review controller', () => {
  it('passes validated review commands to the service', async () => {
    const { service, controller } = makeController();

    await controller.list(principal);
    await controller.get(principal, reviewId);
    await controller.create(principal, {
      documentRevisionId: revisionId,
      mode: 'SEQUENTIAL',
      assignments: [{ sequence: 1, personId: principal.personId }],
    });
    await controller.decide(principal, reviewId, {
      expectedReviewVersion: 1,
      decision: 'REQUEST_CHANGES',
      comment: 'The verification evidence needs one more controlled reference.',
    });
    await controller.comment(principal, reviewId, {
      expectedReviewVersion: 2,
      body: 'Please link the final inspection record before approval.',
    });
    await controller.disposeComment(principal, reviewId, commentId, {
      expectedReviewVersion: 3,
      disposition: 'ADDRESSED',
      rationale: 'The inspection record is now linked and independently checked.',
    });

    expect(service.list).toHaveBeenCalledWith(principal);
    expect(service.get).toHaveBeenCalledWith(principal, reviewId);
    expect(service.create).toHaveBeenCalledWith(
      principal,
      expect.objectContaining({ documentRevisionId: revisionId, mode: 'SEQUENTIAL' }),
    );
    expect(service.decide).toHaveBeenCalledWith(
      principal,
      reviewId,
      expect.objectContaining({ decision: 'REQUEST_CHANGES', expectedReviewVersion: 1 }),
    );
    expect(service.comment).toHaveBeenCalledWith(
      principal,
      reviewId,
      expect.objectContaining({ expectedReviewVersion: 2 }),
    );
    expect(service.disposeComment).toHaveBeenCalledWith(
      principal,
      reviewId,
      commentId,
      expect.objectContaining({ disposition: 'ADDRESSED', expectedReviewVersion: 3 }),
    );
  });

  it('rejects malformed identifiers and invalid commands before the service', () => {
    const { service, controller } = makeController();

    expect(() => controller.get(principal, 'not-a-uuid')).toThrow(ForgeOpsError);
    expect(() => controller.create(principal, {})).toThrow(ForgeOpsError);
    expect(() => controller.decide(principal, reviewId, { expectedReviewVersion: 1 })).toThrow(
      ForgeOpsError,
    );
    expect(() => controller.comment(principal, reviewId, { expectedReviewVersion: 1 })).toThrow(
      ForgeOpsError,
    );
    expect(() => controller.disposeComment(principal, reviewId, commentId, {})).toThrow(
      ForgeOpsError,
    );
    expect(service.create).not.toHaveBeenCalled();
    expect(service.decide).not.toHaveBeenCalled();
  });
});
