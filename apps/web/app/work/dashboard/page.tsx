// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import type {
  ManagerWorkDashboard,
  OperationalAnalysisResult,
  PersonalWorkDashboard,
  WorkDashboardRecord,
} from '@forgeops/shared';

import {
  fetchManagerWorkDashboard,
  fetchOperationalAnalysis,
  fetchPersonalWorkDashboard,
  fetchPrincipal,
} from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

function dateLabel(value: string | null): string {
  return value ? new Date(value).toLocaleDateString() : 'No target date';
}

function RecordList({ records }: { records: readonly WorkDashboardRecord[] }) {
  if (records.length === 0) {
    return <p className="text-sm text-muted">No matching records.</p>;
  }

  return (
    <ul className="mt-3 grid gap-2" data-testid="dashboard-records">
      {records.map((record) => (
        <li key={record.id} className="rounded-sm border border-line/70 px-3 py-2">
          <Link className="block hover:text-accent" href={`/work/${encodeURIComponent(record.id)}`}>
            <span className="font-mono text-xs text-accent">{record.displayId}</span>{' '}
            <span className="font-medium">{record.title}</span>
            <span className="mt-1 block font-mono text-[0.66rem] uppercase tracking-[0.12em] text-muted">
              {record.state.toLowerCase().replace(/_/g, ' ')} · {record.priority ?? 'no priority'} ·{' '}
              {dateLabel(record.targetDate)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function MetricCards({ dashboard }: { dashboard: PersonalWorkDashboard | ManagerWorkDashboard }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="dashboard-metrics">
      {dashboard.metrics.map((metric) => (
        <section
          aria-labelledby={`dashboard-metric-${metric.key}`}
          className="rounded-md border border-line bg-surface p-4"
          id={`dashboard-metric-${metric.key}`}
          key={metric.key}
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold" id={`dashboard-metric-${metric.key}`}>
              {metric.label}
            </h2>
            <span className="font-mono text-2xl text-accent" data-testid={`metric-${metric.key}`}>
              {metric.count}
            </span>
          </div>
          <RecordList records={metric.records} />
          {metric.hasMore ? (
            <p className="mt-3 text-xs text-muted">
              Showing the first {metric.records.length} records.
            </p>
          ) : null}
        </section>
      ))}
    </div>
  );
}

function Groups({
  title,
  groups,
  hasMore,
}: {
  title: string;
  groups: ManagerWorkDashboard['workload'];
  hasMore: boolean;
}) {
  return (
    <section aria-labelledby={title.replaceAll(' ', '-').toLowerCase()}>
      <h2 className="mb-4 text-xl font-semibold" id={title.replaceAll(' ', '-').toLowerCase()}>
        {title}
      </h2>
      {groups.length === 0 ? (
        <p className="text-sm text-muted">No matching groups.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((group) => (
            <section className="rounded-md border border-line bg-surface p-4" key={group.key}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-medium">{group.label}</h3>
                <span className="font-mono text-accent">{group.count}</span>
              </div>
              <RecordList records={group.records} />
              {group.hasMore ? (
                <p className="mt-3 text-xs text-muted">
                  Showing the first {group.records.length} records.
                </p>
              ) : null}
            </section>
          ))}
        </div>
      )}
      {hasMore ? (
        <p className="mt-3 text-xs text-muted">Showing the first {groups.length} groups.</p>
      ) : null}
    </section>
  );
}

function ConflictLinks({ dashboard }: { dashboard: PersonalWorkDashboard | ManagerWorkDashboard }) {
  if (dashboard.priorityConflicts.length === 0) {
    return <p className="text-sm text-muted">No active priority conflicts are visible.</p>;
  }

  return (
    <ul className="grid gap-2" data-testid="dashboard-priority-conflicts">
      {dashboard.priorityConflicts.map((conflict) => (
        <li className="rounded-sm border border-line/70 px-3 py-2" key={conflict.id}>
          <Link className="hover:text-accent" href="/work#priority-conflicts-heading">
            <span className="font-mono text-xs text-accent">{conflict.id}</span>{' '}
            {conflict.items.map((item) => item.workItemDisplayId).join(' · ')}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function OperationalAnalysisSection({ analysis }: { analysis: OperationalAnalysisResult }) {
  if (analysis.availability !== 'READY') {
    return (
      <p className="text-sm text-muted" data-testid="operational-analysis-rebuilding">
        Operational analysis is temporarily unavailable.
      </p>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="operational-analysis">
      {analysis.metrics.map((metric) => (
        <section
          aria-labelledby={`analysis-metric-${metric.key}`}
          className="rounded-md border border-line bg-surface p-4"
          key={metric.key}
        >
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold" id={`analysis-metric-${metric.key}`}>
              {metric.label}
            </h3>
            <span
              className="font-mono text-2xl text-accent"
              data-testid={`analysis-metric-${metric.key}`}
            >
              {metric.count}
            </span>
          </div>
          <p className="mt-2 text-xs text-muted">{metric.summary}</p>
          {metric.sources.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No matching source records.</p>
          ) : (
            <ul className="mt-3 grid gap-2" data-testid={`analysis-sources-${metric.key}`}>
              {metric.sources.map((source) => (
                <li
                  key={`${source.recordKind}:${source.recordId}`}
                  className="rounded-sm border border-line/70 px-3 py-2"
                >
                  <Link className="block hover:text-accent" href={source.openPath}>
                    <span className="font-mono text-xs text-accent">{source.displayId}</span>{' '}
                    <span className="font-medium">{source.title}</span>
                    <span className="mt-1 block text-xs text-muted">{source.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {metric.hasMore ? (
            <p className="mt-3 text-xs text-muted">
              Showing the first {metric.sources.length} source records
              {metric.scanTruncated ? ' from a capped scan' : ''}.
            </p>
          ) : null}
        </section>
      ))}
    </div>
  );
}

export default async function WorkDashboardPage() {
  const { personal, manager, analysis, isManager } = await withSession(async (sessionToken) => {
    const principal = await fetchPrincipal(sessionToken);
    const personal = await fetchPersonalWorkDashboard(sessionToken);
    const isManager =
      principal.roleKeys.includes('FUNCTIONAL_MANAGER') ||
      principal.roleKeys.includes('PROGRAM_PROJECT_MANAGER');
    const manager = isManager ? await fetchManagerWorkDashboard(sessionToken) : null;
    const analysis = isManager ? await fetchOperationalAnalysis(sessionToken) : null;

    return { personal, manager, analysis, isManager };
  });

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/work">
            Work
          </Link>
          <Link className="text-muted hover:text-accent" href="/work/dashboard">
            Dashboard
          </Link>
          <Link className="text-muted hover:text-accent" href="/work/dependencies">
            Dependencies
          </Link>
          <Link className="text-muted hover:text-accent" href="/search">
            Search
          </Link>
          <Link className="text-muted hover:text-accent" href="/notifications">
            Notifications
          </Link>
        </nav>
        <div>
          <h1 className="mb-0 mt-1 text-4xl font-semibold tracking-[-0.04em]">Work dashboard</h1>
          <p className="mt-2 text-muted">
            Every number is a bounded, tenant-scoped read with a record drill-down.
          </p>
        </div>
      </header>

      <div className="mt-8 grid gap-10">
        <section aria-labelledby="personal-dashboard-heading">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-2xl font-semibold" id="personal-dashboard-heading">
              Your work
            </h2>
            <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
              read-only · refreshed {new Date(personal.generatedAt).toLocaleTimeString()}
            </span>
          </div>
          <MetricCards dashboard={personal} />
        </section>

        <section
          aria-labelledby="personal-conflicts-heading"
          className="rounded-md border border-line p-5"
        >
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="text-xl font-semibold" id="personal-conflicts-heading">
              Priority conflicts
            </h2>
            <Link
              className="text-sm text-accent hover:underline"
              href="/work#priority-conflicts-heading"
            >
              Open conflict queue
            </Link>
          </div>
          <ConflictLinks dashboard={personal} />
        </section>

        {isManager && manager ? (
          <section
            aria-labelledby="manager-dashboard-heading"
            className="grid gap-8 border-t border-line pt-8"
          >
            <div>
              <h2 className="text-2xl font-semibold" id="manager-dashboard-heading">
                Manager view
              </h2>
              <p className="mt-2 text-sm text-muted">
                Organization-scoped workload and flow signals.
              </p>
            </div>
            <MetricCards dashboard={manager} />
            <Groups
              groups={manager.workload}
              hasMore={manager.workloadHasMore}
              title="Team workload"
            />
            <Groups
              groups={manager.priorityDistribution}
              hasMore={manager.priorityDistributionHasMore}
              title="Priority distribution"
            />
            <Groups
              groups={manager.blockedByCause}
              hasMore={manager.blockedByCauseHasMore}
              title="Blocked by cause"
            />
            <section aria-labelledby="manager-conflicts-heading">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-xl font-semibold" id="manager-conflicts-heading">
                  Organization priority conflicts
                </h2>
                <Link
                  className="text-sm text-accent hover:underline"
                  href="/work#priority-conflicts-heading"
                >
                  Open conflict queue
                </Link>
              </div>
              <ConflictLinks dashboard={manager} />
            </section>
            {analysis ? (
              <section aria-labelledby="operational-analysis-heading" className="grid gap-4">
                <div>
                  <h2 className="text-xl font-semibold" id="operational-analysis-heading">
                    Operational analysis
                  </h2>
                  <p className="mt-2 text-sm text-muted">
                    §16.4 findings with openable source records. Counts are bounded to the
                    authorized scan.
                  </p>
                </div>
                <OperationalAnalysisSection analysis={analysis} />
              </section>
            ) : null}
          </section>
        ) : null}
      </div>
    </main>
  );
}
