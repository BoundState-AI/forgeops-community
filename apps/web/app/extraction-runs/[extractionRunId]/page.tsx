// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExtractionRunPathSchema } from '@forgeops/shared';

import { fetchExtractionReview } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';
import { ExtractionReviewPanel } from './review-panel';

export const dynamic = 'force-dynamic';

/**
 * T5c candidate review and promotion surface.
 *
 * Candidates remain immutable; dispositions are append-only; promotion creates
 * authoritative SourceRequirement rows only after every candidate is resolved.
 */
export default async function ExtractionReviewPage({
  params,
}: {
  params: Promise<{ extractionRunId: string }>;
}) {
  const parsed = ExtractionRunPathSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }

  const review = await withSession((sessionToken) =>
    fetchExtractionReview(sessionToken, parsed.data.extractionRunId),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[72rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Extraction review
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">
            Candidate dispositions
          </h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Review verified candidates for run{' '}
            <span className="font-mono text-sm text-ink">{review.run.id}</span>. Corrections never
            rewrite candidate rows; promotion locks the run and creates one requirement set.
          </p>
        </div>
      </header>

      <div className="py-8">
        <ExtractionReviewPanel review={review} />
      </div>
    </main>
  );
}
