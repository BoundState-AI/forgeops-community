// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 supplier detail
 * Purpose: Shows one supplier master with scopes, transitions, and mutation controls.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { StateChip } from '../../../../components/cockpit/chip';
import { AdapterOfflineState } from '../../../../components/cockpit/state-kit';
import { IdentityCell, Panel } from '../../../../components/cockpit/panel';
import { toneForState } from '../../../../components/cockpit/tone';
import { ForgeOpsApiError } from '../../../../lib/forgeops-api';
import { getSupplier } from '../../../../lib/mes-api';
import { withSession } from '../../../../lib/session';
import { SupplierWorkbench } from './supplier-workbench';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Supplier detail' };

export default async function SupplierDetailPage({
  params,
}: {
  params: Promise<{ supplierId: string }>;
}) {
  const { supplierId } = await params;

  const result = await withSession(async (sessionToken) => {
    try {
      return { status: 'fulfilled' as const, value: await getSupplier(sessionToken, supplierId) };
    } catch (reason) {
      if (reason instanceof ForgeOpsApiError && reason.status === 404) {
        return { status: 'not_found' as const };
      }
      return { status: 'rejected' as const, reason };
    }
  }, `/suppliers/${supplierId}`);

  if (result.status === 'not_found') notFound();

  if (result.status === 'rejected') {
    const detail =
      result.reason instanceof ForgeOpsApiError
        ? `${result.reason.message}${result.reason.code ? ` (${result.reason.code})` : ''}`
        : result.reason instanceof Error
          ? result.reason.message
          : 'MES1 supplier detail read failed.';
    return (
      <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
        <h1 className="fo-h1">SUPPLIER DETAIL</h1>
        <AdapterOfflineState detail={detail} />
        <p style={{ marginTop: 12 }}>
          <Link href="/suppliers" style={{ font: '600 11px var(--mono)' }}>
            ← SUPPLIERS
          </Link>
        </p>
      </section>
    );
  }

  const { supplier, scopes, transitions } = result.value;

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
        <h1 className="fo-h1">SUPPLIER DETAIL</h1>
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
          <StateChip label={supplier.state} tone={toneForState(supplier.state)} />
        </span>
      </div>

      <Panel style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 0, flexWrap: 'wrap' }}>
          <IdentityCell label="SUPPLIER">
            <span style={{ font: '600 15px var(--mono)', color: 'var(--color-accent-800)' }}>
              {supplier.displayId}
            </span>
          </IdentityCell>
          <IdentityCell label="LEGAL NAME">
            <span style={{ fontSize: 12 }}>{supplier.legalName}</span>
          </IdentityCell>
          <IdentityCell label="SITE">
            <span style={{ fontSize: 12 }}>{supplier.siteName}</span>
          </IdentityCell>
          <IdentityCell label="VERSION">
            <span style={{ font: '500 12px var(--mono)' }}>v{supplier.version}</span>
          </IdentityCell>
          <IdentityCell label="MARKING">
            <span style={{ font: '500 10px var(--mono)' }}>
              {supplier.markingKnown ? 'KNOWN' : 'UNKNOWN'}
            </span>
          </IdentityCell>
          <IdentityCell label="BACK" grow>
            <Link
              href="/suppliers"
              style={{ font: '600 11px var(--mono)', textDecoration: 'none' }}
            >
              SUPPLIER INDEX
            </Link>
          </IdentityCell>
        </div>
      </Panel>

      <SupplierWorkbench supplier={supplier} scopes={scopes} />

      <Panel style={{ marginTop: 14 }}>
        <div style={{ padding: '10px 12px' }}>
          <div
            style={{
              font: '600 9px var(--mono)',
              letterSpacing: '.1em',
              marginBottom: 8,
              color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
            }}
          >
            TRANSITION HISTORY · APPEND ONLY
          </div>
          {transitions.length === 0 ? (
            <div style={{ fontSize: 12 }}>No transitions recorded for this supplier.</div>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              {transitions.map((item) => (
                <div key={item.id} style={{ fontSize: 11.5, lineHeight: 1.45 }}>
                  <strong>
                    {item.fromState} → {item.toState}
                  </strong>{' '}
                  · {item.createdAt}
                  <span
                    style={{
                      display: 'block',
                      font: '400 10px var(--mono)',
                      color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
                    }}
                  >
                    {item.rationale} · {item.authority}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>
    </section>
  );
}
