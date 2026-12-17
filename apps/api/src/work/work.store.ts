// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  BlockerDetails,
  WorkItem,
  WorkItemAttachment,
  WorkItemComment,
  WorkItemDetail,
  WorkItemDuplicateCandidate,
  WorkItemPage,
  WorkItemQuery,
  WorkItemState,
  WorkItemTransitionRecord,
  WorkDependency,
  WorkDependencyCreateRequest,
  WorkDependencyList,
  WorkItemType,
  PriorityClass,
  WorkPriorityConflict,
  WorkPriorityConflictQuery,
  WorkPriorityConflictResolutionRequest,
  PersonalWorkDashboard,
  ManagerWorkDashboard,
} from '@forgeops/shared';

export const WORK_STORE = Symbol('WORK_STORE');

/** The stored row plus the party rows, before mapping to the shared schema. */
export interface StoredWorkItem {
  workItem: WorkItem;
  contributorPersonIds: readonly string[];
  reviewerPersonIds: readonly string[];
}

export interface DuplicateCandidateQuery {
  organizationId: string;
  /** Already normalized by the service; the store never normalizes. */
  normalizedTitle: string;
  projectId?: string | undefined;
  threshold: number;
  limit: number;
}

export interface CreateWorkItemInput {
  organizationId: string;
  requesterPersonId: string;
  actorSessionId: string | null;
  title: string;
  normalizedTitle: string;
  externalReference: string | null;
  description: string;
  type: WorkItemType;
  projectId: string;
  requesterUrgency: PriorityClass;
  initialState: WorkItemState;
  requestedDate: Date;
  targetDate: Date | null;
  nextAction: string | null;
  acceptanceCriteria: string | null;
  securityClassification: string;
}

export interface UpdateWorkItemInput {
  organizationId: string;
  workItemId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  expectedVersion: number;
  changes: Record<string, unknown>;
  /** Captured only when the service applied the critical-priority policy. */
  criticalPriorityAuthorization?:
    | {
        action: 'work.priority.assign_critical';
        roleKeysAtDecision: readonly string[];
      }
    | undefined;
  contributorPersonIds?: readonly string[] | undefined;
  reviewerPersonIds?: readonly string[] | undefined;
}

export interface ApplyTransitionInput {
  organizationId: string;
  workItemId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  expectedVersion: number;
  fromState: WorkItemState;
  toState: WorkItemState;
  rationale: string | null;
  reasonCode: string | null;
  cancellationReferenceWorkItemId?: string | null;
  blockerResolutionSummary: string | null;
  blocker: BlockerDetails | null;
  idempotencyKey: string;
  requestFingerprint: string;
}

export interface CreateWorkDependencyInput {
  organizationId: string;
  predecessorWorkItemId: string;
  successorWorkItemId: string;
  type: WorkDependencyCreateRequest['type'];
  rationale: string | null;
  externalReference: string | null;
  createdByPersonId: string;
  actorSessionId: string | null;
}

export type CreateWorkDependencyResult =
  | { kind: 'CREATED'; dependency: WorkDependency }
  | { kind: 'NOT_FOUND' }
  | { kind: 'SELF_REFERENCE' }
  | { kind: 'CYCLE' }
  | { kind: 'DUPLICATE' };

export type DeleteWorkDependencyResult =
  { kind: 'DELETED'; dependency: WorkDependency } | { kind: 'NOT_FOUND' };

export type TransitionOutcome =
  | { status: 'APPLIED'; workItem: WorkItem }
  | { status: 'REPLAYED'; workItem: WorkItem }
  | { status: 'VERSION_CONFLICT'; currentVersion: number }
  | { status: 'UNRESOLVED_PREREQUISITE'; count: number }
  /** A typed, immutable gap closure-action link makes cancellation unsafe. */
  | { status: 'CLOSURE_ACTION_CANCELLATION_CONFLICT' }
  | { status: 'IDEMPOTENCY_MISMATCH' };

export interface AddCommentInput {
  organizationId: string;
  workItemId: string;
  authorPersonId: string;
  actorSessionId: string | null;
  body: string;
}

export interface AddAttachmentInput {
  organizationId: string;
  workItemId: string;
  uploadedByPersonId: string;
  actorSessionId: string | null;
  kind: 'LINK' | 'OBJECT';
  label: string;
  uri: string | null;
  storageKey: string | null;
  contentHash: string | null;
  contentType: string | null;
  byteSize: number | null;
}

