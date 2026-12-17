// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { StateChip } from '../../../components/cockpit/chip';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { fetchOwnedBaselines } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

const GRID = 'minmax(210px, 1.2fr) 140px minmax(210px, 1fr) minmax(210px, 1fr) 190px 112px';

function shortHash(value: string): string {
  return `${value.slice(0, 12)}…${value.slice(-8)}`;
}

export default async function BaselinesPage() {
  const baselines = await withSession((sessionToken) => fetchOwnedBaselines(sessionToken));

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="BASELINES"
        meta="immutable snapshots · deterministic hashes · bounded impact"
      />
      <Panel scrollX>
        <PanelHeader title="OWNED BASELINES" meta={`${baselines.length} records`} />
        <div className="fo-row fo-row-head" style={{ gridTemplateColumns: GRID, gap: '0 12px' }}>
          <span>BASELINE</span>
          <span>PURPOSE</span>
          <span>PROJECT</span>
          <span>REQUIREMENT SET</span>
          <span>SNAPSHOT SHA-256</span>
          <span>CAPTURED</span>
        </div>
        {baselines.map((baseline) => (
          <div
            className="fo-row"
            key={baseline.id}
            style={{ gridTemplateColumns: GRID, gap: '0 12px' }}
          >
            <span className="fo-mono fo-truncate" title={baseline.id}>
              {baseline.id}
            </span>
            <span>
              <StateChip label={baseline.purpose} tone="info" size="sm" />
            </span>
            <span className="fo-mono fo-truncate" title={baseline.projectId}>
              {baseline.projectId}
            </span>
            <span className="fo-mono fo-truncate" title={baseline.requirementSetId}>
              {baseline.requirementSetId}
            </span>
            <span className="fo-mono" title={baseline.snapshotSha256}>
              {shortHash(baseline.snapshotSha256)}
            </span>
            <span className="fo-mono">{baseline.capturedAt.slice(0, 10)}</span>
          </div>
        ))}
        {baselines.length === 0 ? (
          <p style={{ margin: 0, padding: 16, color: 'var(--neutral)' }}>
            No configuration baselines are owned by this principal.
          </p>
        ) : null}
      </Panel>
    </section>
  );
}
