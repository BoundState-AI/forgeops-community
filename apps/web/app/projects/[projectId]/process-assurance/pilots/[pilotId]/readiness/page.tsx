// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssurancePilotParamsSchema,
} from '@forgeops/shared';

import { fetchProcessAssuranceReadinessReviews } from '../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../lib/session';

export const dynamic = 'force-dynamic';

export default async function ReadinessListPage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string }>;
}) {
  const parsed = ProcessAssurancePilotParamsSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const { projectId, pilotId } = parsed.data;
  const reviews = await withSession((token) =>
    fetchProcessAssuranceReadinessReviews(token, projectId, pilotId),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[72rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link
            className="text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}`}
          >
            Pilot
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">Pre-spray readiness</h1>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          G3 · AI role {PROCESS_ASSURANCE_AI_ROLE} · {PILOT_NOT_PRODUCTION_RELEASE_LABEL}
        </p>
      </header>
      <section className="py-8">
        {reviews.length === 0 ? (
          <p className="text-sm text-muted">
            No readiness reviews exist. Missing authority, evidence, or configuration remains NO_GO.
          </p>
        ) : (
          <ul className="grid list-none gap-3 p-0">
            {reviews.map((review) => (
              <li className="rounded-md border border-line p-4" key={review.id}>
                <p className="m-0 font-semibold">{review.displayKey}</p>
                <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  {review.result} · {review.validity} · revision {review.revision} ·{' '}
                  {review.productionReleaseState}
                </p>
                <Link
                  className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                  href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/readiness/${encodeURIComponent(review.id)}`}
                >
                  Open readiness review
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
