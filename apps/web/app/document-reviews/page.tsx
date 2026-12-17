// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import type { DocumentReview } from '@forgeops/shared';

import { fetchDocumentReviews, fetchPrincipal } from '../../lib/forgeops-api';
import { withSession } from '../../lib/session';
import {
  addDocumentReviewCommentAction,
  disposeDocumentReviewCommentAction,
  submitDocumentReviewDecisionAction,
} from './actions';

export const dynamic = 'force-dynamic';

function dateLabel(value: string): string {
  return new Date(value).toLocaleString();
}

function statusLabel(review: DocumentReview): string {
  return review.status.replaceAll('_', ' ').toLowerCase();
}

function ReviewCard({ review }: { review: DocumentReview }) {
  const canAct = review.status === 'OPEN';

  return (
    <article
      className="rounded-md border border-line bg-surface p-5"
      data-testid={`document-review-${review.id}`}
      id={`review-${review.id}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line/70 pb-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            {review.mode} · revision {review.revisionLabel} · version {review.targetDocumentVersion}
          </p>
          <h2 className="mt-2 text-xl font-semibold">Document review</h2>
          <p className="mt-1 text-sm text-muted">
            {review.documentRevisionState.replaceAll('_', ' ').toLowerCase()} · opened{' '}
            {dateLabel(review.createdAt)}
          </p>
        </div>
        <span className="rounded-full border border-line px-3 py-1 font-mono text-xs uppercase tracking-[0.12em]">
          {statusLabel(review)}
        </span>
      </header>

      <section className="mt-5" aria-labelledby={`review-assignments-${review.id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="font-semibold" id={`review-assignments-${review.id}`}>
            Approval slots
          </h3>
          <span className="font-mono text-xs text-muted">
            {review.approvedCount}/{review.requiredApprovalCount} approvals ·{' '}
            {review.openCommentCount} open comments
          </span>
        </div>
        <ol className="mt-3 grid gap-2">
          {review.assignments.map((assignment) => (
            <li
              className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-line/70 px-3 py-2 text-sm"
              key={assignment.id}
            >
              <span>{assignment.personId ?? assignment.roleKey ?? 'Unspecified target'}</span>
              <span className="font-mono text-xs uppercase text-muted">
                {assignment.decision?.toLowerCase().replace('_', ' ') ?? 'pending'}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {review.comments.length > 0 ? (
        <section className="mt-5" aria-labelledby={`review-comments-${review.id}`}>
          <h3 className="font-semibold" id={`review-comments-${review.id}`}>
            Comments
          </h3>
          <ul className="mt-3 grid gap-2">
            {review.comments.map((comment) => (
              <li className="rounded-sm border border-line/70 p-3 text-sm" key={comment.id}>
                <p>{comment.body}</p>
                <p className="mt-2 font-mono text-xs uppercase text-muted">
                  {comment.disposition.toLowerCase().replace('_', ' ')} ·{' '}
                  {dateLabel(comment.createdAt)}
                </p>
                {canAct && comment.disposition === 'OPEN' ? (
                  <form action={disposeDocumentReviewCommentAction} className="mt-3 grid gap-2">
                    <input name="reviewId" type="hidden" value={review.id} />
                    <input name="commentId" type="hidden" value={comment.id} />
                    <input name="expectedReviewVersion" type="hidden" value={review.version} />
                    <input name="disposition" type="hidden" value="ADDRESSED" />
                    <label
                      className="grid gap-1 text-xs font-semibold"
                      htmlFor={`rationale-${comment.id}`}
                    >
                      Disposition rationale
                      <input
                        className="min-h-10 rounded-sm border border-line bg-transparent px-2 text-sm font-normal"
                        id={`rationale-${comment.id}`}
                        minLength={20}
                        name="rationale"
                        required
                      />
                    </label>
                    <button
                      className="min-h-10 w-fit rounded-sm border border-line px-3 text-sm hover:border-accent"
                      type="submit"
                    >
                      Mark addressed
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canAct ? (
        <div className="mt-5 grid gap-4 border-t border-line/70 pt-5 lg:grid-cols-2">
          <div>
            <h3 className="font-semibold">Decision</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              <form action={submitDocumentReviewDecisionAction}>
                <input name="reviewId" type="hidden" value={review.id} />
                <input name="expectedReviewVersion" type="hidden" value={review.version} />
                <input name="decision" type="hidden" value="APPROVE" />
                <button
                  className="min-h-10 rounded-sm bg-accent px-3 text-sm font-semibold text-canvas hover:opacity-90"
                  type="submit"
                >
                  Approve
                </button>
              </form>
              <form action={submitDocumentReviewDecisionAction} className="flex flex-wrap gap-2">
                <input name="reviewId" type="hidden" value={review.id} />
                <input name="expectedReviewVersion" type="hidden" value={review.version} />
                <input name="decision" type="hidden" value="REQUEST_CHANGES" />
                <input
                  className="min-h-10 rounded-sm border border-line bg-transparent px-2 text-sm"
                  minLength={20}
                  name="comment"
                  placeholder="Why changes are required"
                  required
                />
                <button
                  className="min-h-10 rounded-sm border border-line px-3 text-sm hover:border-accent"
                  type="submit"
                >
                  Request changes
                </button>
              </form>
            </div>
          </div>
          <form action={addDocumentReviewCommentAction} className="grid gap-2">
            <h3 className="font-semibold">Add comment</h3>
            <input name="reviewId" type="hidden" value={review.id} />
            <input name="expectedReviewVersion" type="hidden" value={review.version} />
            <textarea
              className="min-h-20 rounded-sm border border-line bg-transparent p-2 text-sm"
              name="body"
              placeholder="Record a review comment"
              required
            />
            <button
              className="min-h-10 w-fit rounded-sm border border-line px-3 text-sm hover:border-accent"
              type="submit"
            >
              Add comment
            </button>
          </form>
        </div>
      ) : null}
    </article>
  );
}

export default async function DocumentReviewsPage() {
  const { reviews, principal } = await withSession(async (sessionToken) => {
    const [reviews, principal] = await Promise.all([
      fetchDocumentReviews(sessionToken),
      fetchPrincipal(sessionToken),
    ]);
    return { reviews, principal };
  });

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-muted hover:text-accent" href="/work">
            Work
          </Link>
          <Link className="text-muted hover:text-accent" href="/search">
            Search
          </Link>
          <Link className="text-muted hover:text-accent" href="/notifications">
            Notifications
          </Link>
          <Link className="text-accent" href="/document-reviews">
            Reviews
          </Link>
        </nav>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="mb-0 mt-1 text-4xl font-semibold tracking-[-0.04em]">
              Reviews &amp; approvals
            </h1>
            <p className="mt-2 text-muted">
              Version-bound decisions over controlled document revisions.
            </p>
          </div>
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            {principal.displayName} · {reviews.length} review{reviews.length === 1 ? '' : 's'}
          </span>
        </div>
      </header>

      <section className="mt-8 grid gap-4" data-testid="document-review-queue">
        {reviews.length === 0 ? (
          <p className="text-muted" data-testid="document-review-empty">
            No document reviews are waiting for your organization.
          </p>
        ) : (
          reviews.map((review) => <ReviewCard key={review.id} review={review} />)
        )}
      </section>
    </main>
  );
}
