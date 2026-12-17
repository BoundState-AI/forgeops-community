// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { WorkItemStateSchema, type WorkItemState } from './work-lifecycle';

/** §6.6 "Work-item types may include:" — the seeded initial registry. */
export const WorkItemTypeSchema = z.enum([
  'TASK',
  'ACTION',
  'INVESTIGATION',
  'ENGINEERING_CHANGE',
  'REVIEW',
  'APPROVAL',
  'TEST_ACTIVITY',
  'PROCUREMENT_REQUEST',
  'DOCUMENT_REVISION',
  'MAINTENANCE_ACTION',
  'CORRECTIVE_ACTION',
  'DECISION_REQUEST',
  'RISK_REDUCTION_ACTIVITY',
]);
export type WorkItemType = z.infer<typeof WorkItemTypeSchema>;

/**
 * Work-item types whose §7.9 review step may be skipped, taking COMPLETE ->
 * VERIFIED instead of passing through IN_REVIEW. Every governed or
 * quality-bearing type requires review.
 *
 * Per Rev 0.8 amendment A6 this is a property of the type and never a decision
 * available to the actor taking the transition. It is a constant in the
 * released build rather than per-organization configuration; making it
 * configurable is a work-item-type registry feature no slice owns yet, so
 * changing it today is a code change and therefore a controlled one.
 */
export const WORK_ITEM_TYPES_WITHOUT_REQUIRED_REVIEW: readonly WorkItemType[] = Object.freeze([
  'TASK',
  'ACTION',
  'INVESTIGATION',
]);

export function workItemTypeRequiresReview(type: WorkItemType): boolean {
  return !WORK_ITEM_TYPES_WITHOUT_REQUIRED_REVIEW.includes(type);
}

/** §9 priority classes. Authority to assign P0/P1 is M1.3, not M1.1. */
export const PriorityClassSchema = z.enum(['P0', 'P1', 'P2', 'P3', 'P4', 'P5']);
export type PriorityClass = z.infer<typeof PriorityClassSchema>;

const CRITICAL_PRIORITY_CLASSES = new Set<PriorityClass>(['P0', 'P1']);

/** P0/P1 authority applies to both elevation and de-escalation. */
export function priorityChangeRequiresCriticalAuthority(
  current: PriorityClass | null,
  next: PriorityClass | null,
): boolean {
  return (
    current !== next &&
    ((current !== null && CRITICAL_PRIORITY_CLASSES.has(current)) ||
      (next !== null && CRITICAL_PRIORITY_CLASSES.has(next)))
  );
}

export const WorkPriorityConflictStateSchema = z.enum([
  'OPEN',
  'ACKNOWLEDGED',
  'RESOLVED',
  'DISMISSED',
  'AUTO_CLEARED',
]);
export type WorkPriorityConflictState = z.infer<typeof WorkPriorityConflictStateSchema>;

export const WorkPriorityConflictResolutionCodeSchema = z.enum([
  'RESEQUENCED',
  'REASSIGNED',
  'PRIORITY_REVIEWED',
  'NOT_A_CONFLICT',
  'CONDITION_CLEARED',
]);
export type WorkPriorityConflictResolutionCode = z.infer<
  typeof WorkPriorityConflictResolutionCodeSchema
>;

export const ACTIVE_WORK_PRIORITY_CONFLICT_STATES: readonly WorkPriorityConflictState[] = [
  'OPEN',
  'ACKNOWLEDGED',
];

export const ACTIVE_WORK_ITEM_STATES_FOR_PRIORITY_CONFLICTS: readonly WorkItemState[] = [
  'SUBMITTED',
  'TRIAGED',
  'APPROVED',
  'PLANNED',
  'READY',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'COMPLETE',
];

/**
 * §8 "The platform must distinguish: requester, approver, accountable owner,
 * executor, contributor, reviewer. This distinction is essential for
 * preventing ambiguous ownership."
 */
export const WorkItemPartyRoleSchema = z.enum(['CONTRIBUTOR', 'REVIEWER']);
export type WorkItemPartyRole = z.infer<typeof WorkItemPartyRoleSchema>;

/** The actor's roles on one work item, used for §7.13 actor authorization. */
export const WorkItemActorRoleSchema = z.enum([
  'REQUESTER',
  'APPROVER',
  'ACCOUNTABLE_OWNER',
  'EXECUTOR',
  'CONTRIBUTOR',
  'REVIEWER',
]);
export type WorkItemActorRole = z.infer<typeof WorkItemActorRoleSchema>;

