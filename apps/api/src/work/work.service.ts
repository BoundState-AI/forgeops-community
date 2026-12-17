// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  evaluateWorkPartyAssignmentAuthorization,
  evaluateWorkTransitionAuthorization,
  transitionRequiresExecutionHistory,
} from '@forgeops/policy';
import {
  findNewlyGainedAuthorizingSlots,
  findWorkItemPartyConflicts,
  isLegalWorkItemTransition,
  normalizeWorkItemTitle,
  priorityChangeRequiresCriticalAuthority,
  TRACE_LIMITS,
  WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT,
  WORK_ITEM_DUPLICATE_SIMILARITY_THRESHOLD,
  WORK_TRANSITION_CONTRACT_VERSION,
  updateTouchesPartyAssignment,
  updateWouldClearTriageField,
  WORK_ITEM_CREATABLE_STATES,
  WORK_ITEM_PRE_TRIAGE_OR_TERMINAL_STATES,
  type AuthenticatedPrincipal,
  type WorkItem,
  type WorkItemActorRole,
  type WorkItemAttachment,
  type WorkItemAttachmentCreateRequest,
  type WorkItemComment,
  type WorkItemCommentCreateRequest,
  type WorkItemCreateRequest,
  type WorkItemDetail,
  type WorkItemDuplicateCandidate,
  type WorkItemDuplicateQuery,
  type WorkItemPage,
  type WorkItemPartyAssignment,
  type WorkItemQuery,
  type WorkItemTransitionRequest,
  type WorkItemUpdateRequest,
  type WorkDependency,
  type WorkDependencyCreateRequest,
  type WorkDependencyList,
  type WorkPriorityConflict,
  type WorkPriorityConflictQuery,
  type WorkPriorityConflictResolutionRequest,
  type PersonalWorkDashboard,
  type ManagerWorkDashboard,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DirectoryService } from '../directory/directory.service';
import { PolicyService } from '../policy/policy.service';
import { ProgramsService } from '../programs/programs.service';
import { evaluateTransitionGuards, missingInputsFor } from './work-transition.contract';
import { EVIDENCE_GATE, type EvidenceGatePort } from './evidence-gate.port';
import {
  WORK_STORE,
  type StoredWorkItem,
  type WorkItemVersionSnapshot,
  type WorkStore,
} from './work.store';

const DEFAULT_SECURITY_CLASSIFICATION = 'UNCONTROLLED';

/**
 * The only columns a generic record edit may touch. `state` is absent by
 * construction — lifecycle changes go through the transition contract.
 */
const UPDATABLE_WORK_ITEM_FIELDS = [
  'title',
  'description',
  'priority',
  'approverPersonId',
  'accountableOwnerPersonId',
  'executorPersonId',
  'targetDate',
  'nextAction',
  'acceptanceCriteria',
  'estimatedEffortHours',
  'remainingEffortHours',
  'tags',
  'requiredSkills',
] as const satisfies ReadonlyArray<keyof WorkItemUpdateRequest>;

/**
 * The command layer for ★ work items. §7.13 requires every guard to run
 * server-side here rather than in the interface, so that direct API calls,
 * integrations and generic record edits cannot bypass lifecycle semantics.
 */
@Injectable()
export class WorkService {
  constructor(
    @Inject(WORK_STORE)
    private readonly store: WorkStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
    @Inject(DirectoryService)
    private readonly directory: DirectoryService,
    @Inject(ProgramsService)
    private readonly programs: ProgramsService,
    @Inject(EVIDENCE_GATE)
    private readonly evidenceGate: EvidenceGatePort,
  ) {}

  async list(principal: AuthenticatedPrincipal, projectId?: string): Promise<WorkItem[]> {
    this.authorize(principal, 'work.item.read');

    return this.store.list(principal.organizationId, projectId);
  }

