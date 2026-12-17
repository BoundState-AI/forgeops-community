// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  WorkItemCreateRequestSchema,
  WorkItemIdParamSchema,
  WorkItemQuerySchema,
  WorkItemUpdateRequestSchema,
  WorkPriorityConflictIdParamSchema,
  WorkPriorityConflictResolutionRequestSchema,
  type WorkItemDuplicateCandidate,
  type WorkPriorityConflict,
} from '@forgeops/shared';

import {
  createWorkItem,
  fetchDuplicateCandidates,
  fetchWorkItem,
  ForgeOpsApiError,
  resolvePriorityConflict,
  transitionWorkItem,
  updateWorkItem,
} from '../../lib/forgeops-api';
import { requireSessionToken } from '../../lib/session';

/**
 * Converts a YYYY-MM-DD form value to an ISO datetime, or null when it is not
 * a real calendar date. The round-trip comparison is what rejects 2026-02-30,
 * which `Date` would otherwise accept and silently shift to 2026-03-02.
 */
function toIsoDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return null;
  }

  return parsed.toISOString();
}

export interface QuickEntryState {
  error?: string;
  createdDisplayId?: string;
}

/**
 * M1.2/M1.3a quick entry. The original six fields map as recorded in
 * `docs/plans/M1_2_INTAKE_TRIAGE_PLAN.md`: outcome is the description,
 * requester is the authenticated principal and is therefore shown rather than
 * entered, and link is the external reference. M1.3a adds the separate
 * requester-urgency statement.
 */
export async function createWorkItemAction(
  _previous: QuickEntryState,
  formData: FormData,
): Promise<QuickEntryState> {
  const sessionToken = await requireSessionToken();
  const link = `${formData.get('externalReference') ?? ''}`.trim();
  const requestedDate = `${formData.get('requestedDate') ?? ''}`.trim();

  // A date input yields YYYY-MM-DD, and the contract wants a datetime — but
  // converting before validating means an arbitrary value throws RangeError out
  // of toISOString() as a 500, and a value like 2026-02-30 is silently rolled
  // forward by Date into a different day. Parse it, then check it round-trips
  // to the same calendar date before it is trusted.
  const isoRequestedDate = toIsoDate(requestedDate);

  if (requestedDate && !isoRequestedDate) {
    return { error: 'requestedDate: enter a real calendar date.' };
  }

  const parsed = WorkItemCreateRequestSchema.safeParse({
    title: `${formData.get('title') ?? ''}`,
    description: `${formData.get('description') ?? ''}`,
    type: `${formData.get('type') ?? 'TASK'}`,
    projectId: `${formData.get('projectId') ?? ''}`,
    requesterUrgency: `${formData.get('requesterUrgency') ?? ''}`,
    // Filing is submitting. Quick entry exists so a person can hand work over
    // in under a minute and stop thinking about it; leaving it in Draft would
    // mean the form says "awaiting triage" while the item sits in a state
    // triage never acts on, waiting for a second step nobody was told about.
    // Draft remains available to API callers that genuinely want to save a
    // part-written record.
    initialState: 'SUBMITTED',
    ...(isoRequestedDate ? { requestedDate: isoRequestedDate } : {}),
    ...(link ? { externalReference: link } : {}),
  });

  if (!parsed.success) {
    const [issue] = parsed.error.issues;

    return { error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'The entry is invalid.' };
  }

  let displayId: string;

  try {
    displayId = (await createWorkItem(sessionToken, parsed.data)).displayId;
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }

  revalidatePath('/work');

  return { createdDisplayId: displayId };
}

/**
 * Advisory duplicate lookup for the quick-entry form. Returns an empty list on
 * any failure: a candidate list that cannot load must never stop someone
 * filing work, because surfacing duplicates is help, not a gate.
 */
export async function findDuplicateCandidatesAction(
  title: string,
  projectId?: string,
): Promise<WorkItemDuplicateCandidate[]> {
  if (title.trim().length < 3) {
    return [];
  }

  try {
    return await fetchDuplicateCandidates(await requireSessionToken(), title, projectId);
  } catch {
    return [];
  }
}

export async function goToQueueAction(): Promise<void> {
  redirect('/work');
}

export interface PriorityConflictResolutionState {
  error?: string;
  resolvedState?: WorkPriorityConflict['state'];
}

