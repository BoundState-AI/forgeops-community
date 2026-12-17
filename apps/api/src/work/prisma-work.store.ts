// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import { EXECUTION_PARTY_EDGES } from '@forgeops/policy';
import {
  ACTIVE_WORK_ITEM_STATES_FOR_PRIORITY_CONFLICTS,
  ACTIVE_WORK_PRIORITY_CONFLICT_STATES,
  formatWorkItemDisplayId,
  findCompetingPriorityPairs,
  normalizeWorkItemTitle,
  PRE_TRIAGE_WORK_ITEM_STATES,
  WORK_ITEM_AUTHORIZING_SLOTS,
  WORK_ITEM_DETAIL_COLLECTION_LIMIT,
  WORK_ITEM_LIST_LIMIT,
  WORK_PRIORITY_CONFLICT_CANDIDATE_LIMIT,
  WORK_PRIORITY_CONFLICT_CREATION_LIMIT,
  WORK_PRIORITY_CONFLICT_HISTORY_LIMIT,
  WORK_PRIORITY_CONFLICT_QUEUE_LIMIT,
  WORK_TRANSITION_CONTRACT_VERSION,
  WorkItemAttachmentSchema,
  WorkItemCommentSchema,
  WorkItemSchema,
  WorkItemDuplicateCandidateSchema,
  WorkItemTransitionRecordSchema,
  WorkDependencyListSchema,
  WorkDependencySchema,
  TRACE_LIMITS,
  isWorkDependencySatisfied,
  workDependencyStatus,
  workDependencyWouldCreateCycle,
  WORK_DEPENDENCY_LIST_LIMIT,
  WorkPriorityConflictSchema,
  PersonalWorkDashboardSchema,
  ManagerWorkDashboardSchema,
  WorkDashboardMetricSchema,
  WorkDashboardGroupSchema,
  WORK_DASHBOARD_RECORD_LIMIT,
  WORK_DASHBOARD_GROUP_LIMIT,
  WORK_DASHBOARD_DUE_SOON_DAYS,
  WORK_DASHBOARD_STALLED_DAYS,
  type WorkDashboardMetric,
  type WorkDashboardGroup,
  type PersonalWorkDashboard,
  type ManagerWorkDashboard,
  type WorkItem,
  type WorkItemAttachment,
  type WorkItemComment,
  type WorkItemDetail,
  type WorkItemDuplicateCandidate,
  type WorkItemPage,
  type WorkItemQuery,
  type WorkItemTransitionRecord,
  type WorkItemType,
  type WorkDependency,
  type WorkDependencyList,
  type WorkDependencyType,
  type WorkItemState,
  type WorkPriorityConflict,
  type WorkPriorityConflictCandidate,
  type WorkPriorityConflictQuery,
  type PriorityClass,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import {
  currentCorrelationId,
  resolveCorrelationId,
} from '../common/correlation/correlation-context';
import { PrismaService, type Prisma } from '../infrastructure/database/prisma.service';
import type {
  DuplicateCandidateQuery,
  TransitionClaim,
  AddAttachmentInput,
  AddCommentInput,
  ApplyTransitionInput,
  CreateWorkItemInput,
  StoredWorkItem,
  TransitionOutcome,
  UpdateWorkItemInput,
  ResolvePriorityConflictInput,
  WorkItemVersionSnapshot,
  WorkStore,
  CreateWorkDependencyInput,
  CreateWorkDependencyResult,
  DeleteWorkDependencyResult,
} from './work.store';

type WorkPrisma = Pick<
  PrismaService,
  | '$transaction'
  | '$queryRaw'
  | 'workItem'
  | 'workItemParty'
  | 'workItemComment'
  | 'workItemAttachment'
  | 'workItemTransition'
  | 'workDependency'
  | 'workItemSequence'
  | 'idempotencyRecord'
  | 'workPriorityConflict'
  | 'workPriorityConflictItem'
  | 'person'
  | 'role'
  | 'roleAssignment'
  | 'workItemVersionSnapshot'
>;

type PriorityConflictTransaction = Prisma.TransactionClient;

export interface CreateLinkedClosureActionInput {
  organizationId: string;
  projectId: string;
  requesterPersonId: string;
  actorSessionId: string | null;
  title: string;
  description: string;
  type: WorkItemType;
  accountableOwnerPersonId: string | null;
  nextAction: string;
  acceptanceCriteria: string;
  linkedObjectType: string;
  linkedObjectId: string;
}

const IDEMPOTENCY_SCOPE = 'work.transition';
const PARTY_INCLUDE = { parties: true } as const;
const LINKED_CLOSURE_ACTION_CANNOT_CANCEL =
  'A work item linked as a closure action cannot be cancelled';

const DEPENDENCY_INCLUDE = {
  predecessor: {
    select: { id: true, displayId: true, title: true, state: true },
  },
  successor: {
    select: { id: true, displayId: true, title: true, state: true },
  },
} as const;

function unresolvedDependencyWhere(organizationId: string, workItemId: string) {
  return {
    organizationId,
    successorWorkItemId: workItemId,
    OR: [
      {
        type: 'FINISH_TO_START' as const,
        predecessor: {
          is: { state: { notIn: ['COMPLETE', 'VERIFIED', 'CLOSED'] as WorkItemState[] } },
        },
      },
      {
        type: 'APPROVAL' as const,
        predecessor: {
          is: {
            state: {
              notIn: [
                'APPROVED',
                'PLANNED',
                'READY',
                'IN_PROGRESS',
                'BLOCKED',
                'IN_REVIEW',
                'COMPLETE',
                'VERIFIED',
                'CLOSED',
              ] as WorkItemState[],
            },
          },
        },
      },
      {
        type: 'EVIDENCE' as const,
        predecessor: {
          is: { state: { notIn: ['VERIFIED', 'CLOSED'] as WorkItemState[] } },
        },
      },
      {
        type: 'EXTERNAL' as const,
        predecessor: { is: { state: { notIn: ['CLOSED'] as WorkItemState[] } } },
      },
    ],
  };
}

/** Prisma reports a unique-constraint violation as P2002. */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

function isLinkedClosureActionCancellationViolation(error: unknown): boolean {
  return error instanceof Error && error.message.includes(LINKED_CLOSURE_ACTION_CANNOT_CANCEL);
}

/** Thrown inside a transaction to force a rollback on a stale version. */
class VersionConflictSignal extends Error {
  constructor(readonly currentVersion: number) {
    super('version-conflict');
  }
}

class UnresolvedPrerequisiteSignal extends Error {
  constructor(readonly count: number) {
    super('unresolved-prerequisite');
  }
}

function decimalToNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  return Number(value);
}

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

interface PartyRow {
  personId: string;
  role: string;
}

const PRIORITY_CONFLICT_INCLUDE = {
  executionHolder: { select: { displayName: true } },
  manager: { select: { displayName: true } },
  items: {
    orderBy: { capturedAt: 'asc' as const },
    include: { requester: { select: { displayName: true } } },
  },
} as const;

const DASHBOARD_RECORD_SELECT = {
  id: true,
  organizationId: true,
  displayId: true,
  title: true,
  state: true,
  priority: true,
  targetDate: true,
  accountableOwnerPersonId: true,
  executorPersonId: true,
  blockerDescription: true,
  escalationState: true,
  updatedAt: true,
} as const;

function mapDashboardRecord(row: Record<string, unknown>) {
  return {
    id: row['id'],
    organizationId: row['organizationId'],
    displayId: row['displayId'],
    title: row['title'],
    state: row['state'],
    priority: row['priority'] ?? null,
    targetDate: iso(row['targetDate'] as Date | null),
    accountableOwnerPersonId: row['accountableOwnerPersonId'] ?? null,
    executorPersonId: row['executorPersonId'] ?? null,
    blockerDescription: row['blockerDescription'] ?? null,
    escalationState: row['escalationState'] ?? null,
    updatedAt: (row['updatedAt'] as Date).toISOString(),
  };
}

function mapWorkItem(row: Record<string, unknown>, parties: readonly PartyRow[]): WorkItem {
  return WorkItemSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    displayId: row['displayId'],
    title: row['title'],
    description: row['description'],
    type: row['type'],
    state: row['state'],
    requesterUrgency: row['requesterUrgency'] ?? null,
    priority: row['priority'] ?? null,
    projectId: row['projectId'],
    requesterPersonId: row['requesterPersonId'],
    approverPersonId: row['approverPersonId'] ?? null,
    accountableOwnerPersonId: row['accountableOwnerPersonId'] ?? null,
    executorPersonId: row['executorPersonId'] ?? null,
    requestedDate: (row['requestedDate'] as Date).toISOString(),
    targetDate: iso(row['targetDate'] as Date | null),
    nextAction: row['nextAction'] ?? null,
    acceptanceCriteria: row['acceptanceCriteria'] ?? null,
    securityClassification: row['securityClassification'],
    estimatedEffortHours: decimalToNumber(row['estimatedEffortHours']),
    remainingEffortHours: decimalToNumber(row['remainingEffortHours']),
    plannedStart: iso(row['plannedStart'] as Date | null),
    plannedFinish: iso(row['plannedFinish'] as Date | null),
    actualStart: iso(row['actualStart'] as Date | null),
    actualFinish: iso(row['actualFinish'] as Date | null),
    riskLevel: row['riskLevel'] ?? null,
    confidence: row['confidence'] ?? null,
    costEstimate: decimalToNumber(row['costEstimate']),
    tags: row['tags'] ?? [],
    location: row['location'] ?? null,
    requiredSkills: row['requiredSkills'] ?? [],
    externalReference: row['externalReference'] ?? null,
    stateBeforeBlock: row['stateBeforeBlock'] ?? null,
    blockerDescription: row['blockerDescription'] ?? null,
    blockerOwnerPersonId: row['blockerOwnerPersonId'] ?? null,
    dateBlocked: iso(row['dateBlocked'] as Date | null),
    expectedResolutionDate: iso(row['expectedResolutionDate'] as Date | null),
    blockerImpact: row['blockerImpact'] ?? null,
    escalationState: row['escalationState'] ?? null,
    version: row['version'],
    createdAt: (row['createdAt'] as Date).toISOString(),
    updatedAt: (row['updatedAt'] as Date).toISOString(),
    contributorPersonIds: parties
      .filter(({ role }) => role === 'CONTRIBUTOR')
      .map(({ personId }) => personId),
    reviewerPersonIds: parties
      .filter(({ role }) => role === 'REVIEWER')
      .map(({ personId }) => personId),
  });
}

