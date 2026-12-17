// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { StateChip } from '../../../components/cockpit/chip';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { fetchEvidenceBundleRevisions, fetchEvidenceBundles } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

const GRID = 'minmax(220px, 1.2fr) 90px 130px minmax(200px, 1fr) 180px';

function shortHash(value: string): string {
  return `${value.slice(0, 12)}…${value.slice(-8)}`;
}

export default async function EvidenceBundlesPage() {
  const rows = await withSession(async (sessionToken) => {
    const bundles = await fetchEvidenceBundles(sessionToken);
    return Promise.all(
      bundles.map(async (bundle) => ({
        bundle,
        latest: (await fetchEvidenceBundleRevisions(sessionToken, bundle.id))[0] ?? null,
      })),
    );
  });

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="EVIDENCE BUNDLES"
        meta="versioned manifests · pinned members · explicit completeness"
      />
      <Panel scrollX>
        <PanelHeader title="LOGICAL BUNDLES" meta={`${rows.length} bundles`} />
        <div className="fo-row fo-row-head" style={{ gridTemplateColumns: GRID, gap: '0 12px' }}>
          <span>BUNDLE</span>
          <span>REVISION</span>
          <span>COMPLETENESS</span>
          <span>MANIFEST SHA-256</span>
          <span>SUBJECT LINK</span>
        </div>
        {rows.map(({ bundle, latest }) => (
          <div
            className="fo-row"
            key={bundle.id}
            style={{ gridTemplateColumns: GRID, gap: '0 12px' }}
          >
            <span className="fo-mono fo-truncate" title={bundle.id}>
              {bundle.id}
            </span>
            <span className="fo-mono">{latest?.revisionNumber ?? '—'}</span>
            <span>
              <StateChip label={latest?.completeness ?? 'NO REVISION'} size="sm" />
            </span>
            <span className="fo-mono" title={latest?.manifestSha256 ?? undefined}>
              {latest === null ? '—' : shortHash(latest.manifestSha256)}
            </span>
            <span className="fo-mono fo-truncate">
              {bundle.linkedRequirementId ?? bundle.linkedWorkItemId ?? 'UNLINKED'}
            </span>
          </div>
        ))}
        {rows.length === 0 ? (
          <p style={{ margin: 0, padding: 16, color: 'var(--neutral)' }}>
            No evidence bundles are visible to this organization.
          </p>
        ) : null}
      </Panel>
    </section>
  );
}