/** M1.3b: manager acknowledgement or explicit terminal disposition. */
export async function resolvePriorityConflictAction(
  _previous: PriorityConflictResolutionState,
  formData: FormData,
): Promise<PriorityConflictResolutionState> {
  const conflictId = WorkPriorityConflictIdParamSchema.safeParse(
    `${formData.get('conflictId') ?? ''}`,
  );
  const expectedVersion = Number(`${formData.get('expectedVersion') ?? ''}`);
  const state = `${formData.get('state') ?? ''}`;
  const resolutionCode = `${formData.get('resolutionCode') ?? ''}`.trim();
  const resolutionSummary = `${formData.get('resolutionSummary') ?? ''}`.trim();

  if (!conflictId.success) {
    return { error: 'That priority conflict reference is not valid.' };
  }

  const parsed = WorkPriorityConflictResolutionRequestSchema.safeParse({
    expectedVersion,
    state,
    ...(resolutionCode ? { resolutionCode } : {}),
    ...(resolutionSummary ? { resolutionSummary } : {}),
  });

  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return {
      error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'The resolution is invalid.',
    };
  }

  try {
    const resolved = await resolvePriorityConflict(
      await requireSessionToken(),
      conflictId.data,
      parsed.data,
    );
    revalidatePath('/work');
    return { resolvedState: resolved.state };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}

/** What the person had entered when a submit was refused. */
export interface SubmittedTriage {
  accountableOwnerPersonId: string;
  priority: string;
  approverPersonId: string;
  acceptanceCriteria: string;
}

export interface TriageState {
  error?: string;
  savedDisplayId?: string;
  /**
   * What the person had entered when the submit failed. React resets
   * uncontrolled inputs when a form action is dispatched, so without this a
   * rejected triage — a version conflict, most often — silently discarded
   * everything they had chosen and told them to reload, which discarded it for
   * good. Echoed back so the form can re-render their work rather than the
   * stored values.
   */
  submitted?: SubmittedTriage;
  /**
   * The version that actually exists, after a conflict. Preserving the entries
   * without this left the form aimed at the stale version, so every retry
   * conflicted again and the only escape offered — reload — destroyed the
   * entries being preserved.
   */
  currentVersion?: number;
}

/**
 * M1.2 triage. The Implementation Plan's slice text is "triage queue
 * establishing owner, priority, approver, acceptance criteria" — establishing,
 * not merely reporting them missing. This is that act: set the four fields,
 * then take the lifecycle move.
 *
 * Two calls rather than one, deliberately. The §7.13 transition contract is
 * what refuses an item without an owner and a priority, and it reads the stored
 * row — so the fields must be committed before the move is attempted. Folding
 * them into one request would mean the client asserting readiness instead of
 * the server deciding it.
 *
 * A failure between the two leaves the fields saved and the item still in the
 * queue, which is the safe way round: nothing is lost and the move can be
 * retried.
 */
