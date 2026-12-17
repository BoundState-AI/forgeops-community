// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DecisionListQuerySchema, type Decision, type Person, type Risk } from '@forgeops/shared';

import { fetchDecisions, fetchDirectory, fetchRisks } from '../../../../lib/forgeops-api';
import { withSession } from '../../../../lib/session';
import { DecisionCreateForm } from './decision-create-form';
import { RiskCreateForm } from './risk-create-form';

export const dynamic = 'force-dynamic';

function governancePath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/governance`;
}

function decisionPath(projectId: string, decisionId: string): string {
  return `${governancePath(projectId)}/${encodeURIComponent(decisionId)}`;
}

function riskPath(projectId: string, riskId: string): string {
  return `${governancePath(projectId)}/risks/${encodeURIComponent(riskId)}`;
}

async function loadGovernance(projectId: string): Promise<{
  decisions: Decision[];
  risks: Risk[];
  people: Person[];
}> {
  return withSession(async (sessionToken) => {
    const [decisions, risks, directory] = await Promise.all([
      fetchDecisions(sessionToken, projectId),
      fetchRisks(sessionToken, projectId),
      fetchDirectory(sessionToken),
    ]);
    return { decisions, risks, people: directory.people };
  });
}

export default async function GovernanceListPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const parsed = DecisionListQuerySchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const { decisions, risks, people } = await loadGovernance(parsed.data.projectId);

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
            href={`/projects/${encodeURIComponent(parsed.data.projectId)}/tailoring`}
          >
            Tailoring
          </Link>
        </nav>
        <div className="flex items-end justify-between">
          <div>
            <h1 className="mb-0 mt-3 text-4xl font-semibold tracking-[-0.04em]">Governance</h1>
            <p className="mt-1 text-sm text-muted">
              Decisions, risks, and linked evidence for this project.
            </p>
          </div>
          <Link
            className="text-sm text-accent hover:underline"
            href={`/projects/${encodeURIComponent(parsed.data.projectId)}`}
          >
            Back to project
          </Link>
        </div>
      </header>

      <section className="py-8" id="decisions">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Decisions</h2>
          <span className="font-mono text-xs text-muted">{decisions.length} records</span>
        </div>

        {decisions.length === 0 ? (
          <p className="text-sm text-muted">No decisions recorded yet for this project.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line bg-surface">
            {decisions.map((d) => (
              <li key={d.id} className="px-4 py-3">
                <Link
                  className="font-semibold text-accent hover:underline"
                  href={decisionPath(parsed.data.projectId, d.id)}
                >
                  {d.displayId}
                </Link>
                <span className="ml-3 text-xs text-muted">
                  {new Date(d.createdAt).toISOString().slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-8">
          <h3 className="mb-3 text-lg font-semibold">Create decision</h3>
          <DecisionCreateForm projectId={parsed.data.projectId} people={people} />
        </div>
      </section>

      <section className="py-8 border-t border-line" id="risks">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Risks</h2>
          <span className="font-mono text-xs text-muted">{risks.length} records</span>
        </div>

        {risks.length === 0 ? (
          <p className="text-sm text-muted">No risks recorded yet for this project.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line bg-surface">
            {risks.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <Link
                  className="font-semibold text-accent hover:underline"
                  href={riskPath(parsed.data.projectId, r.id)}
                >
                  {r.displayId}
                </Link>
                <span className="ml-3 text-xs text-muted">
                  {new Date(r.createdAt).toISOString().slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-8">
          <h3 className="mb-3 text-lg font-semibold">Create risk (starts OPEN)</h3>
          <RiskCreateForm projectId={parsed.data.projectId} people={people} />
        </div>
      </section>
    </main>
  );
}
