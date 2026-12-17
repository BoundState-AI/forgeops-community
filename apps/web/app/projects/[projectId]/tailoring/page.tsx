// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TailoringRequirementSetListQuerySchema } from '@forgeops/shared';

import { TOUR_PUMP_COVER_REQUIREMENT_SOURCE_FILE } from '../../../../components/tour/scenario';
import { fetchTailoringRequirementSets } from '../../../../lib/forgeops-api';
import { withSession } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function schemesPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/schemes`;
}

function gapHistoryPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/gaps`;
}

function importedOn(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

/**
 * A project can have more than one authoritative frozen corpus. This page makes
 * that selection visible and explicit rather than quietly choosing whichever
 * requirement set happened to be imported most recently.
 */
export default async function TailoringSourceSelectionPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const query = TailoringRequirementSetListQuerySchema.safeParse(await params);

  if (!query.success) {
    notFound();
  }

  const requirementSets = await withSession((sessionToken) =>
    fetchTailoringRequirementSets(sessionToken, query.data.projectId),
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
          <Link className="text-muted hover:text-accent" href={schemesPath(query.data.projectId)}>
            Schemes
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={gapHistoryPath(query.data.projectId)}
          >
            Gap history
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Requirements tailoring
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">
            Select source corpus
          </h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Choose the frozen requirement set this project will be assessed against. ForgeOps does
            not assume that the newest import is the governing corpus.
          </p>
        </div>
      </header>

      <section aria-label="Available requirement sets" className="grid gap-3 py-8">
        {requirementSets.map((requirementSet) => (
          <article
            className="flex flex-col gap-4 rounded-md border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between"
            key={requirementSet.id}
          >
            <div>
              <h2 className="m-0 text-lg font-semibold">{requirementSet.sourceFileName}</h2>
              <p className="mb-0 mt-2 font-mono text-xs uppercase tracking-[0.13em] text-muted">
                {requirementSet.requirementCount} requirements · imported{' '}
                {importedOn(requirementSet.createdAt)}
              </p>
            </div>
            <Link
              className="w-fit rounded-md border border-line px-4 py-2 text-sm font-semibold text-accent hover:border-accent"
              href={matrixPath(query.data.projectId, requirementSet.id)}
              data-forgeops-tour={
                requirementSet.sourceFileName === TOUR_PUMP_COVER_REQUIREMENT_SOURCE_FILE
                  ? 'tailoring.synthetic-requirement-link'
                  : undefined
              }
            >
              Open matrix
            </Link>
          </article>
        ))}

        {requirementSets.length === 0 ? (
          <p className="m-0 rounded-md border border-line bg-surface px-5 py-4 text-sm text-muted">
            No frozen requirement sets are available for this project.
          </p>
        ) : null}
      </section>
    </main>
  );
}
