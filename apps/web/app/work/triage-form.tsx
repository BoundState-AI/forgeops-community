// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { PriorityClass, WorkItem } from '@forgeops/shared';

import { triageWorkItemAction, type TriageState } from './actions';

export interface TriagePerson {
  id: string;
  displayName: string;
}

interface TriageFormProps {
  item: WorkItem;
  /** The queue page this form was rendered on, so a completed triage returns to it. */
  offset: number;
  people: readonly TriagePerson[];
  priorities: readonly PriorityClass[];
  canAssignCriticalPriority: boolean;
}

const initialState: TriageState = {};

/**
 * Two buttons, two intents. "Save" records what has been decided so far and
 * leaves the item in the queue; "Complete triage" additionally attempts the
 * lifecycle move. Partial triage is the normal case — the four fields are
 * rarely all known at once — and forcing an all-or-nothing submit would push
 * people to invent an owner to get the form to close.
 */
function TriageButtons() {
  const { pending } = useFormStatus();

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <button
        className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-accent disabled:opacity-60"
        disabled={pending}
        name="intent"
        type="submit"
        value="save"
      >
        Save
      </button>
      <button
        className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-black disabled:opacity-60"
        disabled={pending}
        name="intent"
        type="submit"
        value="triage"
      >
        {pending ? 'Working…' : 'Complete triage'}
      </button>
    </div>
  );
}

export function TriageForm({
  item,
  offset,
  people,
  priorities,
  canAssignCriticalPriority,
}: TriageFormProps) {
  const [state, formAction] = useActionState(triageWorkItemAction, initialState);

  // React resets uncontrolled inputs when a form action is dispatched, so after
  // a rejected submit the controls would snap back to the stored values and the
  // person's choices would be gone — while the message told them to reload,
  // which loses them permanently. When the action echoes back what was
  // submitted, that wins over the stored row.
  const entered = state.submitted;
  const ownerValue = entered
    ? entered.accountableOwnerPersonId
    : (item.accountableOwnerPersonId ?? '');
  const priorityValue = entered ? entered.priority : (item.priority ?? '');
  const currentPriorityIsCritical = item.priority === 'P0' || item.priority === 'P1';
  const priorityLocked = !canAssignCriticalPriority && currentPriorityIsCritical;
  const approverValue = entered ? entered.approverPersonId : (item.approverPersonId ?? '');
  const criteriaValue = entered ? entered.acceptanceCriteria : (item.acceptanceCriteria ?? '');

  return (
    <form action={formAction} data-testid={`triage-form-${item.displayId}`}>
      <input name="workItemId" type="hidden" value={item.id} />
      {/*
        §23.2 optimistic concurrency: the version this form was rendered against
        travels with it, so a queue left open while somebody else edits the item
        is refused rather than silently overwriting their work.
      */}
      {/*
        After a conflict this is the version that actually exists, so the retry
        can commit. Without it the form stayed aimed at the version it was
        rendered against and every retry conflicted again.
      */}
      <input
        key={`version-${String(state.currentVersion ?? item.version)}`}
        name="expectedVersion"
        type="hidden"
        value={state.currentVersion ?? item.version}
      />
      <input name="offset" type="hidden" value={offset} />

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">Owner</span>
          <select
            className="rounded-md border border-line bg-base px-2 py-1.5"
            defaultValue={ownerValue}
            key={`owner-${ownerValue}`}
            name="accountableOwnerPersonId"
          >
            <option value="">Unassigned</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.displayName}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">Priority</span>
          <select
            aria-describedby={canAssignCriticalPriority ? undefined : 'critical-priority-help'}
            className="rounded-md border border-line bg-base px-2 py-1.5"
            defaultValue={priorityValue}
            key={`priority-${priorityValue}`}
            name="priority"
          >
            <option disabled={priorityLocked} value="">
              Unset
            </option>
            {priorities.map((priority) => {
              const critical = priority === 'P0' || priority === 'P1';
              // Keep a current P0/P1 selection in place for a member saving a
              // different triage field, but do not offer *any* way to change
              // that approved priority. For an ordinary current priority, only
              // P0/P1 themselves need to be unavailable.
              const disabled = priorityLocked
                ? priority !== item.priority
                : critical && !canAssignCriticalPriority;

              return (
                <option disabled={disabled} key={priority} value={priority}>
                  {priority}
                </option>
              );
            })}
          </select>
          {!canAssignCriticalPriority ? (
            <span className="text-xs text-muted" id="critical-priority-help">
              P0/P1 priority changes require a Functional Manager.
            </span>
          ) : null}
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">Approver</span>
          <select
            className="rounded-md border border-line bg-base px-2 py-1.5"
            defaultValue={approverValue}
            key={`approver-${approverValue}`}
            name="approverPersonId"
          >
            <option value="">Unassigned</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.displayName}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm sm:col-span-2">
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Acceptance criteria
          </span>
          <textarea
            className="rounded-md border border-line bg-base px-2 py-1.5"
            defaultValue={criteriaValue}
            key={`criteria-${criteriaValue}`}
            name="acceptanceCriteria"
            rows={2}
          />
        </label>
      </div>

      <TriageButtons />

      {state.error ? (
        <p
          className="mt-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
          data-testid="triage-error"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}

      {state.savedDisplayId ? (
        <p className="mt-2 text-sm text-muted" role="status">
          Saved {state.savedDisplayId}. It stays in the queue until it has an owner and a priority.
        </p>
      ) : null}
    </form>
  );
}
