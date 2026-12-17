// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TailoringRequirementSetListQuerySchema, type Gap } from '@forgeops/shared';

import { fetchTailoringGaps } from '../../../../../lib/forgeops-api';
import { withSession } from '../../../../../lib/session';

export const dynamic = 'force-dynamic';

function tailoringPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring`;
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

function stateLabel(gap: Gap): string {
  if (gap.state === 'SUPERSEDED') {
    return 'Superseded';
  }

  return gap.state === 'CLOSED' ? 'Closed' : 'Open';
}

/**
 * A project-level record of every durable gap. The matrix deliberately shows
 * only the current gap for a requirement; this page makes superseded records
 * and their successor links inspectable without reviving them for editing.
 */
export default async function TailoringGapHistoryPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const parsed = TailoringRequirementSetListQuerySchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const projectId = parsed.data.projectId;
  const gaps = await withSession((sessionToken) => fetchTailoringGaps(sessionToken, projectId));
  const successorByPredecessorId = new Map(
    gaps.flatMap((gap) => (gap.supersedesGapId ? [[gap.supersedesGapId, gap] as const] : [])),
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
          <Link className="text-muted hover:text-accent" href={tailoringPath(projectId)}>
            Tailoring matrix
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-warning">
            Requirements tailoring
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">Gap history</h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Every durable gap for this project, including closed and superseded conditions. A
            superseded record stays visible as history and cannot be edited or re-opened here.
          </p>
        </div>
      </header>

      <section aria-label="Durable gap history" className="grid gap-3 py-8">
        {gaps.map((gap) => {
          const successor = successorByPredecessorId.get(gap.id);

          return (
            <article className="rounded-md border border-line bg-surface p-5" key={gap.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="m-0 max-w-4xl whitespace-pre-wrap text-sm leading-6">
                  {gap.condition}
                </p>
                <p className="m-0 rounded-md border border-warning/50 px-2 py-1 font-mono text-xs uppercase tracking-[0.12em] text-warning">
                  {stateLabel(gap)}
                </p>
              </div>

              <dl className="mt-5 grid gap-x-5 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
                <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">Gap ID</dt>
                <dd className="m-0 break-all">
                  <code>{gap.id}</code>
                </dd>
                <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  Requirement ID
                </dt>
                <dd className="m-0 break-all">
                  <code>{gap.sourceRequirementId}</code>
                </dd>
                <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  Assessment ID
                </dt>
                <dd className="m-0 break-all">
                  <code>{gap.tailoringAssessmentId}</code>
                </dd>
                <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  Recorded
                </dt>
                <dd className="m-0">{displayDate(gap.createdAt)} UTC</dd>

                {gap.state === 'SUPERSEDED' ? (
                  <>
                    <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                      Superseded
                    </dt>
                    <dd className="m-0">{displayDate(gap.supersededAt)} UTC</dd>
                    <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                      Successor gap
                    </dt>
                    <dd className="m-0 break-all">
                      {successor ? <code>{successor.id}</code> : 'No successor gap was recorded.'}
                    </dd>
                  </>
                ) : null}

                {gap.supersedesGapId ? (
                  <>
                    <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                      Supersedes gap
                    </dt>
                    <dd className="m-0 break-all">
                      <code>{gap.supersedesGapId}</code>
                    </dd>
                  </>
                ) : null}

                {gap.state === 'CLOSED' ? (
                  <>
                    <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                      Closed
                    </dt>
                    <dd className="m-0">{displayDate(gap.closedAt)} UTC</dd>
                    <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                      Closure rationale
                    </dt>
                    <dd className="m-0 whitespace-pre-wrap">{gap.closureRationale}</dd>
                  </>
                ) : null}

                <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  External acceptance
                </dt>
                <dd className="m-0">
                  {gap.requiresExternalAcceptance
                    ? gap.externalAcceptanceReference
                      ? `${gap.externalAcceptanceReference} at ${displayDate(gap.externalAcceptedAt)} UTC`
                      : 'Required before closure'
                    : 'Not required'}
                </dd>
                <dt className="font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  Closure actions
                </dt>
                <dd className="m-0">
                  {gap.closureActions.length === 0
                    ? 'None recorded'
                    : gap.closureActions.map((action) => (
                        <span className="mr-3 inline-block break-all" key={action.id}>
                          {action.linkType.replaceAll('_', ' ')}: <code>{action.workItemId}</code>
                        </span>
                      ))}
                </dd>
              </dl>
            </article>
          );
        })}

        {gaps.length === 0 ? (
          <p className="m-0 rounded-md border border-line bg-surface px-5 py-4 text-sm text-muted">
            No durable gaps have been recorded for this project.
          </p>
        ) : null}
      </section>

      <footer className="border-t border-line py-5 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted">
        Gap history is tenant-scoped and immutable
      </footer>
    </main>
  );
}
