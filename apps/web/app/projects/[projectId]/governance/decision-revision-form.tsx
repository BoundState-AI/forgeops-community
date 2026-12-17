// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { DecisionDetail, Person } from '@forgeops/shared';

import { createDecisionRevisionAction, type DecisionActionState } from './actions';
import { prepareDecisionTimeSubmission } from './decision-form-time';

interface DecisionRevisionFormProps {
  projectId: string;
  decision: DecisionDetail;
  people: readonly Person[];
}

const initialState: DecisionActionState = {};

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

interface Alternative {
  label: string;
  description: string;
  selected: boolean;
}

export function DecisionRevisionForm({ projectId, decision, people }: DecisionRevisionFormProps) {
  const [state, formAction] = useActionState(createDecisionRevisionAction, initialState);
  const [localTimeError, setLocalTimeError] = useState<string | null>(null);
  const latest = decision.latestRevision;
  const nextRev = (latest.revisionNumber ?? 1) + 1;

  const [alternatives, setAlternatives] = useState<Alternative[]>(() =>
    decision.alternatives.map((alternative) => ({
      label: alternative.label,
      description: alternative.description ?? '',
      selected: alternative.selected,
    })),
  );

  function updateAlternative(index: number, patch: Partial<Alternative>) {
    setAlternatives((prev) => {
      const next = prev.map((alt, i) => (i === index ? { ...alt, ...patch } : alt));
      if (patch.selected === true) {
        return next.map((alt, i) => ({ ...alt, selected: i === index }));
      }
      return next;
    });
  }

  function addAlternative() {
    setAlternatives((prev) => {
      if (prev.length >= 8) return prev;
      return [
        ...prev,
        {
          label: `Option ${String.fromCharCode(65 + prev.length)}`,
          description: '',
          selected: false,
        },
      ];
    });
  }

  function removeAlternative() {
    setAlternatives((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.slice(0, -1);
      if (!next.some((a) => a.selected)) {
        const first = next[0];
        if (first) next[0] = { ...first, selected: true };
      }
      return next;
    });
  }

  const selected = alternatives.find((a) => a.selected) ?? alternatives[0];
  const serialized = JSON.stringify(
    alternatives.map((a) => ({
      label: a.label,
      description: a.description || null,
      selected: a.selected,
    })),
  );

  return (
    <form
      action={formAction}
      className="mt-4 space-y-4 rounded-md border border-line bg-surface p-4"
      onSubmit={(event) => setLocalTimeError(prepareDecisionTimeSubmission(event))}
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="decisionId" value={decision.decision.id} />
      <input type="hidden" name="expectedRevisionNumber" value={String(nextRev)} />
      <input type="hidden" name="predecessorRevisionId" value={latest.id} />
      <input type="hidden" name="alternativesJson" value={serialized} />
      <input type="hidden" name="selectedOption" value={selected?.label ?? ''} />

      <p className="text-xs text-muted">
        Appending revision {nextRev}. Predecessor: {latest.id.slice(0, 8)}… (exact concurrency
        enforced)
      </p>

      <div>
        <label className="block text-sm font-medium" htmlFor="rev-question">
          Question (can restate or refine)
        </label>
        <input
          id="rev-question"
          name="question"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          required
          defaultValue={latest.question}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Alternatives (exactly one selected)</legend>
        <div className="flex items-center gap-2 text-xs text-muted">
          <button
            type="button"
            className="rounded border border-line px-2 py-0.5"
            onClick={addAlternative}
          >
            Add
          </button>
          <button
            type="button"
            className="rounded border border-line px-2 py-0.5"
            onClick={removeAlternative}
            disabled={alternatives.length <= 1}
          >
            Remove last
          </button>
        </div>
        {alternatives.map((alt, i) => (
          <div
            key={i}
            className="grid gap-2 rounded border border-line p-3 sm:grid-cols-[1fr,1fr,auto]"
          >
            <label className="text-sm">
              Label
              <input
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                required
                value={alt.label}
                onChange={(e) => updateAlternative(i, { label: e.target.value })}
              />
            </label>
            <label className="text-sm">
              Description
              <input
                className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
                value={alt.description}
                onChange={(e) => updateAlternative(i, { description: e.target.value })}
              />
            </label>
            <label className="flex items-center gap-2 pt-6 text-sm">
              <input
                type="radio"
                name="alternativeSelection"
                checked={alt.selected}
                onChange={() => updateAlternative(i, { selected: true })}
              />
              Selected
            </label>
          </div>
        ))}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Owner
          <select
            name="decisionOwnerPersonId"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            required
            defaultValue={latest.decisionOwnerPersonId}
          >
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Authority
          <select
            name="decisionAuthorityPersonId"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            required
            defaultValue={latest.decisionAuthorityPersonId}
          >
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          Decision date
          <input
            name="decisionDateLocal"
            type="datetime-local"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
            required
          />
        </label>
        <label className="text-sm">
          Review date (optional)
          <input
            name="reviewDateLocal"
            type="datetime-local"
            className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
          />
        </label>
      </div>
      <input name="decisionDate" type="hidden" />
      <input name="reviewDate" type="hidden" />

      <div>
        <label className="block text-sm font-medium" htmlFor="rev-rationale">
          Rationale for this revision
        </label>
        <textarea
          id="rev-rationale"
          name="rationale"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
          defaultValue={latest.rationale}
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="rev-evidence">
          Evidence summary (optional)
        </label>
        <textarea
          id="rev-evidence"
          name="evidenceSummary"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={2}
          defaultValue={latest.evidenceSummary ?? ''}
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="rev-dissent">
          Dissent / uncertainty (optional)
        </label>
        <input
          id="rev-dissent"
          name="dissentOrUncertainty"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-1 text-sm"
          defaultValue={latest.dissentOrUncertainty ?? ''}
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="rev-reconsider">
          Reconsideration trigger (optional)
        </label>
        <input
          id="rev-reconsider"
          name="reconsiderationTrigger"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-1 text-sm"
          defaultValue={latest.reconsiderationTrigger ?? ''}
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="rev-consulted">
          Consulted person ids (comma)
        </label>
        <input
          id="rev-consulted"
          name="consultedPersonIds"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-1 font-mono text-sm"
          defaultValue={(decision.consultedParticipants || []).map((p) => p.personId).join(',')}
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
