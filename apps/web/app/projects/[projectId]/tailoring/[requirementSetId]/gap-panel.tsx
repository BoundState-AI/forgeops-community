// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useState, type FormEvent } from 'react';
import { useFormStatus } from 'react-dom';
import type { Gap, WorkItem } from '@forgeops/shared';

import {
  closeTailoringGapAction,
  linkGapClosureActionAction,
  type GapCloseActionState,
  type GapLinkActionState,
} from './actions';
import { eligibleClosureActionWorkItems } from './gap-closure-actions';
import { isoInstantToLocalCivilTime, localCivilTimeToIsoInstant } from './local-civil-time';

interface GapPanelProps {
  projectId: string;
  requirementSetId: string;
  gap: Gap;
  workItems: readonly WorkItem[];
}

const initialLinkState: GapLinkActionState = {};
const initialCloseState: GapCloseActionState = {};

function SubmitButton({ children }: { children: string }) {
  const { pending } = useFormStatus();

  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1.5 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Recording…' : children}
    </button>
  );
}

function statusText(gap: Gap): string {
  if (gap.state === 'SUPERSEDED') {
    return 'Superseded by a later human assessment';
  }

  if (gap.state === 'CLOSED') {
    return 'Closed';
  }

  return 'Open';
}

/**
 * The gap itself is the durable condition. A linked WorkItem is explicitly a
 * CLOSURE_ACTION, and its own lifecycle must reach CLOSED before this panel can
 * request the gap's close transition.
 */
