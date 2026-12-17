// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  TailoringMatrixQuerySchema,
  TRACE_GAP_CODES,
  type MatrixRow,
  type TraceabilityReportListItem,
} from '@forgeops/shared';

import {
  fetchTailoringMatrix,
  fetchTraceabilityGaps,
  fetchTraceabilityReports,
} from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';
import { CaptureTraceReportForm } from './capture-trace-report-form';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function traceabilityPath(projectId: string, requirementSetId: string): string {
  return `${matrixPath(projectId, requirementSetId)}/traceability`;
}

function traceDetailPath(
  projectId: string,
  requirementSetId: string,
  sourceRequirementId: string,
): string {
  return `${traceabilityPath(projectId, requirementSetId)}/${encodeURIComponent(sourceRequirementId)}`;
}

function artifactPath(reportId: string, format: 'CSV' | 'XLSX'): string {
  return `/api/traceability/reports/${encodeURIComponent(reportId)}/artifacts/${format}`;
}

const GAP_LABELS: Record<string, string> = {
  MISSING_OWNER: 'Missing owner',
  MISSING_METHOD: 'Missing method',
  MISSING_RESULT: 'Missing result',
  MISSING_EVIDENCE: 'Missing evidence',
};

function filterLabel(code: string): string {
  return GAP_LABELS[code] ?? code;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(value));
}

export default async function TraceabilityListPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; requirementSetId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parsed = TailoringMatrixQuerySchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const query = parsed.data;
  const search = (await searchParams) ?? {};
  const rawFilter = Array.isArray(search.filter) ? search.filter[0] : search.filter;
  const activeFilter = TRACE_GAP_CODES.includes(rawFilter as never)
    ? (rawFilter as (typeof TRACE_GAP_CODES)[number])
    : null;

  const { rows, gapSummary, reports } = await withSession(async (sessionToken) => {
    const [rows, gapSummary, reports] = await Promise.all([
      fetchTailoringMatrix(sessionToken, query),
      fetchTraceabilityGaps(sessionToken, query),
      fetchTraceabilityReports(sessionToken, query),
    ]);
    return { rows, gapSummary, reports };
  });

  const filteredRows: MatrixRow[] = activeFilter
    ? rows.filter((row) =>
        gapSummary.byCode[activeFilter]?.requirementIds.includes(row.requirement.id),
      )
    : rows;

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
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">Traceability</h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Deterministic chains from source wording through implementation, verification, evidence,
            and decisions. Gaps are derived for APPLICABLE requirements only. Captured reports are
            immutable.
          </p>
        </div>
      </header>

      <section className="border-b border-line py-5" aria-label="Gap summary">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Gap counts (APPLICABLE rows only)
        </p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Gap filters">
          <Link
            className={
              activeFilter === null
                ? 'rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-[#08100e]'
                : 'rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent'
            }
            href={traceabilityPath(query.projectId, query.requirementSetId)}
          >
            All ({gapSummary.totalRequirements})
          </Link>
          {TRACE_GAP_CODES.map((code) => {
            const count = gapSummary.byCode[code]?.count ?? 0;
            const href = `${traceabilityPath(query.projectId, query.requirementSetId)}?filter=${encodeURIComponent(code)}`;
            const selected = activeFilter === code;
            return (
              <Link
                key={code}
                className={
                  selected
                    ? 'rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-[#08100e]'
                    : 'rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent'
                }
                href={href}
              >
                {filterLabel(code)} ({count})
              </Link>
            );
          })}
        </div>
      </section>

      <section className="py-5" aria-label="Capture traceability report">
        <CaptureTraceReportForm
          projectId={query.projectId}
          requirementSetId={query.requirementSetId}
        />
      </section>

      {reports.length > 0 ? (
        <section className="border-b border-line py-4" aria-label="Captured reports">
          <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Captured reports
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {reports.map((report: TraceabilityReportListItem) => (
              <li key={report.id} className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs text-muted">
                  {formatDate(report.capturedAt)}
                </span>
                <span>{report.rowCount} rows</span>
                <a className="text-accent hover:underline" href={artifactPath(report.id, 'CSV')}>
                  CSV
                </a>
                <a className="text-accent hover:underline" href={artifactPath(report.id, 'XLSX')}>
                  XLSX
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="py-8" aria-label="Traceability rows">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left font-mono text-xs uppercase tracking-[0.14em] text-muted">
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">Verbatim</th>
                <th className="px-3 py-2">Gaps</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td className="px-3 py-4 text-muted" colSpan={4}>
                    No requirements match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row: MatrixRow) => {
                  const gapCodes = TRACE_GAP_CODES.filter((code) =>
                    gapSummary.byCode[code]?.requirementIds.includes(row.requirement.id),
                  );
                  return (
                    <tr key={row.requirement.id} className="border-b border-line align-top">
                      <td className="px-3 py-3 font-mono text-xs text-accent">
                        {row.requirement.sourceTag}
                        {row.requirement.locator.section
                          ? ` §${row.requirement.locator.section}`
                          : ''}
                        {row.requirement.locator.page ? ` p.${row.requirement.locator.page}` : ''}
                      </td>
                      <td className="px-3 py-3 text-sm">
                        <span className="line-clamp-3 whitespace-pre-wrap text-foreground">
                          {row.requirement.verbatimText}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {gapCodes.length === 0 ? (
                          <span className="text-xs text-muted">—</span>
                        ) : (
                          <span className="flex flex-wrap gap-1">
                            {gapCodes.map((code) => (
                              <span
                                key={code}
                                className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-warning"
                              >
                                {code}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <Link
                          className="text-sm font-semibold text-accent hover:underline"
                          href={traceDetailPath(
                            query.projectId,
                            query.requirementSetId,
                            row.requirement.id,
                          )}
                        >
                          View trace
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="border-t border-line py-5 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted">
        Trace data is computed from authoritative services. Unverified or retracted evidence does
        not close gaps.
      </footer>
    </main>
  );
}
