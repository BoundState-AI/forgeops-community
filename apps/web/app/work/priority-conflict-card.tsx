// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import type { WorkPriorityConflict } from '@forgeops/shared';

import { resolvePriorityConflictAction, type PriorityConflictResolutionState } from './actions';

const initialState: PriorityConflictResolutionState = {};

function dateLabel(value: string | null): string {
  return value
    ? new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(value))
    : 'none';
}

export function PriorityConflictCard({
  conflict,
  canResolve,
}: {
  conflict: WorkPriorityConflict;
  canResolve: boolean;
}) {
  const [state, formAction, pending] = useActionState(resolvePriorityConflictAction, initialState);

  return (
    <li
      className="rounded-md border border-danger/40 bg-danger/5 px-4 py-4"
      data-testid={`priority-conflict-${conflict.id}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-danger">
            {conflict.state.toLowerCase().replace(/_/g, ' ')}
          </span>
          <h3 className="mt-1 text-lg font-semibold">
            Competing priorities for {conflict.executionHolderDisplayName}
          </h3>
        </div>
        <span className="font-mono text-xs text-muted">manager: {conflict.managerDisplayName}</span>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {conflict.items.map((item) => (
          <article
            className="rounded border border-line bg-surface px-3 py-3"
            key={item.workItemId}
          >
            <p className="font-mono text-xs text-accent">{item.workItemDisplayId}</p>
            <p className="mt-1 font-medium">{item.workItemTitle}</p>
            <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
              <span>requester {item.requesterDisplayName}</span>
              <span className="text-danger">{item.priority}</span>
              <span>target {dateLabel(item.targetDate)}</span>
              <span>effort {item.remainingEffortHours ?? item.estimatedEffortHours ?? '—'}h</span>
            </p>
          </article>
        ))}
      </div>

      {canResolve ? (
        <form action={formAction} className="mt-4 flex flex-col gap-3 border-t border-line pt-3">
          <input name="conflictId" type="hidden" value={conflict.id} />
          <input name="expectedVersion" type="hidden" value={conflict.version} />
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
              Resolution
              <select
                className="rounded border border-line bg-surface px-2 py-2"
                name="resolutionCode"
              >
                <option value="">Choose a decision</option>
                <option value="RESEQUENCED">Resequenced</option>
                <option value="REASSIGNED">Reassigned</option>
                <option value="PRIORITY_REVIEWED">Priority reviewed</option>
                <option value="NOT_A_CONFLICT">Not a conflict</option>
              </select>
            </label>
            <label className="flex min-w-64 flex-[2] flex-col gap-1 text-sm">
              Decision note
              <input
                className="rounded border border-line bg-surface px-2 py-2"
                maxLength={2000}
                name="resolutionSummary"
                placeholder="What the manager decided"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="rounded border border-line px-3 py-2 text-sm hover:border-accent disabled:opacity-50"
              disabled={pending}
              name="state"
              type="submit"
              value="ACKNOWLEDGED"
            >
              Acknowledge
            </button>
            <button
              className="rounded bg-accent px-3 py-2 text-sm text-white hover:bg-accent/90 disabled:opacity-50"
              disabled={pending}
              name="state"
              type="submit"
              value="RESOLVED"
            >
              Resolve
            </button>
            <button
              className="rounded border border-line px-3 py-2 text-sm hover:border-accent disabled:opacity-50"
              disabled={pending}
              name="state"
              type="submit"
              value="DISMISSED"
            >
              Dismiss
            </button>
            {pending ? <span className="text-sm text-muted">Saving…</span> : null}
          </div>
          {state.error ? (
            <p className="text-sm text-danger" data-testid="priority-conflict-error" role="alert">
              {state.error}
            </p>
          ) : null}
          {state.resolvedState ? (
            <p
              className="text-sm text-accent"
              data-testid="priority-conflict-resolved"
              role="status"
            >
              Recorded as {state.resolvedState.toLowerCase().replace(/_/g, ' ')}.
            </p>
          ) : null}
        </form>
      ) : (
        <p className="mt-4 text-sm text-muted">
          The recorded manager will acknowledge or resolve this conflict.
        </p>
      )}
    </li>
  );
}
