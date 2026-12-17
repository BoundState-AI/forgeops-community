// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { Person, RiskDetail, RiskState } from '@forgeops/shared';
import { riskTransitionAllowed } from '@forgeops/shared';

import { createRiskRevisionAction, type RiskActionState } from './actions';
import { prepareRiskTimeSubmission } from './risk-form-time';

interface RiskRevisionFormProps {
  projectId: string;
  risk: RiskDetail;
  people: readonly Person[];
}

const initialState: RiskActionState = {};

const ALL_STATES: RiskState[] = ['OPEN', 'MITIGATING', 'ACCEPTED', 'CLOSED'];

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Appending revision…' : children}
    </button>
  );
}

export function RiskRevisionForm({ projectId, risk, people }: RiskRevisionFormProps) {
  const [state, formAction] = useActionState(createRiskRevisionAction, initialState);
  const [localTimeError, setLocalTimeError] = useState<string | null>(null);
  const latest = risk.latestRevision;
  const nextRev = (latest.revisionNumber ?? 1) + 1;

  const priorState = latest.state;
  const allowedNextStates = ALL_STATES.filter((s) => riskTransitionAllowed(priorState, s));

  const [selectedState, setSelectedState] = useState<RiskState>(priorState);

  return (
    <form
      action={formAction}
      className="mt-4 space-y-4 rounded-md border border-line bg-surface p-4"
      onSubmit={(event) => setLocalTimeError(prepareRiskTimeSubmission(event))}
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="riskId" value={risk.risk.id} />
      <input type="hidden" name="expectedRevisionNumber" value={String(nextRev)} />
      <input type="hidden" name="predecessorRevisionId" value={latest.id} />

      <p className="text-xs text-muted">
        Appending revision {nextRev}. Predecessor: {latest.id.slice(0, 8)}… (exact concurrency
        enforced). Prior state: {priorState}
      </p>

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-rev-title">
          Title
        </label>
        <input
          id="risk-rev-title"
          name="title"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          required
          defaultValue={latest.title}
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-rev-description">
          Description
        </label>
        <textarea
          id="risk-rev-description"
          name="description"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
          defaultValue={latest.description}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium" htmlFor="risk-rev-cause">
            Cause
          </label>
          <textarea
            id="risk-rev-cause"
            name="cause"
            className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
            rows={2}
            required
            defaultValue={latest.cause}
          />
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="risk-rev-event">
            Event
          </label>
          <textarea
            id="risk-rev-event"
            name="event"
            className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
            rows={2}
            required
            defaultValue={latest.event}
          />
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-rev-consequence">
          Consequence
        </label>
        <textarea
          id="risk-rev-consequence"
          name="consequence"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={2}
          required
          defaultValue={latest.consequence}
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
            defaultValue={latest.likelihood}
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
            defaultValue={latest.severity}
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
            defaultValue={latest.detectability ?? ''}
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
            defaultValue={latest.mitigationOwnerPersonId}
          >
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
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
        <label className="block text-sm font-medium" htmlFor="risk-rev-mitigation-plan">
          Mitigation plan
        </label>
        <textarea
          id="risk-rev-mitigation-plan"
          name="mitigationPlan"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
          defaultValue={latest.mitigationPlan}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Residual likelihood (optional)
          <input
            name="residualLikelihood"
            type="number"
            min={1}
            max={5}
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            defaultValue={latest.residualLikelihood ?? ''}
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
            defaultValue={latest.residualSeverity ?? ''}
          />
        </label>
        <label className="text-sm">
          State (allowed transitions + same-state)
          <select
            name="state"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            value={selectedState}
            onChange={(e) => setSelectedState(e.target.value as RiskState)}
          >
            {allowedNextStates.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="risk-rev-rationale">
          Rationale for this revision
        </label>
        <textarea
          id="risk-rev-rationale"
          name="rationale"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
          defaultValue={latest.rationale}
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
        <Submit>Append revision</Submit>
      </div>

      {state.revised ? (
        <p className="text-sm text-emerald-700">
          Revision {state.revised.latestRevision.revisionNumber} appended.
        </p>
      ) : null}
    </form>
  );
}
