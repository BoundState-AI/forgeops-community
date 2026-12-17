// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

/**
 * Module: ForgeOps MES1 receiving workbench
 * Purpose: Operator controls for certificate review, inspection, hold/quarantine,
 * and authorized release/reject on one quality receipt.
 */

import { useActionState } from 'react';
import type { Mes1ReceiptDetail } from '@forgeops/shared';
import { MES1_DISPLAY } from '@forgeops/shared';

import { StateChip } from '../../../../components/cockpit/chip';
import { Panel, PanelHeader } from '../../../../components/cockpit/panel';
import { toneForState } from '../../../../components/cockpit/tone';
import {
  placeHoldAction,
  recordInspectionAction,
  releaseReceiptAction,
  reviewCertificateAction,
  type Mes1ReceivingActionState,
} from '../actions';

const idle: Mes1ReceivingActionState = { status: 'idle', message: '' };

type FormAction = (
  previous: Mes1ReceivingActionState,
  formData: FormData,
) => Promise<Mes1ReceivingActionState>;

export function ReceivingWorkbench({ detail }: { readonly detail: Mes1ReceiptDetail }) {
  const { receipt } = detail;
  const reviewAction = reviewCertificateAction.bind(null, receipt.id);
  const inspectionAction = recordInspectionAction.bind(null, receipt.id);
  const releaseAction = releaseReceiptAction.bind(null, receipt.id);
  const holdPlace = placeHoldAction.bind(null, receipt.id, 'RECORD_HOLD', 'PLACE');
  const holdRelease = placeHoldAction.bind(null, receipt.id, 'RECORD_HOLD', 'RELEASE');
  const quarantinePlace = placeHoldAction.bind(null, receipt.id, 'PHYSICAL_QUARANTINE', 'PLACE');
  const quarantineRelease = placeHoldAction.bind(
    null,
    receipt.id,
    'PHYSICAL_QUARANTINE',
    'RELEASE',
  );

  return (
    <div
      className="mes1-receiving-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.35fr) minmax(280px, .85fr)',
        gap: 14,
        alignItems: 'start',
      }}
    >
      <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
        <CertificatePanel
          action={reviewAction}
          certificates={detail.certificates}
          defaultDisplayId={MES1_DISPLAY.certificate}
        />
        <InspectionPanel
          action={inspectionAction}
          inspections={detail.inspections}
          defaultDisplayId={MES1_DISPLAY.inspection}
        />
        <ReleasePanel
          action={releaseAction}
          releases={detail.releases}
          defaultDisplayId={MES1_DISPLAY.release}
        />
      </div>
      <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
        <HoldPanel
          title="RECORD HOLD"
          meta="separate from physical quarantine and MES4B"
          state={receipt.recordHoldState}
          placeAction={holdPlace}
          releaseAction={holdRelease}
          placeLabel="Place record hold"
          releaseLabel="Release record hold"
        />
        <HoldPanel
          title="PHYSICAL QUARANTINE"
          meta="separate from record hold and CS2 container quarantine"
          state={receipt.physicalQuarantineState}
          placeAction={quarantinePlace}
          releaseAction={quarantineRelease}
          placeLabel="Place physical quarantine"
          releaseLabel="Release physical quarantine"
        />
        <HistoryPanel detail={detail} />
      </div>
    </div>
  );
}