function mapComment(row: Record<string, unknown>): WorkItemComment {
  return WorkItemCommentSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    workItemId: row['workItemId'],
    authorPersonId: row['authorPersonId'],
    body: row['body'],
    createdAt: (row['createdAt'] as Date).toISOString(),
    updatedAt: (row['updatedAt'] as Date).toISOString(),
    editedAt: iso(row['editedAt'] as Date | null),
  });
}

function mapAttachment(row: Record<string, unknown>): WorkItemAttachment {
  const byteSize = row['byteSize'];

  return WorkItemAttachmentSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    workItemId: row['workItemId'],
    kind: row['kind'],
    label: row['label'],
    uri: row['uri'] ?? null,
    storageKey: row['storageKey'] ?? null,
    contentHash: row['contentHash'] ?? null,
    contentType: row['contentType'] ?? null,
    byteSize: byteSize === null || byteSize === undefined ? null : Number(byteSize),
    uploadedByPersonId: row['uploadedByPersonId'],
    createdAt: (row['createdAt'] as Date).toISOString(),
  });
}

function mapTransition(row: Record<string, unknown>): WorkItemTransitionRecord {
  return WorkItemTransitionRecordSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    workItemId: row['workItemId'],
    fromState: row['fromState'],
    toState: row['toState'],
    actorPersonId: row['actorPersonId'],
    contractVersion: row['contractVersion'],
    rationale: row['rationale'] ?? null,
    reasonCode: row['reasonCode'] ?? null,
    cancellationReferenceWorkItemId: row['cancellationReferenceWorkItemId'] ?? null,
    blockerResolutionSummary: row['blockerResolutionSummary'] ?? null,
    stateBeforeBlock: row['stateBeforeBlock'] ?? null,
    correlationId: row['correlationId'],
    workItemVersion: row['workItemVersion'],
    occurredAt: (row['occurredAt'] as Date).toISOString(),
  });
}

function mapDependency(row: Record<string, unknown>): WorkDependency {
  const predecessor = row['predecessor'] as Record<string, unknown>;
  const successor = row['successor'] as Record<string, unknown>;
  const type = row['type'] as WorkDependencyType;
  const predecessorState = predecessor['state'] as WorkItemState;
  const successorState = successor['state'] as WorkItemState;

  return WorkDependencySchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    predecessorWorkItemId: row['predecessorWorkItemId'],
    predecessorDisplayId: predecessor['displayId'],
    predecessorTitle: predecessor['title'],
    predecessorState,
    successorWorkItemId: row['successorWorkItemId'],
    successorDisplayId: successor['displayId'],
    successorTitle: successor['title'],
    successorState,
    type,
    status: workDependencyStatus(type, predecessorState),
    rationale: row['rationale'] ?? null,
    externalReference: row['externalReference'] ?? null,
    createdByPersonId: row['createdByPersonId'],
    createdAt: (row['createdAt'] as Date).toISOString(),
  });
}

function mapPriorityConflict(row: Record<string, unknown>): WorkPriorityConflict {
  const holder = row['executionHolder'] as { displayName: string };
  const manager = row['manager'] as { displayName: string };
  const items = row['items'] as Array<Record<string, unknown>>;

  return WorkPriorityConflictSchema.parse({
    id: row['id'],
    organizationId: row['organizationId'],
    executionHolderPersonId: row['executionHolderPersonId'],
    executionHolderDisplayName: holder.displayName,
    managerPersonId: row['managerPersonId'],
    managerDisplayName: manager.displayName,
    state: row['state'],
    resolutionCode: row['resolutionCode'] ?? null,
    resolutionSummary: row['resolutionSummary'] ?? null,
    detectedAt: (row['detectedAt'] as Date).toISOString(),
    acknowledgedAt: iso(row['acknowledgedAt'] as Date | null),
    resolvedAt: iso(row['resolvedAt'] as Date | null),
    resolvedByPersonId: row['resolvedByPersonId'] ?? null,
    version: row['version'],
    items: items.map((item) => {
      const requester = item['requester'] as { displayName: string };

      return {
        workItemId: item['workItemId'],
        workItemDisplayId: item['workItemDisplayId'],
        workItemTitle: item['workItemTitle'],
        requesterPersonId: item['requesterPersonId'],
        requesterDisplayName: requester.displayName,
        priority: item['priority'],
        targetDate: iso(item['targetDate'] as Date | null),
        estimatedEffortHours: decimalToNumber(item['estimatedEffortHours']),
        remainingEffortHours: decimalToNumber(item['remainingEffortHours']),
        capturedAt: (item['capturedAt'] as Date).toISOString(),
      };
    }),
  });
}

function correlationId(): string {
  return currentCorrelationId() ?? resolveCorrelationId(undefined);
}

function priorityConflictPairKey(firstWorkItemId: string, secondWorkItemId: string): string {
  return [firstWorkItemId, secondWorkItemId].sort().join(':');
}

interface PriorityConflictEvidenceRow {
  workItemId: string;
  workItemDisplayId: string;
  workItemTitle: string;
  requesterPersonId: string;
  priority: PriorityClass | null;
  targetDate: Date | null;
  estimatedEffortHours: Prisma.Decimal | null;
  remainingEffortHours: Prisma.Decimal | null;
}

function sameNullableDate(left: Date | null, right: Date | null): boolean {
  return left?.getTime() === right?.getTime();
}

function sameNullableNumber(left: unknown, right: unknown): boolean {
  return decimalToNumber(left) === decimalToNumber(right);
}

function priorityConflictEvidenceMatches(
  current: readonly PriorityConflictEvidenceRow[],
  snapshot: readonly PriorityConflictEvidenceRow[],
): boolean {
  return (
    current.length === snapshot.length &&
    current.every((row, index) => {
      const captured = snapshot[index];

      return (
        captured !== undefined &&
        row.workItemId === captured.workItemId &&
        row.workItemDisplayId === captured.workItemDisplayId &&
        row.workItemTitle === captured.workItemTitle &&
        row.requesterPersonId === captured.requesterPersonId &&
        row.priority === captured.priority &&
        sameNullableDate(row.targetDate, captured.targetDate) &&
        sameNullableNumber(row.estimatedEffortHours, captured.estimatedEffortHours) &&
        sameNullableNumber(row.remainingEffortHours, captured.remainingEffortHours)
      );
    })
  );
}