export async function triageWorkItemAction(
  _previous: TriageState,
  formData: FormData,
): Promise<TriageState> {
  const sessionToken = await requireSessionToken();
  // Validated, not merely read: this value is interpolated into the API path,
  // and a form field is attacker-controlled. `../auth/logout?` would otherwise
  // resolve to a different endpoint entirely.
  const workItemIdInput = WorkItemIdParamSchema.safeParse(`${formData.get('workItemId') ?? ''}`);

  if (!workItemIdInput.success) {
    return { error: 'That work item reference is not valid.' };
  }

  const workItemId = workItemIdInput.data;
  const expectedVersion = Number(`${formData.get('expectedVersion') ?? ''}`);
  const acceptanceCriteria = `${formData.get('acceptanceCriteria') ?? ''}`.trim();
  const approverPersonId = `${formData.get('approverPersonId') ?? ''}`.trim();
  const accountableOwnerPersonId = `${formData.get('accountableOwnerPersonId') ?? ''}`.trim();
  const priority = `${formData.get('priority') ?? ''}`.trim();
  const submitOnly = `${formData.get('intent') ?? ''}` === 'save';
  // The page the person is working on, so a completed triage returns them there
  // rather than to the top of a queue they had paged through.
  const offsetInput = WorkItemQuerySchema.safeParse({ offset: `${formData.get('offset') ?? '0'}` });
  const offset = offsetInput.success ? offsetInput.data.offset : 0;

  // Every control posts on every submit, so a blank one means "cleared", not
  // "unchanged". Omitting the field would make the PATCH preserve the old value
  // while the form showed it empty — leaving a wrong owner or approver
  // impossible to remove through this surface. Null is what the update contract
  // accepts for a cleared slot.
  const parsed = WorkItemUpdateRequestSchema.safeParse({
    expectedVersion,
    accountableOwnerPersonId: accountableOwnerPersonId || null,
    priority: priority || null,
    approverPersonId: approverPersonId || null,
    acceptanceCriteria: acceptanceCriteria || null,
  });

  const submitted = {
    accountableOwnerPersonId,
    priority,
    approverPersonId,
    acceptanceCriteria,
  };

  if (!parsed.success) {
    const [issue] = parsed.error.issues;

    return {
      error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'The triage is invalid.',
      submitted,
    };
  }

  let updated;

  try {
    updated = await updateWorkItem(sessionToken, workItemId, parsed.data);
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      if (error.code === 'VERSION_CONFLICT') {
        return conflictState(sessionToken, workItemId, submitted);
      }

      return { error: triageMessageFor(error), submitted };
    }

    throw error;
  }

  if (submitOnly) {
    revalidatePath('/work');

    return { savedDisplayId: updated.displayId };
  }

  // Quick entry files into Submitted, but the queue shows every non-terminal
  // item — so a Draft raised through the API can appear here too, and triage
  // has to be able to move it. Both steps are real transitions through the
  // contract; neither is a shortcut around it.
  let triagedDisplayId: string;

  try {
    let current = updated;

    if (current.state === 'DRAFT') {
      current = await transitionWorkItem(sessionToken, workItemId, {
        to: 'SUBMITTED',
        expectedVersion: current.version,
        idempotencyKey: `triage-submit-${workItemId}-${String(current.version)}`,
        rationale: 'Submitted for triage from the triage queue.',
      });
    }

    triagedDisplayId = (
      await transitionWorkItem(sessionToken, workItemId, {
        to: 'TRIAGED',
        expectedVersion: current.version,
        idempotencyKey: `triage-${workItemId}-${String(current.version)}`,
        rationale: 'Triaged from the triage queue.',
      })
    ).displayId;
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      // The fields did commit; only the move failed. Say so, or the person
      // retypes work that is already saved.
      revalidatePath('/work');

      return { error: `Saved, but not triaged. ${triageMessageFor(error)}`, submitted };
    }

    throw error;
  }

  revalidatePath('/work');

  // The confirmation cannot live in this form. A triaged item is no longer
  // awaiting triage, so revalidation removes it from the queue and unmounts the
  // very form that would show the message — the success state was structurally
  // unreachable, and the item simply vanished with no acknowledgement. Carrying
  // it in the URL puts it somewhere that outlives the row it describes, and
  // returns the person to the page they were working on.
  redirect(`/work?${new URLSearchParams({ offset: String(offset), triaged: triagedDisplayId })}`);
}

/**
 * Recovering from a concurrent edit, without either losing the person's work or
 * silently applying it on top of a change they never saw.
 *
 * The entries are kept and the form is re-aimed at the version that exists, so
 * a retry can succeed — but the retry is theirs to make, and the message names
 * what moved. Rebasing automatically would let one person's triage quietly
 * overwrite another's, which is the thing optimistic concurrency exists to
 * prevent.
 */
async function conflictState(
  sessionToken: string,
  workItemId: string,
  submitted: SubmittedTriage,
): Promise<TriageState> {
  try {
    const current = await fetchWorkItem(sessionToken, workItemId);

    return {
      error:
        'Someone else changed this item while you were triaging it. Your entries are kept — submit again to apply them to the current version.',
      submitted,
      currentVersion: current.version,
    };
  } catch {
    // The refetch is a convenience, not the guarantee. If it fails, say what is
    // true rather than leaving the form aimed at a version that cannot commit.
    return {
      error:
        'Someone else changed this item while you were triaging it, and the current version could not be read. Reload the queue before retrying.',
      submitted,
    };
  }
}

/**
 * The API's typed code carries what a status alone cannot. A stale version, a
 * refused assignment and a missing field are all 4xx and each needs a different
 * sentence in front of the person doing the triage.
 */
function triageMessageFor(error: ForgeOpsApiError): string {
  switch (error.code) {
    case 'MISSING_REQUIRED_INPUT':
      return 'An item cannot leave triage without both an owner and a priority.';
    case 'ASSIGNMENT_NOT_AUTHORIZED':
    case 'TRANSITION_NOT_AUTHORIZED':
      return error.message;
    default:
      return error.message;
  }
}
