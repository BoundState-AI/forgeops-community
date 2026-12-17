// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  OPERATIONAL_ANALYSIS_SCAN_CAP,
  OPERATIONAL_ANALYSIS_SOURCE_LIMIT,
  OperationalAnalysisRequestSchema,
  OperationalAnalysisResultSchema,
  RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  WORK_DASHBOARD_STALLED_DAYS,
  type AuthenticatedPrincipal,
  type OperationalAnalysisMetric,
  type OperationalAnalysisResult,
  type OperationalAnalysisSourceRef,
  type RelationshipListItem,
  type WorkItem,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DocumentReviewService } from '../document-reviews/document-review.service';
import { PolicyService } from '../policy/policy.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { WorkService } from '../work/work.service';

export const OPERATIONAL_ANALYSIS_SERVICE = Symbol('OPERATIONAL_ANALYSIS_SERVICE');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const OPERATIONAL_ACTIVE_STATES = new Set<WorkItem['state']>([
  'SUBMITTED',
  'TRIAGED',
  'APPROVED',
  'PLANNED',
  'READY',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
]);

@Injectable()
export class OperationalAnalysisService {
  constructor(
    @Inject(WorkService) private readonly work: WorkService,
    @Inject(RelationshipsService) private readonly relationships: RelationshipsService,
    @Inject(DocumentReviewService) private readonly documentReviews: DocumentReviewService,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async analyze(
    principal: AuthenticatedPrincipal,
    rawRequest: unknown,
  ): Promise<OperationalAnalysisResult> {
    this.authorize(principal, 'work.dashboard.manager.read');
    const parsed = OperationalAnalysisRequestSchema.safeParse(rawRequest ?? {});
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The operational analysis request is invalid.');
    }

    const now = new Date();
    const workItems = await this.work.list(principal);
    const scanTruncated = workItems.length >= OPERATIONAL_ANALYSIS_SCAN_CAP;
    const scannedWork = workItems.slice(0, OPERATIONAL_ANALYSIS_SCAN_CAP);
    const activeWork = scannedWork.filter((item) => OPERATIONAL_ACTIVE_STATES.has(item.state));
    const [relationshipScan, reviewScan] = await Promise.all([
      this.relationships.listForOperationalAnalysis(
        principal,
        activeWork.map((item) => item.id),
      ),
      this.documentReviews.listForOperationalAnalysis(principal),
    ]);
    const relationships = relationshipScan.items;
    const reviews = reviewScan.items;

    const stalledAt = new Date(now.getTime() - WORK_DASHBOARD_STALLED_DAYS * MS_PER_DAY);
    const stalled = activeWork.filter(
      (item) => new Date(item.updatedAt).getTime() <= stalledAt.getTime(),
    );
    const ownershipGaps = activeWork.filter(
      (item) => item.accountableOwnerPersonId === null || item.executorPersonId === null,
    );
    const inconsistentDates = activeWork.filter(
      (item) =>
        item.targetDate !== null &&
        new Date(item.targetDate).getTime() < new Date(item.requestedDate).getTime(),
    );
    const slippage = activeWork.filter(
      (item) =>
        item.targetDate !== null &&
        new Date(item.targetDate).getTime() < now.getTime() &&
        item.state !== 'COMPLETE',
    );

    const ownerBuckets = new Map<string, WorkItem[]>();
    for (const item of activeWork) {
      const key = item.accountableOwnerPersonId ?? 'UNASSIGNED';
      const bucket = ownerBuckets.get(key) ?? [];
      bucket.push(item);
      ownerBuckets.set(key, bucket);
    }
    const mean = ownerBuckets.size === 0 ? 0 : activeWork.length / ownerBuckets.size;
    const imbalanceItems = [...ownerBuckets.values()]
      .filter((bucket) => mean > 0 && bucket.length >= Math.max(2, Math.ceil(mean * 1.75)))
      .flat();

    const blocked = activeWork.filter((item) => item.state === 'BLOCKED');
    const bottleneckBuckets = new Map<string, WorkItem[]>();
    for (const item of blocked) {
      const key = item.executorPersonId ?? item.accountableOwnerPersonId ?? 'UNASSIGNED';
      const bucket = bottleneckBuckets.get(key) ?? [];
      bucket.push(item);
      bottleneckBuckets.set(key, bucket);
    }
    const bottleneckItems = [...bottleneckBuckets.values()]
      .filter((bucket) => bucket.length >= 2)
      .flat();

    const failureByReview = new Map<string, number>();
    for (const review of reviews) {
      const failures = review.decisions.filter(
        (decision) => decision.decision === 'REQUEST_CHANGES',
      );
      if (failures.length >= 2) {
        failureByReview.set(review.id, failures.length);
      }
    }
    const repeatedReviews = reviews.filter((review) => failureByReview.has(review.id));

    const evidencedWork = new Set(
      relationships
        .filter(
          (edge) =>
            edge.type === 'EVIDENCE_FOR' &&
            edge.effectiveState === 'ACTIVE' &&
            edge.target.objectType === 'WorkItem',
        )
        .map((edge) => edge.target.objectId),
    );
    const missingEvidence = activeWork.filter(
      (item) =>
        !relationshipScan.scanTruncated &&
        (item.state === 'IN_REVIEW' || item.type === 'TEST_ACTIVITY') &&
        !evidencedWork.has(item.id),
    );

    const pairMap = new Map<
      string,
      { blocks: boolean; depends: boolean; edges: RelationshipListItem[] }
    >();
    for (const edge of relationships) {
      if (
        edge.effectiveState !== 'ACTIVE' ||
        edge.source.objectType !== 'WorkItem' ||
        edge.target.objectType !== 'WorkItem'
      ) {
        continue;
      }
      if (edge.type !== 'BLOCKS' && edge.type !== 'DEPENDS_ON') continue;
      const key = `${edge.source.objectId}:${edge.target.objectId}`;
      const entry = pairMap.get(key) ?? { blocks: false, depends: false, edges: [] };
      entry.edges.push(edge);
      if (edge.type === 'BLOCKS') entry.blocks = true;
      if (edge.type === 'DEPENDS_ON') entry.depends = true;
      pairMap.set(key, entry);
    }
    const contradictoryEdges = [...pairMap.values()]
      .filter((entry) => entry.blocks && entry.depends)
      .flatMap((entry) => entry.edges);

    const metrics: OperationalAnalysisMetric[] = [
      metricFromWork(
        'STALLED_WORK',
        'Stalled work',
        stalled,
        scanTruncated,
        (item) => `Last update ${item.updatedAt}.`,
        WORK_DASHBOARD_STALLED_DAYS,
      ),
      metricFromWork(
        'OWNERSHIP_GAPS',
        'Ownership gaps',
        ownershipGaps,
        scanTruncated,
        (item) =>
          `Missing ${[
            item.accountableOwnerPersonId ? null : 'accountable owner',
            item.executorPersonId ? null : 'executor',
          ]
            .filter(Boolean)
            .join(' and ')}.`,
      ),
      metricFromWork(
        'BOTTLENECK_PATTERNS',
        'Bottleneck patterns',
        bottleneckItems,
        scanTruncated,
        () => 'Blocked work concentrated on a shared ownership path.',
      ),
      {
        key: 'REPEATED_REVIEW_FAILURES',
        label: 'Repeated review failures',
        summary:
          repeatedReviews.length === 0
            ? 'No authorized reviews show repeated REQUEST_CHANGES decisions in the bounded scan.'
            : `${countLabel(repeatedReviews.length, reviewScan.scanTruncated)} review(s) show repeated non-approval decisions.`,
        count: repeatedReviews.length,
        sources: repeatedReviews.slice(0, OPERATIONAL_ANALYSIS_SOURCE_LIMIT).map((review) => ({
          recordKind: 'DOCUMENT_REVIEW' as const,
          recordId: review.id,
          revisionId: review.documentRevisionId,
          displayId: review.revisionLabel,
          title: `Document review ${review.revisionLabel}`,
          detail: `Repeated REQUEST_CHANGES decisions (${failureByReview.get(review.id) ?? 0}).`,
          openPath: `/document-reviews#review-${review.id}`,
        })),
        hasMore:
          repeatedReviews.length > OPERATIONAL_ANALYSIS_SOURCE_LIMIT ||
          (reviewScan.scanTruncated && repeatedReviews.length > 0),
        scanTruncated: reviewScan.scanTruncated,
      },
      metricFromWork(
        'INCONSISTENT_DATES',
        'Inconsistent dates',
        inconsistentDates,
        scanTruncated,
        (item) => `Requested ${item.requestedDate}; target ${item.targetDate ?? 'none'}.`,
      ),
      metricFromWork(
        'WORKLOAD_IMBALANCE',
        'Workload imbalance',
        imbalanceItems,
        scanTruncated,
        () => 'Owner workload exceeds the imbalance threshold in the scanned set.',
      ),
      metricFromWork(
        'LIKELY_SCHEDULE_SLIPPAGE',
        'Likely schedule slippage',
        slippage,
        scanTruncated,
        (item) => `Target date ${item.targetDate ?? 'none'} has passed.`,
      ),
      metricFromWork(
        'MISSING_EVIDENCE',
        'Missing evidence',
        missingEvidence,
        scanTruncated || relationshipScan.scanTruncated,
        () => 'No active EVIDENCE_FOR relationship targets this work item.',
      ),
      {
        key: 'CONTRADICTORY_RECORDS',
        label: 'Contradictory records',
        summary:
          contradictoryEdges.length === 0
            ? 'No contradictory BLOCKS/DEPENDS_ON pairs were found in the bounded relationship scan.'
            : `${countLabel(contradictoryEdges.length, relationshipScan.scanTruncated)} contradictory dependency edge(s) observed.`,
        count: contradictoryEdges.length,
        sources: contradictoryEdges
          .slice(0, OPERATIONAL_ANALYSIS_SOURCE_LIMIT)
          .map((edge) => relationshipSource(edge)),
        hasMore:
          contradictoryEdges.length > OPERATIONAL_ANALYSIS_SOURCE_LIMIT ||
          (relationshipScan.scanTruncated && contradictoryEdges.length > 0),
        scanTruncated: relationshipScan.scanTruncated,
      },
    ];

    return OperationalAnalysisResultSchema.parse({
      organizationId: principal.organizationId,
      generatedAt: now.toISOString(),
      availability: 'READY',
      disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
      metrics,
    });
  }

