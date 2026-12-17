// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

/**
 * Module: ForgeOps MES1 create-supplier form
 * Purpose: Client form for recording a synthetic supplier master.
 */

import { useActionState } from 'react';

import { Panel, PanelHeader } from '../../../components/cockpit/panel';
import { createSupplierAction, type Mes1ActionState } from './actions';

const idle: Mes1ActionState = { status: 'idle', message: '' };

export function CreateSupplierForm({ projectId }: { readonly projectId: string }) {
  const action = createSupplierAction.bind(null, projectId);
  const [state, formAction, pending] = useActionState(action, idle);

  return (
    <Panel>
      <PanelHeader title="CREATE SUPPLIER" meta="idempotent · server-authorized" />
      <form
        action={formAction}
        style={{
          padding: 12,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
          gap: 8,
        }}
      >
        <input name="displayId" aria-label="Supplier display id" placeholder="SUP-SYN-…" required />
        <input name="legalName" aria-label="Legal name" placeholder="legal name" required />
        <input name="siteName" aria-label="Site name" placeholder="site name" required />
        <select name="initialState" aria-label="Initial state" defaultValue="CANDIDATE">
          <option value="CANDIDATE">CANDIDATE</option>
          <option value="APPROVED">APPROVED</option>
          <option value="CONDITIONAL">CONDITIONAL</option>
        </select>
        <button type="submit" disabled={pending} className="fo-btn fo-btn-secondary">
          {pending ? 'Recording…' : 'Create supplier'}
        </button>
        {state.status !== 'idle' ? (
          <span
            style={{
              gridColumn: '1 / -1',
              fontSize: 11,
              color: state.status === 'error' ? 'var(--danger-text)' : 'var(--ok-text)',
            }}
          >
            {state.message}
            {state.code ? ` · ${state.code}` : ''}
          </span>
        ) : null}
      </form>
    </Panel>
  );
}
