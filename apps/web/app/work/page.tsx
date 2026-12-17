// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import {
  PriorityClassSchema,
  WorkItemDisplayIdSchema,
  WorkItemQuerySchema,
  WorkItemTypeSchema,
} from '@forgeops/shared';

import {
  fetchDirectory,
  fetchPriorityConflicts,
  fetchPrincipal,
  fetchProgramPortfolio,
  fetchWorkItemQueue,
} from '../../lib/forgeops-api';
import { withSession } from '../../lib/session';
import { QuickEntryForm } from './quick-entry-form';
import { TriageForm } from './triage-form';
import { PriorityConflictCard } from './priority-conflict-card';

export const dynamic = 'force-dynamic';

/**
 * The queue is bounded, so it needs a way to reach past the first page. Without
 * one the total said 26 while only 25 items had a form, and the twenty-sixth
 * could not be triaged until something ahead of it left the queue — a bounded
 * read turned into an unreachable one.
 *
 * Offset paging rather than a cursor, deliberately: the queue is ordered
 * oldest-first so the backlog cannot starve (§34 aging), and triaging an item
 * removes it, which shifts later pages *towards* page one. Nothing is skipped
 * by that shift; an item can only become more visible. A cursor would be the
 * right answer for an append-heavy feed, and this is a drain-heavy queue.
 */