export const BlockerEscalationStateSchema = z.enum([
  'NONE',
  'NOTIFIED',
  'ESCALATED',
  'MANAGEMENT_REVIEW',
]);
export type BlockerEscalationState = z.infer<typeof BlockerEscalationStateSchema>;

/** Derived, never a primary key: WORK-000123. */
export const WorkItemDisplayIdSchema = z.string().regex(/^WORK-\d{6,}$/);

export function formatWorkItemDisplayId(sequence: number): string {
  return `WORK-${String(sequence).padStart(6, '0')}`;
}

const NullableText = (max: number) => z.string().trim().min(1).max(max).nullable();

/** The width of `work_items.normalized_title`; the derived form must fit it. */
export const WORK_ITEM_NORMALIZED_TITLE_MAX = 200;

/**
 * A title has to survive normalization, in both directions.
 *
 * Too short: `"---"` passes a length check and reduces to an empty string,
 * which the database CHECK on `normalized_title` then rejects — turning a
 * malformed request into a storage error. Too long: NFKD *expands*
 * compatibility characters, so 100 "ﬃ" ligatures pass `.max(200)` and decompose
 * to 300 characters, overflowing the same column. Bounding only the input was
 * not bounding the thing actually stored.
 *
 * Both are refused here, so each is a 400 with a reason rather than a 500 from
 * the driver.
 *
 * `normalizeWorkItemTitle` is a hoisted function declaration, so referencing it
 * above its definition is safe.
 */
const WorkItemTitle = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((title) => normalizeWorkItemTitle(title).length > 0, {
    message: 'A title must contain at least one letter or digit.',
  })
  .refine((title) => normalizeWorkItemTitle(title).length <= WORK_ITEM_NORMALIZED_TITLE_MAX, {
    message: `A title must be at most ${String(WORK_ITEM_NORMALIZED_TITLE_MAX)} characters once normalized; compatibility characters expand when decomposed.`,
  });

export const WorkItemSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  displayId: WorkItemDisplayIdSchema,
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(20000),
  type: WorkItemTypeSchema,
  state: WorkItemStateSchema,
  /** The unapproved urgency stated by the requester at intake (§9). */
  requesterUrgency: PriorityClassSchema.nullable(),
  /** The operational priority approved during triage (§9). */
  priority: PriorityClassSchema.nullable(),
  projectId: z.uuid(),
  // §8 distinct parties.
  requesterPersonId: z.uuid(),
  approverPersonId: z.uuid().nullable(),
  accountableOwnerPersonId: z.uuid().nullable(),
  executorPersonId: z.uuid().nullable(),
  // §6.6 required narrative fields.
  requestedDate: z.iso.datetime(),
  targetDate: z.iso.datetime().nullable(),
  nextAction: NullableText(500),
  acceptanceCriteria: NullableText(20000),
  securityClassification: z.string().trim().min(1).max(120),
  // §6.6 optional fields.
  estimatedEffortHours: z.number().nonnegative().max(100000).nullable(),
  remainingEffortHours: z.number().nonnegative().max(100000).nullable(),
  plannedStart: z.iso.datetime().nullable(),
  plannedFinish: z.iso.datetime().nullable(),
  actualStart: z.iso.datetime().nullable(),
  actualFinish: z.iso.datetime().nullable(),
  riskLevel: NullableText(60),
  confidence: NullableText(60),
  costEstimate: z.number().nonnegative().max(1_000_000_000).nullable(),
  tags: z.array(z.string().trim().min(1).max(60)).max(50),
  location: NullableText(200),
  requiredSkills: z.array(z.string().trim().min(1).max(60)).max(50),
  externalReference: NullableText(200),
  // §7.8 blocked fields.
  stateBeforeBlock: WorkItemStateSchema.nullable(),
  blockerDescription: NullableText(2000),
  blockerOwnerPersonId: z.uuid().nullable(),
  dateBlocked: z.iso.datetime().nullable(),
  expectedResolutionDate: z.iso.datetime().nullable(),
  blockerImpact: NullableText(2000),
  escalationState: BlockerEscalationStateSchema.nullable(),
  // §23.2 optimistic concurrency.
  version: z.number().int().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  contributorPersonIds: z.array(z.uuid()).max(200),
  reviewerPersonIds: z.array(z.uuid()).max(200),
});
export type WorkItem = z.infer<typeof WorkItemSchema>;

