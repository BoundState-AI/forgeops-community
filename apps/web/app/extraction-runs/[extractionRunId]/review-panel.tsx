// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import type { ExtractionReview } from '@forgeops/shared';

import {
  addHumanCandidateAction,
  attestEmptyExtractionAction,
  disposeCandidateAction,
  promoteExtractionAction,
  type ReviewActionState,
} from './actions';

const initial: ReviewActionState = {};

export function ExtractionReviewPanel({ review }: { review: ExtractionReview }) {
  const [disposeState, disposeAction, disposePending] = useActionState(
    disposeCandidateAction,
    initial,
  );
  const [humanState, humanAction, humanPending] = useActionState(addHumanCandidateAction, initial);
  const [promoteState, promoteAction, promotePending] = useActionState(
    promoteExtractionAction,
    initial,
  );
  const [attestState, attestAction, attestPending] = useActionState(
    attestEmptyExtractionAction,
    initial,
  );

  const unresolved = review.unresolvedCandidateIds.length;
  const allRejected =
    review.items.length > 0 &&
    review.items.every((item) => item.latestDisposition?.kind === 'REJECT');
  const emptyCorpus = review.items.length === 0 || allRejected;
  const attested = review.emptyAttestation !== null;
  const canAttestEmpty =
    review.run.state === 'SUCCEEDED' && unresolved === 0 && emptyCorpus && !attested;
  const canPromote =
    review.run.state === 'SUCCEEDED' && unresolved === 0 && (!emptyCorpus || attested);
  const promoted = review.run.state === 'PROMOTED' || review.promotion !== null;
  const reviewFrozen = attested || promoted;

  return (
    <div className="grid gap-8">
      <section className="rounded-md border border-line bg-surface p-5">
        <h2 className="m-0 text-lg font-semibold">Promotion</h2>
        <p className="mt-2 mb-0 text-sm text-muted">
          Confidence is display-only and does not gate promotion. All candidates must be resolved.
          Empty or all-rejected corpus requires a terminal empty attestation before promote.
        </p>
        <p className="mt-3 mb-0 font-mono text-xs uppercase tracking-[0.13em] text-muted">
          Run {review.run.state} · unresolved {unresolved}
          {review.emptyAttestation ? ' · empty-attested' : ''}
          {review.promotion ? ` · set ${review.promotion.requirementSetId}` : ''}
        </p>
        {canAttestEmpty ? (
          <form action={attestAction} className="mt-4 grid gap-2">
            <input name="extractionRunId" type="hidden" value={review.run.id} />
            <label className="grid gap-1 text-sm">
              <span className="font-semibold">Empty-corpus rationale</span>
              <textarea
                className="min-h-20 rounded-md border border-line bg-background px-3 py-2 text-sm"
                name="rationale"
                required
                placeholder="Why this extraction corpus has no promoteable requirements"
              />
            </label>
            <button
              className="w-fit rounded-md border border-line px-4 py-2 text-sm font-semibold text-accent disabled:opacity-40"
              disabled={attestPending}
              type="submit"
            >
              Attest empty corpus
            </button>
          </form>
        ) : null}
        {attestState.error ? (
          <p className="mt-3 mb-0 text-sm text-red-400" role="alert">
            {attestState.error}
          </p>
        ) : null}
        {attestState.message ? (
          <p className="mt-3 mb-0 text-sm text-accent" role="status">
            {attestState.message}
          </p>
        ) : null}
        <form action={promoteAction} className="mt-4 flex flex-wrap items-center gap-3">
          <input name="extractionRunId" type="hidden" value={review.run.id} />
          <button
            className="rounded-md border border-line px-4 py-2 text-sm font-semibold text-accent disabled:opacity-40"
            disabled={!canPromote || promotePending}
            type="submit"
          >
            {promoted ? 'Re-promote (idempotent)' : 'Promote reviewed candidates'}
          </button>
          {!canPromote && !promoted ? (
            <span className="text-sm text-muted">
              {emptyCorpus && !attested
                ? 'Empty/all-rejected promotion requires empty-corpus attestation.'
                : 'Promotion blocked until every candidate has a disposition.'}
            </span>
          ) : null}
        </form>
        {promoteState.error ? (
          <p className="mt-3 mb-0 text-sm text-red-400" role="alert">
            {promoteState.error}
          </p>
        ) : null}
        {promoteState.message ? (
          <p className="mt-3 mb-0 text-sm text-accent" role="status">
            {promoteState.message}
          </p>
        ) : null}
      </section>

      <section className="grid gap-4" aria-label="Candidates">
        {review.items.map((item) => (
          <article className="rounded-md border border-line bg-surface p-5" key={item.candidate.id}>
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="m-0 text-base font-semibold">
                  {item.candidate.claimedSourceTag ?? `ordinal ${item.candidate.ordinal}`}
                </h3>
                <p className="mb-0 mt-1 font-mono text-xs uppercase tracking-[0.13em] text-muted">
                  {item.candidate.candidateOrigin} · confidence{' '}
                  {item.candidate.confidence.toFixed(2)} · bytes [{item.candidate.byteStart},{' '}
                  {item.candidate.byteEnd}){item.resolved ? ' · resolved' : ' · unresolved'}
                </p>
              </div>
              {item.latestDisposition ? (
                <span className="font-mono text-xs uppercase tracking-[0.13em] text-accent">
                  latest {item.latestDisposition.kind}
                </span>
              ) : null}
            </header>
            <blockquote className="mt-3 mb-0 border-l-2 border-line pl-3 text-sm leading-relaxed">
              {item.candidate.claimedVerbatimText}
            </blockquote>

            {review.run.state === 'SUCCEEDED' && !reviewFrozen ? (
              <div className="mt-4 grid gap-3 border-t border-line pt-4">
                <form action={disposeAction} className="flex flex-wrap gap-2">
                  <input name="extractionRunId" type="hidden" value={review.run.id} />
                  <input name="requirementCandidateId" type="hidden" value={item.candidate.id} />
                  <input name="kind" type="hidden" value="ACCEPT" />
                  <button
                    className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold"
                    disabled={disposePending}
                    type="submit"
                  >
                    Accept
                  </button>
                </form>

                <form action={disposeAction} className="grid gap-2 sm:grid-cols-4">
                  <input name="extractionRunId" type="hidden" value={review.run.id} />
                  <input name="requirementCandidateId" type="hidden" value={item.candidate.id} />
                  <input name="kind" type="hidden" value="EDIT" />
                  <input
                    className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
                    name="sourceTag"
                    placeholder="Tag overlay"
                    type="text"
                  />
                  <input
                    className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
                    name="sourceModality"
                    placeholder="Modality"
                    type="text"
                  />
                  <input
                    className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
                    name="parentSourceTag"
                    placeholder="Parent tag"
                    type="text"
                  />
                  <button
                    className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold"
                    disabled={disposePending}
                    type="submit"
                  >
                    Edit metadata
                  </button>
                </form>

                <form action={disposeAction} className="grid gap-2 sm:grid-cols-3">
                  <input name="extractionRunId" type="hidden" value={review.run.id} />
                  <input name="requirementCandidateId" type="hidden" value={item.candidate.id} />
                  <input name="kind" type="hidden" value="EDIT" />
                  <input
                    className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
                    name="selectedByteStart"
                    placeholder="Corrected byte start"
                    type="number"
                    min={0}
                  />
                  <input
                    className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
                    name="selectedByteEnd"
                    placeholder="Corrected byte end"
                    type="number"
                    min={1}
                  />
                  <button
                    className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold"
                    disabled={disposePending}
                    type="submit"
                  >
                    Correct span (re-derive)
                  </button>
                </form>

                <form action={disposeAction} className="flex flex-wrap gap-2">
                  <input name="extractionRunId" type="hidden" value={review.run.id} />
                  <input name="requirementCandidateId" type="hidden" value={item.candidate.id} />
                  <input name="kind" type="hidden" value="REJECT" />
                  <input
                    className="min-w-[16rem] flex-1 rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
                    name="reason"
                    placeholder="Rejection reason (required)"
                    required
                    type="text"
                  />
                  <button
                    className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold"
                    disabled={disposePending}
                    type="submit"
                  >
                    Reject
                  </button>
                </form>
              </div>
            ) : null}
          </article>
        ))}
      </section>

      {review.run.state === 'SUCCEEDED' && !reviewFrozen ? (
        <section className="rounded-md border border-line bg-surface p-5">
          <h2 className="m-0 text-lg font-semibold">Add human miss</h2>
          <p className="mt-2 mb-0 text-sm text-muted">
            Span-bound HUMAN_ENTERED candidate. FORGE re-derives wording from the canonical
            artifact; do not paste replacement text.
          </p>
          <form action={humanAction} className="mt-4 grid gap-2 sm:grid-cols-4">
            <input name="extractionRunId" type="hidden" value={review.run.id} />
            <input
              className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
              name="claimedSourceTag"
              placeholder="Source tag"
              type="text"
            />
            <input
              className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
              name="byteStart"
              placeholder="Byte start"
              required
              type="number"
              min={0}
            />
            <input
              className="rounded-md border border-line bg-transparent px-3 py-1.5 text-sm"
              name="byteEnd"
              placeholder="Byte end"
              required
              type="number"
              min={1}
            />
            <button
              className="rounded-md border border-line px-3 py-1.5 text-sm font-semibold text-accent"
              disabled={humanPending}
              type="submit"
            >
              Add miss
            </button>
          </form>
          {humanState.error ? (
            <p className="mt-3 mb-0 text-sm text-red-400" role="alert">
              {humanState.error}
            </p>
          ) : null}
          {humanState.message ? (
            <p className="mt-3 mb-0 text-sm text-accent" role="status">
              {humanState.message}
            </p>
          ) : null}
        </section>
      ) : null}

      {disposeState.error ? (
        <p className="mb-0 text-sm text-red-400" role="alert">
          {disposeState.error}
        </p>
      ) : null}
      {disposeState.message ? (
        <p className="mb-0 text-sm text-accent" role="status">
          {disposeState.message}
        </p>
      ) : null}
    </div>
  );
}
