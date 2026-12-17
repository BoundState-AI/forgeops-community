// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, WorkItem } from '@forgeops/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DocumentReviewService } from '../document-reviews/document-review.service';
import type { PolicyService } from '../policy/policy.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import type { WorkService } from '../work/work.service';
import { OperationalAnalysisService } from './operational-analysis.service';

const ORG = '0190f000-0000-7000-8000-000000000001';
const PROJECT_A = '0190f000-0000-7000-8000-0000000000aa';
const PROJECT_B = '0190f000-0000-7000-8000-0000000000bb';
const WORK_A = '0190f000-0000-7000-8000-0000000000c1';
const WORK_B = '0190f000-0000-7000-8000-0000000000c2';

const manager: AuthenticatedPrincipal = {
  organizationId: ORG,
  personId: '0190f000-0000-7000-8000-000000000002',
  sessionId: '0190f000-0000-7000-8000-000000000003',
  displayName: 'Synthetic Manager',
  email: 'manager@synthetic.invalid',
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function work(
  partial: Partial<WorkItem> & Pick<WorkItem, 'id' | 'projectId' | 'displayId'>,
): WorkItem {
  return {
    organizationId: ORG,
    title: partial.title ?? 'Synthetic work',
    description: 'Synthetic',
    type: 'ACTION',
    state: 'IN_PROGRESS',
    requesterUrgency: null,
    priority: 'P3',
    requesterPersonId: manager.personId,
    approverPersonId: null,
    accountableOwnerPersonId: null,
    executorPersonId: null,
    requestedDate: '2026-08-01T00:00:00.000Z',
    targetDate: '2026-08-10T00:00:00.000Z',
    nextAction: null,
    acceptanceCriteria: null,
    securityClassification: 'UNCONTROLLED',
    estimatedEffortHours: null,
    remainingEffortHours: null,
    plannedStart: null,
    plannedFinish: null,
    actualStart: null,
    actualFinish: null,
    riskLevel: null,
    confidence: null,
    costEstimate: null,
    tags: [],
    location: null,
    requiredSkills: [],
    externalReference: null,
    stateBeforeBlock: null,
    blockerDescription: null,
    blockerOwnerPersonId: null,
    dateBlocked: null,
    expectedResolutionDate: null,
    blockerImpact: null,
    escalationState: null,
    version: 1,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    contributorPersonIds: [],
    reviewerPersonIds: [],
    ...partial,
  };
}

describe('OperationalAnalysisService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects non-managers before reading public services', async () => {
    const workService = { list: vi.fn() } as unknown as WorkService;
    const relationships = {
      listForOperationalAnalysis: vi.fn(),
    } as unknown as RelationshipsService;
    const reviews = {
      listForOperationalAnalysis: vi.fn(),
    } as unknown as DocumentReviewService;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'DENY', reason: 'role missing' }),
    } as unknown as PolicyService;
    const service = new OperationalAnalysisService(workService, relationships, reviews, policy);

    await expect(service.analyze({ ...manager, roleKeys: ['ENGINEER'] }, {})).rejects.toMatchObject(
      { code: 'FORBIDDEN' },
    );
    expect(workService.list).not.toHaveBeenCalled();
  });

  it('fails closed when an authorized domain read fails', async () => {
    const domainFailure = new Error('synthetic operational domain read failure');
    const relationships = {
      listForOperationalAnalysis: vi.fn(),
    } as unknown as RelationshipsService;
    const reviews = {
      listForOperationalAnalysis: vi.fn(),
    } as unknown as DocumentReviewService;
    const service = new OperationalAnalysisService(
      { list: vi.fn().mockRejectedValue(domainFailure) } as unknown as WorkService,
      relationships,
      reviews,
      {
        decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
      } as unknown as PolicyService,
    );

    await expect(service.analyze(manager, {})).rejects.toBe(domainFailure);
    expect(relationships.listForOperationalAnalysis).not.toHaveBeenCalled();
    expect(reviews.listForOperationalAnalysis).not.toHaveBeenCalled();
  });

  it('returns all nine organization-wide metrics with openable sources', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-18T12:00:00.000Z'));

    const workService = {
      list: vi.fn().mockResolvedValue([
        work({
          id: WORK_A,
          projectId: PROJECT_A,
          displayId: 'WORK-000101',
          title: 'Stalled A',
          accountableOwnerPersonId: null,
          executorPersonId: null,
          updatedAt: '2026-07-01T00:00:00.000Z',
          targetDate: '2026-07-01T00:00:00.000Z',
          requestedDate: '2026-08-01T00:00:00.000Z',
        }),
        work({
          id: WORK_B,
          projectId: PROJECT_B,
          displayId: 'WORK-000102',
          title: 'Other project',
          accountableOwnerPersonId: manager.personId,
          executorPersonId: manager.personId,
          updatedAt: '2026-08-16T00:00:00.000Z',
        }),
      ]),
    } as unknown as WorkService;
    const relationships = {
      listForOperationalAnalysis: vi.fn().mockResolvedValue({
        items: [
          {
            id: '0190f000-0000-7000-8000-0000000000d1',
            organizationId: ORG,
            type: 'BLOCKS',
            source: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
            target: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
            createdByPersonId: manager.personId,
            createdAt: '2026-08-01T00:00:00.000Z',
            validFrom: '2026-08-01T00:00:00.000Z',
            validTo: null,
            confidence: null,
            sourceRationale: null,
            effectiveState: 'ACTIVE',
          },
          {
            id: '0190f000-0000-7000-8000-0000000000d2',
            organizationId: ORG,
            type: 'DEPENDS_ON',
            source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
            target: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
            createdByPersonId: manager.personId,
            createdAt: '2026-08-01T00:00:00.000Z',
            validFrom: '2026-08-01T00:00:00.000Z',
            validTo: null,
            confidence: null,
            sourceRationale: null,
            effectiveState: 'ACTIVE',
          },
        ],
        scanTruncated: false,
      }),
    } as unknown as RelationshipsService;
    const reviews = {
      listForOperationalAnalysis: vi.fn().mockResolvedValue({
        items: [
          {
            id: '0190f000-0000-7000-8000-0000000000e1',
            organizationId: ORG,
            documentRevisionId: '0190f000-0000-7000-8000-0000000000e2',
            revisionLabel: 'A',
            documentRevisionState: 'UNDER_REVIEW',
            targetDocumentVersion: 1,
            mode: 'PARALLEL',
            quorum: null,
            status: 'OPEN',
            version: 1,
            createdByPersonId: manager.personId,
            createdAt: '2026-08-01T00:00:00.000Z',
            updatedAt: '2026-08-01T00:00:00.000Z',
            approvedAt: null,
            assignments: [],
            decisions: [
              {
                id: '0190f000-0000-7000-8000-0000000000e3',
                reviewId: '0190f000-0000-7000-8000-0000000000e1',
                requirementId: '0190f000-0000-7000-8000-0000000000e4',
                reviewerPersonId: manager.personId,
                decision: 'REQUEST_CHANGES',
                reviewedDocumentVersion: 1,
                reviewVersion: 1,
                authenticationContext: { sessionId: manager.sessionId, roleKeys: ['ENGINEER'] },
                comment: 'Needs more synthetic evidence detail.',
                createdAt: '2026-08-01T00:00:00.000Z',
              },
              {
                id: '0190f000-0000-7000-8000-0000000000e5',
                reviewId: '0190f000-0000-7000-8000-0000000000e1',
                requirementId: '0190f000-0000-7000-8000-0000000000e6',
                reviewerPersonId: manager.personId,
                decision: 'REQUEST_CHANGES',
                reviewedDocumentVersion: 1,
                reviewVersion: 1,
                authenticationContext: { sessionId: manager.sessionId, roleKeys: ['ENGINEER'] },
                comment: 'Still needs more synthetic evidence detail.',
                createdAt: '2026-08-02T00:00:00.000Z',
              },
            ],
            comments: [],
            approvedCount: 0,
            requiredApprovalCount: 1,
            openCommentCount: 0,
          },
        ],
        scanTruncated: false,
      }),
    } as unknown as DocumentReviewService;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
    } as unknown as PolicyService;
    const service = new OperationalAnalysisService(workService, relationships, reviews, policy);

    const result = await service.analyze(manager, {});
    expect(result.availability).toBe('READY');
    expect(result.metrics).toHaveLength(9);
    expect(workService.list).toHaveBeenCalledWith(manager);
    expect(result.metrics.every((metric) => metric.count === 0 || metric.sources.length > 0)).toBe(
      true,
    );
    expect(
      result.metrics
        .flatMap((metric) => metric.sources)
        .every((source) => source.openPath.startsWith('/')),
    ).toBe(true);
    const stalled = result.metrics.find((metric) => metric.key === 'STALLED_WORK');
    expect(stalled?.sources.every((source) => source.recordId === WORK_A)).toBe(true);
    expect(result.metrics.find((metric) => metric.key === 'CONTRADICTORY_RECORDS')?.count).toBe(0);
    expect(
      result.metrics.find((metric) => metric.key === 'REPEATED_REVIEW_FAILURES')?.sources[0]
        ?.openPath,
    ).toBe('/document-reviews#review-0190f000-0000-7000-8000-0000000000e1');
  });

  it('labels a full bounded work scan as an incomplete lower bound', async () => {
    const workItems = Array.from({ length: 500 }, (_, index) =>
      work({
        id: `0190f000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
        projectId: PROJECT_A,
        displayId: `WORK-${String(index + 1).padStart(6, '0')}`,
        updatedAt: '2026-08-16T00:00:00.000Z',
        targetDate: null,
      }),
    );
    const service = new OperationalAnalysisService(
      { list: vi.fn().mockResolvedValue(workItems) } as unknown as WorkService,
      {
        listForOperationalAnalysis: vi.fn().mockResolvedValue({ items: [], scanTruncated: false }),
      } as unknown as RelationshipsService,
      {
        listForOperationalAnalysis: vi.fn().mockResolvedValue({ items: [], scanTruncated: false }),
      } as unknown as DocumentReviewService,
      {
        decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
      } as unknown as PolicyService,
    );

    const result = await service.analyze(manager, {});
    const ownership = result.metrics.find((metric) => metric.key === 'OWNERSHIP_GAPS');
    expect(ownership).toMatchObject({
      count: 500,
      hasMore: true,
      scanTruncated: true,
    });
    expect(ownership?.summary).toContain('At least 500');
  });

  it('excludes completed work from active operational findings', async () => {
    const completed = work({
      id: WORK_A,
      projectId: PROJECT_A,
      displayId: 'WORK-000101',
      state: 'COMPLETE',
      type: 'TEST_ACTIVITY',
      accountableOwnerPersonId: null,
      executorPersonId: null,
      requestedDate: '2026-08-01T00:00:00.000Z',
      targetDate: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-01T00:00:00.000Z',
    });
    const relationships = {
      listForOperationalAnalysis: vi.fn().mockResolvedValue({ items: [], scanTruncated: false }),
    };
    const service = new OperationalAnalysisService(
      { list: vi.fn().mockResolvedValue([completed]) } as unknown as WorkService,
      relationships as unknown as RelationshipsService,
      {
        listForOperationalAnalysis: vi.fn().mockResolvedValue({ items: [], scanTruncated: false }),
      } as unknown as DocumentReviewService,
      {
        decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
      } as unknown as PolicyService,
    );

    const result = await service.analyze(manager, {});

    expect(relationships.listForOperationalAnalysis).toHaveBeenCalledWith(manager, []);
    expect(result.metrics.every((metric) => metric.count === 0)).toBe(true);
  });

  it('propagates bounded relationship and review scans without claiming missing evidence', async () => {
    const analysisWork = work({
      id: WORK_A,
      projectId: PROJECT_A,
      displayId: 'WORK-000101',
      state: 'IN_REVIEW',
      type: 'TEST_ACTIVITY',
      accountableOwnerPersonId: manager.personId,
      executorPersonId: manager.personId,
      updatedAt: '2026-08-16T00:00:00.000Z',
      targetDate: null,
    });
    const relationshipBase = {
      organizationId: ORG,
      source: { objectType: 'WorkItem' as const, objectId: WORK_A, revision: null },
      target: { objectType: 'WorkItem' as const, objectId: WORK_B, revision: null },
      createdByPersonId: manager.personId,
      createdAt: '2026-08-01T00:00:00.000Z',
      validFrom: '2026-08-01T00:00:00.000Z',
      validTo: null,
      confidence: null,
      sourceRationale: null,
      effectiveState: 'ACTIVE' as const,
    };
    const service = new OperationalAnalysisService(
      { list: vi.fn().mockResolvedValue([analysisWork]) } as unknown as WorkService,
      {
        listForOperationalAnalysis: vi.fn().mockResolvedValue({
          items: [
            {
              ...relationshipBase,
              id: '0190f000-0000-7000-8000-0000000000d1',
              type: 'BLOCKS',
            },
            {
              ...relationshipBase,
              id: '0190f000-0000-7000-8000-0000000000d2',
              type: 'DEPENDS_ON',
            },
          ],
          scanTruncated: true,
        }),
      } as unknown as RelationshipsService,
      {
        listForOperationalAnalysis: vi.fn().mockResolvedValue({
          items: [
            {
              id: '0190f000-0000-7000-8000-0000000000e1',
              documentRevisionId: '0190f000-0000-7000-8000-0000000000e2',
              revisionLabel: 'A',
              decisions: [{ decision: 'REQUEST_CHANGES' }, { decision: 'REQUEST_CHANGES' }],
            },
          ],
          scanTruncated: true,
        }),
      } as unknown as DocumentReviewService,
      {
        decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
      } as unknown as PolicyService,
    );

    const result = await service.analyze(manager, {});
    const repeatedReviews = result.metrics.find(
      (metric) => metric.key === 'REPEATED_REVIEW_FAILURES',
    );
    const missingEvidence = result.metrics.find((metric) => metric.key === 'MISSING_EVIDENCE');
    const contradictions = result.metrics.find((metric) => metric.key === 'CONTRADICTORY_RECORDS');

    expect(repeatedReviews).toMatchObject({ count: 1, hasMore: true, scanTruncated: true });
    expect(repeatedReviews?.summary).toContain('At least 1');
    expect(missingEvidence).toMatchObject({ count: 0, hasMore: false, scanTruncated: true });
    expect(contradictions).toMatchObject({ count: 2, hasMore: true, scanTruncated: true });
    expect(contradictions?.summary).toContain('At least 2');
  });
});
