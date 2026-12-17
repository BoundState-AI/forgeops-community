// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

import { StateChip } from '../../../components/cockpit/chip';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import {
  AccessDeniedState,
  AdapterOfflineState,
  EmptyState,
  EvaluationErrorState,
} from '../../../components/cockpit/state-kit';
import { toneForState } from '../../../components/cockpit/tone';
import { ForgeOpsApiError } from '../../../lib/forgeops-api';
import { listMes2aAssets, type Mes2aAssetRoster } from '../../../lib/mes-api';
import { flattenMes2aAssetRoster, summarizeMes2aAdapterHealth } from '../../../lib/mes2a-roster';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Equipment' };

const GRID = '140px minmax(170px, 1.1fr) minmax(220px, 1.4fr) 140px 160px';

type RosterLoad =
  | { readonly status: 'ok'; readonly roster: Mes2aAssetRoster }
  | { readonly status: 'denied'; readonly message: string }
  | { readonly status: 'offline'; readonly message: string }
  | { readonly status: 'error'; readonly message: string };

function StatusTile({
  label,
  value,
  tone,
}: {
  readonly label: string;
  readonly value: string;
  readonly tone: ReturnType<typeof toneForState>;
}) {
  return (
    <div
      style={{
        border: '1px solid var(--color-divider)',
        background: 'var(--color-bg)',
        padding: '12px 14px',
        minWidth: 0,
      }}
    >
      <div
        style={{
          font: '600 9px var(--mono)',
          letterSpacing: '.1em',
          color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
        }}
      >
        {label}
      </div>
      <div style={{ marginTop: 8 }}>
        <StateChip label={value} tone={tone} />
      </div>
    </div>
  );
}

