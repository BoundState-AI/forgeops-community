// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { ExtractionRunListQuerySchema } from '@forgeops/shared';

import { Mono, StateChip } from '../../components/cockpit/chip';
import { PageHeading, Panel, PanelHeader } from '../../components/cockpit/panel';
import { fetchExtractionRuns } from '../../lib/forgeops-api';
import { withSession } from '../../lib/session';

export const dynamic = 'force-dynamic';

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

export default async function ExtractionRunDirectoryPage({
  searchParams,
}: {
  readonly searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams) ?? {};
  const parsed = ExtractionRunListQuerySchema.safeParse({
    limit: Array.isArray(raw['limit']) ? raw['limit'][0] : raw['limit'],
    offset: Array.isArray(raw['offset']) ? raw['offset'][0] : raw['offset'],
  });
  const query = parsed.success ? parsed.data : ExtractionRunListQuerySchema.parse({});
  const page = await withSession((sessionToken) => fetchExtractionRuns(sessionToken, query));
  const previousOffset = Math.max(0, page.offset - page.limit);
  const nextOffset = page.offset + page.limit;

  return (
    <main style={{ padding: '16px 20px 40px', minHeight: '100%' }}>
      <PageHeading
        title="EXTRACTION RUNS"
        meta={`${page.total} durable run${page.total === 1 ? '' : 's'} · organization scoped`}
        right={
          <Link
            className="fo-btn fo-btn-primary"
            href="/tailoring"
            style={{ textDecoration: 'none' }}
          >
            Open requirements tailoring
          </Link>
        }
      />

      <Panel scrollX>
        <PanelHeader title="REQUIREMENT EXTRACTION HISTORY" meta="newest first · bounded read" />
        {page.items.length === 0 ? (
          <p style={{ margin: 0, padding: 16, color: 'var(--neutral)' }}>
            No extraction runs are visible. Run creation is API-controlled against a frozen
            canonical source; this page does not invent an empty success state.
          </p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 920 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--color-divider)' }}>
                {['RUN', 'STATE', 'RULE PACK', 'PROVIDER', 'REQUESTED', 'ACTION'].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    style={{
                      padding: '7px 12px',
                      textAlign: 'left',
                      font: '600 8.5px var(--mono)',
                      letterSpacing: '.1em',
                      color: 'var(--neutral)',
                    }}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.items.map((run) => (
                <tr key={run.id} style={{ borderBottom: '1px solid var(--color-divider)' }}>
                  <td style={{ padding: '9px 12px' }}>
                    <Mono>{run.id}</Mono>
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    <StateChip label={run.state} size="sm" />
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    {run.rulePack.name} <Mono>v{run.rulePack.version}</Mono>
                  </td>
                  <td style={{ padding: '9px 12px' }}>{run.providerKind}</td>
                  <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                    {dateLabel(run.createdAt)}
                  </td>
                  <td style={{ padding: '9px 12px' }}>
                    <Link
                      className="fo-btn fo-btn-secondary"
                      href={`/extraction-runs/${encodeURIComponent(run.id)}`}
                      style={{ textDecoration: 'none' }}
                    >
                      Open review
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <nav aria-label="Extraction run pages" style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        {page.offset > 0 ? (
          <Link
            className="fo-btn fo-btn-secondary"
            href={`/extraction-runs?limit=${page.limit}&offset=${previousOffset}`}
            style={{ textDecoration: 'none' }}
          >
            Previous
          </Link>
        ) : null}
        {page.hasMore ? (
          <Link
            className="fo-btn fo-btn-secondary"
            href={`/extraction-runs?limit=${page.limit}&offset=${nextOffset}`}
            style={{ textDecoration: 'none' }}
          >
            Next
          </Link>
        ) : null}
      </nav>
    </main>
  );
}
