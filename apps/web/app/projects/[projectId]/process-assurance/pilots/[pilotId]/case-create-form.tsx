// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';

import { createApplicationCaseAction, type ProcessAssuranceActionState } from './actions';

const initialState: ProcessAssuranceActionState = {};

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Creating…' : 'Create application case'}
    </button>
  );
}

const fieldClass = 'w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm';

export function CaseCreateForm({
  projectId,
  pilotId,
  analogueIdentityKey,
}: {
  projectId: string;
  pilotId: string;
  analogueIdentityKey: string;
}) {
  const [state, formAction] = useActionState(createApplicationCaseAction, initialState);

  return (
    <form action={formAction} className="grid gap-3">
      <input name="projectId" type="hidden" value={projectId} />
      <input name="pilotId" type="hidden" value={pilotId} />
      <label className="grid gap-1 text-sm">
        Display key
        <input className={fieldClass} name="displayKey" required />
      </label>
      <label className="grid gap-1 text-sm">
        Function
        <textarea className={fieldClass} name="function" required rows={2} />
      </label>
      <label className="grid gap-1 text-sm">
        Criticality
        <select className={fieldClass} defaultValue="UNCLASSIFIED" name="criticality">
          <option value="UNCLASSIFIED">UNCLASSIFIED (fails closed)</option>
          <option value="DEVELOPMENT">DEVELOPMENT</option>
          <option value="PRODUCTION_INTENT">PRODUCTION_INTENT</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Substrate
        <input className={fieldClass} name="substrate" required />
      </label>
      <label className="grid gap-1 text-sm">
        Substrate condition
        <input className={fieldClass} name="substrateCondition" required />
      </label>
      <label className="grid gap-1 text-sm">
        Geometry / access
        <input className={fieldClass} name="geometryAccess" required />
      </label>
      <label className="grid gap-1 text-sm">
        Environment
        <input className={fieldClass} name="environment" required />
      </label>
      <label className="grid gap-1 text-sm">
        Required properties
        <textarea className={fieldClass} name="requiredProperties" required rows={2} />
      </label>
      <label className="grid gap-1 text-sm">
        Finishing / inspection
        <textarea className={fieldClass} name="finishingInspection" required rows={2} />
      </label>
      <label className="grid gap-1 text-sm">
        Assumptions JSON
        <textarea className={fieldClass} defaultValue="[]" name="assumptionsJson" rows={4} />
      </label>
      <label className="grid gap-1 text-sm">
        Analogues JSON
        <textarea
          className={fieldClass}
          defaultValue={JSON.stringify(
            analogueIdentityKey
              ? [
                  {
                    materialIdentityKey: analogueIdentityKey,
                    role: 'REFERENCE',
                    rationale: 'Explicit analogue record; not equivalence.',
                  },
                ]
              : [],
            null,
            2,
          )}
          name="analoguesJson"
          rows={5}
        />
      </label>
      <label className="grid gap-1 text-sm">
        Released requirements baseline revision id
        <input className={fieldClass} name="requirementsBaselineRevisionId" required />
      </label>
      {state.error ? <p className="m-0 text-sm text-danger">{state.error}</p> : null}
      <Submit />
    </form>
  );
}