function CertificatePanel({
  action,
  certificates,
  defaultDisplayId,
}: {
  readonly action: FormAction;
  readonly certificates: Mes1ReceiptDetail['certificates'];
  readonly defaultDisplayId: string;
}) {
  const [state, formAction, pending] = useActionState(action, idle);
  return (
    <Panel>
      <PanelHeader title="CERTIFICATE REVIEW" meta={`${certificates.length} decision(s)`} />
      <div style={{ padding: 12, display: 'grid', gap: 10 }}>
        {certificates.length ? (
          <div style={{ display: 'grid', gap: 6 }}>
            {certificates.map((item) => (
              <div key={item.id} style={{ fontSize: 11.5 }}>
                <StateChip label={item.state} tone={toneForState(item.state)} size="sm" />{' '}
                <strong>{item.displayId}</strong> · {item.certificateType}
                <span
                  style={{
                    display: 'block',
                    font: '400 9px var(--mono)',
                    color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
                  }}
                >
                  {item.rationale}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <span style={{ fontSize: 12 }}>No certificate decisions recorded.</span>
        )}
        <form
          action={formAction}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))',
            gap: 6,
          }}
        >
          <input
            name="displayId"
            aria-label="Certificate display id"
            defaultValue={defaultDisplayId}
            required
          />
          <select name="certificateType" aria-label="Certificate type" defaultValue="COC">
            <option value="COC">COC</option>
            <option value="COA">COA</option>
            <option value="OTHER">OTHER</option>
          </select>
          <select name="state" aria-label="Certificate state" defaultValue="ACCEPTED">
            <option value="SUBMITTED">SUBMITTED</option>
            <option value="IN_REVIEW">IN_REVIEW</option>
            <option value="ACCEPTED">ACCEPTED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="WAIVED_WITH_AUTHORITY">WAIVED_WITH_AUTHORITY</option>
          </select>
          <input
            name="rationale"
            aria-label="Certificate rationale"
            placeholder="rationale"
            required
            style={{ gridColumn: '1 / -1' }}
          />
          <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
            {pending ? '…' : 'Record certificate review'}
          </button>
        </form>
        <Status state={state} />
      </div>
    </Panel>
  );
}

function InspectionPanel({
  action,
  inspections,
  defaultDisplayId,
}: {
  readonly action: FormAction;
  readonly inspections: Mes1ReceiptDetail['inspections'];
  readonly defaultDisplayId: string;
}) {
  const [state, formAction, pending] = useActionState(action, idle);
  return (
    <Panel>
      <PanelHeader title="INCOMING INSPECTION" meta={`${inspections.length} record(s)`} />
      <div style={{ padding: 12, display: 'grid', gap: 10 }}>
        {inspections.length ? (
          <div style={{ display: 'grid', gap: 6 }}>
            {inspections.map((item) => (
              <div key={item.id} style={{ fontSize: 11.5 }}>
                <StateChip
                  label={item.disposition}
                  tone={toneForState(item.disposition)}
                  size="sm"
                />{' '}
                <strong>{item.displayId}</strong>
                <span style={{ display: 'block', fontSize: 11 }}>{item.resultsSummary}</span>
              </div>
            ))}
          </div>
        ) : (
          <span style={{ fontSize: 12 }}>No incoming inspections recorded.</span>
        )}
        <form
          action={formAction}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))',
            gap: 6,
          }}
        >
          <input
            name="displayId"
            aria-label="Inspection display id"
            defaultValue={defaultDisplayId}
            required
          />
          <select name="disposition" aria-label="Inspection disposition" defaultValue="PASS">
            <option value="PLANNED">PLANNED</option>
            <option value="IN_PROGRESS">IN_PROGRESS</option>
            <option value="PASS">PASS</option>
            <option value="FAIL">FAIL</option>
            <option value="INCOMPLETE">INCOMPLETE</option>
          </select>
          <input name="methodId" aria-label="Method id" placeholder="method (optional)" />
          <input
            name="instrumentId"
            aria-label="Instrument id"
            placeholder="instrument (optional)"
          />
          <input
            name="resultsSummary"
            aria-label="Results summary"
            placeholder="results summary"
            required
            style={{ gridColumn: '1 / -1' }}
          />
          <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
            {pending ? '…' : 'Record inspection'}
          </button>
        </form>
        <Status state={state} />
      </div>
    </Panel>
  );
}

function HoldPanel({
  title,
  meta,
  state,
  placeAction,
  releaseAction,
  placeLabel,
  releaseLabel,
}: {
  readonly title: string;
  readonly meta: string;
  readonly state: string;
  readonly placeAction: FormAction;
  readonly releaseAction: FormAction;
  readonly placeLabel: string;
  readonly releaseLabel: string;
}) {
  return (
    <Panel>
      <PanelHeader title={title} meta={meta} />
      <div style={{ padding: 12, display: 'grid', gap: 8 }}>
        <StateChip label={state} tone={toneForState(state)} />
        <HoldForm action={placeAction} label={placeLabel} />
        <HoldForm action={releaseAction} label={releaseLabel} />
      </div>
    </Panel>
  );
}