export default async function EquipmentRosterPage() {
  const load = await withSession(async (sessionToken): Promise<RosterLoad> => {
    try {
      return {
        status: 'ok',
        roster: await listMes2aAssets(sessionToken, SYNTHETIC_PROJECT_ID),
      };
    } catch (error) {
      if (error instanceof ForgeOpsApiError) {
        if (error.status === 401) throw error;
        if (error.status === 403) {
          return { status: 'denied', message: error.message };
        }
        if (error.status === 404 || error.status >= 500) {
          return {
            status: 'offline',
            message:
              error.status === 404
                ? 'MES2A equipment roster is not available for this authenticated project scope.'
                : error.message,
          };
        }
        return { status: 'error', message: error.message };
      }
      throw error;
    }
  }, '/equipment');

  if (load.status === 'denied') {
    return (
      <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
        <PageHeading title="EQUIPMENT" meta="MES2A masters · authenticated project scope" />
        <AccessDeniedState detail={load.message} />
      </section>
    );
  }

  if (load.status === 'offline') {
    return (
      <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
        <PageHeading
          title="EQUIPMENT"
          meta="MES2A masters · authenticated project scope"
          right={
            <span
              style={{
                font: '600 9.5px var(--mono)',
                color: 'var(--warn-text)',
                border: '1px solid rgba(168,107,0,.5)',
                padding: '2px 8px',
              }}
            >
              SYNTHETIC · READ/REFERENCE ONLY
            </span>
          }
        />
        <AdapterOfflineState detail={load.message} />
      </section>
    );
  }

  if (load.status === 'error') {
    return (
      <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
        <PageHeading title="EQUIPMENT" meta="MES2A masters · authenticated project scope" />
        <EvaluationErrorState detail={load.message} incidentId="MES2A-EQUIPMENT-ROSTER" />
      </section>
    );
  }

  const rows = flattenMes2aAssetRoster(load.roster);
  const adapterHealth = summarizeMes2aAdapterHealth(load.roster);
  const openHoldCount = load.roster.openHolds.length;
  const inServiceCount = rows.filter((row) => row.lifecycleState === 'IN_SERVICE').length;
  const methodCount = load.roster.methods.length;

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="EQUIPMENT"
        meta="MES2A equipment · tooling · metrology · authenticated project scope"
        right={
          <span
            style={{
              font: '600 9.5px var(--mono)',
              letterSpacing: '.08em',
              color: 'var(--warn-text)',
              border: '1px solid rgba(168,107,0,.5)',
              padding: '2px 8px',
            }}
          >
            SYNTHETIC · READ/REFERENCE ONLY
          </span>
        }
      />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: 8,
          marginBottom: 16,
        }}
      >
        <StatusTile
          label="IN-SERVICE ASSETS"
          value={`${inServiceCount} / ${rows.length}`}
          tone={inServiceCount === rows.length && rows.length > 0 ? 'ok' : 'warn'}
        />
        <StatusTile
          label="OPEN QUALITY HOLDS"
          value={String(openHoldCount)}
          tone={openHoldCount === 0 ? 'ok' : 'danger'}
        />
        <StatusTile
          label="RELEASED METHODS"
          value={String(methodCount)}
          tone={methodCount > 0 ? 'ok' : 'warn'}
        />
        <StatusTile
          label="ADAPTER HEALTH"
          value={
            adapterHealth.total === 0
              ? 'NONE OBSERVED'
              : `${adapterHealth.ok} OK · ${adapterHealth.nonAuthoritative} FALLBACK`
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

      <Panel scrollX>
        <PanelHeader
          title="PUMP_COVER ASSET ROSTER"
          meta={`${rows.length} readable asset${rows.length === 1 ? '' : 's'}`}
        />
        {rows.length === 0 ? (
          <EmptyState
            heading="No MES2A assets in readable scope"
            detail="The authenticated API returned an empty equipment roster. This is a statement about the current project scope, not a global shop-floor claim."
            icon="gauge"
          />
        ) : (
          <>
            <div
              className="fo-row fo-row-head"
              style={{ gridTemplateColumns: GRID, gap: '0 12px' }}
            >
              <span>KIND</span>
              <span>DISPLAY ID</span>
              <span>NAME</span>
              <span>LIFECYCLE</span>
              <span>VISIBILITY</span>
            </div>
            {rows.map((row) => (
              <Link
                key={row.id}
                href={`/equipment/${encodeURIComponent(row.displayId)}`}
                className="fo-row"
                style={{
                  gridTemplateColumns: GRID,
                  gap: '0 12px',
                  textDecoration: 'none',
                  color: 'inherit',
                }}
              >
                <span style={{ font: '500 10px var(--mono)' }}>{row.kind}</span>
                <span style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
                  {row.displayId}
                </span>
                <span className="fo-truncate" style={{ fontSize: 12 }}>
                  {row.name}
                </span>
                <StateChip label={row.lifecycleState} tone={toneForState(row.lifecycleState)} />
                <span style={{ font: '500 9px var(--mono)', color: 'var(--color-accent-700)' }}>
                  {row.visibilityLabels.join(' · ')}
                </span>
              </Link>
            ))}
          </>
        )}
      </Panel>

      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr .9fr', gap: 12, marginTop: 12 }}>
        <Panel>
          <PanelHeader title="OPEN HOLDS" meta={`${openHoldCount} open`} />
          {openHoldCount === 0 ? (
            <EmptyState
              heading="No open quality holds"
              detail="Hold absence is reported only for the authenticated MES2A roster read."
              icon="shield"
            />
          ) : (
            load.roster.openHolds.map((hold) => (
              <div
                key={hold.id}
                className="fo-row"
                style={{
                  gridTemplateColumns: '160px minmax(140px, 1fr) minmax(180px, 1.2fr)',
                  gap: '0 12px',
                }}
              >
                <span style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
                  {hold.assetDisplayId}
                </span>
                <StateChip label={hold.state} tone={toneForState(hold.state)} />
                <span className="fo-truncate" style={{ fontSize: 12 }}>
                  {hold.reason}
                </span>
              </div>
            ))
          )}
        </Panel>

        <Panel>
          <PanelHeader title="ADAPTER OBSERVATIONS" meta={`${adapterHealth.total} recorded`} />
          {load.roster.adapterObservations.length === 0 ? (
            <EmptyState
              heading="No adapter observations"
              detail="Unavailable adapter evidence is not inferred as healthy. Epicor and SprayManager remain read/reference only."
              icon="wifioff"
            />
          ) : (
            load.roster.adapterObservations.map((observation) => (
              <div
                key={observation.id}
                className="fo-row"
                style={{
                  gridTemplateColumns: '120px 130px minmax(120px, 1fr)',
                  gap: '0 12px',
                }}
              >
                <span style={{ font: '500 10px var(--mono)' }}>{observation.sourceShape}</span>
                <StateChip label={observation.status} tone={toneForState(observation.status)} />
                <span style={{ font: '500 10px var(--mono)' }}>
                  {observation.fallbackMode === 'NONE'
                    ? observation.externalId
                    : `${observation.externalId} · ${observation.fallbackMode}`}
                </span>
              </div>
            ))
          )}
        </Panel>
      </div>

      <p
        style={{
          marginTop: 12,
          maxWidth: 820,
          fontSize: 11.5,
          lineHeight: 1.6,
          color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
        }}
      >
        Every row comes from the authenticated MES2A API. Adapter panels remain read/reference
        observations: no equipment command path and no ERP inventory mutation are exposed from this
        cockpit.
      </p>
    </section>
  );
}
