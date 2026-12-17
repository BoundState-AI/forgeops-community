// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 receipt detail
 * Purpose: Operator workflow for certificate review, inspection, hold/quarantine,
 * and authorized release/reject on one quality receipt.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { StateChip } from '../../../../components/cockpit/chip';
import { AdapterOfflineState } from '../../../../components/cockpit/state-kit';
import { IdentityCell, Panel } from '../../../../components/cockpit/panel';
import { toneForState } from '../../../../components/cockpit/tone';
import { ForgeOpsApiError } from '../../../../lib/forgeops-api';
import { getReceipt } from '../../../../lib/mes-api';
import { withSession } from '../../../../lib/session';
import { ReceivingWorkbench } from './receiving-workbench';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Receipt detail' };

export default async function ReceiptDetailPage({
  params,
}: {
  params: Promise<{ receiptId: string }>;
}) {
  const { receiptId } = await params;

  const result = await withSession(async (sessionToken) => {
    try {
      return { status: 'fulfilled' as const, value: await getReceipt(sessionToken, receiptId) };
    } catch (reason) {
      if (reason instanceof ForgeOpsApiError && reason.status === 404) {
        return { status: 'not_found' as const };
      }
      return { status: 'rejected' as const, reason };
    }
  }, `/receiving/${receiptId}`);

  if (result.status === 'not_found') notFound();

  if (result.status === 'rejected') {
    const detail =
      result.reason instanceof ForgeOpsApiError
        ? `${result.reason.message}${result.reason.code ? ` (${result.reason.code})` : ''}`
        : result.reason instanceof Error
          ? result.reason.message
          : 'MES1 receipt detail read failed.';
    return (
      <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
        <h1 className="fo-h1">RECEIPT DETAIL</h1>
        <AdapterOfflineState detail={detail} />
        <p style={{ marginTop: 12 }}>
          <Link href="/receiving" style={{ font: '600 11px var(--mono)' }}>
            ← RECEIVING
          </Link>
        </p>
      </section>
    );
  }

  const detail = result.value;
  const { receipt } = detail;

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          flexWrap: 'wrap',
          marginBottom: 12,
        }}
      >
        <h1 className="fo-h1">RECEIPT DETAIL</h1>
        <span
          style={{
            marginLeft: 'auto',
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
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
          <StateChip label={receipt.state} tone={toneForState(receipt.state)} />
        </span>
      </div>

      <Panel style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 0, flexWrap: 'wrap' }}>
          <IdentityCell label="RECEIPT">
            <span style={{ font: '600 15px var(--mono)', color: 'var(--color-accent-800)' }}>
              {receipt.displayId}
            </span>
          </IdentityCell>
          <IdentityCell label="SUPPLIER">
            <Link
              href={`/suppliers/${encodeURIComponent(detail.supplier.id)}`}
              style={{ font: '600 12px var(--mono)', textDecoration: 'none' }}
            >
              {detail.supplier.displayId}
            </Link>
          </IdentityCell>
          <IdentityCell label="SCOPE">
            <span style={{ font: '500 11px var(--mono)' }}>
              {detail.scope.commodity} × {detail.scope.processFamily}
            </span>
          </IdentityCell>
          <IdentityCell label="CERT">
            <span style={{ font: '500 11px var(--mono)' }}>
              {receipt.certificateReviewState ?? 'NONE'}
            </span>
          </IdentityCell>
          <IdentityCell label="INSPECTION">
            <span style={{ font: '500 11px var(--mono)' }}>
              {receipt.inspectionDisposition ?? 'NONE'}
            </span>
          </IdentityCell>
          <IdentityCell label="BACK" grow>
            <Link
              href="/receiving"
              style={{ font: '600 11px var(--mono)', textDecoration: 'none' }}
            >
              RECEIVING INDEX
            </Link>
          </IdentityCell>
        </div>
      </Panel>

      <ReceivingWorkbench detail={detail} />
    </section>
  );
}