export type WorkPriorityConflictCandidate = Pick<
  WorkItem,
  | 'id'
  | 'requesterPersonId'
  | 'priority'
  | 'state'
  | 'accountableOwnerPersonId'
  | 'executorPersonId'
  | 'targetDate'
  | 'estimatedEffortHours'
  | 'remainingEffortHours'
>;

export function workExecutionHolderId(
  item: Pick<WorkPriorityConflictCandidate, 'accountableOwnerPersonId' | 'executorPersonId'>,
): string | null {
  return item.executorPersonId ?? item.accountableOwnerPersonId;
}

export function isActivePriorityConflictWork(
  item: Pick<WorkPriorityConflictCandidate, 'state' | 'priority'>,
): item is Pick<WorkPriorityConflictCandidate, 'state' | 'priority'> & { priority: PriorityClass } {
  return (
    item.priority !== null && ACTIVE_WORK_ITEM_STATES_FOR_PRIORITY_CONFLICTS.includes(item.state)
  );
}

export function priorityClassesCompete(left: PriorityClass, right: PriorityClass): boolean {
  return left !== right;
}

/**
 * Returns canonical work-item pairs that need a manager conflict record. The
 * executor is the load-bearing holder when present; accountable ownership is
 * the safe fallback for triage records that have not yet named an executor.
 */
export function findCompetingPriorityPairs(
  items: readonly WorkPriorityConflictCandidate[],
): readonly [WorkPriorityConflictCandidate, WorkPriorityConflictCandidate][] {
  const byHolder = new Map<string, WorkPriorityConflictCandidate[]>();

  for (const item of items) {
    const holder = workExecutionHolderId(item);

    if (!holder || !isActivePriorityConflictWork(item)) {
      continue;
    }

    const group = byHolder.get(holder) ?? [];
    group.push(item);
    byHolder.set(holder, group);
  }

  const pairs: Array<[WorkPriorityConflictCandidate, WorkPriorityConflictCandidate]> = [];

  for (const group of byHolder.values()) {
    const ordered = [...group].sort((left, right) => left.id.localeCompare(right.id));

    for (let leftIndex = 0; leftIndex < ordered.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < ordered.length; rightIndex += 1) {
        const left = ordered[leftIndex];
        const right = ordered[rightIndex];

        if (!left || !right) {
          continue;
        }

        if (
          left.requesterPersonId !== right.requesterPersonId &&
          left.priority !== null &&
          right.priority !== null &&
          priorityClassesCompete(left.priority, right.priority)
        ) {
          pairs.push([left, right]);
        }
      }
    }
  }

  return pairs;
}

export const WorkPriorityConflictItemSchema = z.object({
  workItemId: z.uuid(),
  workItemDisplayId: WorkItemDisplayIdSchema,
  workItemTitle: z.string().trim().min(1).max(200),
  requesterPersonId: z.uuid(),
  requesterDisplayName: z.string().trim().min(1).max(200),
  priority: PriorityClassSchema,
  targetDate: z.iso.datetime().nullable(),
  estimatedEffortHours: z.number().nonnegative().nullable(),
  remainingEffortHours: z.number().nonnegative().nullable(),
  capturedAt: z.iso.datetime(),
});
export type WorkPriorityConflictItem = z.infer<typeof WorkPriorityConflictItemSchema>;

export const WorkPriorityConflictSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  executionHolderPersonId: z.uuid(),
  executionHolderDisplayName: z.string().trim().min(1).max(200),
  managerPersonId: z.uuid(),
  managerDisplayName: z.string().trim().min(1).max(200),
  state: WorkPriorityConflictStateSchema,
  resolutionCode: WorkPriorityConflictResolutionCodeSchema.nullable(),
  resolutionSummary: NullableText(2000),
  detectedAt: z.iso.datetime(),
  acknowledgedAt: z.iso.datetime().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  resolvedByPersonId: z.uuid().nullable(),
  version: z.number().int().min(1),
  items: z.array(WorkPriorityConflictItemSchema).length(2),
});
export type WorkPriorityConflict = z.infer<typeof WorkPriorityConflictSchema>;

export const WorkPriorityConflictListSchema = z.array(WorkPriorityConflictSchema);

export const WorkPriorityConflictQuerySchema = z
  .object({
    state: WorkPriorityConflictStateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).max(10_000).optional(),
  })
  .strict();
export type WorkPriorityConflictQuery = z.infer<typeof WorkPriorityConflictQuerySchema>;

export const WorkPriorityConflictIdParamSchema = z.uuid();

export const WorkPriorityConflictResolutionRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    state: z.enum(['ACKNOWLEDGED', 'RESOLVED', 'DISMISSED']),
    resolutionCode: WorkPriorityConflictResolutionCodeSchema.optional(),
    resolutionSummary: z.string().trim().min(1).max(2000).optional(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.state === 'ACKNOWLEDGED' && request.resolutionCode !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['resolutionCode'],
        message: 'Acknowledgement cannot carry a terminal resolution code.',
      });
    }

    if (request.state !== 'ACKNOWLEDGED' && request.resolutionCode === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['resolutionCode'],
        message: 'A terminal conflict decision requires a resolution code.',
      });
    }

    if (request.state !== 'ACKNOWLEDGED' && request.resolutionSummary === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['resolutionSummary'],
        message: 'A terminal conflict decision requires a summary.',
      });
    }
  });
export type WorkPriorityConflictResolutionRequest = z.infer<
  typeof WorkPriorityConflictResolutionRequestSchema
>;

export const WorkItemCreateRequestSchema = z
  .object({
    title: WorkItemTitle,
    description: z.string().trim().min(1).max(20000),
    type: WorkItemTypeSchema,
    projectId: z.uuid(),
    /** A requester's statement is distinct from an approved priority. */
    requesterUrgency: PriorityClassSchema,
    requestedDate: z.iso.datetime().optional(),
    initialState: WorkItemStateSchema.optional(),
    securityClassification: z.string().trim().min(1).max(120).optional(),
    targetDate: z.iso.datetime().nullable().optional(),
    acceptanceCriteria: z.string().trim().min(1).max(20000).nullable().optional(),
    nextAction: z.string().trim().min(1).max(500).nullable().optional(),
    /**
     * M1.2 quick entry's "link". The column already existed; it simply had no
     * request contract. Carrying it on create rather than as a follow-up
     * attachment call keeps intake to one round trip and one audit event, which
     * is what the sub-minute target is actually made of.
     */
    externalReference: z.url().max(200).nullable().optional(),
  })
  .strict();
export type WorkItemCreateRequest = z.infer<typeof WorkItemCreateRequestSchema>;

/**
 * Fields a generic record edit may touch. State is deliberately absent:
 * §7.13 requires that generic record edits cannot bypass lifecycle
 * semantics, so state moves only through a transition command.
 */
export const WorkItemUpdateRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    title: WorkItemTitle.optional(),
    description: z.string().trim().min(1).max(20000).optional(),
    priority: PriorityClassSchema.nullable().optional(),
    approverPersonId: z.uuid().nullable().optional(),
    accountableOwnerPersonId: z.uuid().nullable().optional(),
    executorPersonId: z.uuid().nullable().optional(),
    targetDate: z.iso.datetime().nullable().optional(),
    nextAction: z.string().trim().min(1).max(500).nullable().optional(),
    acceptanceCriteria: z.string().trim().min(1).max(20000).nullable().optional(),
    estimatedEffortHours: z.number().nonnegative().max(100000).nullable().optional(),
    remainingEffortHours: z.number().nonnegative().max(100000).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
    requiredSkills: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
    contributorPersonIds: z.array(z.uuid()).max(200).optional(),
    reviewerPersonIds: z.array(z.uuid()).max(200).optional(),
  })
  .strict();
export type WorkItemUpdateRequest = z.infer<typeof WorkItemUpdateRequestSchema>;

/**
 * The subset of update fields that assign §8 parties/roles. Changing any of
 * them is a privileged act (see `evaluateWorkPartyAssignmentAuthorization`),
 * distinct from a descriptive record edit. Kept here as the single source of
 * truth so the service cannot drift from the schema.
 */
export const WORK_ITEM_PARTY_ASSIGNMENT_FIELDS = [
  'approverPersonId',
  'accountableOwnerPersonId',
  'executorPersonId',
  'contributorPersonIds',
  'reviewerPersonIds',
] as const satisfies ReadonlyArray<keyof WorkItemUpdateRequest>;

export function updateTouchesPartyAssignment(request: WorkItemUpdateRequest): boolean {
  return WORK_ITEM_PARTY_ASSIGNMENT_FIELDS.some((field) => request[field] !== undefined);
}

/**
 * Whether applying this update would leave an item with no accountable owner or
 * no priority. An omitted field keeps its stored value, so only an explicit
 * null clears one — swapping in a different person is not clearing.
 */
