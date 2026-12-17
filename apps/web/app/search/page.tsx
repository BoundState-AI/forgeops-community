// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import {
  PriorityClassSchema,
  SearchModeSchema,
  SearchQuerySchema,
  WorkItemStateSchema,
  WorkItemTypeSchema,
  type SearchQuery,
} from '@forgeops/shared';

import { fetchProgramPortfolio, searchWork } from '../../lib/forgeops-api';
import { withSession } from '../../lib/session';

export const dynamic = 'force-dynamic';

function singleParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = params[key];
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate?.trim() || undefined;
}

function queryForParams(params: Record<string, string | string[] | undefined>): unknown {
  return {
    q: singleParam(params, 'q'),
    mode: singleParam(params, 'mode'),
    projectId: singleParam(params, 'projectId'),
    state: singleParam(params, 'state'),
    type: singleParam(params, 'type'),
    priority: singleParam(params, 'priority'),
    ownerPersonId: singleParam(params, 'ownerPersonId'),
    requesterPersonId: singleParam(params, 'requesterPersonId'),
    limit: singleParam(params, 'limit'),
    offset: singleParam(params, 'offset') ?? '0',
  };
}

function searchHref(query: SearchQuery, offset: number): string {
  const params = new URLSearchParams();
  params.set('q', query.q);
  params.set('mode', query.mode);
  if (query.projectId) params.set('projectId', query.projectId);
  if (query.state) params.set('state', query.state);
  if (query.type) params.set('type', query.type);
  if (query.priority) params.set('priority', query.priority);
  if (query.ownerPersonId) params.set('ownerPersonId', query.ownerPersonId);
  if (query.requesterPersonId) params.set('requesterPersonId', query.requesterPersonId);
  params.set('limit', String(query.limit));
  params.set('offset', String(offset));
  return `/search?${params.toString()}`;
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = (await searchParams) ?? {};
  const parsedQuery = SearchQuerySchema.safeParse(queryForParams(params));

  const { portfolio, result } = await withSession(async (sessionToken) => {
    const portfolio = await fetchProgramPortfolio(sessionToken);
    const result = parsedQuery.success ? await searchWork(sessionToken, parsedQuery.data) : null;
    return { portfolio, result };
  });

  const projects = portfolio.programs.flatMap((program) =>
    program.projects.map((project) => ({ id: project.id, name: project.name })),
  );
  const q = singleParam(params, 'q') ?? '';

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/work">
            Work
          </Link>
          <Link className="text-muted hover:text-accent" href="/search">
            Search
          </Link>
          <Link className="text-muted hover:text-accent" href="/work/dashboard">
            Dashboard
          </Link>
          <Link className="text-muted hover:text-accent" href="/notifications">
            Notifications
          </Link>
        </nav>
        <div>
          <h1 className="mb-0 mt-1 text-4xl font-semibold tracking-[-0.04em]">Search</h1>
          <p className="mt-2 text-muted">
            Find governed work by context, then open the authoritative record.
          </p>
        </div>
      </header>

      <form className="mt-8 grid gap-4 rounded-md border border-line bg-surface p-5" method="get">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_12rem]">
          <label className="grid gap-2 text-sm font-semibold" htmlFor="search-query">
            Search terms
            <input
              autoComplete="off"
              className="min-h-11 rounded-sm border border-line bg-transparent px-3 font-normal outline-none focus:border-accent"
              defaultValue={q}
              id="search-query"
              name="q"
              placeholder="e.g. qualification evidence"
              required
              type="search"
            />
          </label>
          <label className="grid gap-2 text-sm font-semibold" htmlFor="search-mode">
            Match mode
            <select
              className="min-h-11 rounded-sm border border-line bg-transparent px-3 font-normal"
              defaultValue={singleParam(params, 'mode') ?? 'KEYWORD'}
              id="search-mode"
              name="mode"
            >
              {SearchModeSchema.options.map((mode) => (
                <option key={mode} value={mode}>
                  {mode === 'PHRASE' ? 'Exact phrase' : 'Keyword'}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-2 text-sm font-semibold" htmlFor="search-project">
            Project
            <select
              className="min-h-11 rounded-sm border border-line bg-transparent px-3 font-normal"
              defaultValue={singleParam(params, 'projectId') ?? ''}
              id="search-project"
              name="projectId"
            >
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-semibold" htmlFor="search-state">
            State
            <select
              className="min-h-11 rounded-sm border border-line bg-transparent px-3 font-normal"
              defaultValue={singleParam(params, 'state') ?? ''}
              id="search-state"
              name="state"
            >
              <option value="">All states</option>
              {WorkItemStateSchema.options.map((state) => (
                <option key={state} value={state}>
                  {state.replace(/_/gu, ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-semibold" htmlFor="search-type">
            Work type
            <select
              className="min-h-11 rounded-sm border border-line bg-transparent px-3 font-normal"
              defaultValue={singleParam(params, 'type') ?? ''}
              id="search-type"
              name="type"
            >
              <option value="">All types</option>
              {WorkItemTypeSchema.options.map((type) => (
                <option key={type} value={type}>
                  {type.replace(/_/gu, ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-semibold" htmlFor="search-priority">
            Priority
            <select
              className="min-h-11 rounded-sm border border-line bg-transparent px-3 font-normal"
              defaultValue={singleParam(params, 'priority') ?? ''}
              id="search-priority"
              name="priority"
            >
              <option value="">All priorities</option>
              {PriorityClassSchema.options.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            className="min-h-11 rounded-sm bg-accent px-5 font-semibold text-accent-foreground hover:brightness-110"
            type="submit"
          >
            Search work
          </button>
          {parsedQuery.success ? (
            <Link className="text-sm text-muted hover:text-accent" href="/search">
              Clear filters
            </Link>
          ) : null}
        </div>
      </form>

      {!parsedQuery.success && q ? (
        <p
          className="mt-6 rounded-md border border-danger/40 bg-danger/10 px-4 py-3 text-sm"
          role="alert"
        >
          Enter a valid search query and try again.
        </p>
      ) : null}

      {result && parsedQuery.success ? (
        <section aria-labelledby="search-results-heading" className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-2xl font-semibold" id="search-results-heading">
              Results
            </h2>
            <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
              {result.total} match{result.total === 1 ? '' : 'es'} ·{' '}
              {result.indexStatus.toLowerCase()}
            </span>
          </div>

          {result.indexStatus === 'REBUILDING' ? (
            <p
              className="mt-4 rounded-md border border-accent/40 bg-accent/10 px-4 py-3 text-sm"
              data-testid="search-index-rebuilding"
              role="status"
            >
              Search is temporarily unavailable while its permission index rebuilds. No partial
              results are shown.
            </p>
          ) : result.items.length === 0 ? (
            <p className="mt-4 text-muted" data-testid="search-empty">
              No governed work matched those terms.
            </p>
          ) : (
            <ul className="mt-4 grid gap-3" data-testid="search-results">
              {result.items.map((item) => (
                <li className="rounded-md border border-line bg-surface p-4" key={item.id}>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-mono text-xs text-accent">{item.displayId}</span>
                    <Link
                      className="font-semibold hover:text-accent"
                      href={`/work/${encodeURIComponent(item.id)}`}
                    >
                      {item.title}
                    </Link>
                  </div>
                  <p className="mt-2 text-sm text-muted">{item.snippet}</p>
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.66rem] uppercase tracking-[0.12em] text-muted">
                    <span>{item.projectName}</span>
                    <span>{item.type.replace(/_/gu, ' ')}</span>
                    <span>{item.state.replace(/_/gu, ' ')}</span>
                    <span>{item.priority ?? 'unprioritized'}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}

          {result.total > 0 ? (
            <nav aria-label="Search result pages" className="mt-5 flex flex-wrap gap-3 text-sm">
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                {result.offset + 1}–{result.offset + result.items.length} of {result.total}
              </span>
              {result.offset > 0 ? (
                <Link
                  className="rounded-md border border-line px-3 py-1 hover:border-accent"
                  href={searchHref(parsedQuery.data, Math.max(0, result.offset - result.limit))}
                >
                  Previous
                </Link>
              ) : null}
              {result.hasMore ? (
                <Link
                  className="rounded-md border border-line px-3 py-1 hover:border-accent"
                  href={searchHref(parsedQuery.data, result.offset + result.limit)}
                >
                  Next
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