@Injectable()
export class PrismaWorkStore implements WorkStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: WorkPrisma,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  /** Serialize graph mutations and lifecycle transitions within one tenant. */
  private async lockOrganization(
    transaction: Prisma.TransactionClient,
    organizationId: string,
  ): Promise<void> {
    // Unit-test transaction doubles predate this lock and intentionally omit
    // raw-query methods. Real Prisma transaction clients always provide it.
    if (typeof transaction.$executeRaw === 'function') {
      await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}, 0))
      `;
    }
  }

  private async unresolvedDependenciesInTransaction(
    transaction: Prisma.TransactionClient,
    organizationId: string,
    workItemId: string,
  ): Promise<number> {
    const dependencyClient = (
      transaction as unknown as {
        workDependency?: {
          count?: (args: unknown) => Promise<number>;
          findMany: (
            args: unknown,
          ) => Promise<readonly { type: string; predecessor: { state: string } }[]>;
        };
      }
    ).workDependency;

    if (!dependencyClient) {
      // Compatibility for old unit doubles; production clients always have
      // the generated model after the M1.4 migration.
      return 0;
    }

    if (dependencyClient.count) {
      return dependencyClient.count({
        where: unresolvedDependencyWhere(organizationId, workItemId),
      });
    }

    const dependencies = await dependencyClient.findMany({
      where: { organizationId, successorWorkItemId: workItemId },
      select: { type: true, predecessor: { select: { state: true } } },
    });

    return dependencies.filter(
      (dependency) =>
        !isWorkDependencySatisfied(
          dependency.type as WorkDependencyType,
          dependency.predecessor.state as WorkItemState,
        ),
    ).length;
  }

  /**
   * Re-evaluate only the execution holders touched by a work-item mutation.
   * Detection is deliberately inside the caller's transaction: the work edit,
   * immutable evidence snapshot, manager routing and audit event either all
   * commit or none of them do.
   */
  private async refreshPriorityConflicts(
    transaction: PriorityConflictTransaction,
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    holderPersonIds: readonly (string | null)[],
  ): Promise<void> {
    const holders = [
      ...new Set(holderPersonIds.filter((personId): personId is string => Boolean(personId))),
    ];

    for (const holderPersonId of holders) {
      const rows = await transaction.workItem.findMany({
        where: {
          organizationId,
          state: { in: [...ACTIVE_WORK_ITEM_STATES_FOR_PRIORITY_CONFLICTS] },
          priority: { not: null },
          OR: [
            { executorPersonId: holderPersonId },
            { executorPersonId: null, accountableOwnerPersonId: holderPersonId },
          ],
        },
        select: {
          id: true,
          requesterPersonId: true,
          priority: true,
          state: true,
          accountableOwnerPersonId: true,
          executorPersonId: true,
          targetDate: true,
          estimatedEffortHours: true,
          remainingEffortHours: true,
          displayId: true,
          title: true,
        },
        orderBy: { id: 'asc' },
        take: WORK_PRIORITY_CONFLICT_CANDIDATE_LIMIT + 1,
      });

      // Do not partially reconcile a holder: omitted work could make us clear
      // valid conflicts. A bounded no-op is safer and leaves existing evidence
      // intact until the backlog returns to an operational size.
      if (rows.length > WORK_PRIORITY_CONFLICT_CANDIDATE_LIMIT) {
        continue;
      }

      const candidates = rows.map((row): WorkPriorityConflictCandidate => ({
        id: row.id,
        requesterPersonId: row.requesterPersonId,
        priority: row.priority,
        state: row.state,
        accountableOwnerPersonId: row.accountableOwnerPersonId,
        executorPersonId: row.executorPersonId,
        targetDate: iso(row.targetDate),
        estimatedEffortHours: decimalToNumber(row.estimatedEffortHours),
        remainingEffortHours: decimalToNumber(row.remainingEffortHours),
      }));
      const pairs = findCompetingPriorityPairs(candidates);
      const pairsByKey = new Map(
        pairs.map((pair) => [priorityConflictPairKey(pair[0].id, pair[1].id), pair] as const),
      );

      const conflictSelect = {
        id: true,
        firstWorkItemId: true,
        secondWorkItemId: true,
        state: true,
        version: true,
        acknowledgedAt: true,
        items: {
          orderBy: { capturedAt: 'asc' },
          select: {
            workItemId: true,
            workItemDisplayId: true,
            workItemTitle: true,
            requesterPersonId: true,
            priority: true,
            targetDate: true,
            estimatedEffortHours: true,
            remainingEffortHours: true,
          },
        },
      } as const;

      // Terminal history is intentionally bounded for response/maintenance
      // cost, but active rows are never a bounded slice: an omitted active row
      // can be re-created and collide with the pair uniqueness constraint.
      const [history, activeConflicts] = await Promise.all([
        transaction.workPriorityConflict.findMany({
          where: {
            organizationId,
            executionHolderPersonId: holderPersonId,
            state: { notIn: [...ACTIVE_WORK_PRIORITY_CONFLICT_STATES] },
          },
          orderBy: [{ detectedAt: 'desc' }, { id: 'desc' }],
          take: WORK_PRIORITY_CONFLICT_HISTORY_LIMIT,
          select: conflictSelect,
        }),
        transaction.workPriorityConflict.findMany({
          where: {
            organizationId,
            executionHolderPersonId: holderPersonId,
            state: { in: [...ACTIVE_WORK_PRIORITY_CONFLICT_STATES] },
          },
          orderBy: [{ detectedAt: 'desc' }, { id: 'desc' }],
          select: conflictSelect,
        }),
      ]);

      const latestByKey = new Map<string, (typeof history)[number]>();
      const activeByKey = new Map<string, (typeof activeConflicts)[number]>();

      for (const conflict of history) {
        const key = priorityConflictPairKey(conflict.firstWorkItemId, conflict.secondWorkItemId);
        latestByKey.set(key, conflict);
      }

      for (const conflict of activeConflicts) {
        const key = priorityConflictPairKey(conflict.firstWorkItemId, conflict.secondWorkItemId);
        // An active row is the authoritative current record for its pair even
        // if a newer terminal row happens to be inside the bounded history.
        latestByKey.set(key, conflict);
        activeByKey.set(key, conflict);
      }

      const activeKeys = new Set<string>();

      for (const conflict of activeByKey.values()) {
        const key = priorityConflictPairKey(conflict.firstWorkItemId, conflict.secondWorkItemId);
        const pair = pairsByKey.get(key);
        const currentEvidence = pair
          ? pair.map((candidate) => {
              const row = rows.find((currentRow) => currentRow.id === candidate.id);

              return row
                ? {
                    workItemId: row.id,
                    workItemDisplayId: row.displayId,
                    workItemTitle: row.title,
                    requesterPersonId: row.requesterPersonId,
                    priority: row.priority,
                    targetDate: row.targetDate,
                    estimatedEffortHours: row.estimatedEffortHours,
                    remainingEffortHours: row.remainingEffortHours,
                  }
                : null;
            })
          : null;

        if (
          currentEvidence &&
          currentEvidence.every(
            (evidence): evidence is PriorityConflictEvidenceRow => evidence !== null,
          ) &&
          priorityConflictEvidenceMatches(currentEvidence, conflict.items)
        ) {
          activeKeys.add(key);
          continue;
        }

        const now = new Date();
        const cleared = await transaction.workPriorityConflict.updateMany({
          where: {
            organizationId,
            id: conflict.id,
            version: conflict.version,
            state: { in: [...ACTIVE_WORK_PRIORITY_CONFLICT_STATES] },
          },
          data: {
            state: 'AUTO_CLEARED',
            resolutionCode: 'CONDITION_CLEARED',
            resolutionSummary: 'The competing-priority condition no longer holds.',
            resolvedByPersonId: actorPersonId,
            resolvedAt: now,
            acknowledgedAt: conflict.acknowledgedAt ?? now,
            version: { increment: 1 },
          },
        });

        if (cleared.count === 1) {
          await this.audit.record(transaction, {
            organizationId,
            actorPersonId,
            actorSessionId,
            action: 'work.priority_conflict.auto_clear',
            objectType: 'WorkPriorityConflict',
            objectId: conflict.id,
            summary: 'Priority conflict auto-cleared after its condition changed.',
            details: {
              resolutionCode: 'CONDITION_CLEARED',
              fromState: conflict.state,
              toState: 'AUTO_CLEARED',
              expectedVersion: conflict.version,
              version: conflict.version + 1,
            },
          });
        }
      }

      let createdConflictCount = 0;

      for (const [first, second] of pairs) {
        if (createdConflictCount >= WORK_PRIORITY_CONFLICT_CREATION_LIMIT) {
          break;
        }
        const key = priorityConflictPairKey(first.id, second.id);

        if (activeKeys.has(key)) {
          continue;
        }

        if (first.priority === null || second.priority === null) {
          continue;
        }

        const firstRow = rows.find((row) => row.id === first.id);
        const secondRow = rows.find((row) => row.id === second.id);

        if (!firstRow || !secondRow) {
          continue;
        }

        const currentEvidence: PriorityConflictEvidenceRow[] = [firstRow, secondRow].map((row) => ({
          workItemId: row.id,
          workItemDisplayId: row.displayId,
          workItemTitle: row.title,
          requesterPersonId: row.requesterPersonId,
          priority: row.priority,
          targetDate: row.targetDate,
          estimatedEffortHours: row.estimatedEffortHours,
          remainingEffortHours: row.remainingEffortHours,
        }));

        const latest = latestByKey.get(key);

        if (
          latest &&
          (latest.state === 'RESOLVED' || latest.state === 'DISMISSED') &&
          priorityConflictEvidenceMatches(currentEvidence, latest.items)
        ) {
          continue;
        }

        const managerPersonId = await this.resolveConflictManager(
          transaction,
          organizationId,
          holderPersonId,
        );

        const conflictId = uuidv7();

        await transaction.$executeRaw`SAVEPOINT forgeops_priority_conflict_insert`;

        try {
          await transaction.workPriorityConflict.create({
            data: {
              id: conflictId,
              organizationId,
              executionHolderPersonId: holderPersonId,
              managerPersonId,
              firstWorkItemId: first.id,
              secondWorkItemId: second.id,
              state: 'OPEN',
            },
          });

          await transaction.$executeRaw`RELEASE SAVEPOINT forgeops_priority_conflict_insert`;
        } catch (error) {
          // A concurrent mutation may have detected the same canonical pair
          // first. Roll back only the insert attempt so PostgreSQL does not
          // leave the enclosing work-item transaction aborted. Child evidence
          // and audit are written only by the winner.
          await transaction.$executeRaw`ROLLBACK TO SAVEPOINT forgeops_priority_conflict_insert`;
          await transaction.$executeRaw`RELEASE SAVEPOINT forgeops_priority_conflict_insert`;

          if (isUniqueViolation(error)) {
            continue;
          }

          throw error;
        }

        await transaction.workPriorityConflictItem.create({
          data: {
            id: uuidv7(),
            organizationId,
            conflictId,
            workItemId: first.id,
            workItemDisplayId: firstRow.displayId,
            workItemTitle: firstRow.title,
            requesterPersonId: first.requesterPersonId,
            priority: first.priority,
            targetDate: firstRow.targetDate,
            estimatedEffortHours: firstRow.estimatedEffortHours,
            remainingEffortHours: firstRow.remainingEffortHours,
          },
        });

        await transaction.workPriorityConflictItem.create({
          data: {
            id: uuidv7(),
            organizationId,
            conflictId,
            workItemId: second.id,
            workItemDisplayId: secondRow.displayId,
            workItemTitle: secondRow.title,
            requesterPersonId: second.requesterPersonId,
            priority: second.priority,
            targetDate: secondRow.targetDate,
            estimatedEffortHours: secondRow.estimatedEffortHours,
            remainingEffortHours: secondRow.remainingEffortHours,
          },
        });

        await this.audit.record(transaction, {
          organizationId,
          actorPersonId,
          actorSessionId,
          action: 'work.priority_conflict.detect',
          objectType: 'WorkPriorityConflict',
          objectId: conflictId,
          summary: `Competing priorities detected for ${holderPersonId}.`,
          details: {
            executionHolderPersonId: holderPersonId,
            managerPersonId,
            workItemIds: [first.id, second.id],
            requesterPersonIds: [first.requesterPersonId, second.requesterPersonId],
            priorities: [first.priority, second.priority],
            targetDates: [first.targetDate, second.targetDate],
            estimatedEffortHours: [first.estimatedEffortHours, second.estimatedEffortHours],
            remainingEffortHours: [first.remainingEffortHours, second.remainingEffortHours],
          },
        });
        createdConflictCount += 1;
      }
    }
  }

  private async resolveConflictManager(
    transaction: PriorityConflictTransaction,
    organizationId: string,
    holderPersonId: string,
  ): Promise<string> {
    const holder = await transaction.person.findFirst({
      where: { organizationId, id: holderPersonId, status: 'ACTIVE' },
      select: { managerPersonId: true },
    });

    if (holder?.managerPersonId && holder.managerPersonId !== holderPersonId) {
      const manager = await transaction.person.findFirst({
        where: {
          organizationId,
          id: holder.managerPersonId,
          status: 'ACTIVE',
        },
        select: { id: true },
      });

      if (manager) {
        return manager.id;
      }
    }

    const functionalManagerRole = await transaction.role.findFirst({
      where: { organizationId, key: 'FUNCTIONAL_MANAGER', active: true },
      select: { id: true },
    });
    const assignment = functionalManagerRole
      ? await transaction.roleAssignment.findFirst({
          where: {
            organizationId,
            roleId: functionalManagerRole.id,
            personId: { not: holderPersonId },
            person: { status: 'ACTIVE' },
          },
          orderBy: { assignedAt: 'asc' },
          select: { personId: true },
        })
      : null;

    if (!assignment) {
      throw new Error('No active manager is available for a competing-priority conflict.');
    }

    return assignment.personId;
  }

  async create(input: CreateWorkItemInput): Promise<WorkItem> {
    const created = await this.prisma.$transaction(async (transaction) => {
      await transaction.workItemSequence.upsert({
        where: { organizationId: input.organizationId },
        create: { organizationId: input.organizationId, nextValue: 1 },
        update: {},
      });
      // The row-level lock taken by this increment serialises concurrent
      // creations, so display identifiers are gap-free and unique.
      const sequence = await transaction.workItemSequence.update({
        where: { organizationId: input.organizationId },
        data: { nextValue: { increment: 1 } },
      });
      const sequenceNumber = sequence.nextValue - 1;

      const workItem = await transaction.workItem.create({
        data: {
          id: uuidv7(),
          organizationId: input.organizationId,
          displayId: formatWorkItemDisplayId(sequenceNumber),
          sequenceNumber,
          title: input.title,
          normalizedTitle: input.normalizedTitle,
          description: input.description,
          type: input.type,
          state: input.initialState,
          projectId: input.projectId,
          requesterUrgency: input.requesterUrgency,
          requesterPersonId: input.requesterPersonId,
          requestedDate: input.requestedDate,
          targetDate: input.targetDate,
          nextAction: input.nextAction,
          acceptanceCriteria: input.acceptanceCriteria,
          securityClassification: input.securityClassification,
          externalReference: input.externalReference,
        },
        include: PARTY_INCLUDE,
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.requesterPersonId,
        actorSessionId: input.actorSessionId,
        action: 'work.item.create',
        objectType: 'WorkItem',
        objectId: workItem.id,
        summary: `Work item ${workItem.displayId} created in ${workItem.state}.`,
        details: {
          displayId: workItem.displayId,
          type: workItem.type,
          state: workItem.state,
          projectId: workItem.projectId,
          requesterUrgency: workItem.requesterUrgency,
        },
      });

      // Creation currently admits only Draft/Submitted rows and does not
      // accept owner, executor, or approved priority fields, so this is a
      // no-op for today's intake contract. Keep the detector in the same
      // transaction boundary anyway: if a future create variant can arrive
      // already assigned, its conflict evidence must commit with the row.
      await this.refreshPriorityConflicts(
        transaction,
        input.organizationId,
        input.requesterPersonId,
        input.actorSessionId,
        [workItem.executorPersonId ?? workItem.accountableOwnerPersonId ?? null],
      );

      return workItem;
    });

    return mapWorkItem(created as unknown as Record<string, unknown>, created.parties);
  }

  /**
   * Creates a domain closure action without exposing generic lifecycle fields
   * to the calling module. The caller supplies its open Prisma transaction so
   * the governed WorkItem, its domain link, and every ActivityEvent either
   * commit together or roll back together.
   */
  async createLinkedClosureAction(
    transaction: Prisma.TransactionClient,
    input: CreateLinkedClosureActionInput,
  ): Promise<WorkItem> {
    await transaction.workItemSequence.upsert({
      where: { organizationId: input.organizationId },
      create: { organizationId: input.organizationId, nextValue: 1 },
      update: {},
    });
    const sequence = await transaction.workItemSequence.update({
      where: { organizationId: input.organizationId },
      data: { nextValue: { increment: 1 } },
    });
    const sequenceNumber = sequence.nextValue - 1;

    const workItem = await transaction.workItem.create({
      data: {
        id: uuidv7(),
        organizationId: input.organizationId,
        displayId: formatWorkItemDisplayId(sequenceNumber),
        sequenceNumber,
        title: input.title,
        normalizedTitle: normalizeWorkItemTitle(input.title),
        description: input.description,
        type: input.type,
        state: 'DRAFT',
        projectId: input.projectId,
        requesterUrgency: 'P3',
        requesterPersonId: input.requesterPersonId,
        accountableOwnerPersonId: input.accountableOwnerPersonId,
        requestedDate: new Date(),
        nextAction: input.nextAction,
        acceptanceCriteria: input.acceptanceCriteria,
        securityClassification: 'UNCONTROLLED',
        externalReference: input.linkedObjectId,
      },
      include: PARTY_INCLUDE,
    });

    await this.audit.record(transaction, {
      organizationId: input.organizationId,
      actorPersonId: input.requesterPersonId,
      actorSessionId: input.actorSessionId,
      action: 'work.item.create',
      objectType: 'WorkItem',
      objectId: workItem.id,
      summary: `Work item ${workItem.displayId} created in ${workItem.state}.`,
      details: {
        displayId: workItem.displayId,
        type: workItem.type,
        state: workItem.state,
        projectId: workItem.projectId,
        linkedObjectType: input.linkedObjectType,
        linkedObjectId: input.linkedObjectId,
      },
    });

    return mapWorkItem(workItem as unknown as Record<string, unknown>, workItem.parties);
  }

  async findTransitionClaim(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<TransitionClaim | null> {
    return this.prisma.idempotencyRecord.findFirst({
      where: { organizationId, scope: IDEMPOTENCY_SCOPE, key: idempotencyKey },
      select: { requestFingerprint: true, resultRef: true },
    });
  }

  async findById(organizationId: string, workItemId: string): Promise<StoredWorkItem | null> {
    const row = await this.prisma.workItem.findFirst({
      where: { id: workItemId, organizationId },
      include: PARTY_INCLUDE,
    });

    if (!row) {
      return null;
    }

    const workItem = mapWorkItem(row as unknown as Record<string, unknown>, row.parties);

    return {
      workItem,
      contributorPersonIds: workItem.contributorPersonIds,
      reviewerPersonIds: workItem.reviewerPersonIds,
    };
  }

  /**
   * M1.2 triage queue. `awaitingTriage` means "still missing something triage
   * exists to establish" — an owner or a priority — which is exactly what
   * `OWNER_AND_PRIORITY_ASSIGNED` will refuse to let past Submitted, so the
   * queue shows the work the guard would currently block.
   *
   * Ordered oldest-request-first: a triage queue that surfaced the newest item
   * would let the oldest starve, which is the failure §34 aging metrics exist
   * to make visible.
   */
  async query(organizationId: string, query: WorkItemQuery): Promise<WorkItemPage> {
    const where = {
      organizationId,
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.awaitingTriage
        ? {
            // Awaiting triage is a lifecycle fact: everything before Triaged.
            // Selecting on blank fields instead meant an item whose owner and
            // priority had been recorded — but which had not yet been moved —
            // dropped out of the queue while still needing the move, and the
            // triage surface is the only way to make it. Cancelled and closed
            // items are excluded by construction, since neither is before
            // Triaged.
            state: { in: [...PRE_TRIAGE_WORK_ITEM_STATES] },
          }
        : {}),
      // An explicit state filter is the caller's word and wins over the
      // terminal-exclusion above, which is only a default for the queue view.
      ...(query.state ? { state: query.state } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.workItem.findMany({
        where,
        include: PARTY_INCLUDE,
        orderBy: [{ requestedDate: 'asc' }, { sequenceNumber: 'asc' }],
        take: query.limit,
        skip: query.offset,
      }),
      this.prisma.workItem.count({ where }),
    ]);

    return {
      items: rows.map((row) => mapWorkItem(row as unknown as Record<string, unknown>, row.parties)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /**
   * M1.2 duplicate candidates, through pg_trgm's `similarity` over the stored
   * normalized title. Raw SQL because Prisma cannot express `similarity()` or
   * the `%` operator; parameterised because it takes a user-supplied string.
   *
   * `organization_id` is in the WHERE clause, not merely implied — invariant 5
   * applies to a similarity search exactly as it does to any other read.
   */
  async duplicateCandidates(query: DuplicateCandidateQuery): Promise<WorkItemDuplicateCandidate[]> {
    // `%` is the operator the GIN gin_trgm_ops index answers. `similarity(a,b)
    // >= x` is a scalar call the planner cannot use, so the first version of
    // this query sequentially scanned every live work item in the organization
    // on every pause in typing — the index existed and did nothing. `%`
    // compares against the session's pg_trgm.similarity_threshold, so it is
    // set here from the same constant, inside a transaction so the two
    // statements share a connection.
    return this.prisma.$transaction(async (transaction) => {
      // `set_config(..., is_local => true)` rather than `set_limit()`: the
      // latter is SESSION scoped and survives the commit, so on a pooled
      // connection it would leave this query's threshold behind for whatever
      // ran next on the same connection. Verified against PostgreSQL — after
      // `set_limit(0.95)` and COMMIT, `show_limit()` still reads 0.95, while
      // the local form reverts to the 0.3 default. Nothing else uses `%`
      // today, so the leak was latent rather than live; it is the kind that
      // surfaces as a heisenbug the moment a second caller appears.
      //
      // `set_config` is a function, so the value stays a bound parameter —
      // `SET LOCAL` cannot be parameterised and would mean interpolating into
      // SQL.
      await transaction.$queryRaw`
        SELECT set_config('pg_trgm.similarity_threshold', ${String(query.threshold)}, true)
      `;

      const rows = await transaction.$queryRaw<
        Array<{
          id: string;
          display_id: string;
          title: string;
          state: string;
          project_id: string;
          requester_person_id: string;
          created_at: Date;
          similarity: number;
        }>
      >`
        SELECT work_item_id AS id,
               display_id,
               title,
               state::text AS state,
               project_id,
               requester_person_id,
               created_at,
               similarity(normalized_title, ${query.normalizedTitle}) AS similarity
          FROM work_items
         WHERE organization_id = ${query.organizationId}::uuid
           AND (${query.projectId ?? null}::uuid IS NULL OR project_id = ${query.projectId ?? null}::uuid)
           AND state NOT IN ('CANCELLED', 'CLOSED')
           AND normalized_title % ${query.normalizedTitle}
           -- Kept alongside the operator above so the exact threshold is
           -- enforced by this code rather than by whatever the session
           -- setting happens to hold.
           AND similarity(normalized_title, ${query.normalizedTitle}) >= ${query.threshold}
         ORDER BY similarity DESC, created_at DESC
         LIMIT ${query.limit}
      `;

      return this.mapDuplicateCandidates(rows);
    });
  }

  private mapDuplicateCandidates(
    rows: Array<{
      id: string;
      display_id: string;
      title: string;
      state: string;
      project_id: string;
      requester_person_id: string;
      created_at: Date;
      similarity: number;
    }>,
  ): WorkItemDuplicateCandidate[] {
    return rows.map((row) =>
      WorkItemDuplicateCandidateSchema.parse({
        id: row.id,
        displayId: row.display_id,
        title: row.title,
        state: row.state,
        projectId: row.project_id,
        requesterPersonId: row.requester_person_id,
        createdAt: row.created_at.toISOString(),
        similarity: Number(row.similarity),
      }),
    );
  }

  async listPriorityConflicts(
    organizationId: string,
    personId: string,
    includeAll: boolean,
    query: WorkPriorityConflictQuery,
  ): Promise<WorkPriorityConflict[]> {
    const rows = await this.prisma.workPriorityConflict.findMany({
      where: {
        organizationId,
        ...(query.state
          ? { state: query.state }
          : { state: { in: [...ACTIVE_WORK_PRIORITY_CONFLICT_STATES] } }),
        ...(includeAll
          ? {}
          : {
              OR: [{ executionHolderPersonId: personId }, { managerPersonId: personId }],
            }),
      },
      skip: query.offset ?? 0,
      take: query.limit ?? WORK_PRIORITY_CONFLICT_QUEUE_LIMIT,
      include: PRIORITY_CONFLICT_INCLUDE,
      orderBy: [{ detectedAt: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) => mapPriorityConflict(row as unknown as Record<string, unknown>));
  }

  async findPriorityConflict(
    organizationId: string,
    conflictId: string,
  ): Promise<WorkPriorityConflict | null> {
    const row = await this.prisma.workPriorityConflict.findFirst({
      where: { organizationId, id: conflictId },
      include: PRIORITY_CONFLICT_INCLUDE,
    });

    return row ? mapPriorityConflict(row as unknown as Record<string, unknown>) : null;
  }

  async resolvePriorityConflict(
    input: ResolvePriorityConflictInput,
  ): Promise<WorkPriorityConflict | null> {
    const resolved = await this.prisma.$transaction(async (transaction) => {
      const before = await transaction.workPriorityConflict.findFirst({
        where: { organizationId: input.organizationId, id: input.conflictId },
        select: {
          state: true,
          version: true,
          managerPersonId: true,
          acknowledgedAt: true,
        },
      });

      if (!before || (!input.resolveAny && before.managerPersonId !== input.actorPersonId)) {
        return null;
      }

      const terminal = input.request.state !== 'ACKNOWLEDGED';
      const allowedStates: Array<'OPEN' | 'ACKNOWLEDGED'> = terminal
        ? ['OPEN', 'ACKNOWLEDGED']
        : ['OPEN'];
      const now = new Date();
      if (terminal && (!input.request.resolutionCode || !input.request.resolutionSummary)) {
        throw new Error('A terminal priority-conflict decision requires a code and summary.');
      }
      const resolutionFields = terminal
        ? {
            resolutionCode: input.request.resolutionCode ?? null,
            resolutionSummary: input.request.resolutionSummary ?? null,
            resolvedByPersonId: input.actorPersonId,
            resolvedAt: now,
          }
        : {
            resolutionCode: null,
            resolutionSummary: null,
            resolvedByPersonId: null,
            resolvedAt: null,
          };
      const updated = await transaction.workPriorityConflict.updateMany({
        where: {
          organizationId: input.organizationId,
          id: input.conflictId,
          version: input.request.expectedVersion,
          state: { in: allowedStates },
          ...(input.resolveAny ? {} : { managerPersonId: input.actorPersonId }),
        },
        data: {
          state: input.request.state,
          version: { increment: 1 },
          acknowledgedAt:
            input.request.state === 'ACKNOWLEDGED' ? now : (before.acknowledgedAt ?? now),
          ...resolutionFields,
        },
      });

      if (updated.count !== 1) {
        return null;
      }

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'work.priority_conflict.resolve',
        objectType: 'WorkPriorityConflict',
        objectId: input.conflictId,
        summary: `Priority conflict ${input.conflictId} moved to ${input.request.state}.`,
        details: {
          fromState: before.state,
          toState: input.request.state,
          resolutionCode: input.request.resolutionCode ?? null,
          resolutionSummary: input.request.resolutionSummary ?? null,
          expectedVersion: input.request.expectedVersion,
          version: input.request.expectedVersion + 1,
        },
      });

      const row = await transaction.workPriorityConflict.findFirstOrThrow({
        where: { organizationId: input.organizationId, id: input.conflictId },
        include: PRIORITY_CONFLICT_INCLUDE,
      });

      return row;
    });

    return resolved ? mapPriorityConflict(resolved as unknown as Record<string, unknown>) : null;
  }

  private async dashboardMetric(
    key: WorkDashboardMetric['key'],
    label: string,
    where: Prisma.WorkItemWhereInput,
  ): Promise<WorkDashboardMetric> {
    const [count, rows] = await Promise.all([
      this.prisma.workItem.count({ where }),
      this.prisma.workItem.findMany({
        where,
        select: DASHBOARD_RECORD_SELECT,
        orderBy: [{ targetDate: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
        take: WORK_DASHBOARD_RECORD_LIMIT + 1,
      }),
    ]);
    const records = rows
      .slice(0, WORK_DASHBOARD_RECORD_LIMIT)
      .map((row) => mapDashboardRecord(row as unknown as Record<string, unknown>));

    return WorkDashboardMetricSchema.parse({
      key,
      label,
      count,
      records,
      hasMore: count > records.length,
    });
  }

  private async dashboardGroup(
    key: string,
    label: string,
    where: Prisma.WorkItemWhereInput,
  ): Promise<WorkDashboardGroup> {
    const [count, rows] = await Promise.all([
      this.prisma.workItem.count({ where }),
      this.prisma.workItem.findMany({
        where,
        select: DASHBOARD_RECORD_SELECT,
        orderBy: [{ targetDate: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
        take: WORK_DASHBOARD_RECORD_LIMIT + 1,
      }),
    ]);
    const records = rows
      .slice(0, WORK_DASHBOARD_RECORD_LIMIT)
      .map((row) => mapDashboardRecord(row as unknown as Record<string, unknown>));

    return WorkDashboardGroupSchema.parse({
      key,
      label,
      count,
      records,
      hasMore: count > records.length,
    });
  }

  async personalDashboard(
    organizationId: string,
    personId: string,
  ): Promise<PersonalWorkDashboard> {
    const now = new Date();
    const dueSoon = new Date(now.getTime() + WORK_DASHBOARD_DUE_SOON_DAYS * 24 * 60 * 60 * 1000);
    const activeWhere: Prisma.WorkItemWhereInput = {
      organizationId,
      state: { in: [...ACTIVE_WORK_ITEM_STATES_FOR_PRIORITY_CONFLICTS] },
    };
    const metrics = await Promise.all([
      this.dashboardMetric('ASSIGNED_WORK', 'Assigned work', {
        ...activeWhere,
        OR: [
          { executorPersonId: personId },
          { executorPersonId: null, accountableOwnerPersonId: personId },
        ],
      }),
      this.dashboardMetric('AWAITING_RESPONSE', 'Awaiting your response', {
        ...activeWhere,
        requesterPersonId: personId,
        state: { in: ['SUBMITTED', 'TRIAGED'] },
      }),
      this.dashboardMetric('DUE_SOON', 'Due in the next seven days', {
        ...activeWhere,
        targetDate: { gte: now, lte: dueSoon },
      }),
      this.dashboardMetric('OVERDUE', 'Overdue work', {
        ...activeWhere,
        targetDate: { lt: now },
      }),
      this.dashboardMetric('BLOCKED_WORK', 'Blocked work', {
        ...activeWhere,
        state: 'BLOCKED',
        OR: [
          { executorPersonId: personId },
          { accountableOwnerPersonId: personId },
          { requesterPersonId: personId },
          { blockerOwnerPersonId: personId },
        ],
      }),
      this.dashboardMetric('REVIEWS_AWAITING_ACTION', 'Reviews awaiting your action', {
        ...activeWhere,
        state: 'IN_REVIEW',
        parties: { some: { personId, role: 'REVIEWER' } },
      }),
    ]);
    const priorityConflicts = await this.listPriorityConflicts(organizationId, personId, false, {});

    return PersonalWorkDashboardSchema.parse({
      organizationId,
      personId,
      generatedAt: now.toISOString(),
      metrics,
      priorityConflicts,
    });
  }

  async managerDashboard(
    organizationId: string,
    personId: string,
    includeAllPriorityConflicts: boolean,
  ): Promise<ManagerWorkDashboard> {
    const now = new Date();
    const stalledAt = new Date(now.getTime() - WORK_DASHBOARD_STALLED_DAYS * 24 * 60 * 60 * 1000);
    const activeWhere: Prisma.WorkItemWhereInput = {
      organizationId,
      state: { in: [...ACTIVE_WORK_ITEM_STATES_FOR_PRIORITY_CONFLICTS] },
    };
    const metrics = await Promise.all([
      this.dashboardMetric('OVERDUE_WORK', 'Overdue work', {
        ...activeWhere,
        targetDate: { lt: now },
      }),
      this.dashboardMetric('STALLED_WORK', 'Stalled for at least seven days', {
        ...activeWhere,
        updatedAt: { lte: stalledAt },
      }),
      this.dashboardMetric('UNASSIGNED_WORK', 'Unassigned work', {
        ...activeWhere,
        accountableOwnerPersonId: null,
        executorPersonId: null,
      }),
    ]);

    const [workloadRows, priorityRows, blockedRows] = await Promise.all([
      this.prisma.workItem.groupBy({
        by: ['accountableOwnerPersonId'],
        where: activeWhere,
        _count: { _all: true },
        orderBy: [{ _count: { id: 'desc' } }, { accountableOwnerPersonId: 'asc' }],
      }),
      this.prisma.workItem.groupBy({
        by: ['priority'],
        where: activeWhere,
        _count: { _all: true },
        orderBy: [{ _count: { id: 'desc' } }, { priority: 'asc' }],
      }),
      this.prisma.workItem.groupBy({
        by: ['escalationState', 'blockerDescription'],
        where: { ...activeWhere, state: 'BLOCKED' },
        _count: { _all: true },
        orderBy: [
          { _count: { id: 'desc' } },
          { escalationState: 'asc' },
          { blockerDescription: 'asc' },
        ],
      }),
    ]);

    const ownerIds = workloadRows
      .map((row) => row.accountableOwnerPersonId)
      .filter((personId): personId is string => Boolean(personId));
    const owners = await this.prisma.person.findMany({
      where: { organizationId, id: { in: ownerIds } },
      select: { id: true, displayName: true },
    });
    const ownerNames = new Map(owners.map((owner) => [owner.id, owner.displayName]));

    const workload = await Promise.all(
      workloadRows.slice(0, WORK_DASHBOARD_GROUP_LIMIT).map((row) => {
        const ownerId = row.accountableOwnerPersonId;
        return this.dashboardGroup(
          ownerId ? `owner:${ownerId}` : 'owner:unassigned',
          ownerId ? (ownerNames.get(ownerId) ?? 'Unknown owner') : 'Unassigned',
          { ...activeWhere, accountableOwnerPersonId: ownerId },
        );
      }),
    );

    const priorityDistribution = await Promise.all(
      priorityRows.slice(0, WORK_DASHBOARD_GROUP_LIMIT).map((row) => {
        const priority = row.priority;
        return this.dashboardGroup(
          priority ? `priority:${priority}` : 'priority:unassigned',
          priority ?? 'No priority',
          { ...activeWhere, priority },
        );
      }),
    );

    const blockedByCause = await Promise.all(
      blockedRows.slice(0, WORK_DASHBOARD_GROUP_LIMIT).map((row) => {
        const escalationState = row.escalationState;
        const blockerDescription = row.blockerDescription;
        const label = [escalationState ?? 'NO_ESCALATION', blockerDescription]
          .filter(Boolean)
          .join(': ')
          .slice(0, 160);
        return this.dashboardGroup(
          `blocked:${escalationState ?? 'none'}:${blockerDescription ?? 'none'}`.slice(0, 160),
          label || 'No blocker cause recorded',
          { ...activeWhere, state: 'BLOCKED', escalationState, blockerDescription },
        );
      }),
    );
    const priorityConflicts = await this.listPriorityConflicts(
      organizationId,
      personId,
      includeAllPriorityConflicts,
      {},
    );

    return ManagerWorkDashboardSchema.parse({
      organizationId,
      generatedAt: now.toISOString(),
      metrics,
      workload,
      workloadHasMore: workloadRows.length > workload.length,
      priorityDistribution,
      priorityDistributionHasMore: priorityRows.length > priorityDistribution.length,
      blockedByCause,
      blockedByCauseHasMore: blockedRows.length > blockedByCause.length,
      priorityConflicts,
    });
  }

  async list(organizationId: string, projectId?: string): Promise<WorkItem[]> {
    const rows = await this.prisma.workItem.findMany({
      where: { organizationId, ...(projectId ? { projectId } : {}) },
      include: PARTY_INCLUDE,
      // Newest first, because this list is bounded and a bound has to discard
      // from one end. Discarding the newest would have hidden work the moment
      // an organization passed the limit — an unbounded read traded for an
      // invisible one. Callers wanting the whole backlog page through
      // `query()`, which is filtered and reports a total.
      orderBy: { sequenceNumber: 'desc' },
      take: WORK_ITEM_LIST_LIMIT,
    });

    return rows.map((row) => mapWorkItem(row as unknown as Record<string, unknown>, row.parties));
  }

  async listByIds(
    organizationId: string,
    projectId: string,
    workItemIds: readonly string[],
  ): Promise<WorkItem[]> {
    const rows = await this.prisma.workItem.findMany({
      where: {
        organizationId,
        projectId,
        id: { in: [...new Set(workItemIds)] },
      },
      include: PARTY_INCLUDE,
      orderBy: [{ sequenceNumber: 'asc' }, { id: 'asc' }],
    });

    return rows.map((row) => mapWorkItem(row as unknown as Record<string, unknown>, row.parties));
  }

  async detail(organizationId: string, workItemId: string): Promise<WorkItemDetail | null> {
    const stored = await this.findById(organizationId, workItemId);

    if (!stored) {
      return null;
    }

    // Newest window, presented oldest-first. Taking the *oldest* 200 would have
    // meant a newly accepted comment could never appear once an item passed the
    // cap — an unbounded read traded for an invisible one, which is the same
    // mistake the bounded list avoids by ordering descending. The reverse
    // restores chronological order for the reader.
    const [comments, attachments, transitions] = await Promise.all([
      this.prisma.workItemComment.findMany({
        where: { organizationId, workItemId },
        orderBy: { createdAt: 'desc' },
        take: WORK_ITEM_DETAIL_COLLECTION_LIMIT,
      }),
      this.prisma.workItemAttachment.findMany({
        where: { organizationId, workItemId },
        orderBy: { createdAt: 'desc' },
        take: WORK_ITEM_DETAIL_COLLECTION_LIMIT,
      }),
      this.transitionHistory(organizationId, workItemId),
    ]);

    comments.reverse();
    attachments.reverse();

    return {
      workItem: stored.workItem,
      comments: comments.map((row) => mapComment(row as unknown as Record<string, unknown>)),
      attachments: attachments.map((row) =>
        mapAttachment(row as unknown as Record<string, unknown>),
      ),
      transitions: [...transitions],
    };
  }

  async findDependencyById(
    organizationId: string,
    workItemId: string,
    dependencyId: string,
  ): Promise<WorkDependency | null> {
    const row = await this.prisma.workDependency.findFirst({
      where: {
        organizationId,
        id: dependencyId,
        OR: [{ predecessorWorkItemId: workItemId }, { successorWorkItemId: workItemId }],
      },
      include: DEPENDENCY_INCLUDE,
    });
    return row === null ? null : mapDependency(row as unknown as Record<string, unknown>);
  }

  async listDependencies(organizationId: string, workItemId: string): Promise<WorkDependencyList> {
    const [incoming, outgoing] = await Promise.all([
      this.prisma.workDependency.findMany({
        where: { organizationId, successorWorkItemId: workItemId },
        include: DEPENDENCY_INCLUDE,
        orderBy: { createdAt: 'asc' },
        take: WORK_DEPENDENCY_LIST_LIMIT,
      }),
      this.prisma.workDependency.findMany({
        where: { organizationId, predecessorWorkItemId: workItemId },
        include: DEPENDENCY_INCLUDE,
        orderBy: { createdAt: 'asc' },
        take: WORK_DEPENDENCY_LIST_LIMIT,
      }),
    ]);

    return WorkDependencyListSchema.parse({
      incoming: incoming.map((row) => mapDependency(row as unknown as Record<string, unknown>)),
      outgoing: outgoing.map((row) => mapDependency(row as unknown as Record<string, unknown>)),
    });
  }

  async countUnresolvedPrerequisites(organizationId: string, workItemId: string): Promise<number> {
    return this.prisma.workDependency.count({
      where: unresolvedDependencyWhere(organizationId, workItemId),
    });
  }

  async workItemReferenceExists(
    organizationId: string,
    workItemId: string,
    referenceWorkItemId: string,
  ): Promise<boolean> {
    if (workItemId === referenceWorkItemId) {
      return false;
    }

    const reference = await this.prisma.workItem.findFirst({
      where: { organizationId, id: referenceWorkItemId },
      select: { id: true },
    });

    return Boolean(reference);
  }

  async createDependency(input: CreateWorkDependencyInput): Promise<CreateWorkDependencyResult> {
    if (input.predecessorWorkItemId === input.successorWorkItemId) {
      return { kind: 'SELF_REFERENCE' };
    }

    try {
      const created = await this.prisma.$transaction(async (transaction) => {
        await this.lockOrganization(transaction, input.organizationId);

        const endpoints = await transaction.workItem.findMany({
          where: {
            organizationId: input.organizationId,
            id: { in: [input.predecessorWorkItemId, input.successorWorkItemId] },
          },
          select: { id: true },
        });

        if (endpoints.length !== 2) {
          return { kind: 'NOT_FOUND' as const };
        }

        const existing = await transaction.workDependency.findMany({
          where: { organizationId: input.organizationId },
          select: { predecessorWorkItemId: true, successorWorkItemId: true },
        });

        if (
          workDependencyWouldCreateCycle(
            existing,
            input.predecessorWorkItemId,
            input.successorWorkItemId,
          )
        ) {
          return { kind: 'CYCLE' as const };
        }

        const row = await transaction.workDependency.create({
          data: {
            id: uuidv7(),
            organizationId: input.organizationId,
            predecessorWorkItemId: input.predecessorWorkItemId,
            successorWorkItemId: input.successorWorkItemId,
            type: input.type,
            rationale: input.rationale,
            externalReference: input.externalReference,
            createdByPersonId: input.createdByPersonId,
          },
          include: DEPENDENCY_INCLUDE,
        });

        const dependency = mapDependency(row as unknown as Record<string, unknown>);

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.createdByPersonId,
          actorSessionId: input.actorSessionId,
          action: 'work.dependency.create',
          objectType: 'WorkDependency',
          objectId: dependency.id,
          summary: `Dependency added from ${dependency.predecessorDisplayId} to ${dependency.successorDisplayId}.`,
          details: {
            predecessorWorkItemId: dependency.predecessorWorkItemId,
            successorWorkItemId: dependency.successorWorkItemId,
            type: dependency.type,
            status: dependency.status,
          },
        });

        return { kind: 'CREATED' as const, dependency };
      });

      return created;
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { kind: 'DUPLICATE' };
      }

      throw error;
    }
  }

  async deleteDependency(
    organizationId: string,
    workItemId: string,
    dependencyId: string,
    actorPersonId: string,
    actorSessionId: string | null,
  ): Promise<DeleteWorkDependencyResult> {
    const removed = await this.prisma.$transaction(async (transaction) => {
      await this.lockOrganization(transaction, organizationId);

      const row = await transaction.workDependency.findFirst({
        where: {
          organizationId,
          id: dependencyId,
          OR: [{ predecessorWorkItemId: workItemId }, { successorWorkItemId: workItemId }],
        },
        include: DEPENDENCY_INCLUDE,
      });

      if (!row) {
        return { kind: 'NOT_FOUND' as const };
      }

      const dependency = mapDependency(row as unknown as Record<string, unknown>);
      await transaction.workDependency.delete({ where: { id: dependencyId } });
      await this.audit.record(transaction, {
        organizationId,
        actorPersonId,
        actorSessionId,
        action: 'work.dependency.delete',
        objectType: 'WorkDependency',
        objectId: dependency.id,
        summary: `Dependency removed from ${dependency.predecessorDisplayId} to ${dependency.successorDisplayId}.`,
        details: {
          predecessorWorkItemId: dependency.predecessorWorkItemId,
          successorWorkItemId: dependency.successorWorkItemId,
          type: dependency.type,
        },
      });

      return { kind: 'DELETED' as const, dependency };
    });

    return removed;
  }

  async transitionHistory(
    organizationId: string,
    workItemId: string,
  ): Promise<readonly WorkItemTransitionRecord[]> {
    // As above: the most recent window, returned oldest-first.
    const rows = await this.prisma.workItemTransition.findMany({
      where: { organizationId, workItemId },
      orderBy: { occurredAt: 'desc' },
      take: WORK_ITEM_DETAIL_COLLECTION_LIMIT,
    });

    rows.reverse();

    return rows.map((row) => mapTransition(row as unknown as Record<string, unknown>));
  }

  /**
   * The v2 review guard cannot use the bounded history projection: a long-lived
   * item may have more than 200 transitions. Query the latest COMPLETE claim
   * and latest IN_PROGRESS restart directly, then compare their versions.
   */
  async hasCurrentCompletionClaim(organizationId: string, workItemId: string): Promise<boolean> {
    const [completion, restart] = await Promise.all([
      this.prisma.workItemTransition.findFirst({
        where: {
          organizationId,
          workItemId,
          toState: 'COMPLETE',
          contractVersion: WORK_TRANSITION_CONTRACT_VERSION,
        },
        orderBy: [{ workItemVersion: 'desc' }, { occurredAt: 'desc' }, { id: 'desc' }],
        select: { workItemVersion: true },
      }),
      this.prisma.workItemTransition.findFirst({
        where: { organizationId, workItemId, toState: 'IN_PROGRESS' },
        orderBy: [{ workItemVersion: 'desc' }, { occurredAt: 'desc' }, { id: 'desc' }],
        select: { workItemVersion: true },
      }),
    ]);

    return (
      completion !== null &&
      (restart === null || completion.workItemVersion > restart.workItemVersion)
    );
  }

  /**
   * §7.11: has this person ever taken an execution-party transition on this
   * item?
   *
   * An existence query, not a scan: the edge filter goes to the database so a
   * long-lived item that has cycled through Blocked and rework many times costs
   * one indexed lookup rather than materializing that person's whole history to
   * answer a boolean. Deliberately unbounded by `take` — an early execution row
   * must still count however long the history has since grown, which is exactly
   * what a page limit would hide.
   */
  async hasPerformedExecutionTransition(
    organizationId: string,
    workItemId: string,
    personId: string,
  ): Promise<boolean> {
    const found = await this.prisma.workItemTransition.findFirst({
      where: {
        organizationId,
        workItemId,
        actorPersonId: personId,
        OR: EXECUTION_PARTY_EDGES.map(({ from, to }) => ({ fromState: from, toState: to })),
      },
      select: { id: true },
    });

    return found !== null;
  }

  async update(input: UpdateWorkItemInput): Promise<WorkItem | null> {
    try {
      const updated = await this.prisma.$transaction(async (transaction) => {
        // D-0024 captured a before/after image for the list-valued §8 slots and
        // stopped there. The two *scalar* authorizing slots were left recording
        // only that they changed — so an auditor could see `approverPersonId`
        // move without seeing who it moved from or to, on the field that confers
        // approval authority. Naming the field is not recording the change.
        //
        // Read before the write, inside the transaction, for the same reason the
        // party pre-image is: afterwards the previous value is gone.
        const scalarSlotsTouched = WORK_ITEM_AUTHORIZING_SLOTS.filter(
          (slot) => slot !== 'reviewerPersonIds' && slot in input.changes,
        );
        const beforeScalars =
          scalarSlotsTouched.length > 0
            ? await transaction.workItem.findFirst({
                where: { id: input.workItemId, organizationId: input.organizationId },
                select: { approverPersonId: true, accountableOwnerPersonId: true },
              })
            : null;
        const beforePriority =
          'priority' in input.changes
            ? await transaction.workItem.findFirst({
                where: { id: input.workItemId, organizationId: input.organizationId },
                select: { priority: true },
              })
            : null;
        const beforeConflictAssignment = await transaction.workItem.findFirst({
          where: { id: input.workItemId, organizationId: input.organizationId },
          select: { accountableOwnerPersonId: true, executorPersonId: true },
        });

        // Compare-and-set: the version predicate is what makes a concurrent
        // edit fail rather than silently overwrite (§23.2).
        const applied = await transaction.workItem.updateMany({
          where: {
            id: input.workItemId,
            organizationId: input.organizationId,
            version: input.expectedVersion,
          },
          data: { ...input.changes, version: { increment: 1 } },
        });

        if (applied.count !== 1) {
          const current = await transaction.workItem.findFirst({
            where: { id: input.workItemId, organizationId: input.organizationId },
            select: { version: true },
          });

          throw new VersionConflictSignal(current?.version ?? 0);
        }

        // The party rows are replaced destructively, so the prior roster only
        // exists until this call. Read it first: an audit that cannot say who
        // held the reviewer slot before cannot answer the one question the
        // §7.11 separation of duties makes worth asking.
        const partyChange = await this.replacePartiesWithPreImage(transaction, input);

        const row = await transaction.workItem.findFirstOrThrow({
          where: { id: input.workItemId, organizationId: input.organizationId },
          include: PARTY_INCLUDE,
        });

        // `input.changes` covers only the scalar column writes, so deriving the
        // audited field list from it alone reported an empty change set for a
        // party-only update — precisely the update that hands out approval and
        // verification authority.
        const fields = [...Object.keys(input.changes), ...partyChange.fields].sort();

        // Before/after for the scalar authorizing slots this update touched, so
        // the record says who gained the authority rather than only that
        // somebody did.
        const scalarSlotAudit: Record<string, { from: string | null; to: string | null }> = {};

        for (const slot of scalarSlotsTouched) {
          scalarSlotAudit[slot] = {
            from: (beforeScalars?.[slot as 'approverPersonId' | 'accountableOwnerPersonId'] ??
              null) as string | null,
            to: (row[slot as 'approverPersonId' | 'accountableOwnerPersonId'] ?? null) as
              string | null,
          };
        }

        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'work.item.update',
          objectType: 'WorkItem',
          objectId: input.workItemId,
          summary: `Work item ${row.displayId} fields updated.`,
          details: {
            fields,
            version: row.version,
            ...(partyChange.fields.length > 0 ? { parties: partyChange.audit } : {}),
            ...(scalarSlotsTouched.length > 0 ? { authorizingSlots: scalarSlotAudit } : {}),
            ...(beforePriority
              ? {
                  priority: {
                    from: beforePriority.priority,
                    to: row.priority,
                    ...(input.criticalPriorityAuthorization
                      ? { criticalAuthorization: input.criticalPriorityAuthorization }
                      : {}),
                  },
                }
              : {}),
          },
        });

        await this.refreshPriorityConflicts(
          transaction,
          input.organizationId,
          input.actorPersonId,
          input.actorSessionId,
          [
            beforeConflictAssignment?.executorPersonId ??
              beforeConflictAssignment?.accountableOwnerPersonId ??
              null,
            row.executorPersonId ?? row.accountableOwnerPersonId ?? null,
          ],
        );

        return row;
      });

      return mapWorkItem(updated as unknown as Record<string, unknown>, updated.parties);
    } catch (error) {
      if (error instanceof VersionConflictSignal) {
        return null;
      }

      throw error;
    }
  }

  /**
   * Replace the §8 list-valued party rows, returning what changed so the caller
   * can audit it. The replacement is destructive, so the pre-image is captured
   * inside the same transaction before the delete — after it, the previous
   * roster is unrecoverable.
   */
  private async replacePartiesWithPreImage(
    transaction: Pick<WorkPrisma, 'workItemParty'>,
    input: UpdateWorkItemInput,
  ): Promise<{
    fields: string[];
    audit: Record<string, { from: string[]; to: string[] }>;
  }> {
    const roles: Array<{
      field: 'contributorPersonIds' | 'reviewerPersonIds';
      role: 'CONTRIBUTOR' | 'REVIEWER';
      personIds: readonly string[];
    }> = [];

    if (input.contributorPersonIds) {
      roles.push({
        field: 'contributorPersonIds',
        role: 'CONTRIBUTOR',
        personIds: input.contributorPersonIds,
      });
    }

    if (input.reviewerPersonIds) {
      roles.push({
        field: 'reviewerPersonIds',
        role: 'REVIEWER',
        personIds: input.reviewerPersonIds,
      });
    }

    const fields: string[] = [];
    const audit: Record<string, { from: string[]; to: string[] }> = {};

    for (const { field, role, personIds } of roles) {
      const before = await transaction.workItemParty.findMany({
        where: { organizationId: input.organizationId, workItemId: input.workItemId, role },
        select: { personId: true },
      });

      await transaction.workItemParty.deleteMany({
        where: { organizationId: input.organizationId, workItemId: input.workItemId, role },
      });

      for (const personId of personIds) {
        await transaction.workItemParty.create({
          data: {
            id: uuidv7(),
            organizationId: input.organizationId,
            workItemId: input.workItemId,
            personId,
            role,
            assignedByPersonId: input.actorPersonId,
          },
        });
      }

      fields.push(field);
      audit[field] = {
        from: before.map((row) => row.personId).sort(),
        to: [...personIds].sort(),
      };
    }

    return { fields, audit };
  }

  async applyTransition(input: ApplyTransitionInput): Promise<TransitionOutcome> {
    const replay = await this.findTransitionClaim(input.organizationId, input.idempotencyKey);

    if (replay) {
      return this.resolveClaimedTransition(input);
    }

    try {
      const applied = await this.prisma.$transaction(async (transaction) => {
        await this.lockOrganization(transaction, input.organizationId);

        // Claiming the idempotency key inside the transaction makes a
        // concurrent replay of the same command wait, then observe the
        // committed claim rather than applying the change twice.
        await transaction.idempotencyRecord.create({
          data: {
            id: uuidv7(),
            organizationId: input.organizationId,
            scope: IDEMPOTENCY_SCOPE,
            key: input.idempotencyKey,
            requestFingerprint: input.requestFingerprint,
            status: 'COMPLETED',
            resultRef: input.workItemId,
            resultState: input.toState,
            completedAt: new Date(),
          },
        });

        if (input.toState === 'READY') {
          const unresolvedCount = await this.unresolvedDependenciesInTransaction(
            transaction,
            input.organizationId,
            input.workItemId,
          );

          if (unresolvedCount > 0) {
            throw new UnresolvedPrerequisiteSignal(unresolvedCount);
          }
        }

        // Leaving Blocked nulls the whole §7.8 payload, and neither the
        // transition row nor the audit event carried a copy — so who owned the
        // blocker, what it cost, and the resolution date that was promised were
        // destroyed by the act of resolving it. In a controlled work system
        // that is the record of the impediment, and it has to survive. Read
        // before the update, inside the same transaction.
        const clearedBlocker =
          input.fromState === 'BLOCKED'
            ? await transaction.workItem.findFirst({
                where: { id: input.workItemId, organizationId: input.organizationId },
                select: {
                  stateBeforeBlock: true,
                  blockerDescription: true,
                  blockerOwnerPersonId: true,
                  dateBlocked: true,
                  expectedResolutionDate: true,
                  blockerImpact: true,
                  escalationState: true,
                },
              })
            : null;
        const beforeConflictAssignment = await transaction.workItem.findFirst({
          where: { id: input.workItemId, organizationId: input.organizationId },
          select: { accountableOwnerPersonId: true, executorPersonId: true },
        });

        const now = new Date();
        const applied = await transaction.workItem.updateMany({
          where: {
            id: input.workItemId,
            organizationId: input.organizationId,
            version: input.expectedVersion,
            state: input.fromState,
          },
          data: {
            state: input.toState,
            version: { increment: 1 },
            ...this.blockedColumnsFor(input),
            ...(input.toState === 'VERIFIED' ? { actualFinish: now } : {}),
          },
        });

        if (applied.count !== 1) {
          const current = await transaction.workItem.findFirst({
            where: { id: input.workItemId, organizationId: input.organizationId },
            select: { version: true },
          });

          throw new VersionConflictSignal(current?.version ?? 0);
        }

        // §23.4: actual start is stamped on first entry into In progress and
        // never overwritten when the item re-enters after rework or a block.
        if (input.toState === 'IN_PROGRESS') {
          await transaction.workItem.updateMany({
            where: {
              id: input.workItemId,
              organizationId: input.organizationId,
              actualStart: null,
            },
            data: { actualStart: now },
          });
        }

        const row = await transaction.workItem.findFirstOrThrow({
          where: { id: input.workItemId, organizationId: input.organizationId },
          include: PARTY_INCLUDE,
        });

        await transaction.workItemTransition.create({
          data: {
            id: uuidv7(),
            organizationId: input.organizationId,
            workItemId: input.workItemId,
            fromState: input.fromState,
            toState: input.toState,
            actorPersonId: input.actorPersonId,
            contractVersion: WORK_TRANSITION_CONTRACT_VERSION,
            rationale: input.rationale,
            reasonCode: input.reasonCode,
            cancellationReferenceWorkItemId: input.cancellationReferenceWorkItemId ?? null,
            blockerResolutionSummary: input.blockerResolutionSummary,
            stateBeforeBlock: input.toState === 'BLOCKED' ? input.fromState : null,
            correlationId: correlationId(),
            workItemVersion: row.version,
            occurredAt: now,
          },
        });

        // Invariant 1: the state change and its audit event commit together.
        await this.audit.record(transaction, {
          organizationId: input.organizationId,
          actorPersonId: input.actorPersonId,
          actorSessionId: input.actorSessionId,
          action: 'work.item.transition',
          objectType: 'WorkItem',
          objectId: input.workItemId,
          summary: `Work item ${row.displayId} moved from ${input.fromState} to ${input.toState}.`,
          details: {
            fromState: input.fromState,
            toState: input.toState,
            contractVersion: WORK_TRANSITION_CONTRACT_VERSION,
            workItemVersion: row.version,
            ...(input.reasonCode ? { reasonCode: input.reasonCode } : {}),
            ...(input.cancellationReferenceWorkItemId
              ? { cancellationReferenceWorkItemId: input.cancellationReferenceWorkItemId }
              : {}),
            ...(clearedBlocker
              ? {
                  clearedBlocker: {
                    stateBeforeBlock: clearedBlocker.stateBeforeBlock,
                    blockerDescription: clearedBlocker.blockerDescription,
                    blockerOwnerPersonId: clearedBlocker.blockerOwnerPersonId,
                    dateBlocked: iso(clearedBlocker.dateBlocked),
                    expectedResolutionDate: iso(clearedBlocker.expectedResolutionDate),
                    blockerImpact: clearedBlocker.blockerImpact,
                    escalationState: clearedBlocker.escalationState,
                  },
                }
              : {}),
          },
        });

        await this.refreshPriorityConflicts(
          transaction,
          input.organizationId,
          input.actorPersonId,
          input.actorSessionId,
          [
            beforeConflictAssignment?.executorPersonId ??
              beforeConflictAssignment?.accountableOwnerPersonId ??
              null,
            row.executorPersonId ?? row.accountableOwnerPersonId ?? null,
          ],
        );

        return row;
      });

      return {
        status: 'APPLIED',
        workItem: mapWorkItem(applied as unknown as Record<string, unknown>, applied.parties),
      };
    } catch (error) {
      if (error instanceof VersionConflictSignal) {
        return { status: 'VERSION_CONFLICT', currentVersion: error.currentVersion };
      }

      if (error instanceof UnresolvedPrerequisiteSignal) {
        return { status: 'UNRESOLVED_PREREQUISITE', count: error.count };
      }

      // A unique violation on the idempotency claim means a concurrent
      // request committed this same command first; resolve it as a replay
      // rather than surfacing a storage error.
      if (isUniqueViolation(error)) {
        return this.resolveClaimedTransition(input);
      }

      // The database trigger is the final authority. It serializes a link
      // against cancellation on the work-item row, so a concurrent browser
      // action receives a governed conflict instead of a generic storage 500.
      if (isLinkedClosureActionCancellationViolation(error)) {
        return { status: 'CLOSURE_ACTION_CANCELLATION_CONFLICT' };
      }

      throw error;
    }
  }

  private async resolveClaimedTransition(input: ApplyTransitionInput): Promise<TransitionOutcome> {
    const claim = await this.findTransitionClaim(input.organizationId, input.idempotencyKey);

    if (!claim || claim.requestFingerprint !== input.requestFingerprint) {
      return { status: 'IDEMPOTENCY_MISMATCH' };
    }

    const stored = await this.findById(input.organizationId, input.workItemId);

    return stored
      ? { status: 'REPLAYED', workItem: stored.workItem }
      : { status: 'IDEMPOTENCY_MISMATCH' };
  }

  private blockedColumnsFor(input: ApplyTransitionInput): Record<string, unknown> {
    if (input.toState === 'BLOCKED' && input.blocker) {
      return {
        stateBeforeBlock: input.fromState,
        blockerDescription: input.blocker.blockerDescription,
        blockerOwnerPersonId: input.blocker.blockerOwnerPersonId,
        dateBlocked: input.blocker.dateBlocked ? new Date(input.blocker.dateBlocked) : new Date(),
        expectedResolutionDate: new Date(input.blocker.expectedResolutionDate),
        blockerImpact: input.blocker.blockerImpact,
        escalationState: input.blocker.escalationState,
      };
    }

    if (input.fromState === 'BLOCKED') {
      return {
        stateBeforeBlock: null,
        blockerDescription: null,
        blockerOwnerPersonId: null,
        dateBlocked: null,
        expectedResolutionDate: null,
        blockerImpact: null,
        escalationState: null,
      };
    }

    return {};
  }

  async addComment(input: AddCommentInput): Promise<WorkItemComment> {
    const created = await this.prisma.$transaction(async (transaction) => {
      const comment = await transaction.workItemComment.create({
        data: {
          id: uuidv7(),
          organizationId: input.organizationId,
          workItemId: input.workItemId,
          authorPersonId: input.authorPersonId,
          body: input.body,
        },
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.authorPersonId,
        actorSessionId: input.actorSessionId,
        action: 'work.comment.create',
        objectType: 'WorkItemComment',
        objectId: comment.id,
        summary: 'Comment added to a work item.',
        details: { workItemId: input.workItemId },
      });

      return comment;
    });

    return mapComment(created as unknown as Record<string, unknown>);
  }

  async addAttachment(input: AddAttachmentInput): Promise<WorkItemAttachment> {
    const created = await this.prisma.$transaction(async (transaction) => {
      const attachment = await transaction.workItemAttachment.create({
        data: {
          id: uuidv7(),
          organizationId: input.organizationId,
          workItemId: input.workItemId,
          kind: input.kind,
          label: input.label,
          uri: input.uri,
          storageKey: input.storageKey,
          contentHash: input.contentHash,
          contentType: input.contentType,
          byteSize: input.byteSize === null ? null : BigInt(input.byteSize),
          uploadedByPersonId: input.uploadedByPersonId,
        },
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.uploadedByPersonId,
        actorSessionId: input.actorSessionId,
        action: 'work.attachment.create',
        objectType: 'WorkItemAttachment',
        objectId: attachment.id,
        summary: 'Attachment linked to a work item.',
        details: { workItemId: input.workItemId, kind: input.kind },
      });

      return attachment;
    });

    return mapAttachment(created as unknown as Record<string, unknown>);
  }

  async getVersionSnapshots(
    organizationId: string,
    refs: readonly { workItemId: string; version: number }[],
  ): Promise<readonly WorkItemVersionSnapshot[]> {
    if (refs.length === 0) return [];
    // Bounded bulk: chunk to avoid parameter explosion while guaranteeing tenant scope.
    const uniqueRefs = Array.from(
      new Map(refs.map((r) => [`${r.workItemId}:${r.version}`, r] as const)).values(),
    );
    const results: WorkItemVersionSnapshot[] = [];
    for (let index = 0; index < uniqueRefs.length; index += TRACE_LIMITS.MAX_BULK_ENDPOINTS) {
      const chunk = uniqueRefs.slice(index, index + TRACE_LIMITS.MAX_BULK_ENDPOINTS);
      const whereClauses = chunk.map((r) => ({
        organizationId,
        workItemId: r.workItemId,
        version: r.version,
      }));
      const rows = await this.prisma.workItemVersionSnapshot.findMany({
        where: { OR: whereClauses },
        select: {
          workItemId: true,
          version: true,
          displayId: true,
          title: true,
          description: true,
          type: true,
          state: true,
          accountableOwnerPersonId: true,
          acceptanceCriteria: true,
        },
      });
      for (const row of rows) {
        results.push(mapVersionSnapshot(row as Record<string, unknown>));
      }
    }
    return results;
  }
}

function mapVersionSnapshot(row: Record<string, unknown>): WorkItemVersionSnapshot {
  return {
    workItemId: row['workItemId'] as string,
    version: row['version'] as number,
    displayId: row['displayId'] as string,
    title: row['title'] as string,
    description: row['description'] as string,
    type: row['type'] as WorkItemType,
    state: row['state'] as WorkItemState,
    accountableOwnerPersonId: (row['accountableOwnerPersonId'] as string | null) ?? null,
    acceptanceCriteria: (row['acceptanceCriteria'] as string | null) ?? null,
  };
}