export function updateWouldClearTriageField(
  stored: Pick<WorkItem, 'accountableOwnerPersonId' | 'priority'>,
  request: WorkItemUpdateRequest,
): boolean {
  const owner =
    request.accountableOwnerPersonId !== undefined
      ? request.accountableOwnerPersonId
      : stored.accountableOwnerPersonId;
  const priority = request.priority !== undefined ? request.priority : stored.priority;

  return owner === null || priority === null;
}

/**
 * §8 distinct parties / separation of duties, enforced structurally on the
 * resulting assignment rather than only at transition time.
 *
 * The rule that matters is §7.11: verification confirms work someone else did.
 * "Someone else" is defined by the transition matrix's execution party, which
 * has three members — executor, accountable owner and contributor — because all
 * three may drive an item to Complete. This check originally knew only about
 * the executor, so an accountable owner or a contributor could hold the
 * reviewer slot and verify work they had themselves performed. Every member of
 * the execution party is therefore disqualified from reviewing, not just the
 * one the role happens to be named after.
 *
 * Approval is deliberately treated differently: §7.4 is "the accountable
 * manager or authority accepts the work", so owner∩approver is the intended
 * arrangement rather than a conflict. What §7.4 forbids is approving one's own
 * request, which is the requester∩approver rule.
 */
export interface WorkItemPartyAssignment {
  requesterPersonId: string;
  approverPersonId: string | null;
  accountableOwnerPersonId: string | null;
  executorPersonId: string | null;
  contributorPersonIds: readonly string[];
  reviewerPersonIds: readonly string[];
}

export function findWorkItemPartyConflicts(assignment: WorkItemPartyAssignment): readonly string[] {
  const {
    requesterPersonId,
    approverPersonId,
    accountableOwnerPersonId,
    executorPersonId,
    contributorPersonIds,
    reviewerPersonIds,
  } = assignment;
  const conflicts: string[] = [];
  const reviewers = new Set(reviewerPersonIds);

  if (executorPersonId && reviewers.has(executorPersonId)) {
    conflicts.push('The executor of a work item may not also be one of its reviewers.');
  }

  if (accountableOwnerPersonId && reviewers.has(accountableOwnerPersonId)) {
    conflicts.push(
      'The accountable owner of a work item may not also be one of its reviewers, because the owner may drive the work to Complete.',
    );
  }

  const contributorReviewer = contributorPersonIds.find((personId) => reviewers.has(personId));

  if (contributorReviewer) {
    conflicts.push('A contributor to a work item may not also be one of its reviewers.');
  }

  if (executorPersonId && approverPersonId && executorPersonId === approverPersonId) {
    conflicts.push('The executor of a work item may not also be its approver.');
  }

  if (approverPersonId && approverPersonId === requesterPersonId) {
    conflicts.push('The requester of a work item may not also be its approver.');
  }

  return conflicts;
}

/**
 * The §8 slots that confer authority a later transition contract reads. Writing
 * one's own person id into any of them mints the credential that authorizes the
 * next act — reviewer authorizes Verified, approver authorizes Approved, and
 * accountable owner authorizes Closed. Assignment authority is therefore not
 * sufficient to make the assignment: see `evaluateWorkPartyAssignmentAuthorization`.
 */
export const WORK_ITEM_AUTHORIZING_SLOTS = [
  'approverPersonId',
  'accountableOwnerPersonId',
  'reviewerPersonIds',
] as const;

/**
 * Which authorizing slots a person newly occupies between two assignments.
 * Re-writing a slot the person already held is a no-op rather than an
 * escalation, so only newly-gained slots are returned.
 */
export function findNewlyGainedAuthorizingSlots(
  personId: string,
  before: WorkItemPartyAssignment,
  after: WorkItemPartyAssignment,
): readonly string[] {
  const holds = (assignment: WorkItemPartyAssignment, slot: string): boolean => {
    if (slot === 'reviewerPersonIds') {
      return assignment.reviewerPersonIds.includes(personId);
    }

    if (slot === 'approverPersonId') {
      return assignment.approverPersonId === personId;
    }

    return assignment.accountableOwnerPersonId === personId;
  };

  return WORK_ITEM_AUTHORIZING_SLOTS.filter((slot) => !holds(before, slot) && holds(after, slot));
}

export const IdempotencyKeySchema = z
  .string()
  .trim()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_.:-]+$/);

/** §7.8 fields, mandatory on every transition into BLOCKED. */
export const BlockerDetailsSchema = z
  .object({
    blockerDescription: z.string().trim().min(10).max(2000),
    blockerOwnerPersonId: z.uuid(),
    dateBlocked: z.iso.datetime().optional(),
    expectedResolutionDate: z.iso.datetime(),
    blockerImpact: z.string().trim().min(10).max(2000),
    escalationState: BlockerEscalationStateSchema.default('NONE'),
  })
  .strict();
