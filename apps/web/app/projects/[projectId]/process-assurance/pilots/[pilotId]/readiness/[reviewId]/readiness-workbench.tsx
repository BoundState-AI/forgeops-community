// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { ReadinessCategory, ReadinessReviewDetail } from '@forgeops/shared';

import {
  approveReadinessAction,
  evaluateReadinessAction,
  issueReadinessAction,
  type ReadinessActionState,
} from './actions';

const READINESS_CATEGORIES: readonly ReadinessCategory[] = [
  'MATERIAL',
  'EQUIPMENT',
  'PROCEDURE',
  'PREPARATION',
  'PERSONNEL',
  'EVIDENCE',
  'CONDITIONS',
];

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

export function ReadinessWorkbench({ detail }: { detail: ReadinessReviewDetail }) {
  const [approvalState, approvalAction] = useActionState(
    approveReadinessAction,
    {} as ReadinessActionState,
  );
  const [evaluationState, evaluationAction] = useActionState(
    evaluateReadinessAction,
    {} as ReadinessActionState,
  );
  const [issueState, issueAction] = useActionState(
    issueReadinessAction,
    {} as ReadinessActionState,
  );
  const current = issueState.review ?? evaluationState.review ?? approvalState.review ?? detail;
  const error = issueState.error ?? evaluationState.error ?? approvalState.error;
  const canIssue =
    current.artifact === null &&
    current.gateEvaluationId !== null &&
    current.validity === 'VALID' &&
    (current.result === 'GO' || current.result === 'GO_WITH_CONSTRAINT');

  return (
    <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <section className="grid gap-6">
        <section className="rounded-md border border-line p-4" aria-labelledby="authority-heading">
          <h2 className="mt-0 text-xl font-semibold" id="authority-heading">
            Authority strip
          </h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted">Gate / result</dt>
              <dd className="m-0 font-semibold">
                G3 {current.authorityStrip.gateStatus ?? 'NOT_EVALUATED'} / {current.result}
              </dd>
            </div>
            <div>
              <dt className="text-muted">Validity</dt>
              <dd className="m-0 font-semibold">{current.authorityStrip.validity}</dd>
            </div>
            <div>
              <dt className="text-muted">AI role</dt>
              <dd className="m-0 font-semibold">{current.authorityStrip.aiRole}</dd>
            </div>
            <div>
              <dt className="text-muted">Named approver</dt>
              <dd className="m-0 font-mono text-xs">
                {current.authorityStrip.namedApproverPersonId ?? 'QUORUM INCOMPLETE'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted">Snapshot SHA-256</dt>
              <dd className="m-0 break-all font-mono text-xs">
                {current.authorityStrip.snapshotHash}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted">Release boundary</dt>
              <dd className="m-0 font-semibold">
                {current.authorityStrip.productionReleaseLabel} ·{' '}
                {current.authorityStrip.productionReleaseState}
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <h2 className="mt-0 text-xl font-semibold">Kirk readiness categories</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {READINESS_CATEGORIES.map((category) => {
              const items = current.items.filter((item) => item.category === category);
              return (
                <article className="rounded-md border border-line p-4" key={category}>
                  <h3 className="mt-0 text-base font-semibold">{category}</h3>
                  {items.length === 0 ? (
                    <p className="text-sm text-danger">No frozen item. G3 must fail closed.</p>
                  ) : (
                    <ul className="grid list-none gap-3 p-0">
                      {items.map((item) => (
                        <li key={item.id}>
                          <p className="m-0 font-semibold">{item.title}</p>
                          <p className="m-0 text-sm text-muted">
                            {item.disposition} · owner seat {item.ownerSeat}
                          </p>
                          <p className="m-0 text-xs text-muted">
                            {item.evidence.length} pinned evidence record
                            {item.evidence.length === 1 ? '' : 's'}
                          </p>
                          {item.constraintRationale ? (
                            <p className="m-0 text-sm">Constraint: {item.constraintRationale}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="mt-0 text-xl font-semibold">Failed predicates and owned work</h2>
          {current.gateEvaluationId === null ? (
            <p className="text-sm text-muted">
              G3 has not been evaluated. No readiness conclusion exists.
            </p>
          ) : current.failedPredicates.length === 0 ? (
            <p className="text-sm text-muted">
              No failed G3 predicates. This remains a pilot decision, not production release.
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
                    {predicate.ownerSeat} · {predicate.ownerPersonId ?? 'OWNER VACANT'} ·{' '}
                    {predicate.workItemDisplayId ?? 'WORK PENDING'}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {error ? (
            <p className="m-0 text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </section>
      </section>

      <aside className="grid content-start gap-4">
        {current.gateEvaluationId === null ? (
          <section className="rounded-md border border-line p-4">
            <h2 className="mt-0 text-xl font-semibold">Record quorum review</h2>
            <form action={approvalAction} className="grid gap-3">
              <HiddenInputs detail={current} />
              <label className="grid gap-1 text-sm">
                Authority seat
                <select
                  className="w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm"
                  name="seat"
                  required
                >
                  {current.policy.requiredSeats.map((seat) => (
                    <option key={seat} value={seat}>
                      {seat}
                    </option>
                  ))}
                </select>
              </label>
              <input name="decision" type="hidden" value="APPROVE" />
              <Submit label="Approve exact snapshot" />
            </form>
          </section>
        ) : null}

        {current.gateEvaluationId === null ? (
          <section className="rounded-md border border-line p-4">
            <h2 className="mt-0 text-xl font-semibold">Evaluate G3</h2>
            <p className="text-sm text-muted">
              Missing authority, evidence, or bound conditions produces NO_GO and owned work.
            </p>
            <form action={evaluationAction} className="grid gap-3">
              <HiddenInputs detail={current} />
              <Submit label="Evaluate frozen snapshot" />
            </form>
          </section>
        ) : null}

        <section className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Immutable GO artifact</h2>
          {canIssue ? (
            <form action={issueAction} className="grid gap-3">
              <HiddenInputs detail={current} />
              <input name="evaluationId" type="hidden" value={current.gateEvaluationId ?? ''} />
              <Submit label="Issue readiness GO" />
            </form>
          ) : null}
          {current.artifact ? (
            <p className="m-0 text-sm">
              <a
                className="font-semibold text-accent hover:underline"
                href={`/api/process-assurance/readiness-reviews/${encodeURIComponent(current.id)}/export`}
              >
                Download issued JSON
              </a>
              <span className="mt-1 block break-all font-mono text-xs text-muted">
                {current.artifact.contentSha256}
              </span>
            </p>
          ) : (
            <p className="m-0 text-sm text-muted">No eligible artifact has been issued.</p>
          )}
        </section>
      </aside>
    </div>
  );
}

function HiddenInputs({ detail }: { detail: ReadinessReviewDetail }) {
  return (
    <>
      <input name="projectId" type="hidden" value={detail.projectId} />
      <input name="pilotId" type="hidden" value={detail.pilotId} />
      <input name="reviewId" type="hidden" value={detail.id} />
      <input name="expectedRevision" type="hidden" value={String(detail.revision)} />
    </>
  );
}
