// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES6 NCR index
 * Purpose: Lists only authenticated, project-scoped NCR projections and links
 * each record to its serialized-unit workspace.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { MES0_DISPLAY } from '@forgeops/shared';

import { StateChip } from '../../../components/cockpit/chip';
import { EmptyState } from '../../../components/cockpit/state-kit';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { toneForState } from '../../../components/cockpit/tone';
import { TOUR_SCENARIO_ID } from '../../../components/tour/launch';
import { TOUR_PUMP_COVER_NCR_DISPLAY_ID } from '../../../components/tour/scenario';
import { fetchMesNcrs, fetchMesTravelerInstances } from '../../../lib/mes-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'NCR workspace' };

export default async function NcrIndexPage() {
  const data = await withSession(async (sessionToken) => {
    const [ncrs, instances] = await Promise.all([
      fetchMesNcrs(sessionToken),
      fetchMesTravelerInstances(sessionToken),
    ]);
    return { ncrs, instances };
  });
  const instanceById = new Map(data.instances.map((instance) => [instance.id, instance]));

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="NCR WORKSPACE"
        meta="MES4B quality records · authenticated project scope"
        right={
          <span
            style={{
              font: '600 9.5px var(--mono)',
              color: 'var(--warn-text)',
              border: '1px solid rgba(168,107,0,.5)',
              padding: '2px 8px',
            }}
          >
            SYNTHETIC · NO EXTERNAL NOTIFICATIONS
          </span>
        }
      />
      <Panel scrollX>
        <PanelHeader
          title="NONCONFORMANCE RECORDS"
          meta={`${data.ncrs.length} readable record${data.ncrs.length === 1 ? '' : 's'}`}
        />
        {data.ncrs.length === 0 ? (
          <EmptyState
            heading="No NCRs in readable scope"
            detail="This is a statement about the authenticated project scope, not a global quality claim."
            icon="shield"
          />
        ) : (
          <>
            <div
              className="fo-row fo-row-head"
              style={{
                gridTemplateColumns: '170px 140px minmax(180px,1fr) 120px 130px 180px',
                gap: '0 12px',
              }}
            >
              <span>NCR</span>
              <span>STATE</span>
              <span>EXCEPTION</span>
              <span>BOARD</span>
              <span>DISPOSITION</span>
              <span>UNIT</span>
            </div>
            {data.ncrs.map((ncr) => {
              const instance = instanceById.get(ncr.sourceTravelerInstanceId);
              const isTourNcr =
                instance?.serializedUnitDisplayId === MES0_DISPLAY.unit &&
                ncr.displayId === TOUR_PUMP_COVER_NCR_DISPLAY_ID;
              const tourState =
                isTourNcr && ncr.state === 'CLOSED' && ncr.disposition === 'REWORK'
                  ? 'SYNTHETIC_NCR_READY'
                  : undefined;
              const href = instance
                ? `/travelers/${encodeURIComponent(instance.serializedUnitDisplayId)}?ncr=${encodeURIComponent(ncr.id)}`
                : undefined;
              const content = (
                <>
                  <span style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
                    {ncr.displayId}
                  </span>
                  <StateChip label={ncr.state} tone={toneForState(ncr.state)} />
                  <span className="fo-truncate" style={{ fontSize: 12 }}>
                    {ncr.exceptionCode} · {ncr.triggerKind}
                  </span>
                  <span style={{ font: '500 10px var(--mono)' }}>{ncr.boardType}</span>
                  <span
                    style={{ font: '500 10px var(--mono)' }}
                    data-forgeops-tour={isTourNcr ? 'ncr.disposition-path' : undefined}
                    data-forgeops-tour-scenario={isTourNcr ? TOUR_SCENARIO_ID : undefined}
                    data-forgeops-tour-state={tourState}
                  >
                    {ncr.disposition ?? 'UNRESOLVED'}
                  </span>
                  <span className="fo-truncate" style={{ font: '500 10.5px var(--mono)' }}>
                    {instance?.serializedUnitDisplayId ?? 'scope unavailable'}
                  </span>
                </>
              );
              return href ? (
                <Link
                  key={ncr.id}
                  href={href}
                  className="fo-row"
                  data-forgeops-tour={isTourNcr ? 'ncr.workspace-row' : undefined}
                  data-forgeops-tour-scenario={isTourNcr ? TOUR_SCENARIO_ID : undefined}
                  data-forgeops-tour-state={tourState}
                  style={{
                    gridTemplateColumns: '170px 140px minmax(180px,1fr) 120px 130px 180px',
                    gap: '0 12px',
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                >
                  {content}
                </Link>
              ) : (
                <div
                  key={ncr.id}
                  className="fo-row"
                  style={{
                    gridTemplateColumns: '170px 140px minmax(180px,1fr) 120px 130px 180px',
                    gap: '0 12px',
                  }}
                >
                  {content}
                </div>
              );
            })}
          </>
        )}
      </Panel>
      <p
        style={{
          maxWidth: 800,
          marginTop: 12,
          fontSize: 11.5,
          lineHeight: 1.6,
          color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
        }}
      >
        Open containment, unknown marking, unresolved disposition, incomplete quorum, and stale
        evidence remain visible as fail-closed quality states. Use a unit link to inspect the
        immutable snapshot, independent board path, disposition operation, closure, reopen, and void
        history.
      </p>
    </section>
  );
}
