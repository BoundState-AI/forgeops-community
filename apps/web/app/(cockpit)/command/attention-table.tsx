// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { StateChip, Tag } from '../../../components/cockpit/chip';
import type { InspectorRecord } from '../../../components/cockpit/inspector-record';
import { InspectorRecords, Selectable } from '../../../components/cockpit/selectable';
import { EmptyState } from '../../../components/cockpit/state-kit';

export interface AttentionRow {
  readonly key: string;
  readonly tag: string;
  readonly id: string;
  readonly title: string;
  readonly owner: string;
  readonly age: string;
  readonly state: string;
}

/**
 * Header row and data rows share one grid-template-columns so the columns cannot
 * drift apart. The free-text ITEM column carries a minmax floor and the wrapping
 * Panel scrolls, so narrowing the viewport produces a contained scrollbar rather
 * than a title wrapped to one word per line.
 */
const GRID = '92px 92px minmax(140px, 1fr) 132px 68px 132px';

export function AttentionTable({
  rows,
  records,
}: {
  readonly rows: readonly AttentionRow[];
  readonly records: Readonly<Record<string, InspectorRecord>>;
}) {
  return (
    <>
      <InspectorRecords records={records} />

      {rows.length === 0 ? (
        <div style={{ padding: '0 12px 12px' }}>
          <EmptyState
            heading="Nothing requires attention"
            detail="No blocked or untriaged work is visible in your read scope. This is a statement about what you are authorized to see, not about the whole organization."
            icon="check"
          />
        </div>
      ) : (
        <>
          <div className="fo-row fo-row-head" style={{ gridTemplateColumns: GRID, gap: '0 10px' }}>
            <span>CLASS</span>
            <span>ID</span>
            <span>ITEM</span>
            <span>OWNER</span>
            <span>AGE</span>
            <span>STATE</span>
          </div>

          {rows.map((row) => {
            const record = records[row.key];

            const content = (
              <>
                <Tag>{row.tag}</Tag>
                <span style={{ font: '500 11px var(--mono)', color: 'var(--color-accent-700)' }}>
                  {row.id}
                </span>
                <span className="fo-truncate" style={{ fontSize: 12.5 }}>
                  {row.title}
                </span>
                <span
                  className="fo-truncate"
                  style={{
                    fontSize: 11.5,
                    color: 'color-mix(in srgb, var(--color-text) 70%, transparent)',
                  }}
                >
                  {row.owner}
                </span>
                <span
                  style={{
                    font: '400 10.5px var(--mono)',
                    color: 'color-mix(in srgb, var(--color-text) 60%, transparent)',
                  }}
                >
                  {row.age}
                </span>
                <StateChip label={row.state} />
              </>
            );

            // A row with no Inspector record is still shown, just not selectable.
            // Dropping it would make the table disagree with the count above it.
            if (!record) {
              return (
                <div
                  key={row.key}
                  className="fo-row"
                  style={{ gridTemplateColumns: GRID, gap: '0 10px' }}
                >
                  {content}
                </div>
              );
            }

            return (
              <Selectable
                key={row.key}
                record={record}
                style={{ gridTemplateColumns: GRID, gap: '0 10px' }}
              >
                {content}
              </Selectable>
            );
          })}
        </>
      )}
    </>
  );
}
