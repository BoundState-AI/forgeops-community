// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { Person } from '@forgeops/shared';

import { createRiskAction, type RiskActionState } from './actions';
import { prepareRiskTimeSubmission } from './risk-form-time';

interface RiskCreateFormProps {
  projectId: string;
  people: readonly Person[];
}

const initialState: RiskActionState = {};

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Creating…' : children}
    </button>
  );
}

export function RiskCreateForm({ projectId, people }: RiskCreateFormProps) {
  const [state, formAction] = useActionState(createRiskAction, initialState);
  const [localTimeError, setLocalTimeError] = useState<string | null>(null);

  return (
    <form
      action={formAction}
      className="space-y-4 rounded-md border border-line bg-surface p-4"
      onSubmit={(event) => setLocalTimeError(prepareRiskTimeSubmission(event))}
    >
      <input type="hidden" name="projectId" value={projectId} />

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-title">
          Title
        </label>
        <input
          id="risk-title"
          name="title"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          required
          placeholder="Risk title (≤200 chars)"
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-description">
          Description
        </label>
        <textarea
          id="risk-description"
          name="description"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium" htmlFor="risk-cause">
            Cause
          </label>
          <textarea
            id="risk-cause"
            name="cause"
            className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
            rows={2}
            required
          />
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="risk-event">
            Event
          </label>
          <textarea
            id="risk-event"
            name="event"
            className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
            rows={2}
            required
          />
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-consequence">
          Consequence
        </label>
        <textarea
          id="risk-consequence"
          name="consequence"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={2}
          required
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Likelihood (1-5)
          <input
            name="likelihood"
            type="number"
            min={1}
            max={5}
            required
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            defaultValue={3}
          />
        </label>
        <label className="text-sm">
          Severity (1-5)
          <input
            name="severity"
            type="number"
            min={1}
            max={5}
            required
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            defaultValue={3}
          />
        </label>
        <label className="text-sm">
          Detectability (1-5, optional)
          <input
            name="detectability"
            type="number"
            min={1}
            max={5}
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Mitigation owner
          <select
            name="mitigationOwnerPersonId"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            required
            defaultValue={people[0]?.id ?? ''}
          >
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName} — {p.email}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Review date
          <input
            name="reviewDateLocal"
            type="datetime-local"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            required
          />
        </label>
      </div>
      <input name="reviewDate" type="hidden" />

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-mitigation-plan">
          Mitigation plan
        </label>
        <textarea
          id="risk-mitigation-plan"
          name="mitigationPlan"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Residual likelihood (optional, pair with severity)
          <input
            name="residualLikelihood"
            type="number"
            min={1}
            max={5}
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
          />
        </label>
        <label className="text-sm">
          Residual severity (optional)
          <input
            name="residualSeverity"
            type="number"
            min={1}
            max={5}
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
          />
        </label>
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-rationale">
          Rationale
        </label>
        <textarea
          id="risk-rationale"
          name="rationale"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
        />
      </div>

      {localTimeError ? (
        <p className="text-sm text-red-600" role="alert">
          {localTimeError}
        </p>
      ) : null}

      {state.error ? (
        <p className="text-sm text-red-600" role="alert">
          {state.error}
        </p>
      ) : null}

      <div>
        <Submit>Create risk</Submit>
      </div>

      {state.created ? (
        <p className="text-sm text-emerald-700">Risk created: {state.created.risk.displayId}</p>
      ) : null}
    </form>
  );
}
