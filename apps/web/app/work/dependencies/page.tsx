// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';

import {
  fetchProgramPortfolio,
  fetchProjectWorkItems,
  fetchWorkItemDependencies,
} from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

function label(value: string): string {
  return value.toLowerCase().replaceAll('_', ' ');
}

export default async function WorkDependenciesPage() {
  const { rows } = await withSession(async (sessionToken) => {
    const portfolio = await fetchProgramPortfolio(sessionToken);
    const project = portfolio.programs.flatMap((program) => program.projects)[0];

    if (!project) {
      return { rows: [] };
    }

    const items = await fetchProjectWorkItems(sessionToken, project.id);
    const bounded = items.slice(0, 25);
    const dependencies = await Promise.all(
      bounded.map(async (item) => ({
        item,
        dependencyList: await fetchWorkItemDependencies(sessionToken, item.id),
      })),
    );

    return {
      rows: dependencies.filter(
        ({ dependencyList }) =>
          dependencyList.incoming.length > 0 || dependencyList.outgoing.length > 0,
      ),
    };
  });

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-4 border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/work">
            Work queue
          </Link>
        </nav>
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-accent">M1.4</p>
          <h1 className="mb-0 mt-1 text-4xl font-semibold tracking-[-0.04em]">Dependencies</h1>
          <p className="mt-2 max-w-2xl text-muted">
            Directed prerequisites are evaluated by the API. An open predecessor keeps work out of
            Ready; this view is read-only evidence of the graph.
          </p>
        </div>
      </header>

      <section aria-labelledby="dependency-heading" className="mt-8">
        <h2 className="mb-4 text-xl font-semibold" id="dependency-heading">
          Active dependency edges{' '}
          <span className="font-mono text-sm text-muted" data-testid="dependency-total">
            {rows.length}
          </span>
        </h2>

        {rows.length === 0 ? (
          <p className="text-muted" data-testid="dependency-empty">
            No dependency edges are recorded for the pilot project.
          </p>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2" data-testid="dependency-list">
            {rows.map(({ item, dependencyList }) => (
              <li className="rounded-md border border-line bg-surface p-4" key={item.id}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-mono text-xs text-accent">{item.displayId}</span>
                  <span className="font-medium">{item.title}</span>
                </div>
                <p className="mt-2 text-sm text-muted">
                  {label(item.state)} · incoming {dependencyList.incoming.length} · outgoing{' '}
                  {dependencyList.outgoing.length}
                </p>
                <ul
                  className="mt-4 flex flex-col gap-2 font-mono text-xs"
                  data-testid={`dependencies-${item.id}`}
                >
                  {[...dependencyList.incoming, ...dependencyList.outgoing].map((dependency) => {
                    const incoming = dependency.successorWorkItemId === item.id;
                    const otherDisplayId = incoming
                      ? dependency.predecessorDisplayId
                      : dependency.successorDisplayId;

                    return (
                      <li className="flex flex-wrap items-center gap-2" key={dependency.id}>
                        <span
                          className={
                            dependency.status === 'SATISFIED' ? 'text-accent' : 'text-danger'
                          }
                        >
                          {dependency.status === 'SATISFIED' ? 'satisfied' : 'open'}
                        </span>
                        <span>{incoming ? '←' : '→'}</span>
                        <span>{otherDisplayId}</span>
                        <span className="uppercase tracking-[0.12em] text-muted">
                          {label(dependency.type)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
