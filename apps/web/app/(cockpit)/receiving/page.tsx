// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 receiving index
 * Purpose: Lists authenticated quality receipts for the synthetic project scope.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { MES1_DISPLAY, SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

import { StateChip } from '../../../components/cockpit/chip';
import { AdapterOfflineState, EmptyState } from '../../../components/cockpit/state-kit';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { toneForState } from '../../../components/cockpit/tone';
import { TOUR_SCENARIO_ID } from '../../../components/tour/launch';
import { ForgeOpsApiError, fetchProgramPortfolio } from '../../../lib/forgeops-api';
import { listReceipts } from '../../../lib/mes-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Receiving' };

const GRID = 'minmax(140px, 1fr) 120px minmax(160px, 1.1fr) 110px 110px 110px 100px';

export default async function ReceivingPage() {
  const data = await withSession(async (sessionToken) => {
    const portfolio = await fetchProgramPortfolio(sessionToken);
    const projects = portfolio.programs.flatMap((program) => program.projects);
    const projectId =
      projects.find((project) => project.id === SYNTHETIC_PROJECT_ID)?.id ??
      projects[0]?.id ??
      SYNTHETIC_PROJECT_ID;

    try {
      return {
        projectId,
        status: 'fulfilled' as const,
        receipts: await listReceipts(sessionToken, projectId),
      };
    } catch (reason) {
      return { projectId, status: 'rejected' as const, reason, receipts: [] };
    }
  }, '/receiving');

  const offlineDetail =
    data.status === 'rejected'
      ? data.reason instanceof ForgeOpsApiError
        ? `${data.reason.message}${data.reason.code ? ` (${data.reason.code})` : ''}`
        : data.reason instanceof Error
          ? data.reason.message
          : 'MES1 receiving read failed for this authenticated scope.'
      : null;

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="RECEIVING"
        meta="MES1 quality receipts · certificate · incoming inspection · hold ≠ quarantine"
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
            SYNTHETIC · NOT AUTHORIZED
          </span>
        }
      />

      {offlineDetail ? <AdapterOfflineState detail={offlineDetail} /> : null}

      <Panel scrollX>
        <PanelHeader
          title="QUALITY RECEIPTS"
          meta={
            data.status === 'rejected'
              ? 'read unavailable'
              : `${data.receipts.length} readable receipt${data.receipts.length === 1 ? '' : 's'}`
          }
          right={
            <Link
              href="/suppliers"
              style={{
                font: '600 9px var(--mono)',
                color: 'var(--color-accent-700)',
                textDecoration: 'none',
              }}
            >
              SUPPLIERS
            </Link>
          }
        />
        {data.status === 'rejected' ? null : data.receipts.length === 0 ? (
          <EmptyState
            heading="No quality receipts in readable scope"
            detail="Seed fixture RCV-SYN-HN-0001 appears here when MES1 seed is present. An empty result is not a release claim."
            icon="inbox"
          />
        ) : (
          <>
            <div
              className="fo-row fo-row-head"
              style={{ gridTemplateColumns: GRID, gap: '0 12px' }}
            >
              <span>RECEIPT</span>
              <span>STATE</span>
              <span>COMMODITY × PROCESS</span>
              <span>CERT</span>
              <span>INSPECTION</span>
              <span>HOLD</span>
              <span>QUARANTINE</span>
            </div>
            {data.receipts.map((receipt) => (
              <Link
                key={receipt.id}
                href={`/receiving/${encodeURIComponent(receipt.id)}`}
                className="fo-row"
                data-forgeops-tour={
                  receipt.displayId === MES1_DISPLAY.receipt ? 'receiving.accepted-lot' : undefined
                }
                data-forgeops-tour-scenario={
                  receipt.displayId === MES1_DISPLAY.receipt ? TOUR_SCENARIO_ID : undefined
                }
                data-forgeops-tour-state={
                  receipt.displayId === MES1_DISPLAY.receipt &&
                  receipt.state === 'RELEASED' &&
                  receipt.certificateReviewState === 'ACCEPTED' &&
                  receipt.inspectionDisposition === 'PASS'
                    ? 'SYNTHETIC_RECEIPT_READY'
                    : undefined
                }
                style={{
                  gridTemplateColumns: GRID,
                  gap: '0 12px',
                  textDecoration: 'none',
                  color: 'inherit',
                }}
              >
                <span style={{ font: '600 11.5px var(--mono)', color: 'var(--color-accent-800)' }}>
                  {receipt.displayId}
                </span>
                <StateChip label={receipt.state} tone={toneForState(receipt.state)} />
                <span style={{ font: '500 10px var(--mono)' }}>
                  {receipt.commodity} × {receipt.processFamily}
                </span>
                <span style={{ font: '500 10px var(--mono)' }}>
                  {receipt.certificateReviewState ?? '—'}
                </span>
                <span style={{ font: '500 10px var(--mono)' }}>
                  {receipt.inspectionDisposition ?? '—'}
                </span>
                <StateChip
                  label={receipt.recordHoldState}
                  tone={toneForState(receipt.recordHoldState)}
                  size="sm"
                />
                <StateChip
                  label={receipt.physicalQuarantineState}
                  tone={toneForState(receipt.physicalQuarantineState)}
                  size="sm"
                />
              </Link>
            ))}
          </>
        )}
      </Panel>

      <p
        style={{
          marginTop: 12,
          maxWidth: 820,
          fontSize: 11.5,
          lineHeight: 1.6,
          color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
        }}
      >
        Record hold and physical quarantine are separate append-only facts on the receipt — distinct
        from MES4B NCR containment and CS2 container quarantine. Fixture cue {MES1_DISPLAY.receipt}{' '}
        / {MES1_DISPLAY.purchaseOrder}.
      </p>
    </section>
  );
}
