// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProcessAssuranceReadinessParamsSchema } from '@forgeops/shared';

import { fetchProcessAssuranceReadinessReview } from '../../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../../lib/session';
import { ReadinessWorkbench } from './readiness-workbench';

export const dynamic = 'force-dynamic';

export default async function ReadinessReviewPage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string; reviewId: string }>;
}) {
  const parsed = ProcessAssuranceReadinessParamsSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const { projectId, pilotId, reviewId } = parsed.data;
  const detail = await withSession((token) =>
    fetchProcessAssuranceReadinessReview(token, reviewId),
  );
  if (detail.projectId !== projectId || detail.pilotId !== pilotId) notFound();

  return (
    <main className="mx-auto min-h-screen w-full max-w-[76rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link
            className="text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/readiness`}
          >
            Readiness
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">{detail.displayKey}</h1>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          G3 {detail.authorityStrip.gateStatus ?? 'NOT_EVALUATED'} · {detail.result} ·{' '}
          {detail.authorityStrip.productionReleaseLabel}
        </p>
      </header>
      <ReadinessWorkbench detail={detail} />
    </main>
  );
}
