// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';

import { StateChip } from '../../../../components/cockpit/chip';
import { Panel, PanelHeader } from '../../../../components/cockpit/panel';
import { toneForState } from '../../../../components/cockpit/tone';
import type { Mes2aAssetRoster } from '../../../../lib/mes-api';
import { flattenMes2aAssetRoster, summarizeMes2aAdapterHealth } from '../../../../lib/mes2a-roster';

export function Mes2aReadinessPanel({ roster }: { readonly roster: Mes2aAssetRoster | null }) {
  if (!roster) {
    return (
      <Panel>
        <PanelHeader title="MES2A EQUIPMENT READINESS" meta="unavailable" />
        <div style={{ padding: 14, fontSize: 12.5, lineHeight: 1.55 }}>
          Equipment readiness could not be loaded for this authenticated scope. Start controls are
          not inferred as ready from a missing MES2A read.
        </div>
      </Panel>
    );
  }

  const rows = flattenMes2aAssetRoster(roster);
  const adapterHealth = summarizeMes2aAdapterHealth(roster);
  const openHolds = roster.openHolds.length;
  const blocked =
    openHolds > 0 ||
    rows.some((row) => row.lifecycleState !== 'IN_SERVICE' && row.lifecycleState !== 'APPROVED');

  return (
    <Panel>
      <PanelHeader
        title="MES2A EQUIPMENT READINESS"
        meta={blocked ? 'review required' : 'masters in scope'}
        right={
          <Link
            href="/equipment"
            style={{
              font: '600 9px var(--mono)',
              color: 'var(--color-accent-700)',
              textDecoration: 'none',
            }}
          >
            OPEN ROSTER
          </Link>
        }
      />
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: 8,
          padding: 12,
        }}
      >
        <div>
          <div style={{ font: '600 9px var(--mono)', letterSpacing: '.08em' }}>ASSETS</div>
          <div style={{ marginTop: 6 }}>
            <StateChip label={`${rows.length} readable`} tone={rows.length > 0 ? 'info' : 'warn'} />
          </div>
        </div>
        <div>
          <div style={{ font: '600 9px var(--mono)', letterSpacing: '.08em' }}>OPEN HOLDS</div>
          <div style={{ marginTop: 6 }}>
            <StateChip label={String(openHolds)} tone={openHolds === 0 ? 'ok' : 'danger'} />
          </div>
        </div>
        <div>
          <div style={{ font: '600 9px var(--mono)', letterSpacing: '.08em' }}>ADAPTERS</div>
          <div style={{ marginTop: 6 }}>
            <StateChip
              label={
                adapterHealth.total === 0 ? 'NONE' : `${adapterHealth.ok}/${adapterHealth.total} OK`
              }
              tone={
                adapterHealth.total === 0
                  ? 'neutral'
                  : adapterHealth.ok === adapterHealth.total
                    ? 'ok'
                    : 'warn'
              }
            />
          </div>
        </div>
        <div>
          <div style={{ font: '600 9px var(--mono)', letterSpacing: '.08em' }}>GATE</div>
          <div style={{ marginTop: 6 }}>
            <StateChip
              label={blocked ? 'REVIEW' : 'MASTERS PRESENT'}
              tone={toneForState(blocked ? 'HOLD' : 'PASS')}
            />
          </div>
        </div>
      </div>
      <div style={{ padding: '0 12px 12px', display: 'grid', gap: 6 }}>
        {rows.slice(0, 6).map((row) => (
          <div
            key={row.id}
            style={{
              display: 'flex',
              gap: 10,
              alignItems: 'center',
              fontSize: 12,
            }}
          >
            <span style={{ font: '600 10.5px var(--mono)', color: 'var(--color-accent-800)' }}>
              {row.displayId}
            </span>
            <StateChip
              label={row.lifecycleState}
              tone={toneForState(row.lifecycleState)}
              size="sm"
            />
          </div>
        ))}
      </div>
    </Panel>
  );
}
