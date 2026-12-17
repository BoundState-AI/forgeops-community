// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

import { StateChip } from '../../../../components/cockpit/chip';
import {
  IdentityCell,
  PageHeading,
  Panel,
  PanelHeader,
} from '../../../../components/cockpit/panel';
import {
  AccessDeniedState,
  AdapterOfflineState,
  EvaluationErrorState,
} from '../../../../components/cockpit/state-kit';
import { toneForState } from '../../../../components/cockpit/tone';
import { ForgeOpsApiError } from '../../../../lib/forgeops-api';
import {
  getMes2aAsset,
  listMes2aAssets,
  type Mes2aAssetDetail,
  type Mes2aAssetRoster,
} from '../../../../lib/mes-api';
import { findMes2aRosterRowByDisplayId } from '../../../../lib/mes2a-roster';
import { withSession } from '../../../../lib/session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Equipment asset' };

type DetailLoad =
  | {
      readonly status: 'ok';
      readonly roster: Mes2aAssetRoster;
      readonly detail: Mes2aAssetDetail;
    }
  | { readonly status: 'missing' }
  | { readonly status: 'denied'; readonly message: string }
  | { readonly status: 'offline'; readonly message: string }
  | { readonly status: 'error'; readonly message: string };

function fieldRows(detail: Mes2aAssetDetail): readonly { label: string; value: string }[] {
  const common = [
    { label: 'DISPLAY ID', value: detail.displayId },
    { label: 'NAME', value: detail.name },
    { label: 'LIFECYCLE', value: detail.lifecycleState },
    { label: 'PROJECT', value: detail.projectId },
  ];

  switch (detail.kind) {
    case 'MES2A_EQUIPMENT_ASSET':
      return [
        ...common,
        { label: 'LOCATION', value: detail.location },
        { label: 'CONFIGURATION REV', value: detail.configurationRevision },
        { label: 'EFFECTIVE FROM', value: detail.effectiveFrom },
      ];
    case 'MES2A_GUN_ASSET':
    case 'MES2A_NOZZLE_ASSET':
      return [...common, { label: 'CONFIGURATION REV', value: detail.configurationRevision }];
    case 'MES2A_FIXTURE_ASSET':
    case 'MES2A_TOOLING_ASSET':
      return [
        ...common,
        { label: 'REVISION', value: detail.revision },
        {
          label: 'TORQUE / ORIENTATION',
          value: detail.torqueOrientationSensitive ? 'SENSITIVE' : 'NOT SENSITIVE',
        },
        { label: 'SETUP', value: detail.setupInstructions },
      ];
    case 'MES2A_METROLOGY_ASSET':
      return [
        ...common,
        { label: 'UNITS', value: detail.units },
        { label: 'RESOLUTION', value: detail.resolution ?? 'unspecified' },
        { label: 'UNCERTAINTY', value: detail.uncertainty ?? 'unspecified' },
      ];
  }
}

