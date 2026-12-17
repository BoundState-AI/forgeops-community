// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  MatrixRevisionPathSchema,
  TailoringMatrixQuerySchema,
  type MatrixRevision,
  type MatrixRevisionFrozenRequirement,
} from '@forgeops/shared';

import { fetchMatrixRevision } from '../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../lib/session';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function revisionsPath(projectId: string, requirementSetId: string): string {
  return `${matrixPath(projectId, requirementSetId)}/matrix-revisions`;
}

function artifactPath(matrixRevisionId: string, format: 'CSV' | 'XLSX' | 'DOCX'): string {
  return `/api/matrix-revisions/${encodeURIComponent(matrixRevisionId)}/artifacts/${format}`;
}

function narrativeDocumentPath(
  projectId: string,
  requirementSetId: string,
  matrixRevisionId: string,
  kind: 'IMPLEMENTATION_GUIDE' | 'CLOSURE_ROADMAP',
): string {
  return `${matrixPath(projectId, requirementSetId)}/matrix-revisions/${encodeURIComponent(matrixRevisionId)}/narrative-documents/${encodeURIComponent(kind)}`;
}

function displayDate(value: string | null): string {
  if (value === null) {
    return '—';
  }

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

function assessmentLabel(requirement: MatrixRevisionFrozenRequirement): string {
  const assessment = requirement.assessment;

  if (assessment === null) {
    return 'Unassessed';
  }

  return assessment.code
    ? `${assessment.applicability.replaceAll('_', ' ')} · ${assessment.code}`
    : assessment.applicability.replaceAll('_', ' ');
}

/**
 * Read-only inspection of a frozen report. Current matrix edits, model runs,
 * and later gap updates cannot rewrite this route's source object.
 */
export default async function MatrixRevisionPage({
  params,
}: {
  params: Promise<{ projectId: string; requirementSetId: string; matrixRevisionId: string }>;
}) {
  const raw = await params;
  // Both schemas are strict. Project the nested route's two distinct selector
  // shapes instead of passing extra path keys that would turn a valid frozen
  // report URL into a false 404.
  const matrix = TailoringMatrixQuerySchema.safeParse({
    projectId: raw.projectId,
    requirementSetId: raw.requirementSetId,
  });
  const revisionSelector = MatrixRevisionPathSchema.safeParse({
    matrixRevisionId: raw.matrixRevisionId,
  });

  if (!matrix.success || !revisionSelector.success) {
    notFound();
  }

  const revision = await withSession((sessionToken) =>
    fetchMatrixRevision(sessionToken, revisionSelector.data.matrixRevisionId),
  );

  // The API scopes the ID to the organization. The nested web URL still has
  // to prove that its project/corpus context describes the same stored report.
  if (
    revision.projectId !== matrix.data.projectId ||
    revision.requirementSetId !== matrix.data.requirementSetId
  ) {
    notFound();
  }

  const counts = statusCounts(revision);
  const artifactsByFormat = new Map(
    revision.artifacts.map((artifact) => [artifact.format, artifact]),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={matrixPath(matrix.data.projectId, matrix.data.requirementSetId)}
          >
            Tailoring matrix
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={revisionsPath(matrix.data.projectId, matrix.data.requirementSetId)}
          >
            Frozen revisions
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Frozen status report
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">Matrix revision</h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Captured {displayDate(revision.capturedAt)} UTC. This is a truthful record of the
            selected matrix at that instant, including any undecided or open work.
          </p>
        </div>
      </header>

      <section
        aria-label="Frozen report provenance"
        className="grid gap-4 border-b border-line py-6"
      >
        <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
          <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">Revision ID</dt>
          <dd className="m-0 break-all">
            <code>{revision.id}</code>
          </dd>
          <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
            Snapshot SHA-256
          </dt>
          <dd className="m-0 break-all">
            <code>{revision.snapshotSha256}</code>
          </dd>
          <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
            Requirement set
          </dt>
          <dd className="m-0">{revision.snapshot.context.requirementSet.sourceFileName}</dd>
          <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
            Source SHA-256
          </dt>
          <dd className="m-0 break-all">
            <code>{revision.snapshot.context.requirementSet.sourceFileSha256}</code>
          </dd>
          <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
            Source revision
          </dt>
          <dd className="m-0">
            {revision.snapshot.context.sourceDocumentRevision.document.documentNumber} ·{' '}
            {revision.snapshot.context.sourceDocumentRevision.revisionLabel}
          </dd>
        </dl>
      </section>

      <section
        aria-label="Frozen report status"
        className="grid gap-3 border-b border-line py-6 sm:grid-cols-4"
      >
        <StatusCount label="Requirements" value={counts.requirements} />
        <StatusCount label="Undecided" value={counts.undecided} />
        <StatusCount label="Open gaps" value={counts.openGaps} />
        <StatusCount label="Open closure actions" value={counts.openClosureActions} />
      </section>

      <section aria-label="Stored matrix report artifacts" className="border-b border-line py-6">
        <h2 className="m-0 text-xl font-semibold">Stored report artifacts</h2>
        <p className="mb-0 mt-2 text-sm leading-6 text-muted">
          Each download returns the exact bytes captured with this status report, not a newly
          rendered live matrix.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {(['CSV', 'XLSX', 'DOCX'] as const).map((format) => {
            const artifact = artifactsByFormat.get(format);

            return artifact ? (
              <a
                className="flex flex-col gap-2 rounded-md border border-line bg-surface p-4 text-sm hover:border-accent"
                download
                href={artifactPath(revision.id, format)}
                key={format}
              >
                <span className="font-semibold text-accent">
                  {format === 'DOCX' ? 'Closure plan (DOCX)' : `Download ${format}`}
                </span>
                <span className="font-mono text-xs text-muted">
                  SHA-256 {artifact.contentSha256}
                </span>
              </a>
            ) : (
              <p
                className="m-0 rounded-md border border-warning/50 bg-warning/10 p-4 text-sm"
                key={format}
              >
                The stored {format} artifact is unavailable.
              </p>
            );
          })}
        </div>
      </section>

      <section aria-label="Narrative documents" className="border-b border-line py-6">
        <h2 className="m-0 text-xl font-semibold">Narrative documents</h2>
        <p className="mb-0 mt-2 text-sm leading-6 text-muted">
          Human-authored Word deliverables drafted over this frozen report. Each saved draft version
          is rendered server-side into an immutable DOCX artifact.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            className="rounded-md border border-line bg-surface px-4 py-2 text-sm font-semibold text-accent hover:border-accent"
            href={narrativeDocumentPath(
              matrix.data.projectId,
              matrix.data.requirementSetId,
              revision.id,
              'IMPLEMENTATION_GUIDE',
            )}
          >
            Implementation guide
          </Link>
          <Link
            className="rounded-md border border-line bg-surface px-4 py-2 text-sm font-semibold text-accent hover:border-accent"
            href={narrativeDocumentPath(
              matrix.data.projectId,
              matrix.data.requirementSetId,
              revision.id,
              'CLOSURE_ROADMAP',
            )}
          >
            Closure roadmap
          </Link>
        </div>
      </section>

      <section aria-label="Frozen requirement records" className="grid gap-3 py-6">
        <h2 className="m-0 text-xl font-semibold">Frozen requirement records</h2>
        <p className="mb-1 mt-0 text-sm text-muted">
          These values belong to this status report and do not update as later assessments change.
        </p>
        {revision.snapshot.requirements.map((requirement) => (
          <article className="rounded-md border border-line bg-surface p-4" key={requirement.id}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="m-0 font-mono text-xs uppercase tracking-[0.13em] text-accent">
                  {requirement.sourceTag}
                </p>
                <p className="mb-0 mt-2 whitespace-pre-wrap text-sm leading-6">
                  {requirement.verbatimText}
                </p>
              </div>
              <p className="m-0 font-mono text-xs uppercase tracking-[0.13em] text-muted">
                {assessmentLabel(requirement)}
              </p>
            </div>
            {requirement.assessment?.gap ? (
              <p className="mb-0 mt-3 text-sm text-muted">
                Gap: {requirement.assessment.gap.state.toLowerCase()} ·{' '}
                {requirement.assessment.gap.closureActions.length} closure action
                {requirement.assessment.gap.closureActions.length === 1 ? '' : 's'} recorded
              </p>
            ) : null}
          </article>
        ))}
      </section>
    </main>
  );
}

function StatusCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-line bg-surface px-4 py-3">
      <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">{label}</p>
      <p className="mb-0 mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}
