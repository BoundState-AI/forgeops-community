// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { StateChip, Tag } from '../../../components/cockpit/chip';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { fetchEvidenceRecords } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

const GRID = 'minmax(180px, .8fr) minmax(150px, .7fr) minmax(240px, 1.4fr) 170px 112px';

function shortHash(value: string): string {
  return `${value.slice(0, 12)}…${value.slice(-8)}`;
}

export default async function EvidenceRecordsPage() {
  const records = await withSession(fetchEvidenceRecords);

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="EVIDENCE RECORDS"
        meta="immutable facts · exact content hashes · organization-scoped read"
      />
      <Panel scrollX>
        <PanelHeader title="VISIBLE RECORDS" meta={`${records.length} records`} />
        <div className="fo-row fo-row-head" style={{ gridTemplateColumns: GRID, gap: '0 12px' }}>
          <span>RECORD</span>
          <span>KIND</span>
          <span>DATA REFERENCE</span>
          <span>CONTENT SHA-256</span>
          <span>CAPTURED</span>
        </div>
        {records.map((record) => (
          <div
            className="fo-row"
            key={record.id}
            style={{ gridTemplateColumns: GRID, gap: '0 12px' }}
          >
            <span className="fo-mono fo-truncate" title={record.id}>
              {record.id}
            </span>
            <span>
              <Tag>{record.kind}</Tag>
            </span>
            <span className="fo-truncate" title={record.dataReference}>
              {record.dataReference}
            </span>
            <span className="fo-mono" title={record.contentHash}>
              {shortHash(record.contentHash)}
            </span>
            <span className="fo-mono">{record.capturedAt.slice(0, 10)}</span>
          </div>
        ))}
        {records.length === 0 ? (
          <p style={{ margin: 0, padding: 16, color: 'var(--neutral)' }}>
            No evidence records are visible to this organization.
          </p>
        ) : null}
      </Panel>
      <p style={{ marginTop: 12, color: 'var(--neutral)', fontSize: 11.5 }}>
        <StateChip label="READ ONLY" tone="info" size="sm" /> Existing records are immutable;
        verification events are append-only.
      </p>
    </section>
  );
}
