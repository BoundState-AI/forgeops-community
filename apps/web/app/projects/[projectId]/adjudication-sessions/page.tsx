// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  TailoringRequirementSetListQuerySchema,
  type AdjudicationSessionCandidate,
} from '@forgeops/shared';

import {
  fetchAdjudicationSessionCandidates,
  fetchAdjudicationSessions,
} from '../../../../lib/adjudication-api';
import { fetchPrincipal } from '../../../../lib/forgeops-api';
import { withSession } from '../../../../lib/session';
import { StartAdjudicationSessionForm } from './start-session-form';

export const dynamic = 'force-dynamic';

function tailoringPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring`;
}

function sessionPath(projectId: string, sessionId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/adjudication-sessions/${encodeURIComponent(sessionId)}`;
}

function humanize(value: string): string {
  return value.toLowerCase().replaceAll('_', ' ');
}

function openedOn(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

/**
 * Session creation starts from an immutable-pack configured, currently
 * unassessed source selector, never a copied requirement sentence. The server
 * owns the scope decision; this list only makes that selector reachable.
 */
async function loadProjectSessions(projectId: string): Promise<{
  sessions: Awaited<ReturnType<typeof fetchAdjudicationSessions>>;
  candidates: AdjudicationSessionCandidate[];
  canAdjudicate: boolean;
}> {
  return withSession(async (sessionToken) => {
    const [sessions, candidates, principal] = await Promise.all([
      fetchAdjudicationSessions(sessionToken, projectId),
      fetchAdjudicationSessionCandidates(sessionToken, projectId),
      fetchPrincipal(sessionToken),
    ]);

    return {
      sessions,
      candidates,
      canAdjudicate:
        principal.roleKeys.includes('ENGINEER') || principal.roleKeys.includes('QUALITY_ENGINEER'),
    };
  });
}

export default async function AdjudicationSessionListPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const selection = TailoringRequirementSetListQuerySchema.safeParse(await params);

  if (!selection.success) {
    notFound();
  }

  const { sessions, candidates, canAdjudicate } = await loadProjectSessions(
    selection.data.projectId,
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[80rem] px-5 py-6 sm:px-8 lg:px-12">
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
            href={tailoringPath(selection.data.projectId)}
          >
            Tailor requirements
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Controlled adjudication
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">
            Adjudication sessions
          </h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            A separate workbench for documented human adjudication. Its judgments do not write to
            the legacy tailoring matrix, and an advisor recommendation is never authoritative.
          </p>
        </div>
      </header>

      <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
        <section aria-labelledby="start-adjudication-heading">
          <h2 className="m-0 text-xl font-semibold" id="start-adjudication-heading">
            Start a synthetic session
          </h2>
          <div className="mt-4 rounded-md border border-line bg-surface p-5">
            {canAdjudicate ? (
              <StartAdjudicationSessionForm
                candidates={candidates}
                projectId={selection.data.projectId}
              />
            ) : (
              <p className="m-0 text-sm text-muted">
                You have read-only access to adjudication sessions. Only an engineer or quality
                engineer can start one.
              </p>
            )}
          </div>
        </section>

        <section aria-labelledby="existing-adjudication-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="m-0 text-xl font-semibold" id="existing-adjudication-heading">
              Existing sessions
            </h2>
            <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
              {sessions.length} visible
            </span>
          </div>

          <div className="mt-4 grid gap-3">
            {sessions.map((item) => (
              <article
                className="flex flex-col gap-4 rounded-md border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between"
                key={item.session.id}
              >
                <div>
                  <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-accent">
                    {item.sourceTag}
                  </p>
                  <p className="mb-0 mt-2 text-sm text-muted">
                    Updated {openedOn(item.updatedAt)} · {humanize(item.status)}
                  </p>
                </div>
                <Link
                  className="w-fit rounded-md border border-line px-4 py-2 text-sm font-semibold text-accent hover:border-accent"
                  href={sessionPath(selection.data.projectId, item.session.id)}
                >
                  Open workbench
                </Link>
              </article>
            ))}

            {sessions.length === 0 ? (
              <p className="m-0 rounded-md border border-line bg-surface px-5 py-4 text-sm text-muted">
                No adjudication sessions have been opened for this project.
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}