  async listByIds(
    principal: AuthenticatedPrincipal,
    projectId: string,
    workItemIds: readonly string[],
  ): Promise<WorkItem[]> {
    this.authorize(principal, 'work.item.read');
    const distinctWorkItemIds = [...new Set(workItemIds)];
    if (distinctWorkItemIds.length > TRACE_LIMITS.MAX_BULK_ENDPOINTS) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        `Work bulk reads accept at most ${TRACE_LIMITS.MAX_BULK_ENDPOINTS} work item IDs.`,
      );
    }
    if (distinctWorkItemIds.length === 0) return [];
    await this.programs.assertProjectInOrganization(principal.organizationId, projectId);
    return this.store.listByIds(principal.organizationId, projectId, distinctWorkItemIds);
  }

  async personalDashboard(principal: AuthenticatedPrincipal): Promise<PersonalWorkDashboard> {
    this.authorize(principal, 'work.dashboard.personal.read');

    return this.store.personalDashboard(principal.organizationId, principal.personId);
  }

  async managerDashboard(principal: AuthenticatedPrincipal): Promise<ManagerWorkDashboard> {
    this.authorize(principal, 'work.dashboard.manager.read');

    return this.store.managerDashboard(
      principal.organizationId,
      principal.personId,
      principal.roleKeys.includes('FUNCTIONAL_MANAGER'),
    );
  }

  /**
   * Bounded bulk snapshot lookup for pinned historical references.
   * Fails closed with WORK_ITEM_SNAPSHOT_INTEGRITY if any requested pin is missing.
   */
  async getVersionSnapshots(
    principal: AuthenticatedPrincipal,
    refs: readonly { workItemId: string; version: number }[],
  ): Promise<readonly WorkItemVersionSnapshot[]> {
    this.authorize(principal, 'work.item.read');
    const distinct = Array.from(
      new Map(refs.map((r) => [`${r.workItemId}:${r.version}`, r] as const)).values(),
    );
    if (distinct.length > TRACE_LIMITS.MAX_BULK_ENDPOINTS) {
      throw new ForgeOpsError(
        'TRACE_LIMIT_EXCEEDED',
        `Snapshot bulk reads accept at most ${TRACE_LIMITS.MAX_BULK_ENDPOINTS} pins.`,
      );
    }
    if (distinct.length === 0) return [];
    for (const r of distinct) {
      if (!Number.isInteger(r.version) || r.version < 1) {
        throw new ForgeOpsError('BAD_REQUEST', 'Snapshot version must be a positive integer.');
      }
    }
    const found = await this.store.getVersionSnapshots(principal.organizationId, distinct);
    const foundKeys = new Set(found.map((s) => `${s.workItemId}:${s.version}`));
    for (const r of distinct) {
      if (!foundKeys.has(`${r.workItemId}:${r.version}`)) {
        throw new ForgeOpsError(
          'WORK_ITEM_SNAPSHOT_INTEGRITY',
          'Pinned work item snapshot is unavailable.',
        );
      }
    }
    return found;
  }

  /**
   * M1.2 triage queue. Reading the queue is reading work items, so it is
   * governed by `work.item.read` — a separate action would add a name without
   * adding a control.
   */
  async query(principal: AuthenticatedPrincipal, query: WorkItemQuery): Promise<WorkItemPage> {
    this.authorize(principal, 'work.item.read');

    return this.store.query(principal.organizationId, query);
  }

  /**
   * M1.3b conflict queue. Ordinary members see conflicts involving themselves
   * as the execution holder or recorded manager; a Functional Manager may
   * inspect the organization-wide queue for escalation coverage.
   */
  async listPriorityConflicts(
    principal: AuthenticatedPrincipal,
    query: WorkPriorityConflictQuery,
  ): Promise<WorkPriorityConflict[]> {
    this.authorize(principal, 'work.priority_conflict.read');

    return this.store.listPriorityConflicts(
      principal.organizationId,
      principal.personId,
      principal.roleKeys.includes('FUNCTIONAL_MANAGER'),
      query,
    );
  }

  /**
   * Resolution is intentionally a separate command from ordinary work edits:
   * it records the manager's disposition against the immutable comparison
   * snapshot and uses the conflict version as its compare-and-set token.
   */
  async resolvePriorityConflict(
    principal: AuthenticatedPrincipal,
    conflictId: string,
    request: WorkPriorityConflictResolutionRequest,
  ): Promise<WorkPriorityConflict> {
    this.authorize(principal, 'work.priority_conflict.resolve');

    const existing = await this.store.findPriorityConflict(principal.organizationId, conflictId);

    if (!existing) {
      throw new ForgeOpsError('NOT_FOUND', 'The priority conflict is unavailable.');
    }

    if (existing.executionHolderPersonId === principal.personId) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'The execution holder may not resolve their own priority conflict.',
      );
    }

    const resolveAny = principal.roleKeys.includes('FUNCTIONAL_MANAGER');

    if (!resolveAny && existing.managerPersonId !== principal.personId) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'Only the recorded manager or a Functional Manager may resolve this conflict.',
      );
    }

    const resolved = await this.store.resolvePriorityConflict({
      organizationId: principal.organizationId,
      conflictId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      request,
      resolveAny,
    });

    if (!resolved) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The priority conflict was changed by someone else; reload before retrying.',
        { expectedVersion: request.expectedVersion, currentVersion: existing.version },
      );
    }

    return resolved;
  }

  /**
   * M1.2 duplicate candidates. Advisory only: this reports what already exists
   * so a person can decide, and nothing here can refuse a create. Normalizing
   * happens once, here, so the store never has to know the rule.
   */
  async duplicateCandidates(
    principal: AuthenticatedPrincipal,
    query: WorkItemDuplicateQuery,
  ): Promise<WorkItemDuplicateCandidate[]> {
    this.authorize(principal, 'work.item.read');

    const normalizedTitle = normalizeWorkItemTitle(query.title);

    // A title of pure punctuation normalizes to nothing, which would match
    // everything weakly and mean nothing.
    if (!normalizedTitle) {
      return [];
    }

    return this.store.duplicateCandidates({
      organizationId: principal.organizationId,
      normalizedTitle,
      projectId: query.projectId,
      threshold: WORK_ITEM_DUPLICATE_SIMILARITY_THRESHOLD,
      limit: WORK_ITEM_DUPLICATE_CANDIDATE_LIMIT,
    });
  }

  async detail(principal: AuthenticatedPrincipal, workItemId: string): Promise<WorkItemDetail> {
    this.authorize(principal, 'work.item.read');

    const detail = await this.store.detail(principal.organizationId, workItemId);

    if (!detail) {
      throw new ForgeOpsError('NOT_FOUND', 'The work item is unavailable.');
    }

    return detail;
  }

  async listDependencies(
    principal: AuthenticatedPrincipal,
    workItemId: string,
  ): Promise<WorkDependencyList> {
    this.authorize(principal, 'work.dependency.read');
    await this.requireWorkItem(principal, workItemId);

    return this.store.listDependencies(principal.organizationId, workItemId);
  }

  async createDependency(
    principal: AuthenticatedPrincipal,
    successorWorkItemId: string,
    request: WorkDependencyCreateRequest,
  ): Promise<WorkDependency> {
    this.authorize(principal, 'work.dependency.create');
    const successor = await this.requireWorkItem(principal, successorWorkItemId);
    this.assertDependencyMutationAuthorized(principal, successor);

    if (request.type !== 'EXTERNAL' && request.externalReference !== undefined) {
      throw new ForgeOpsError(
        'BAD_REQUEST',
        'An external reference is only valid for an EXTERNAL dependency.',
      );
    }

    const result = await this.store.createDependency({
      organizationId: principal.organizationId,
      predecessorWorkItemId: request.predecessorWorkItemId,
      successorWorkItemId,
      type: request.type,
      rationale: request.rationale ?? null,
      externalReference: request.externalReference ?? null,
      createdByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
    });

    switch (result.kind) {
      case 'CREATED':
        return result.dependency;
      case 'NOT_FOUND':
        throw new ForgeOpsError('NOT_FOUND', 'The dependency endpoint is unavailable.');
      case 'SELF_REFERENCE':
        throw new ForgeOpsError('CONFLICT', 'A work item cannot depend on itself.');
      case 'CYCLE':
        throw new ForgeOpsError(
          'CONFLICT',
          'The dependency would create a cycle in the work graph.',
        );
      case 'DUPLICATE':
        throw new ForgeOpsError('CONFLICT', 'This typed dependency already exists.');
    }
  }

  async deleteDependency(
    principal: AuthenticatedPrincipal,
    workItemId: string,
    dependencyId: string,
  ): Promise<WorkDependency> {
    this.authorize(principal, 'work.dependency.delete');
    await this.requireWorkItem(principal, workItemId);

    // A dependency governs the successor's readiness. Authorize against that
    // item even when the caller addresses the edge through its predecessor.
    // This is an unbounded point lookup; the bounded list endpoint must not
    // make older edges undeletable.
    const dependency = await this.store.findDependencyById(
      principal.organizationId,
      workItemId,
      dependencyId,
    );

    if (!dependency) {
      throw new ForgeOpsError('NOT_FOUND', 'The dependency is unavailable.');
    }

    const successor = await this.requireWorkItem(principal, dependency.successorWorkItemId);
    this.assertDependencyMutationAuthorized(principal, successor);

    const result = await this.store.deleteDependency(
      principal.organizationId,
      workItemId,
      dependencyId,
      principal.personId,
      principal.sessionId,
    );

    if (result.kind === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The dependency is unavailable.');
    }

    return result.dependency;
  }

  async create(
    principal: AuthenticatedPrincipal,
    request: WorkItemCreateRequest,
  ): Promise<WorkItem> {
    this.authorize(principal, 'work.item.create');

    const initialState = request.initialState ?? 'DRAFT';

    // Creation is constrained to the intake states; otherwise an integration
    // could mint an approved or verified item and bypass the contract.
    if (!WORK_ITEM_CREATABLE_STATES.includes(initialState)) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_ALLOWED',
        'A work item may only be created in Draft or Submitted.',
        { initialState, allowed: [...WORK_ITEM_CREATABLE_STATES] },
      );
    }

    // Invariant 5: the project must belong to the caller's organization, or a
    // cross-tenant work item is minted against another org's project.
    await this.programs.assertProjectInOrganization(principal.organizationId, request.projectId);

    return this.store.create({
      organizationId: principal.organizationId,
      requesterPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      title: request.title,
      normalizedTitle: normalizeWorkItemTitle(request.title),
      description: request.description,
      type: request.type,
      projectId: request.projectId,
      requesterUrgency: request.requesterUrgency,
      initialState,
      requestedDate: request.requestedDate ? new Date(request.requestedDate) : new Date(),
      targetDate: request.targetDate ? new Date(request.targetDate) : null,
      nextAction: request.nextAction ?? null,
      acceptanceCriteria: request.acceptanceCriteria ?? null,
      securityClassification: request.securityClassification ?? DEFAULT_SECURITY_CLASSIFICATION,
      externalReference: request.externalReference ?? null,
    });
  }

  async update(
    principal: AuthenticatedPrincipal,
    workItemId: string,
    request: WorkItemUpdateRequest,
  ): Promise<WorkItem> {
    this.authorize(principal, 'work.item.update');

    const stored = await this.requireWorkItem(principal, workItemId);
    // P0/P1 control is payload-dependent, so it cannot live only on the route
    // decorator. Gate both elevation and de-escalation: allowing any member to
    // lower a manager's current P1 would still let them alter its priority.
    // Run this before exposing a stale-version result to an unauthorized caller.
    const criticalPriorityChange =
      request.priority !== undefined &&
      priorityChangeRequiresCriticalAuthority(stored.workItem.priority, request.priority);

    if (criticalPriorityChange) {
      this.authorize(principal, 'work.priority.assign_critical');
    }

    // Evaluate authorization and consistency against the exact version the
    // compare-and-set will enforce; a request validated against one version
    // must not commit against another (finding M1).
    this.assertExpectedVersion(stored, request.expectedVersion);

    const { expectedVersion, contributorPersonIds, reviewerPersonIds } = request;

    // C1/M2: changing §8 parties is a privileged act, distinct from a
    // descriptive record edit. Without this, any member could rewrite the
    // executor/reviewer assignments that the transition contract's separation
    // of duties reads — and self-verify or self-close.
    if (updateTouchesPartyAssignment(request)) {
      // Assignment authority is not enough. The approver / accountable owner /
      // reviewer slots are the credentials that authorize Approved, Closed and
      // Verified respectively, so an authority allowed to write their own id
      // into them can mint the authority they lack. Only slots the actor does
      // not already hold count — re-writing one they hold is a no-op.
      const newlyGainedAuthorizingSlots = findNewlyGainedAuthorizingSlots(
        principal.personId,
        storedPartyAssignment(stored),
        resultingPartyAssignment(stored, request),
      );

      const decision = evaluateWorkPartyAssignmentAuthorization({
        actorObjectRoles: actorObjectRoles(stored, principal.personId),
        actorRoleKeys: principal.roleKeys,
        newlyGainedAuthorizingSlots: [...newlyGainedAuthorizingSlots],
      });

      if (decision.effect !== 'ALLOW') {
        throw new ForgeOpsError(
          'ASSIGNMENT_NOT_AUTHORIZED',
          decision.reason === 'party-self-assignment'
            ? 'You may not assign yourself to a role that authorizes approval, verification or closure of this work item; another authority must assign it.'
            : 'You are not authorized to change the parties assigned to this work item.',
          // `slots` is reported unconditionally: an empty array says the refusal
          // was not about self-assignment, which is worth telling the caller.
          { reason: decision.reason, slots: [...newlyGainedAuthorizingSlots] },
        );
      }

      await this.assertReferencedPeopleInOrganization(principal.organizationId, request);
      this.assertDistinctParties(stored, request);
    }

    this.assertTriageFieldsSurvive(stored, request);

    // Explicit whitelist rather than a spread: §7.13 requires that a generic
    // record edit cannot reach lifecycle state, and that guarantee must hold
    // at the service layer, not only where the controller parses the body.
    const changes = Object.fromEntries(
      UPDATABLE_WORK_ITEM_FIELDS.filter((field) => request[field] !== undefined).map((field) => [
        field,
        normalizeUpdateValue(field, request[field]),
      ]),
    );

    // A rename must carry its normalized form with it. Left behind, duplicate
    // search would keep comparing the old title — missing the item under its
    // new name and offering it under a name it no longer has.
    if (request.title !== undefined) {
      changes['normalizedTitle'] = normalizeWorkItemTitle(request.title);
    }

    if (
      Object.keys(changes).length === 0 &&
      contributorPersonIds === undefined &&
      reviewerPersonIds === undefined
    ) {
      throw new ForgeOpsError('MISSING_REQUIRED_INPUT', 'No updatable field was supplied.');
    }

    const updated = await this.store.update({
      organizationId: principal.organizationId,
      workItemId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      expectedVersion,
      changes,
      ...(criticalPriorityChange
        ? {
            criticalPriorityAuthorization: {
              action: 'work.priority.assign_critical' as const,
              roleKeysAtDecision: [...principal.roleKeys],
            },
          }
        : {}),
      contributorPersonIds,
      reviewerPersonIds,
    });

    if (!updated) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The work item was modified by someone else; reload before retrying.',
        { expectedVersion, currentVersion: stored.workItem.version },
      );
    }

    return updated;
  }

  /**
   * §7.13: matrix legality, actor authorization, required inputs, invariant
   * guards, then the atomic apply with idempotency and optimistic
   * concurrency. Each rejection carries its own typed error code.
   */
  async transition(
    principal: AuthenticatedPrincipal,
    workItemId: string,
    request: WorkItemTransitionRequest,
  ): Promise<WorkItem> {
    this.authorize(principal, 'work.item.transition');

    const stored = await this.requireWorkItem(principal, workItemId);
    const requestFingerprint = fingerprint(workItemId, request);

    // §7.13 idempotency: a replayed key returns the original result. This is
    // resolved before matrix legality, because by the time a retry arrives
    // the item has already moved and the original command would otherwise
    // look illegal.
    const claim = await this.store.findTransitionClaim(
      principal.organizationId,
      request.idempotencyKey,
    );

    if (claim) {
      // The second operand is defence in depth rather than an independent
      // check: `fingerprint()` hashes the work-item id along with the request,
      // so a differing resultRef implies a differing fingerprint short of a
      // SHA-256 collision. Mutation review flags it as an equivalent mutant,
      // and it is kept deliberately — a future change to what the fingerprint
      // covers would make it load-bearing again.
      if (claim.requestFingerprint !== requestFingerprint || claim.resultRef !== workItemId) {
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'This idempotency key was already used for a different command.',
          { idempotencyKey: request.idempotencyKey },
        );
      }

      return stored.workItem;
    }

    // Guards and actor authorization below read the pre-transaction snapshot;
    // pin it to the version the compare-and-set will require so they cannot
    // be evaluated against a version other than the one committed (finding M1).
    this.assertExpectedVersion(stored, request.expectedVersion);

    const from = stored.workItem.state;
    const to = request.to;

    if (!isLegalWorkItemTransition(from, to)) {
      throw new ForgeOpsError(
        'TRANSITION_NOT_ALLOWED',
        `A work item cannot move from ${from} to ${to}.`,
        { fromState: from, toState: to },
      );
    }

    // Under v1, IN_REVIEW preceded COMPLETE. Do not reinterpret a legacy
    // in-flight review as the v2 post-completion review and thereby verify it
    // without an executor's completion claim under the current contract.
    if (from === 'IN_REVIEW' && to === 'VERIFIED') {
      const hasCurrentCompletionClaim = await this.store.hasCurrentCompletionClaim(
        principal.organizationId,
        workItemId,
      );

      if (!hasCurrentCompletionClaim) {
        throw new ForgeOpsError(
          'TRANSITION_NOT_ALLOWED',
          'This legacy review must return through Complete before it can be verified.',
          {
            fromState: from,
            toState: to,
            requiredContractVersion: WORK_TRANSITION_CONTRACT_VERSION,
          },
        );
      }
    }

    // §7.11 across time as well as across roles. Object roles are read from the
    // item's current row, so shedding an execution role in the same PATCH that
    // grants reviewer would otherwise leave the actor looking uninvolved. The
    // transition history cannot be rewritten, so it is the honest record of who
    // actually worked the item.
    //
    // Only verification consumes this, and the predicate is derived from the
    // same rule table as the disqualification, so a rule that later starts
    // disqualifying prior execution begins requiring the lookup on its own
    // rather than silently skipping it.
    const actorPerformedExecution =
      transitionRequiresExecutionHistory(from, to) &&
      (await this.store.hasPerformedExecutionTransition(
        principal.organizationId,
        workItemId,
        principal.personId,
      ));

    const authorization = evaluateWorkTransitionAuthorization({
      from,
      to,
      actorObjectRoles: actorObjectRoles(stored, principal.personId),
      actorRoleKeys: principal.roleKeys,
      actorPerformedExecution,
    });

    if (authorization.effect !== 'ALLOW') {
      throw new ForgeOpsError(
        'TRANSITION_NOT_AUTHORIZED',
        'You are not authorized to make this transition.',
        { fromState: from, toState: to, reason: authorization.reason },
      );
    }

    const missing = missingInputsFor(from, to, request);

    if (missing.length > 0) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'The transition is missing required input.',
        { fromState: from, toState: to, missing: [...missing] },
      );
    }

    const unresolvedPrerequisiteCount =
      to === 'READY' && typeof this.store.countUnresolvedPrerequisites === 'function'
        ? await this.store.countUnresolvedPrerequisites(principal.organizationId, workItemId)
        : 0;

    const cancellationReferenceRecorded =
      request.cancellationReferenceWorkItemId &&
      typeof this.store.workItemReferenceExists === 'function'
        ? await this.store.workItemReferenceExists(
            principal.organizationId,
            workItemId,
            request.cancellationReferenceWorkItemId,
          )
        : Boolean(request.cancellationReferenceWorkItemId);

    let referenceVersionForGate: number | undefined;
    if (to === 'VERIFIED') {
      referenceVersionForGate = stored.workItem.version;
    } else if (from === 'VERIFIED' && to === 'IN_REVIEW') {
      const transitionHistory = await this.store.transitionHistory(
        principal.organizationId,
        workItemId,
      );
      const verificationTransition = transitionHistory.findLast(
        (transition) => transition.toState === 'VERIFIED',
      );
      referenceVersionForGate =
        verificationTransition?.workItemVersion === stored.workItem.version
          ? verificationTransition.workItemVersion - 1
          : stored.workItem.version;
    }
    const evidenceGateSnapshot =
      to === 'VERIFIED' || (from === 'VERIFIED' && to === 'IN_REVIEW')
        ? await this.evidenceGate.snapshot(
            principal.organizationId,
            workItemId,
            referenceVersionForGate,
          )
        : undefined;

    const guardFailure = evaluateTransitionGuards({
      subject: {
        state: from,
        type: stored.workItem.type,
        accountableOwnerPersonId: stored.workItem.accountableOwnerPersonId,
        priority: stored.workItem.priority,
        targetDate: stored.workItem.targetDate ? new Date(stored.workItem.targetDate) : null,
        nextAction: stored.workItem.nextAction,
        acceptanceCriteria: stored.workItem.acceptanceCriteria,
        stateBeforeBlock: stored.workItem.stateBeforeBlock,
      },
      to,
      request,
      unresolvedPrerequisiteCount,
      cancellationReferenceRecorded: Boolean(cancellationReferenceRecorded),
      ...(evidenceGateSnapshot ? { evidenceGateSnapshot } : {}),
    });

    if (guardFailure) {
      throw new ForgeOpsError('TRANSITION_GUARD_FAILED', guardFailure.reason, {
        fromState: from,
        toState: to,
        guard: guardFailure.guard,
      });
    }

    // Invariant 5: a blocker owner named on the transition must belong to the
    // caller's organization, or a block could reference another tenant's person.
    if (to === 'BLOCKED' && request.blocker) {
      await this.assertReferencedPeopleInOrganization(principal.organizationId, {
        blockerOwnerPersonId: request.blocker.blockerOwnerPersonId,
      });
    }

    const outcome = await this.store.applyTransition({
      organizationId: principal.organizationId,
      workItemId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      expectedVersion: request.expectedVersion,
      fromState: from,
      toState: to,
      rationale: request.rationale ?? null,
      reasonCode: request.cancellationReason ?? null,
      cancellationReferenceWorkItemId: request.cancellationReferenceWorkItemId ?? null,
      blockerResolutionSummary: request.blockerResolutionSummary ?? null,
      blocker: request.blocker ?? null,
      idempotencyKey: request.idempotencyKey,
      requestFingerprint,
    });

    switch (outcome.status) {
      case 'APPLIED':
      case 'REPLAYED':
        return outcome.workItem;
      case 'VERSION_CONFLICT':
        throw new ForgeOpsError(
          'VERSION_CONFLICT',
          'The work item was modified by someone else; reload before retrying.',
          { expectedVersion: request.expectedVersion, currentVersion: outcome.currentVersion },
        );
      case 'UNRESOLVED_PREREQUISITE':
        throw new ForgeOpsError(
          'TRANSITION_GUARD_FAILED',
          'All prerequisites must be satisfied before a work item can become Ready.',
          {
            fromState: from,
            toState: to,
            guard: 'NO_UNRESOLVED_PREREQUISITE',
            count: outcome.count,
          },
        );
      case 'CLOSURE_ACTION_CANCELLATION_CONFLICT':
        throw new ForgeOpsError(
          'CONFLICT',
          'A work item linked as a closure action cannot be cancelled.',
        );
      default:
        throw new ForgeOpsError(
          'IDEMPOTENCY_KEY_REUSED',
          'This idempotency key was already used for a different command.',
          { idempotencyKey: request.idempotencyKey },
        );
    }
  }

  async addComment(
    principal: AuthenticatedPrincipal,
    workItemId: string,
    request: WorkItemCommentCreateRequest,
  ): Promise<WorkItemComment> {
    this.authorize(principal, 'work.comment.create');
    await this.requireWorkItem(principal, workItemId);

    return this.store.addComment({
      organizationId: principal.organizationId,
      workItemId,
      authorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      body: request.body,
    });
  }

  async addAttachment(
    principal: AuthenticatedPrincipal,
    workItemId: string,
    request: WorkItemAttachmentCreateRequest,
  ): Promise<WorkItemAttachment> {
    this.authorize(principal, 'work.attachment.create');
    await this.requireWorkItem(principal, workItemId);

    return this.store.addAttachment({
      organizationId: principal.organizationId,
      workItemId,
      uploadedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      kind: request.kind,
      label: request.label,
      uri: request.uri ?? null,
      storageKey: request.storageKey ?? null,
      contentHash: request.contentHash ?? null,
      contentType: request.contentType ?? null,
      byteSize: request.byteSize ?? null,
    });
  }

  private authorize(
    principal: AuthenticatedPrincipal,
    action: Parameters<PolicyService['authorize']>[0]['action'],
  ): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }

  private async requireWorkItem(
    principal: AuthenticatedPrincipal,
    workItemId: string,
  ): Promise<StoredWorkItem> {
    const stored = await this.store.findById(principal.organizationId, workItemId);

    if (!stored) {
      throw new ForgeOpsError('NOT_FOUND', 'The work item is unavailable.');
    }

    return stored;
  }

  /** Dependency edges control the successor lifecycle and require its authority. */
  private assertDependencyMutationAuthorized(
    principal: AuthenticatedPrincipal,
    successor: StoredWorkItem,
  ): void {
    const isManager = principal.roleKeys.some(
      (role) => role === 'FUNCTIONAL_MANAGER' || role === 'PROGRAM_PROJECT_MANAGER',
    );
    const roles = actorObjectRoles(successor, principal.personId);

    if (!isManager && !roles.includes('REQUESTER') && !roles.includes('ACCOUNTABLE_OWNER')) {
      throw new ForgeOpsError(
        'FORBIDDEN',
        'Only the successor requester, accountable owner, or a manager may change dependencies.',
      );
    }
  }

  private assertExpectedVersion(stored: StoredWorkItem, expectedVersion: number): void {
    if (stored.workItem.version !== expectedVersion) {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The work item was modified by someone else; reload before retrying.',
        { expectedVersion, currentVersion: stored.workItem.version },
      );
    }
  }

  /**
   * Invariant 5: every person referenced by a command must belong to the
   * caller's organization. Collects the non-null scalar refs and both party
   * lists and validates them in one round trip through the directory.
   */
  private async assertReferencedPeopleInOrganization(
    organizationId: string,
    refs: {
      approverPersonId?: string | null | undefined;
      accountableOwnerPersonId?: string | null | undefined;
      executorPersonId?: string | null | undefined;
      blockerOwnerPersonId?: string | null | undefined;
      contributorPersonIds?: readonly string[] | undefined;
      reviewerPersonIds?: readonly string[] | undefined;
    },
  ): Promise<void> {
    const ids: string[] = [];

    for (const single of [
      refs.approverPersonId,
      refs.accountableOwnerPersonId,
      refs.executorPersonId,
      refs.blockerOwnerPersonId,
    ]) {
      if (typeof single === 'string') {
        ids.push(single);
      }
    }

    for (const list of [refs.contributorPersonIds, refs.reviewerPersonIds]) {
      if (list) {
        ids.push(...list);
      }
    }

    await this.directory.assertPeopleInOrganization(organizationId, ids);
  }

  /**
   * §7.3 requires an owner and a priority before an item leaves triage, and the
   * transition contract enforces that on the edge. Nothing re-checked it after,
   * so a generic edit could clear either field on an already-triaged item — and
   * the item then sat in no queue at all, because the triage queue holds only
   * work *before* Triaged. It could not be repaired through any surface, and
   * later transitions never re-run the guard.
   *
   * Reassignment stays open: what is refused is emptying the slot, not changing
   * who is in it. Terminal items are exempt, since cancelled and closed work is
   * not waiting on anybody.
   */
  private assertTriageFieldsSurvive(stored: StoredWorkItem, request: WorkItemUpdateRequest): void {
    const { workItem } = stored;

    if (
      WORK_ITEM_PRE_TRIAGE_OR_TERMINAL_STATES.includes(workItem.state) ||
      !updateWouldClearTriageField(workItem, request)
    ) {
      return;
    }

    throw new ForgeOpsError(
      'MISSING_REQUIRED_INPUT',
      'A work item past triage must keep an accountable owner and a priority; reassign it rather than clearing it.',
      { state: workItem.state },
    );
  }

  /**
   * §8 separation of duties on the *resulting* assignment: overlay the request
   * onto the stored parties and reject a combination a later transition would
   * treat as disqualifying (e.g. executor also a reviewer). A field left out
   * of the request keeps its stored value; an explicit null clears it.
   */
  private assertDistinctParties(stored: StoredWorkItem, request: WorkItemUpdateRequest): void {
    const conflicts = findWorkItemPartyConflicts(resultingPartyAssignment(stored, request));
    const [first] = conflicts;

    if (first) {
      throw new ForgeOpsError('PARTY_CONFLICT', first, { conflicts: [...conflicts] });
    }
  }
}