export default async function WorkPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = (await searchParams) ?? {};
  const rawOffset = Array.isArray(params['offset']) ? params['offset'][0] : params['offset'];
  const requestedOffset = WorkItemQuerySchema.safeParse({ offset: rawOffset ?? 0 });
  const offset = requestedOffset.success ? requestedOffset.data.offset : 0;

  // A triaged item leaves the queue, so its confirmation cannot live in the row
  // that just disappeared. Validated rather than echoed: this value is rendered,
  // and it arrives from the query string.
  const rawTriaged = Array.isArray(params['triaged']) ? params['triaged'][0] : params['triaged'];
  const triagedDisplayId = WorkItemDisplayIdSchema.safeParse(rawTriaged).data;

  const { principal, portfolio, queue, directory, priorityConflicts } = await withSession(
    async (sessionToken) => {
      const [principal, portfolio, queue, directory, priorityConflicts] = await Promise.all([
        fetchPrincipal(sessionToken),
        fetchProgramPortfolio(sessionToken),
        fetchWorkItemQueue(sessionToken, { awaitingTriage: true, offset }),
        fetchDirectory(sessionToken),
        fetchPriorityConflicts(sessionToken),
      ]);

      return { principal, portfolio, queue, directory, priorityConflicts };
    },
  );

  const rangeStart = queue.total === 0 ? 0 : queue.offset + 1;
  const rangeEnd = queue.offset + queue.items.length;
  const previousOffset = Math.max(0, queue.offset - queue.limit);
  const nextOffset = queue.offset + queue.limit;
  const hasPrevious = queue.offset > 0;
  const hasNext = nextOffset < queue.total;

  const people = directory.people.map((person) => ({
    id: person.id,
    displayName: person.displayName,
  }));

  const projects = portfolio.programs.flatMap((program) =>
    program.projects.map((project) => ({ id: project.id, name: project.name })),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/directory">
            Directory
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <Link className="text-muted hover:text-accent" href="/work/dependencies">
            Dependencies
          </Link>
          <Link className="text-muted hover:text-accent" href="/work/dashboard">
            Dashboard
          </Link>
          <Link className="text-muted hover:text-accent" href="/search">
            Search
          </Link>
          <Link className="text-muted hover:text-accent" href="/notifications">
            Notifications
          </Link>
        </nav>
        <div>
          <h1 className="mb-0 mt-1 text-4xl font-semibold tracking-[-0.04em]">Work</h1>
          <p className="mt-2 text-muted">
            File something in under a minute, then triage what is waiting.
          </p>
        </div>
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <section aria-labelledby="quick-entry-heading">
          <h2 className="mb-4 text-xl font-semibold" id="quick-entry-heading">
            Quick entry
          </h2>
          <QuickEntryForm
            priorities={PriorityClassSchema.options}
            projects={projects}
            requesterName={principal.displayName}
            types={WorkItemTypeSchema.options}
          />
        </section>

        <section aria-labelledby="priority-conflicts-heading" className="lg:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="mb-4 text-xl font-semibold" id="priority-conflicts-heading">
              Competing priorities{' '}
              <span className="font-mono text-sm text-muted" data-testid="priority-conflict-total">
                {priorityConflicts.length}
              </span>
            </h2>
            <p className="text-sm text-muted">
              Active work for one person is compared across requesters and routed to a manager.
            </p>
          </div>
          {priorityConflicts.length === 0 ? (
            <p className="text-muted" data-testid="priority-conflict-empty">
              No competing priorities are waiting for a decision.
            </p>
          ) : (
            <ul className="flex flex-col gap-3" data-testid="priority-conflict-queue">
              {priorityConflicts.map((conflict) => (
                <PriorityConflictCard
                  canResolve={
                    conflict.executionHolderPersonId !== principal.personId &&
                    (conflict.managerPersonId === principal.personId ||
                      principal.roleKeys.includes('FUNCTIONAL_MANAGER'))
                  }
                  conflict={conflict}
                  key={conflict.id}
                />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="triage-heading">
          <h2 className="mb-4 text-xl font-semibold" id="triage-heading">
            Awaiting triage{' '}
            <span className="font-mono text-sm text-muted" data-testid="triage-total">
              {queue.total}
            </span>
          </h2>

          {triagedDisplayId ? (
            <p
              className="mb-4 rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-sm"
              data-testid={`triage-complete-${triagedDisplayId}`}
              role="status"
            >
              <strong>{triagedDisplayId}</strong> is triaged, and has left the queue.
            </p>
          ) : null}

          {queue.items.length === 0 ? (
            <p className="text-muted">
              Nothing is waiting. Everything filed has an owner and a priority.
            </p>
          ) : (
            <ul className="flex flex-col gap-3" data-testid="triage-queue">
              {queue.items.map((item) => (
                <li className="rounded-md border border-line bg-surface px-4 py-3" key={item.id}>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-mono text-xs text-accent">{item.displayId}</span>
                    <span className="font-medium">{item.title}</span>
                  </div>
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs uppercase tracking-[0.14em] text-muted">
                    <span>{item.state.toLowerCase().replace(/_/g, ' ')}</span>
                    <span>
                      owner{' '}
                      {item.accountableOwnerPersonId ? (
                        'assigned'
                      ) : (
                        <strong className="text-danger">missing</strong>
                      )}
                    </span>
                    <span>
                      requester urgency{' '}
                      {item.requesterUrgency ?? (
                        <strong className="text-danger">not recorded</strong>
                      )}
                    </span>
                    <span>
                      priority {item.priority ?? <strong className="text-danger">missing</strong>}
                    </span>
                  </p>
                  <TriageForm
                    item={item}
                    offset={queue.offset}
                    people={people}
                    priorities={PriorityClassSchema.options}
                    canAssignCriticalPriority={principal.roleKeys.includes('FUNCTIONAL_MANAGER')}
                  />
                </li>
              ))}
            </ul>
          )}

          {queue.total > 0 ? (
            <nav
              aria-label="Triage queue pages"
              className="mt-4 flex flex-wrap items-center gap-3 text-sm"
            >
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
                <span data-testid="triage-range">
                  {rangeStart}–{rangeEnd}
                </span>{' '}
                of {queue.total}
              </span>
              {hasPrevious ? (
                <Link
                  className="rounded-md border border-line px-3 py-1 hover:border-accent"
                  data-testid="triage-previous"
                  href={`/work?offset=${String(previousOffset)}`}
                >
                  Previous
                </Link>
              ) : null}
              {hasNext ? (
                <Link
                  className="rounded-md border border-line px-3 py-1 hover:border-accent"
                  data-testid="triage-next"
                  href={`/work?offset=${String(nextOffset)}`}
                >
                  Next
                </Link>
              ) : null}
            </nav>
          ) : null}

          <p className="mt-4 text-sm text-muted">
            An item cannot leave triage until it has both an owner and a priority — the server
            refuses the transition, not the form.
          </p>
        </section>
      </div>
    </main>
  );
}