export interface ResolvePriorityConflictInput {
  organizationId: string;
  conflictId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  request: WorkPriorityConflictResolutionRequest;
  resolveAny: boolean;
}

export interface TransitionClaim {
  requestFingerprint: string;
  resultRef: string | null;
}

export interface WorkStore {
  create(input: CreateWorkItemInput): Promise<WorkItem>;
  /** A prior claim on this idempotency key, if the command already ran. */
  findTransitionClaim(
    organizationId: string,
    idempotencyKey: string,
  ): Promise<TransitionClaim | null>;
  findById(organizationId: string, workItemId: string): Promise<StoredWorkItem | null>;
  list(organizationId: string, projectId?: string): Promise<WorkItem[]>;
  listByIds(
    organizationId: string,
    projectId: string,
    workItemIds: readonly string[],
  ): Promise<WorkItem[]>;
  personalDashboard(organizationId: string, personId: string): Promise<PersonalWorkDashboard>;
  managerDashboard(
    organizationId: string,
    personId: string,
    includeAllPriorityConflicts: boolean,
  ): Promise<ManagerWorkDashboard>;
  /** M1.2: the filtered, bounded read a queue needs. */
  query(organizationId: string, query: WorkItemQuery): Promise<WorkItemPage>;
  /** M1.2: existing items whose normalized title is close to this one. */
  duplicateCandidates(query: DuplicateCandidateQuery): Promise<WorkItemDuplicateCandidate[]>;
  /** M1.3b: active priority conflicts visible to the holder or a manager. */
  listPriorityConflicts(
    organizationId: string,
    personId: string,
    includeAll: boolean,
    query: WorkPriorityConflictQuery,
  ): Promise<WorkPriorityConflict[]>;
  findPriorityConflict(
    organizationId: string,
    conflictId: string,
  ): Promise<WorkPriorityConflict | null>;
  /** M1.3b: manager decision with optimistic concurrency and audit coupling. */
  resolvePriorityConflict(
    input: ResolvePriorityConflictInput,
  ): Promise<WorkPriorityConflict | null>;
  detail(organizationId: string, workItemId: string): Promise<WorkItemDetail | null>;
  /**
   * §7.11: whether this person has ever taken an execution-party transition on
   * this item. Read from the immutable transition history so that shedding a
   * party role cannot erase having done the work.
   */
  hasPerformedExecutionTransition(
    organizationId: string,
    workItemId: string,
    personId: string,
  ): Promise<boolean>;
  update(input: UpdateWorkItemInput): Promise<WorkItem | null>;
  applyTransition(input: ApplyTransitionInput): Promise<TransitionOutcome>;
  addComment(input: AddCommentInput): Promise<WorkItemComment>;
  addAttachment(input: AddAttachmentInput): Promise<WorkItemAttachment>;
  transitionHistory(
    organizationId: string,
    workItemId: string,
  ): Promise<readonly WorkItemTransitionRecord[]>;
  /** Unbounded state-claim query used by the v2 IN_REVIEW -> VERIFIED guard. */
  hasCurrentCompletionClaim(organizationId: string, workItemId: string): Promise<boolean>;
  listDependencies(organizationId: string, workItemId: string): Promise<WorkDependencyList>;
  /** Unbounded point lookup for an authorized dependency mutation. */
  findDependencyById(
    organizationId: string,
    workItemId: string,
    dependencyId: string,
  ): Promise<WorkDependency | null>;
  createDependency(input: CreateWorkDependencyInput): Promise<CreateWorkDependencyResult>;
  deleteDependency(
    organizationId: string,
    workItemId: string,
    dependencyId: string,
    actorPersonId: string,
    actorSessionId: string | null,
  ): Promise<DeleteWorkDependencyResult>;
  countUnresolvedPrerequisites(organizationId: string, workItemId: string): Promise<number>;
  workItemReferenceExists(
    organizationId: string,
    workItemId: string,
    referenceWorkItemId: string,
  ): Promise<boolean>;
  /** Bounded bulk lookup for pinned snapshots. Tenant-scoped. */
  getVersionSnapshots(
    organizationId: string,
    refs: readonly { workItemId: string; version: number }[],
  ): Promise<readonly WorkItemVersionSnapshot[]>;
}

/** Historical pinned content for a WorkItem at a given version. */
export interface WorkItemVersionSnapshot {
  workItemId: string;
  version: number;
  displayId: string;
  title: string;
  description: string;
  type: WorkItemType;
  state: WorkItemState;
  accountableOwnerPersonId: string | null;
  acceptanceCriteria: string | null;
}
