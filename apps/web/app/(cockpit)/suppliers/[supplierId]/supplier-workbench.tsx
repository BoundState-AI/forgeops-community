// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

/**
 * Module: ForgeOps MES1 supplier workbench
 * Purpose: Transition and scope controls for one supplier master.
 */

import { useActionState } from 'react';
import type { Mes1Supplier, Mes1SupplierScope, Mes1SupplierState } from '@forgeops/shared';

import { StateChip } from '../../../../components/cockpit/chip';
import { Panel, PanelHeader } from '../../../../components/cockpit/panel';
import { toneForState } from '../../../../components/cockpit/tone';
import { createScopeAction, transitionSupplierAction, type Mes1ActionState } from '../actions';

const idle: Mes1ActionState = { status: 'idle', message: '' };

const ALLOWED: Readonly<Record<Mes1SupplierState, readonly Mes1SupplierState[]>> = {
  CANDIDATE: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  APPROVED: ['CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'],
  CONDITIONAL: ['APPROVED', 'SUSPENDED', 'DISQUALIFIED'],
  SUSPENDED: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  DISQUALIFIED: [],
};

export function SupplierWorkbench({
  supplier,
  scopes,
}: {
  readonly supplier: Mes1Supplier;
  readonly scopes: readonly Mes1SupplierScope[];
}) {
  const transitions = ALLOWED[supplier.state];
  const transitionAction = transitionSupplierAction.bind(null, supplier.id);
  const scopeAction = createScopeAction.bind(null, supplier.id);

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Panel>
        <PanelHeader title="SCOPES" meta={`${scopes.length} recorded`} />
        {scopes.length === 0 ? (
          <div style={{ padding: 12, fontSize: 12 }}>
            No scopes recorded. Approval without an explicit commodity × process scope is refused.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 0 }}>
            {scopes.map((scope) => (
              <div
                key={scope.id}
                className="fo-row"
                style={{
                  gridTemplateColumns: 'minmax(140px,1fr) 140px 120px 110px minmax(140px,1.2fr)',
                  gap: '0 12px',
                }}
              >
                <span style={{ font: '600 11px var(--mono)' }}>{scope.displayId}</span>
                <span style={{ font: '500 10px var(--mono)' }}>
                  {scope.commodity} × {scope.processFamily}
                </span>
                <StateChip label={scope.state} tone={toneForState(scope.state)} />
                <span style={{ font: '400 10px var(--mono)' }}>
                  {scope.expiresAt ? scope.expiresAt.slice(0, 10) : 'no expiry'}
                </span>
                <span className="fo-truncate" style={{ fontSize: 11 }}>
                  {scope.conditions ?? '—'}
                </span>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: 12,
        }}
      >
        <TransitionForm action={transitionAction} transitions={transitions} />
        <ScopeForm action={scopeAction} />
      </div>
    </div>
  );
}

function TransitionForm({
  action,
  transitions,
}: {
  readonly action: (previous: Mes1ActionState, formData: FormData) => Promise<Mes1ActionState>;
  readonly transitions: readonly Mes1SupplierState[];
}) {
  const [state, formAction, pending] = useActionState(action, idle);
  return (
    <Panel>
      <PanelHeader title="TRANSITION" meta="server-side contract only" />
      <form action={formAction} style={{ padding: 12, display: 'grid', gap: 8 }}>
        {transitions.length === 0 ? (
          <span style={{ fontSize: 12 }}>No further transitions are allowed from this state.</span>
        ) : (
          <>
            <select name="toState" aria-label="Target supplier state" defaultValue={transitions[0]}>
              {transitions.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
            <input
              name="rationale"
              aria-label="Transition rationale"
              placeholder="rationale"
              required
            />
            <input name="authority" aria-label="Authority" placeholder="authority (optional)" />
            <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
              {pending ? 'Recording…' : 'Record transition'}
            </button>
          </>
        )}
        <Status state={state} />
      </form>
    </Panel>
  );
}

function ScopeForm({
  action,
}: {
  readonly action: (previous: Mes1ActionState, formData: FormData) => Promise<Mes1ActionState>;
}) {
  const [state, formAction, pending] = useActionState(action, idle);
  return (
    <Panel>
      <PanelHeader title="ADD SCOPE" meta="enumerated commodity × process" />
      <form action={formAction} style={{ padding: 12, display: 'grid', gap: 8 }}>
        <input name="displayId" aria-label="Scope display id" placeholder="SCP-SYN-…" required />
        <select name="commodity" aria-label="Commodity" defaultValue="POWDER_FEEDSTOCK">
          <option value="POWDER_FEEDSTOCK">POWDER_FEEDSTOCK</option>
          <option value="WIRE_FEEDSTOCK">WIRE_FEEDSTOCK</option>
          <option value="HARDWARE">HARDWARE</option>
        </select>
        <select name="processFamily" aria-label="Process family" defaultValue="COLD_SPRAY">
          <option value="COLD_SPRAY">COLD_SPRAY</option>
          <option value="MACHINING">MACHINING</option>
          <option value="INSPECTION">INSPECTION</option>
          <option value="ASSEMBLY">ASSEMBLY</option>
        </select>
        <input name="conditions" aria-label="Conditions" placeholder="conditions (optional)" />
        <input name="authority" aria-label="Scope authority" placeholder="authority (optional)" />
        <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
          {pending ? 'Recording…' : 'Create scope'}
        </button>
        <Status state={state} />
      </form>
    </Panel>
  );
}

function Status({ state }: { readonly state: Mes1ActionState }) {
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
