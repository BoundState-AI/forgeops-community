// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { TransferAssessmentDetail } from '@forgeops/shared';

import {
  evaluateTransferAction,
  exportTransferAction,
  reviewTransferAction,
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

export function TransferWorkbench({ detail }: { detail: TransferAssessmentDetail }) {
  const [evaluationState, evaluationAction] = useActionState(
    evaluateTransferAction,
    {} as ProcessEvidenceActionState,
  );
  const [reviewState, reviewAction] = useActionState(
    reviewTransferAction,
    {} as ProcessEvidenceActionState,
  );
  const [exportState, exportAction] = useActionState(
    exportTransferAction,
    {} as ProcessEvidenceActionState,
  );
  const current =
    exportState.transfer ?? reviewState.transfer ?? evaluationState.transfer ?? detail;
  const error = exportState.error ?? reviewState.error ?? evaluationState.error;
  const reviewStatus = current.approvalEventId
    ? 'HUMAN APPROVED'
    : current.evaluationResult
      ? 'AWAITING HUMAN APPROVAL'
      : 'EVALUATION REQUIRED';

  return (
    <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="grid gap-4">
        <p className="m-0 text-sm">
          {current.referenceMaterialIdentityKey} → {current.candidateMaterialIdentityKey}. Analogue
          is not equivalence. Parameter copying remains refused.
        </p>
        <p className="m-0 text-sm">{current.generatedNarrative}</p>
        <h2 className="mb-0 text-xl font-semibold">Per-domain comparability</h2>
        <ul className="grid list-none gap-2 p-0">
          {current.domainComparisons.map((comparison) => (
            <li className="rounded-md border border-line p-3" key={comparison.domain}>
              <p className="m-0 font-semibold">
                {comparison.domain} · {comparison.comparability}
              </p>
              <p className="m-0 mt-1 text-sm">{comparison.message}</p>
            </li>
          ))}
        </ul>
        <h2 className="mb-0 text-xl font-semibold">Owned gaps</h2>
        {current.evaluationResult === null ? (
          <p className="text-sm text-muted">
            Transfer screening has not been evaluated; no gap conclusion exists.
          </p>
        ) : current.gaps.length === 0 ? (
          <p className="text-sm text-muted">No open transfer gaps.</p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {current.gaps.map((gap) => (
              <li className="rounded-md border border-line p-3" key={gap.id}>
                <p className="m-0 font-semibold">{gap.code}</p>
                <p className="m-0 mt-1 text-sm">{gap.message}</p>
                <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  owner {gap.ownerSeat}
                </p>
              </li>
            ))}
          </ul>
        )}
        {error ? <p className="m-0 text-sm text-danger">{error}</p> : null}
      </section>
      <aside className="grid gap-4">
        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Evaluate transfer screening</h2>
          <p className="text-sm text-muted">
            Deterministic transfer screening is separate from G2 and uses only the frozen,
            source-bound evidence on this assessment.
          </p>
          <form action={evaluationAction} className="grid gap-3">
            <input name="projectId" type="hidden" value={current.projectId} />
            <input name="pilotId" type="hidden" value={current.pilotId} />
            <input name="assessmentId" type="hidden" value={current.id} />
            <input name="expectedRevision" type="hidden" value={String(current.revision)} />
            <Submit label="Evaluate transfer screening" />
          </form>
        </section>
        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">TECHNICAL review</h2>
          <p className="text-sm text-muted">
            Export remains blocked until the named TECHNICAL holder or deputy approves this exact
            evaluated revision.
          </p>
          {current.evaluationResult && current.evaluatedAt && !current.approvalEventId ? (
            <form action={reviewAction} className="grid gap-3">
              <input name="projectId" type="hidden" value={current.projectId} />
              <input name="pilotId" type="hidden" value={current.pilotId} />
              <input name="assessmentId" type="hidden" value={current.id} />
              <input name="expectedRevision" type="hidden" value={String(current.revision)} />
              <input name="decision" type="hidden" value="APPROVE" />
              <Submit label="Approve evaluated revision" />
            </form>
          ) : null}
          <p className="m-0 mt-3 font-mono text-xs uppercase tracking-[0.12em] text-muted">
            {reviewStatus}
          </p>
        </section>
        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Issue transfer export</h2>
          <p className="text-sm text-muted">
            Issued bytes are immutable. Production release remains NOT_AUTHORIZED.
          </p>
          {current.approvalEventId && current.evaluationResult ? (
            <form action={exportAction} className="grid gap-3">
              <input name="projectId" type="hidden" value={current.projectId} />
              <input name="pilotId" type="hidden" value={current.pilotId} />
              <input name="assessmentId" type="hidden" value={current.id} />
              <input name="expectedRevision" type="hidden" value={String(current.revision)} />
              <Submit label="Issue immutable export" />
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