function HoldForm({ action, label }: { readonly action: FormAction; readonly label: string }) {
  const [state, formAction, pending] = useActionState(action, idle);
  return (
    <form action={formAction} style={{ display: 'grid', gap: 5 }}>
      <input name="rationale" aria-label={`${label} rationale`} placeholder="rationale" required />
      <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
        {pending ? '…' : label}
      </button>
      <Status state={state} />
    </form>
  );
}

function ReleasePanel({
  action,
  releases,
  defaultDisplayId,
}: {
  readonly action: FormAction;
  readonly releases: Mes1ReceiptDetail['releases'];
  readonly defaultDisplayId: string;
}) {
  const [state, formAction, pending] = useActionState(action, idle);
  return (
    <Panel>
      <PanelHeader title="AUTHORIZED RELEASE / REJECT" meta={`${releases.length} decision(s)`} />
      <div style={{ padding: 12, display: 'grid', gap: 10 }}>
        {releases.length ? (
          <div style={{ display: 'grid', gap: 6 }}>
            {releases.map((item) => (
              <div key={item.id} style={{ fontSize: 11.5 }}>
                <StateChip
                  label={item.disposition}
                  tone={toneForState(item.disposition)}
                  size="sm"
                />{' '}
                <strong>{item.displayId}</strong>
                <span
                  style={{
                    display: 'block',
                    font: '400 9px var(--mono)',
                    wordBreak: 'break-all',
                  }}
                >
                  snapshot {item.approvalSnapshotSha256}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <span style={{ fontSize: 12 }}>
            No authorized release/reject recorded. Genealogy ISSUE remains blocked until release.
          </span>
        )}
        <form action={formAction} style={{ display: 'grid', gap: 6 }}>
          <input
            name="displayId"
            aria-label="Release display id"
            defaultValue={defaultDisplayId}
            required
          />
          <select
            name="disposition"
            aria-label="Release disposition"
            defaultValue="AUTHORIZED_RELEASE"
          >
            <option value="AUTHORIZED_RELEASE">AUTHORIZED_RELEASE</option>
            <option value="AUTHORIZED_REJECT">AUTHORIZED_REJECT</option>
            <option value="AUTHORIZED_RETURN">AUTHORIZED_RETURN</option>
          </select>
          <input name="rationale" aria-label="Release rationale" placeholder="rationale" required />
          <input
            name="authority"
            aria-label="Release authority"
            placeholder="authority (optional)"
          />
          <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
            {pending ? '…' : 'Record release decision'}
          </button>
        </form>
        <Status state={state} />
      </div>
    </Panel>
  );
}

function HistoryPanel({ detail }: { readonly detail: Mes1ReceiptDetail }) {
  return (
    <Panel>
      <PanelHeader title="RECEIPT CONTEXT" meta="read-only projection" />
      <div style={{ padding: 12, display: 'grid', gap: 8, fontSize: 11.5, lineHeight: 1.45 }}>
        <div>
          <strong>Supplier</strong> · {detail.supplier.displayId} · {detail.supplier.state}
        </div>
        <div>
          <strong>Scope</strong> · {detail.scope.displayId} · {detail.scope.commodity} ×{' '}
          {detail.scope.processFamily} · {detail.scope.state}
        </div>
        <div>
          <strong>PO observation</strong> ·{' '}
          {detail.purchaseOrder
            ? `${detail.purchaseOrder.displayId} · ${detail.purchaseOrder.syncStatus}`
            : 'none'}
        </div>
        <div>
          <strong>Quantity</strong> · {detail.receipt.receivedQuantity}{' '}
          {detail.receipt.quantityUnit}
        </div>
        <div style={{ font: '400 9.5px var(--mono)' }}>
          hold ≠ quarantine ≠ MES4B containment ≠ CS2 container quarantine · ERP mutation false
        </div>
      </div>
    </Panel>
  );
}

function Status({ state }: { readonly state: Mes1ReceivingActionState }) {
  if (state.status === 'idle') return null;
  return (
    <span
      style={{
        fontSize: 11,
        color: state.status === 'error' ? 'var(--danger-text)' : 'var(--ok-text)',
      }}
    >
      {state.message}
      {state.code ? ` · ${state.code}` : ''}
    </span>
  );
}