/** The §8 parties an item currently has. */
export function storedPartyAssignment(stored: StoredWorkItem): WorkItemPartyAssignment {
  const { workItem } = stored;

  return {
    requesterPersonId: workItem.requesterPersonId,
    approverPersonId: workItem.approverPersonId,
    accountableOwnerPersonId: workItem.accountableOwnerPersonId,
    executorPersonId: workItem.executorPersonId,
    contributorPersonIds: stored.contributorPersonIds,
    reviewerPersonIds: stored.reviewerPersonIds,
  };
}

/**
 * The §8 parties an item would have if this request were applied. A field left
 * out of the request keeps its stored value; an explicit null clears it.
 */
export function resultingPartyAssignment(
  stored: StoredWorkItem,
  request: WorkItemUpdateRequest,
): WorkItemPartyAssignment {
  const current = storedPartyAssignment(stored);

  return {
    ...current,
    approverPersonId:
      request.approverPersonId !== undefined ? request.approverPersonId : current.approverPersonId,
    accountableOwnerPersonId:
      request.accountableOwnerPersonId !== undefined
        ? request.accountableOwnerPersonId
        : current.accountableOwnerPersonId,
    executorPersonId:
      request.executorPersonId !== undefined ? request.executorPersonId : current.executorPersonId,
    contributorPersonIds:
      request.contributorPersonIds !== undefined
        ? request.contributorPersonIds
        : current.contributorPersonIds,
    reviewerPersonIds:
      request.reviewerPersonIds !== undefined
        ? request.reviewerPersonIds
        : current.reviewerPersonIds,
  };
}