  private authorize(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    const decision = this.policy.decide({
      principal: {
        organizationId: principal.organizationId,
        personId: principal.personId,
        roleKeys: principal.roleKeys,
      },
      action,
      resource: { organizationId: principal.organizationId },
    });
    if (decision.effect !== 'ALLOW') {
      throw new ForgeOpsError('FORBIDDEN', decision.reason ?? 'forbidden');
    }
  }
}

function metricFromWork(
  key: OperationalAnalysisMetric['key'],
  label: string,
  items: readonly WorkItem[],
  scanTruncated: boolean,
  detail: (item: WorkItem) => string,
  stalledDays?: number,
): OperationalAnalysisMetric {
  const sources = items
    .slice(0, OPERATIONAL_ANALYSIS_SOURCE_LIMIT)
    .map((item) => workSource(item, detail(item)));
  const sourceCapped = items.length > OPERATIONAL_ANALYSIS_SOURCE_LIMIT;
  const count = items.length;
  const emptySummary =
    key === 'STALLED_WORK'
      ? `No authorized work is stalled beyond ${stalledDays ?? WORK_DASHBOARD_STALLED_DAYS} days in the scanned set.`
      : `No ${label.toLowerCase()} findings in the scanned authorized set.`;
  return {
    key,
    label,
    summary:
      count === 0
        ? emptySummary
        : `${countLabel(count, scanTruncated)} authorized finding(s) for ${label.toLowerCase()}.`,
    count,
    sources: count === 0 ? [] : sources,
    hasMore: sourceCapped || (scanTruncated && count > 0),
    scanTruncated,
  };
}

function countLabel(count: number, incomplete: boolean): string {
  return incomplete ? `At least ${count}` : String(count);
}

function workSource(item: WorkItem, detail: string): OperationalAnalysisSourceRef {
  return {
    recordKind: 'WORK_ITEM',
    recordId: item.id,
    revisionId: null,
    displayId: item.displayId,
    title: item.title,
    detail,
    openPath: `/work/${item.id}`,
  };
}

function relationshipSource(edge: RelationshipListItem): OperationalAnalysisSourceRef {
  const workId =
    edge.source.objectType === 'WorkItem'
      ? edge.source.objectId
      : edge.target.objectType === 'WorkItem'
        ? edge.target.objectId
        : edge.id;
  return {
    recordKind: 'RELATIONSHIP',
    recordId: edge.id,
    revisionId: null,
    displayId: `REL-${edge.id.slice(0, 8)}`,
    title: `${edge.type} relationship`,
    detail: 'Contradictory BLOCKS and DEPENDS_ON semantics on the same work pair.',
    openPath: `/work/${workId}`,
  };
}