export function GapPanel({ projectId, requirementSetId, gap, workItems }: GapPanelProps) {
  const [linkState, linkAction] = useActionState(linkGapClosureActionAction, initialLinkState);
  const [closeState, closeAction] = useActionState(closeTailoringGapAction, initialCloseState);
  const [localTimeError, setLocalTimeError] = useState<string | null>(null);
  const workItemById = new Map(workItems.map((item) => [item.id, item]));
  const eligibleClosureActions = eligibleClosureActionWorkItems(workItems);
  const isOpen = gap.state === 'OPEN';
  const closeSubmitted = closeState.submitted;

  function prepareCloseSubmission(event: FormEvent<HTMLFormElement>): void {
    const form = event.currentTarget;
    const localInput = form.querySelector<HTMLInputElement>(
      'input[name="externalAcceptedAtLocal"]',
    );

    if (localInput === null) {
      return;
    }

    const converted = localCivilTimeToIsoInstant(localInput.value);

    if (localInput.value.trim() !== '' && converted === null) {
      event.preventDefault();
      setLocalTimeError(
        'Enter a real, unambiguous local acceptance time. ForgeOps will record it as a UTC instant.',
      );
      return;
    }

    const instantInput = form.querySelector<HTMLInputElement>('input[name="externalAcceptedAt"]');

    if (instantInput === null) {
      event.preventDefault();
      setLocalTimeError(
        'The acceptance-time form could not prepare a UTC instant. Reload and try again.',
      );
      return;
    }

    instantInput.value = converted ?? '';
    setLocalTimeError(null);
  }

  return (
    <section className="grid gap-4 border-t border-line bg-warning/5 p-5" aria-label="Gap closure">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-warning">Gap</p>
          <p className="mb-0 mt-1 whitespace-pre-wrap text-sm leading-5">{gap.condition}</p>
        </div>
        <p className="m-0 rounded-md border border-warning/50 px-2 py-1 font-mono text-xs uppercase tracking-[0.12em] text-warning">
          {statusText(gap)}
        </p>
      </div>

      <div className="grid gap-1 text-sm text-muted">
        <p className="m-0">
          External acceptance:{' '}
          {gap.requiresExternalAcceptance ? 'required before closure' : 'not required'}
        </p>
        {gap.externalAcceptanceReference ? (
          <p className="m-0">Recorded acceptance: {gap.externalAcceptanceReference}</p>
        ) : null}
      </div>

      <section className="grid gap-2" aria-label="Typed closure actions">
        <h4 className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Closure actions
        </h4>
        {gap.closureActions.length === 0 ? (
          <p className="m-0 text-sm text-muted">No typed closure action is linked yet.</p>
        ) : (
          <ul className="m-0 grid gap-2 pl-5 text-sm">
            {gap.closureActions.map((link) => {
              const workItem = workItemById.get(link.workItemId);

              return (
                <li key={link.id}>
                  <span className="font-semibold">{link.linkType.replace(/_/g, ' ')}</span>
                  {' — '}
                  {workItem
                    ? `${workItem.displayId}: ${workItem.title} (${workItem.state})`
                    : link.workItemId}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isOpen ? (
        <>
          <form
            action={linkAction}
            className="grid gap-3 rounded-md border border-line bg-background p-4"
          >
            <input name="projectId" type="hidden" value={projectId} />
            <input name="requirementSetId" type="hidden" value={requirementSetId} />
            <input name="gapId" type="hidden" value={gap.id} />
            <label className="grid gap-1 text-sm" htmlFor={`gap-${gap.id}-work-item`}>
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                Existing work item as closure action
              </span>
              <select
                className="rounded-md border border-line bg-surface px-3 py-2"
                defaultValue={linkState.submittedWorkItemId ?? ''}
                id={`gap-${gap.id}-work-item`}
                key={`work-${linkState.submittedWorkItemId ?? ''}`}
                name="workItemId"
              >
                <option value="">Select a work item</option>
                {eligibleClosureActions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayId} — {item.title} ({item.state})
                  </option>
                ))}
              </select>
            </label>
            <p className="m-0 text-sm text-muted">
              This creates the explicit CLOSURE ACTION relationship; it does not change the work
              item.
            </p>
            <SubmitButton>Link closure action</SubmitButton>
            {linkState.error ? (
              <p
                className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
                role="alert"
              >
                {linkState.error}
              </p>
            ) : null}
            {linkState.linked ? (
              <p className="m-0 text-sm text-muted" role="status">
                Closure action linked.
              </p>
            ) : null}
          </form>

          <form
            action={closeAction}
            className="grid gap-3 rounded-md border border-line bg-background p-4"
            onSubmit={prepareCloseSubmission}
          >
            <input name="projectId" type="hidden" value={projectId} />
            <input name="requirementSetId" type="hidden" value={requirementSetId} />
            <input name="gapId" type="hidden" value={gap.id} />
            <input
              defaultValue={closeSubmitted?.externalAcceptedAt ?? ''}
              key={`accepted-instant-${closeSubmitted?.externalAcceptedAt ?? ''}`}
              name="externalAcceptedAt"
              type="hidden"
            />
            <label className="grid gap-1 text-sm" htmlFor={`gap-${gap.id}-closure-rationale`}>
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                Closure rationale
              </span>
              <textarea
                className="rounded-md border border-line bg-surface px-3 py-2"
                defaultValue={closeSubmitted?.closureRationale ?? ''}
                id={`gap-${gap.id}-closure-rationale`}
                key={`rationale-${closeSubmitted?.closureRationale ?? ''}`}
                maxLength={12_000}
                name="closureRationale"
                rows={3}
              />
            </label>
            {gap.requiresExternalAcceptance ? (
              <>
                <label
                  className="grid gap-1 text-sm"
                  htmlFor={`gap-${gap.id}-acceptance-reference`}
                >
                  <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                    External acceptance reference
                  </span>
                  <input
                    className="rounded-md border border-line bg-surface px-3 py-2"
                    defaultValue={closeSubmitted?.externalAcceptanceReference ?? ''}
                    id={`gap-${gap.id}-acceptance-reference`}
                    key={`reference-${closeSubmitted?.externalAcceptanceReference ?? ''}`}
                    maxLength={500}
                    name="externalAcceptanceReference"
                  />
                </label>
                <label className="grid gap-1 text-sm" htmlFor={`gap-${gap.id}-accepted-at`}>
                  <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                    External acceptance time
                  </span>
                  <input
                    className="rounded-md border border-line bg-surface px-3 py-2"
                    defaultValue={isoInstantToLocalCivilTime(
                      closeSubmitted?.externalAcceptedAt ?? '',
                    )}
                    id={`gap-${gap.id}-accepted-at`}
                    key={`accepted-at-local-${closeSubmitted?.externalAcceptedAt ?? ''}`}
                    name="externalAcceptedAtLocal"
                    step="0.001"
                    type="datetime-local"
                  />
                </label>
              </>
            ) : null}
            <p className="m-0 text-sm text-muted">
              ForgeOps will refuse closure until every linked closure action is CLOSED and any
              required external acceptance is recorded.
            </p>
            <SubmitButton>Close gap</SubmitButton>
            {closeState.error ? (
              <p
                className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
                role="alert"
              >
                {closeState.error}
              </p>
            ) : null}
            {localTimeError ? (
              <p
                className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
                role="alert"
              >
                {localTimeError}
              </p>
            ) : null}
            {closeState.closed ? (
              <p className="m-0 text-sm text-muted" role="status">
                Gap closed.
              </p>
            ) : null}
          </form>
        </>
      ) : null}
    </section>
  );
}