export type BlockerDetails = z.infer<typeof BlockerDetailsSchema>;

/**
 * §7.14 cancellation reasons (Rev 0.8 amendment A4, D-0009). The reason answers
 * only "why"; "who" is the separately recorded cancelling authority, which is
 * why there is no withdrawn-by-requester code — a requester withdrawing their
 * own work is (authority = requester, reason = NO_LONGER_REQUIRED) and needs no
 * second way to say so.
 */
export const WorkItemCancellationReasonSchema = z.enum([
  'INVALID',
  'DUPLICATE',
  'SUPERSEDED',
  'NO_LONGER_REQUIRED',
  'BLOCKER_UNRESOLVABLE',
  'FUNDING_WITHDRAWN',
  'CUSTOMER_CANCELLED',
  'PROGRAM_CANCELLED',
]);
export type WorkItemCancellationReason = z.infer<typeof WorkItemCancellationReasonSchema>;

export const WorkItemTransitionRequestSchema = z
  .object({
    to: WorkItemStateSchema,
    expectedVersion: z.number().int().min(1),
    idempotencyKey: IdempotencyKeySchema,
    rationale: z.string().trim().min(1).max(2000).optional(),
    blocker: BlockerDetailsSchema.optional(),
    blockerResolutionSummary: z.string().trim().min(1).max(2000).optional(),
    cancellationReason: WorkItemCancellationReasonSchema.optional(),
    /** Required by the transition guard for DUPLICATE and SUPERSEDED. */
    cancellationReferenceWorkItemId: z.uuid().optional(),
  })
  .strict();
export type WorkItemTransitionRequest = z.infer<typeof WorkItemTransitionRequestSchema>;

export const WorkItemTransitionRecordSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  workItemId: z.uuid(),
  fromState: WorkItemStateSchema,
  toState: WorkItemStateSchema,
  actorPersonId: z.uuid(),
  contractVersion: z.string().trim().min(1).max(20),
  rationale: NullableText(2000),
  reasonCode: NullableText(60),
  cancellationReferenceWorkItemId: z.uuid().nullable(),
  blockerResolutionSummary: NullableText(2000),
  stateBeforeBlock: WorkItemStateSchema.nullable(),
  correlationId: z.string().trim().min(1).max(64),
  workItemVersion: z.number().int().min(1),
  occurredAt: z.iso.datetime(),
});
export type WorkItemTransitionRecord = z.infer<typeof WorkItemTransitionRecordSchema>;

/** §6.20 — comments support collaboration and may be edited per policy. */
export const WorkItemCommentSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  workItemId: z.uuid(),
  authorPersonId: z.uuid(),
  body: z.string().trim().min(1).max(10000),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
});
export type WorkItemComment = z.infer<typeof WorkItemCommentSchema>;

export const WorkItemCommentCreateRequestSchema = z
  .object({
    body: z.string().trim().min(1).max(10000),
  })
  .strict();
export type WorkItemCommentCreateRequest = z.infer<typeof WorkItemCommentCreateRequestSchema>;

/**
 * §8 "supporting attachment or link". Binary upload arrives with the storage
 * module; an attachment records either an external link or an object-storage
 * key with its content hash (§6.19 hashing discipline).
 */
export const WorkItemAttachmentKindSchema = z.enum(['LINK', 'OBJECT']);
export type WorkItemAttachmentKind = z.infer<typeof WorkItemAttachmentKindSchema>;

export const WorkItemAttachmentSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  workItemId: z.uuid(),
  kind: WorkItemAttachmentKindSchema,
  label: z.string().trim().min(1).max(200),
  uri: NullableText(2048),
  storageKey: NullableText(512),
  contentHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  contentType: NullableText(200),
  byteSize: z.number().int().nonnegative().max(1_000_000_000_000).nullable(),
  uploadedByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type WorkItemAttachment = z.infer<typeof WorkItemAttachmentSchema>;

export const WorkItemAttachmentCreateRequestSchema = z
  .object({
    kind: WorkItemAttachmentKindSchema,
    label: z.string().trim().min(1).max(200),
    uri: z.url().max(2048).optional(),
    storageKey: z.string().trim().min(1).max(512).optional(),
    contentHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    contentType: z.string().trim().min(1).max(200).optional(),
    byteSize: z.number().int().nonnegative().max(1_000_000_000_000).optional(),
  })
  .strict()
  .refine(
    (value) => (value.kind === 'LINK' ? Boolean(value.uri) : Boolean(value.storageKey)),
    'A link attachment requires a uri and an object attachment requires a storage key.',
  );
