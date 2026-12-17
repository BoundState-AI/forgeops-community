// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TailoringMatrixQuerySchema, type MatrixRevision } from '@forgeops/shared';

import { fetchMatrixRevisions } from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function revisionPath(
  projectId: string,
  requirementSetId: string,
  matrixRevisionId: string,
): string {
  return `${matrixPath(projectId, requirementSetId)}/matrix-revisions/${encodeURIComponent(matrixRevisionId)}`;
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function statusCounts(revision: MatrixRevision) {
  const assessments = revision.snapshot.requirements.map((requirement) => requirement.assessment);
  // Keep the web's label aligned with the stored CSV/XLSX/DOCX status
  // projection: "undecided" means no human assessment has been recorded.
  // An explicit UNDETERMINED or non-terminal assessment is assessed status
  // that may still show open work elsewhere in this report.
  const undecided = assessments.filter((assessment) => assessment === null).length;
  const openGaps = assessments.filter((assessment) => assessment?.gap?.state === 'OPEN').length;
  const openClosureActions = assessments.reduce(
    (count, assessment) =>
      count +
      (assessment?.gap?.state === 'OPEN'
        ? assessment.gap.closureActions.filter(
            (action) => action.workItem.state !== 'CLOSED' && action.workItem.state !== 'CANCELLED',
          ).length
        : 0),
    0,
  );

  return {
    requirements: revision.snapshot.requirements.length,
    undecided,
    openGaps,
    openClosureActions,
  };
}

/**
 * A revision is an immutable report of the selected matrix as it actually was.
 * It intentionally presents unfinished status rather than labelling a report
 * as complete merely because it was frozen.
 */
export default async function MatrixRevisionListPage({
  params,
}: {
  params: Promise<{ projectId: string; requirementSetId: string }>;
}) {
  const parsed = TailoringMatrixQuerySchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const query = parsed.data;
  const revisions = await withSession((sessionToken) =>
    fetchMatrixRevisions(sessionToken, query.projectId, query.requirementSetId),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={matrixPath(query.projectId, query.requirementSetId)}
          >
            Tailoring matrix
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Requirements tailoring
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">
            Frozen matrix revisions
          </h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Each revision is a stored status report for this exact project and requirement set. A
            report can honestly contain undecided requirements, open gaps, and unfinished closure
            actions.
          </p>
        </div>
      </header>

      <section aria-label="Frozen matrix revisions" className="grid gap-3 py-8">
        {revisions.map((revision) => {
          const counts = statusCounts(revision);

          return (
            <article className="rounded-md border border-line bg-surface p-5" key={revision.id}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="m-0 font-mono text-xs uppercase tracking-[0.13em] text-accent">
                    Frozen {displayDate(revision.capturedAt)} UTC
                  </p>
                  <p className="mb-0 mt-3 text-sm leading-6 text-muted">
                    {revision.snapshot.context.requirementSet.sourceFileName} · source SHA-256{' '}
                    <code>{revision.snapshot.context.requirementSet.sourceFileSha256}</code>
                  </p>
                  <p className="mb-0 mt-2 text-sm leading-6 text-muted">
                    Snapshot SHA-256 <code>{revision.snapshotSha256}</code>
                  </p>
                </div>
                <Link
                  className="w-fit rounded-md border border-line px-4 py-2 text-sm font-semibold text-accent hover:border-accent"
                  href={revisionPath(query.projectId, query.requirementSetId, revision.id)}
                >
                  View stored report
                </Link>
              </div>
              <dl className="mt-5 grid gap-3 sm:grid-cols-4">
                <StatusCount label="Requirements" value={counts.requirements} />
                <StatusCount label="Undecided" value={counts.undecided} />
                <StatusCount label="Open gaps" value={counts.openGaps} />
                <StatusCount label="Open closure actions" value={counts.openClosureActions} />
              </dl>
            </article>
          );
        })}

        {revisions.length === 0 ? (
          <p className="m-0 rounded-md border border-line bg-surface px-5 py-4 text-sm text-muted">
            No frozen reports exist for this selected matrix yet. Freezing a report captures status;
            it does not require the matrix to be complete.
          </p>
        ) : null}
      </section>
    </main>
  );
}

function StatusCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-line bg-surface-raised px-3 py-3">
      <dt className="font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">{label}</dt>
      <dd className="mb-0 mt-1 text-xl font-semibold">{value}</dd>
    </div>
  );
}
