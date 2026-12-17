// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/** Controlled MES2 qualification lifecycle command. */

'use client';

import { useActionState } from 'react';

import { applyLifecycleAction, type Mes2CompetencyActionState } from '../../actions';

const initialState: Mes2CompetencyActionState = { status: 'idle', message: '' };

export function QualificationLifecycleForm({ qualificationId }: { qualificationId: string }) {
  const action = applyLifecycleAction.bind(null, qualificationId);
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <details style={{ gridColumn: '1 / -1', marginTop: 6 }}>
      <summary style={{ cursor: 'pointer', font: '600 9px var(--mono)' }}>
        Record lifecycle event
      </summary>
      <form
        action={formAction}
        style={{
          display: 'grid',
          gridTemplateColumns: '140px minmax(180px, .8fr) minmax(220px, 1fr) auto',
          gap: 8,
          marginTop: 8,
        }}
      >
        <label style={{ display: 'grid', gap: 3, font: '600 9px var(--mono)' }}>
          ACTION
          <select name="action" defaultValue="SUSPEND" required>
            <option value="SUSPEND">SUSPEND</option>
            <option value="REINSTATE">REINSTATE</option>
            <option value="REVOKE">REVOKE</option>
            <option value="CORRECT_EXPIRY">CORRECT_EXPIRY</option>
          </select>
        </label>
        <label style={{ display: 'grid', gap: 3, font: '600 9px var(--mono)' }}>
          CORRECTED EXPIRY (IF USED)
          <input name="correctedExpiresAt" type="datetime-local" />
        </label>
        <label style={{ display: 'grid', gap: 3, font: '600 9px var(--mono)' }}>
          RATIONALE
          <input name="rationale" required maxLength={2000} />
        </label>
        <button type="submit" disabled={pending} style={{ alignSelf: 'end', minHeight: 28 }}>
          {pending ? 'RECORDING…' : 'RECORD EVENT'}
        </button>
        {state.status === 'idle' ? null : (
          <p
            role={state.status === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            style={{ gridColumn: '1 / -1', margin: 0, font: '600 9px var(--mono)' }}
          >
            {state.code ? `${state.code}: ` : ''}
            {state.message}
          </p>
        )}
      </form>
    </details>
  );
}