export type WorkItemAttachmentCreateRequest = z.infer<typeof WorkItemAttachmentCreateRequestSchema>;

export const WorkItemDetailSchema = z.object({
  workItem: WorkItemSchema,
  comments: z.array(WorkItemCommentSchema),
  attachments: z.array(WorkItemAttachmentSchema),
  transitions: z.array(WorkItemTransitionRecordSchema),
});
export type WorkItemDetail = z.infer<typeof WorkItemDetailSchema>;

/**
 * M1.2 duplicate-candidate surfacing. Title similarity is compared on a
 * normalized form so that casing, punctuation, and spacing do not hide a
 * duplicate: "Re-calibrate  Nozzle #3" and "recalibrate nozzle 3" reduce to the
 * same string. Diacritics are folded too, because a copy-pasted title often
 * carries them and a retyped one does not.
 *
 * Pure and exported from here rather than living in the API, because the same
 * normalization has to run in two places — on write, to fill the stored column,
 * and in the interface, to preview candidates while someone is still typing.
 * A second implementation would drift, and this package is coverage-gated.
 */
export function normalizeWorkItemTitle(title: string): string {
  return (
    title
      .normalize('NFKD')
      // Combining marks left behind by the decomposition above.
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      // Anything that is not a letter or a digit becomes a separator, so
      // hyphens, slashes, and stray punctuation cannot make two titles differ.
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  );
}

/** How close two normalized titles must be before one is worth showing. */
export const WORK_ITEM_DUPLICATE_SIMILARITY_THRESHOLD = 0.4;

/** The most candidates ever returned, however many the query finds. */
export const WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT = 5;

export const WorkItemDuplicateQuerySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    projectId: z.uuid().optional(),
  })
  .strict();
export type WorkItemDuplicateQuery = z.infer<typeof WorkItemDuplicateQuerySchema>;

/**
 * A candidate is advisory: it reports what already exists so a human can
 * decide. Nothing in the system refuses a create because of one — §7 has no
 * "rejected as duplicate" state, and cancelling as DUPLICATE after the fact is
 * a recorded decision with an authority behind it.
 */
export const WorkItemDuplicateCandidateSchema = z.object({
  id: z.uuid(),
  displayId: WorkItemDisplayIdSchema,
  title: z.string(),
  state: WorkItemStateSchema,
  projectId: z.uuid(),
  requesterPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
  /** 0..1, where 1 is an identical normalized title. */
  similarity: z.number().min(0).max(1),
});
export type WorkItemDuplicateCandidate = z.infer<typeof WorkItemDuplicateCandidateSchema>;

/**
 * The response contract for the candidate endpoint. Declared here rather than
 * assembled at the call site so the web application never needs Zod of its own
 * — validation truth stays in one package.
 */
export const WorkItemDuplicateCandidateListSchema = z
  .array(WorkItemDuplicateCandidateSchema)
  .max(WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT);

/**
 * M1.2 triage queue. The M1.1 list had no filter beyond project and no bound
 * at all, which is survivable for a seeded prototype and not for a queue.
 */
export const WORK_ITEM_TRIAGE_PAGE_SIZE = 25;

/**
 * Bounds on the collections a detail read returns, and on the legacy unfiltered
 * list. Neither had a bound, so any member could grow an item's comments or an
 * organization's item count until a single authorized request was expensive to
 * serve. A read that can be made arbitrarily large by ordinary use is an
 * availability defect even when every row in it is one the caller may see.
 */
export const WORK_ITEM_DETAIL_COLLECTION_LIMIT = 200;
export const WORK_ITEM_LIST_LIMIT = 500;

/**
 * M1.3b conflict queue. A manager's queue is an operational surface, not an
 * unbounded history read; keep the response and its eagerly loaded evidence
 * within a predictable memory budget until the endpoint grows pagination.
 */
export const WORK_PRIORITY_CONFLICT_QUEUE_LIMIT = 100;

/**
 * Conflict detection runs in ordinary work-item mutation transactions. Keep
 * both its candidate set and the number of immutable conflicts it can create
 * predictable so one crowded execution holder cannot amplify a small edit
 * into quadratic database work.
 */
export const WORK_PRIORITY_CONFLICT_CANDIDATE_LIMIT = 25;
export const WORK_PRIORITY_CONFLICT_CREATION_LIMIT = 25;
export const WORK_PRIORITY_CONFLICT_HISTORY_LIMIT = 500;