/** §8: the actor's roles on this specific item drive actor authorization. */
export function actorObjectRoles(stored: StoredWorkItem, personId: string): WorkItemActorRole[] {
  const roles: WorkItemActorRole[] = [];
  const { workItem } = stored;

  if (workItem.requesterPersonId === personId) {
    roles.push('REQUESTER');
  }

  if (workItem.approverPersonId === personId) {
    roles.push('APPROVER');
  }

  if (workItem.accountableOwnerPersonId === personId) {
    roles.push('ACCOUNTABLE_OWNER');
  }

  if (workItem.executorPersonId === personId) {
    roles.push('EXECUTOR');
  }

  if (stored.contributorPersonIds.includes(personId)) {
    roles.push('CONTRIBUTOR');
  }

  if (stored.reviewerPersonIds.includes(personId)) {
    roles.push('REVIEWER');
  }

  return roles;
}

function normalizeUpdateValue(key: string, value: unknown): unknown {
  const dateFields = ['targetDate'];

  if (dateFields.includes(key) && typeof value === 'string') {
    return new Date(value);
  }

  return value;
}

/**
 * A replayed idempotency key must be replaying the same command; a different
 * payload under the same key is a client error, not a silent no-op.
 */
function fingerprint(workItemId: string, request: WorkItemTransitionRequest): string {
  const canonical = JSON.stringify({
    workItemId,
    to: request.to,
    rationale: request.rationale ?? null,
    cancellationReason: request.cancellationReason ?? null,
    blocker: request.blocker ?? null,
    blockerResolutionSummary: request.blockerResolutionSummary ?? null,
  });

  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