export default async function EquipmentAssetDetailPage({
  params,
}: {
  params: Promise<{ assetDisplayId: string }>;
}) {
  const { assetDisplayId: rawDisplayId } = await params;
  const assetDisplayId = decodeURIComponent(rawDisplayId);

  const load = await withSession(
    async (sessionToken): Promise<DetailLoad> => {
      try {
        const roster = await listMes2aAssets(sessionToken, SYNTHETIC_PROJECT_ID);
        const row = findMes2aRosterRowByDisplayId(roster, assetDisplayId);
        if (!row) return { status: 'missing' };
        const detail = await getMes2aAsset(sessionToken, row.id);
        return { status: 'ok', roster, detail };
      } catch (error) {
        if (error instanceof ForgeOpsApiError) {
          if (error.status === 401) throw error;
          if (error.status === 403) return { status: 'denied', message: error.message };
          if (error.status === 404 || error.status >= 500) {
            return {
              status: 'offline',
              message:
                error.status === 404
                  ? 'MES2A asset detail is not available for this authenticated project scope.'
                  : error.message,
            };
          }
          return { status: 'error', message: error.message };
        }
        throw error;
      }
    },
    `/equipment/${encodeURIComponent(assetDisplayId)}`,
  );

  if (load.status === 'missing') notFound();

  if (load.status === 'denied') {
    return (
      <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
        <PageHeading title="EQUIPMENT ASSET" meta={assetDisplayId} />
        <AccessDeniedState detail={load.message} />
      </section>
    );
  }

  if (load.status === 'offline') {
    return (
      <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
        <PageHeading
          title="EQUIPMENT ASSET"
          meta={assetDisplayId}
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
        <PageHeading title="EQUIPMENT ASSET" meta={assetDisplayId} />
        <EvaluationErrorState detail={load.message} incidentId="MES2A-EQUIPMENT-ASSET" />
      </section>
    );
  }

  const relatedHolds = load.roster.openHolds.filter(
    (hold) => hold.assetDisplayId === load.detail.displayId,
  );
  const relatedMethods =
    load.detail.kind === 'MES2A_METROLOGY_ASSET'
      ? load.roster.methods.filter((method) => method.metrologyAssetId === load.detail.id)
      : [];

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="EQUIPMENT ASSET"
        meta="MES2A governed master · authenticated project scope"
        right={
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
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
            <Link
              href="/equipment"
              style={{
                font: '600 9px var(--mono)',
                color: 'var(--color-accent-700)',
                textDecoration: 'none',
              }}
            >
              BACK TO ROSTER
            </Link>
          </span>
        }
      />

      <Panel style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 0, flexWrap: 'wrap' }}>
          <IdentityCell label="DISPLAY ID">
            <span style={{ font: '600 15px var(--mono)', color: 'var(--color-accent-800)' }}>
              {load.detail.displayId}
            </span>
          </IdentityCell>
          <IdentityCell label="KIND">
            <span style={{ font: '500 12px var(--mono)' }}>{load.detail.kind}</span>
          </IdentityCell>
          <IdentityCell label="LIFECYCLE">
            <StateChip
              label={load.detail.lifecycleState}
              tone={toneForState(load.detail.lifecycleState)}
            />
          </IdentityCell>
          <IdentityCell label="VISIBILITY" grow>
            <span style={{ font: '500 10px var(--mono)', color: 'var(--color-accent-700)' }}>
              {load.detail.visibility.labels.join(' · ')}
            </span>
          </IdentityCell>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="ASSET PROJECTION" meta="server-scoped MES2A read" />
        {fieldRows(load.detail).map((row) => (
          <div
            key={row.label}
            className="fo-row"
            style={{
              gridTemplateColumns: '200px minmax(240px, 1fr)',
              gap: '0 12px',
            }}
          >
            <span style={{ font: '600 9.5px var(--mono)', letterSpacing: '.08em' }}>
              {row.label}
            </span>
            <span style={{ fontSize: 12.5 }}>{row.value}</span>
          </div>
        ))}
      </Panel>

      {relatedHolds.length > 0 ? (
        <Panel style={{ marginTop: 12 }}>
          <PanelHeader title="OPEN HOLDS ON THIS ASSET" meta={`${relatedHolds.length} open`} />
          {relatedHolds.map((hold) => (
            <div
              key={hold.id}
              className="fo-row"
              style={{ gridTemplateColumns: '120px minmax(200px, 1fr)', gap: '0 12px' }}
            >
              <StateChip label={hold.state} tone={toneForState(hold.state)} />
              <span style={{ fontSize: 12.5 }}>{hold.reason}</span>
            </div>
          ))}
        </Panel>
      ) : null}

      {relatedMethods.length > 0 ? (
        <Panel style={{ marginTop: 12 }}>
          <PanelHeader
            title="BOUND METHOD REVISIONS"
            meta={`${relatedMethods.length} revision(s)`}
          />
          {relatedMethods.map((method) => (
            <div
              key={method.id}
              className="fo-row"
              style={{
                gridTemplateColumns: '180px 100px minmax(160px, 1fr)',
                gap: '0 12px',
              }}
            >
              <span style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
                {method.displayId}
              </span>
              <StateChip label={method.state} tone={toneForState(method.state)} />
              <span style={{ fontSize: 12 }}>
                {method.methodName} · {method.revision}
              </span>
            </div>
          ))}
        </Panel>
      ) : null}
    </section>
  );
}
