// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { Person } from '@forgeops/shared';

import { createDecisionAction, type DecisionActionState } from './actions';
import { prepareDecisionTimeSubmission } from './decision-form-time';

interface DecisionCreateFormProps {
  projectId: string;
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
      {pending ? 'Creating…' : children}
    </button>
  );
}

interface Alternative {
  label: string;
  description: string;
  selected: boolean;
}

function withPatch(base: Alternative, patch: Partial<Alternative>): Alternative {
  return {
    label: patch.label ?? base.label,
    description: patch.description ?? base.description,
    selected: patch.selected ?? base.selected,
  };
}

export function DecisionCreateForm({ projectId, people }: DecisionCreateFormProps) {
  const [state, formAction] = useActionState(createDecisionAction, initialState);
  const [localTimeError, setLocalTimeError] = useState<string | null>(null);
  const [alternatives, setAlternatives] = useState<Alternative[]>([
    { label: 'Route A', description: 'Primary option', selected: true },
    { label: 'Route B', description: 'Alternative', selected: false },
  ] as Alternative[]);

  function updateAlternative(index: number, patch: Partial<Alternative>) {
    setAlternatives((prev) => {
      let next = prev.map((alt, i) => (i === index ? withPatch(alt, patch) : alt));
      if (patch.selected === true) {
        next = next.map((alt, i) => ({
          label: alt.label,
          description: alt.description,
          selected: i === index,
        }));
      }
      return next as Alternative[];
    });
  }

  function addAlternative() {
    setAlternatives((prev) => {
      if (prev.length >= 8) return prev;
      return [
        ...prev,
        {
          label: `Route ${String.fromCharCode(65 + prev.length)}`,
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
      // Ensure exactly one selected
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
      className="space-y-4 rounded-md border border-line bg-surface p-4"
      onSubmit={(event) => setLocalTimeError(prepareDecisionTimeSubmission(event))}
    >
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="alternativesJson" value={serialized} />
      <input type="hidden" name="selectedOption" value={selected?.label ?? ''} />

      <div>
        <label className="block text-sm font-medium" htmlFor="decision-question">
          Question
        </label>
        <input
          id="decision-question"
          name="question"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          required
          placeholder="What route satisfies the requirement?"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium" htmlFor="decision-context">
            Context (optional)
          </label>
          <textarea
            id="decision-context"
            name="context"
            className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
            rows={2}
          />
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="decision-constraints">
            Constraints (optional)
          </label>
          <textarea
            id="decision-constraints"
            name="constraints"
            className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
            rows={2}
          />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Alternatives (exactly one selected)</legend>
        <div className="flex items-center gap-2 text-xs text-muted">
          <button
            type="button"
            className="rounded border border-line px-2 py-0.5"
            onClick={addAlternative}
          >
            Add alternative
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
              Description (optional)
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
          Owner (person id)
          <select
            name="decisionOwnerPersonId"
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
          Authority (person id)
          <select
            name="decisionAuthorityPersonId"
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
        <label className="block text-sm font-medium" htmlFor="decision-rationale">
          Rationale
        </label>
        <textarea
          id="decision-rationale"
          name="rationale"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={3}
          required
          placeholder="Why this decision, what evidence and constraints were decisive."
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="decision-evidence-summary">
          Evidence summary (optional)
        </label>
        <textarea
          id="decision-evidence-summary"
          name="evidenceSummary"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-2 text-sm"
          rows={2}
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="decision-dissent">
          Dissent or unresolved uncertainty (optional)
        </label>
        <input
          id="decision-dissent"
          name="dissentOrUncertainty"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-1 text-sm"
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="decision-reconsider">
          Reconsideration trigger (optional)
        </label>
        <input
          id="decision-reconsider"
          name="reconsiderationTrigger"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-1 text-sm"
        />
      </div>

      <div>
        <label className="block text-sm font-medium" htmlFor="decision-consulted">
          Consulted person ids (comma separated, optional)
        </label>
        <input
          id="decision-consulted"
          name="consultedPersonIds"
          className="mt-1 w-full rounded border border-line bg-background px-3 py-1 font-mono text-sm"
          placeholder="0190f000-... , 0190f000-..."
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
        <Submit>Create decision</Submit>
      </div>

      {state.created ? (
        <p className="text-sm text-emerald-700">
          Decision created: {state.created.decision.displayId}
        </p>
      ) : null}
    </form>
  );
}
