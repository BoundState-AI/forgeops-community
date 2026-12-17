// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { FeedstockPassportDetail } from '@forgeops/shared';

import { issueFeedstockPassportAction, type FeedstockActionState } from '../actions';

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Working…' : label}
    </button>
  );
}

export function PassportWorkbench({ detail }: { detail: FeedstockPassportDetail }) {
  const [state, action] = useActionState(issueFeedstockPassportAction, {} as FeedstockActionState);
  const current = state.detail ?? detail;

  return (
    <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="grid gap-4">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Eligibility {current.currentEligibility} · snapshot{' '}
          {current.authorityStrip.snapshotHash ?? 'none'}
        </p>
        <p className="m-0 text-sm">
          Lot {current.lot.displayKey} · container {current.container.status} · custody{' '}
          {current.container.custodyHolderPersonId ? 'recorded' : 'missing'} · exposures{' '}
          {current.exposures.length}
        </p>
        <h2 className="mb-0 text-xl font-semibold">Failed predicates</h2>
        {current.failedPredicates.length === 0 ? (
          <p className="text-sm text-muted">
            No open G1 predicates. This is not a production release.
          </p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {current.failedPredicates.map((predicate) => (
              <li
                className="rounded-md border border-line p-3"
                key={`${predicate.code}-${predicate.message}`}
              >
                <p className="m-0 font-semibold">{predicate.code}</p>
                <p className="m-0 mt-1 text-sm">{predicate.message}</p>
                <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  owner {predicate.ownerSeat}
                  {predicate.workItemDisplayId ? ` · ${predicate.workItemDisplayId}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <aside className="rounded-md border border-line p-4">
        <h2 className="mt-0 text-xl font-semibold">Issue passport</h2>
        <p className="text-sm text-muted">
          Issuance requires a current G1 PASS. The artifact is byte-immutable and labeled PILOT /
          NOT PRODUCTION RELEASE.
        </p>
        {state.error ? <p className="text-sm text-danger">{state.error}</p> : null}
        {current.currentEligibility === 'CURRENT' &&
        current.evaluationId &&
        (current.evaluation?.status === 'PASS' ||
          current.evaluation?.status === 'PASS_WITH_CONSTRAINT') ? (
          <form action={action} className="grid gap-3">
            <input name="projectId" type="hidden" value={current.projectId} />
            <input name="pilotId" type="hidden" value={current.pilotId} />
            <input name="containerId" type="hidden" value={current.containerId} />
            <input
              name="expectedRevision"
              type="hidden"
              value={String(current.container.version)}
            />
            <input name="evaluationId" type="hidden" value={current.evaluationId} />
            <Submit label="Issue passport" />
          </form>
        ) : (
          <p className="text-sm text-muted">G1 must PASS before a passport can be issued.</p>
        )}
      </aside>
    </div>
  );
}
