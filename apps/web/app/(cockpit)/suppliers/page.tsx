// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 supplier index
 * Purpose: Lists authenticated supplier projections and the derived
 * POWDER_FEEDSTOCK × COLD_SPRAY approved-supplier status query.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { MES1_DISPLAY, SYNTHETIC_PROJECT_ID } from '@forgeops/shared';

import { StateChip } from '../../../components/cockpit/chip';
import { AdapterOfflineState, EmptyState } from '../../../components/cockpit/state-kit';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { toneForState } from '../../../components/cockpit/tone';
import { ForgeOpsApiError, fetchProgramPortfolio } from '../../../lib/forgeops-api';
import { listSuppliers, supplierStatus } from '../../../lib/mes-api';
import { withSession } from '../../../lib/session';
import { CreateSupplierForm } from './create-supplier-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Suppliers' };

const SUPPLIER_GRID = 'minmax(150px, 1fr) minmax(180px, 1.3fr) minmax(140px, 1fr) 130px 150px';
const STATUS_GRID = 'minmax(150px, 1fr) 120px minmax(160px, 1fr) 110px 140px 90px';

export default async function SuppliersPage() {
  const data = await withSession(async (sessionToken) => {
    const portfolio = await fetchProgramPortfolio(sessionToken);
    const projects = portfolio.programs.flatMap((program) => program.projects);
    const projectId =
      projects.find((project) => project.id === SYNTHETIC_PROJECT_ID)?.id ??
      projects[0]?.id ??
      SYNTHETIC_PROJECT_ID;

    const [suppliersResult, statusResult] = await Promise.all([
      Promise.resolve(listSuppliers(sessionToken, projectId)).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.resolve(
        supplierStatus(sessionToken, projectId, {
          commodity: 'POWDER_FEEDSTOCK',
          processFamily: 'COLD_SPRAY',
        }),
      ).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      ),
    ]);

    return { projectId, suppliersResult, statusResult };
  }, '/suppliers');

  const suppliers = data.suppliersResult.status === 'fulfilled' ? data.suppliersResult.value : [];
  const statusRows = data.statusResult.status === 'fulfilled' ? data.statusResult.value : [];
  const suppliersUnavailable = data.suppliersResult.status === 'rejected';
  const statusUnavailable = data.statusResult.status === 'rejected';
  const offlineDetail = (reason: unknown): string => {
    if (reason instanceof ForgeOpsApiError) {
      return `${reason.message}${reason.code ? ` (${reason.code})` : ''}`;
    }
    if (reason instanceof Error) return reason.message;
    return 'MES1 supplier read failed for this authenticated scope.';
  };
  const suppliersFailureDetail =
    data.suppliersResult.status === 'rejected' ? offlineDetail(data.suppliersResult.reason) : null;
  const statusFailureDetail =
    data.statusResult.status === 'rejected' ? offlineDetail(data.statusResult.reason) : null;
  const syntheticSupplierScopeReady = statusRows.some(
    (row) => row.supplierDisplayId === MES1_DISPLAY.supplier && row.active,
  );

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="SUPPLIERS"
        meta="MES1 controlled masters · scoped commodity × process · synthetic admission only"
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

      {suppliersUnavailable ? (
        <AdapterOfflineState detail={suppliersFailureDetail ?? 'MES1 supplier read unavailable.'} />
      ) : null}
      {statusUnavailable ? (
        <AdapterOfflineState
          detail={`Approved-supplier status query unavailable: ${statusFailureDetail ?? 'unknown error'}`}
        />
      ) : null}

      <Panel
        scrollX
        style={{ marginBottom: 14 }}
        tourTarget="suppliers.approved-scope"
        tourState={syntheticSupplierScopeReady ? 'SYNTHETIC_SUPPLIER_SCOPE_READY' : undefined}
      >
        <PanelHeader
          title="SUPPLIER MASTERS"
          meta={
            suppliersUnavailable
              ? 'read unavailable'
              : `${suppliers.length} readable supplier${suppliers.length === 1 ? '' : 's'}`
          }
          right={
            <Link
              href="/receiving"
              style={{
                font: '600 9px var(--mono)',
                color: 'var(--color-accent-700)',
                textDecoration: 'none',
              }}
            >
              RECEIVING
            </Link>
          }
        />
        {suppliersUnavailable ? null : suppliers.length === 0 ? (
          <EmptyState
            heading="No suppliers in readable scope"
            detail="The authenticated MES1 API returned no supplier masters. This is not a claim that other organizations are empty."
            icon="box"
          />
        ) : (
          <>
            <div
              className="fo-row fo-row-head"
              style={{ gridTemplateColumns: SUPPLIER_GRID, gap: '0 12px' }}
            >
              <span>SUPPLIER</span>
              <span>LEGAL NAME</span>
              <span>SITE</span>
              <span>STATE</span>
              <span>VISIBILITY</span>
            </div>
            {suppliers.map((supplier) => (
              <Link
                key={supplier.id}
                href={`/suppliers/${encodeURIComponent(supplier.id)}`}
                className="fo-row"
                style={{
                  gridTemplateColumns: SUPPLIER_GRID,
                  gap: '0 12px',
                  textDecoration: 'none',
                  color: 'inherit',
                }}
              >
                <span style={{ font: '600 11.5px var(--mono)', color: 'var(--color-accent-800)' }}>
                  {supplier.displayId}
                </span>
                <span className="fo-truncate" style={{ fontSize: 12 }}>
                  {supplier.legalName}
                </span>
                <span className="fo-truncate" style={{ fontSize: 12 }}>
                  {supplier.siteName}
                </span>
                <StateChip label={supplier.state} tone={toneForState(supplier.state)} />
                <span style={{ font: '500 9px var(--mono)', color: 'var(--color-accent-700)' }}>
                  SYNTHETIC
                </span>
              </Link>
            ))}
          </>
        )}
      </Panel>

      <Panel scrollX style={{ marginBottom: 14 }}>
        <PanelHeader
          title="APPROVED SUPPLIER STATUS"
          meta={`commodity ${MES1_DISPLAY.commodity} · process ${MES1_DISPLAY.processFamily}`}
        />
        {statusUnavailable ? null : statusRows.length === 0 ? (
          <EmptyState
            heading="No active POWDER_FEEDSTOCK × COLD_SPRAY scopes"
            detail="Derived status is empty for the authenticated project. Genealogy powder ISSUE must fail closed until an active approved scope exists."
            icon="shield"
          />
        ) : (
          <>
            <div
              className="fo-row fo-row-head"
              style={{ gridTemplateColumns: STATUS_GRID, gap: '0 12px' }}
            >
              <span>SUPPLIER</span>
              <span>STATE</span>
              <span>SCOPE</span>
              <span>EXPIRES</span>
              <span>CONDITIONS</span>
              <span>ACTIVE</span>
            </div>
            {statusRows.map((row) => (
              <Link
                key={`${row.supplierId}-${row.scopeId}`}
                href={`/suppliers/${encodeURIComponent(row.supplierId)}`}
                className="fo-row"
                style={{
                  gridTemplateColumns: STATUS_GRID,
                  gap: '0 12px',
                  textDecoration: 'none',
                  color: 'inherit',
                }}
              >
                <span style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
                  {row.supplierDisplayId}
                </span>
                <StateChip label={row.supplierState} tone={toneForState(row.supplierState)} />
                <span className="fo-truncate" style={{ font: '500 10.5px var(--mono)' }}>
                  {row.scopeDisplayId}
                </span>
                <span style={{ font: '400 10px var(--mono)' }}>
                  {row.expiresAt ? row.expiresAt.slice(0, 10) : 'none'}
                </span>
                <span className="fo-truncate" style={{ fontSize: 11 }}>
                  {row.conditions ?? '—'}
                </span>
                <StateChip
                  label={row.active ? 'ACTIVE' : 'INACTIVE'}
                  tone={row.active ? 'ok' : 'danger'}
                />
              </Link>
            ))}
          </>
        )}
      </Panel>

      {!suppliersUnavailable ? <CreateSupplierForm projectId={data.projectId} /> : null}

      <p
        style={{
          marginTop: 12,
          maxWidth: 820,
          fontSize: 11.5,
          lineHeight: 1.6,
          color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
        }}
      >
        Fixture cue {MES1_DISPLAY.supplier} is the synthetic industrial-pump-cover powder supplier.
        Negative {MES1_DISPLAY.supplierNegative} remains suspended for fail-closed proofs. Free-text
        scopes are rejected at Zod, service, and DB.
      </p>
    </section>
  );
}