/**
 * A query string carries booleans as text, and `z.coerce.boolean()` applies
 * JavaScript truthiness — under which `"false"` and `"0"` are both **true**. A
 * caller explicitly asking for the unfiltered queue would silently receive the
 * filtered one, so the two words are parsed for what they mean.
 */
const QueryBoolean = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

/**
 * The furthest a caller may page into the queue. Unbounded offsets make the
 * database walk and discard every preceding row, so a deep offset is an
 * expensive scan dressed as a cheap request.
 */
export const WORK_ITEM_MAX_QUERY_OFFSET = 10_000;

/**
 * `z.coerce.number()` accepts more than an HTTP integer ever means: `"1e3"`,
 * `" 12 "`, `""` (zero), and single-element arrays all pass. Parsing the
 * decimal form the query string actually carries keeps the contract narrow, and
 * keeps a malformed page request a 400 rather than a surprising result set.
 */
const QueryInteger = z
  .union([z.number().int(), z.string().regex(/^\d{1,6}$/)])
  .transform((value) => (typeof value === 'number' ? value : Number(value)));

export const WorkItemQuerySchema = z
  .object({
    projectId: z.uuid().optional(),
    state: WorkItemStateSchema.optional(),
    /** Only items still missing something triage must establish. */
    awaitingTriage: QueryBoolean.optional(),
    limit: QueryInteger.pipe(z.number().int().min(1).max(100)).default(WORK_ITEM_TRIAGE_PAGE_SIZE),
    offset: QueryInteger.pipe(z.number().int().min(0).max(WORK_ITEM_MAX_QUERY_OFFSET)).default(0),
  })
  .strict();
export type WorkItemQuery = z.infer<typeof WorkItemQuerySchema>;

/**
 * A queue needs to know how much is behind it, so the list is returned in an
 * envelope rather than as a bare array.
 */
export const WorkItemPageSchema = z.object({
  items: z.array(WorkItemSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});
export type WorkItemPage = z.infer<typeof WorkItemPageSchema>;

/** Route-parameter and query validation, kept with the other work schemas. */
export const WorkItemIdParamSchema = z.uuid();
export const WorkItemProjectFilterSchema = z.uuid().optional();

/**
 * M1.2 seed anchors. The first two are a deliberate near-duplicate pair —
 * differing only in casing, punctuation and one abbreviation — so the
 * duplicate-candidate surface has something real to find on a fresh seed
 * rather than only in a test fixture. The third is already triaged, so the
 * queue has both a member and a non-member.
 */
/**
 * The seed no longer chooses work-item ids — the work service mints them, as it
 * does for every other caller (D-0030). These sessions are recorded on the
 * audit rows the seed produces, so seeded data is traceable to the seed rather
 * than appearing to be something a person did.
 */
export const SYNTHETIC_SEED_SESSION_IDS = {
  REQUESTER: '0190f000-0000-7000-8000-0000000000e1',
  TRIAGE_AUTHORITY: '0190f000-0000-7000-8000-0000000000e2',
} as const;

/**
 * Every seeded title says what it is on its face.
 *
 * The previous set — recalibrating a powder feeder before a build, drafting a
 * cold-spray parameter sheet — read as credible production work, and the
 * synthetic-data rule exists precisely so that a fixture can never be mistaken
 * for a record of something that happened. "Synthetic fixture" and "demo
 * widget" are not plausible operational detail in any shop.
 *
 * The first two must remain a *fuzzy* near-duplicate rather than an exact one.
 * An earlier attempt at this rename left both titles normalizing to the same
 * string, which scores 1.0 — so the seed demonstrated exact equality and the
 * trigram matching it exists to show was never exercised. The surviving
 * differences are a word split ("re check" against "recheck") and a dropped
 * article, measured at 0.84 against a 0.4 threshold, which is where the powder
 * pair sat (0.837).
 */
export const SYNTHETIC_WORK_ITEM_TITLES = {
  AWAITING_TRIAGE: 'Synthetic fixture: re-check the demo widget #2',
  NEAR_DUPLICATE: 'Synthetic fixture recheck demo widget 2',
  TRIAGED: 'Synthetic fixture: the already-triaged example',
  PRIORITY_CONFLICT_FIRST: 'Synthetic fixture: priority conflict request alpha',
  PRIORITY_CONFLICT_SECOND: 'Synthetic fixture: priority conflict request beta',
} as const;
