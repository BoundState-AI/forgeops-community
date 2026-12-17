// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { ProcessEnvelopeDetail } from '@forgeops/shared';

import {
  evaluateEnvelopeG2Action,
  exportDecisionPacketAction,
  promoteEnvelopeAction,
  type ProcessEvidenceActionState,
} from '../../process/actions';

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

export function EnvelopeWorkbench({ detail }: { detail: ProcessEnvelopeDetail }) {
  const [g2State, g2Action] = useActionState(
    evaluateEnvelopeG2Action,
    {} as ProcessEvidenceActionState,
  );
  const [promoteState, promoteAction] = useActionState(
    promoteEnvelopeAction,
    {} as ProcessEvidenceActionState,
  );
  const [exportState, exportAction] = useActionState(
    exportDecisionPacketAction,
    {} as ProcessEvidenceActionState,
  );
  const current = exportState.envelope ?? promoteState.envelope ?? g2State.envelope ?? detail;
  const error = exportState.error ?? promoteState.error ?? g2State.error;
  const hasCurrentPassingG2 =
    current.validity === 'VALID' &&
    current.evaluationValidity === 'VALID' &&
    current.evaluationId !== null &&
    (current.evaluation?.status === 'PASS' ||
      current.evaluation?.status === 'PASS_WITH_CONSTRAINT');

  return (
    <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="grid gap-4">
        <p className="m-0 text-sm">
          Scope {current.scope}. Allowed use {current.allowedUse}. Numeric limits remain TBD and are
          never inferred.
        </p>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.12em] text-muted">
          {current.couponIds.length} coupon{current.couponIds.length === 1 ? '' : 's'} ·{' '}
          {current.testResults.length} test{current.testResults.length === 1 ? '' : 's'} ·{' '}
          {current.productionReleaseState}
        </p>
        <h2 className="mb-0 text-xl font-semibold">Failed predicates</h2>
        {current.evaluationId === null ? (
          <p className="text-sm text-muted">
            G2 has not been evaluated; no predicate conclusion exists.
          </p>
        ) : current.failedPredicates.length === 0 ? (
          <p className="text-sm text-muted">
            No open G2 predicates. This is not a production release.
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
        {error ? <p className="m-0 text-sm text-danger">{error}</p> : null}
      </section>
      <aside className="grid gap-4">
        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Evaluate G2</h2>
          <form action={g2Action} className="grid gap-3">
            <input name="projectId" type="hidden" value={current.projectId} />
            <input name="pilotId" type="hidden" value={current.pilotId} />
            <input name="envelopeId" type="hidden" value={current.id} />
            <input name="expectedRevision" type="hidden" value={String(current.revision)} />
            <label className="grid gap-1 text-sm">
              State to evaluate
              <select
                className="w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm"
                defaultValue={current.state}
                name="targetState"
              >
                <option value={current.state}>{current.state}</option>
                {current.state === 'OBSERVED_POINT' && current.couponIds.length >= 2 ? (
                  <option value="DEVELOPMENT_REGION">DEVELOPMENT_REGION</option>
                ) : null}
              </select>
            </label>
            <Submit label="Evaluate G2" />
          </form>
        </section>
        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Promote envelope</h2>
          <p className="text-sm text-muted">
            A single coupon stays OBSERVED_POINT. QUALIFICATION_CANDIDATE and
            APPROVED_PROCESS_REGION remain refused.
          </p>
          {current.state === 'OBSERVED_POINT' &&
          current.couponIds.length >= 2 &&
          hasCurrentPassingG2 &&
          current.evaluationClaimedEnvelopeState === 'DEVELOPMENT_REGION' ? (
            <form action={promoteAction} className="grid gap-3">
              <input name="projectId" type="hidden" value={current.projectId} />
              <input name="pilotId" type="hidden" value={current.pilotId} />
              <input name="envelopeId" type="hidden" value={current.id} />
              <input name="expectedRevision" type="hidden" value={String(current.revision)} />
              <input name="targetState" type="hidden" value="DEVELOPMENT_REGION" />
              <Submit label="Promote to DEVELOPMENT_REGION" />
            </form>
          ) : null}
        </section>
        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Issue decision packet</h2>
          {hasCurrentPassingG2 && current.evaluationClaimedEnvelopeState === current.state ? (
            <form action={exportAction} className="grid gap-3">
              <input name="projectId" type="hidden" value={current.projectId} />
              <input name="pilotId" type="hidden" value={current.pilotId} />
              <input name="envelopeId" type="hidden" value={current.id} />
              <input name="expectedRevision" type="hidden" value={String(current.revision)} />
              <input name="evaluationId" type="hidden" value={current.evaluationId ?? ''} />
              <Submit label="Issue immutable packet" />
            </form>
          ) : null}
          {current.artifact ? (
            <p className="m-0 mt-3 font-mono text-xs uppercase tracking-[0.12em] text-muted">
              Issued {current.artifact.contentSha256.slice(0, 12)}
            </p>
          ) : null}
        </section>
      </aside>
    </div>
  );
}
