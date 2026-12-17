// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import type { AdjudicationSessionCandidate } from '@forgeops/shared';

import {
  startAdjudicationSessionAction,
  type StartSessionActionState,
} from './[sessionId]/actions';

interface StartSessionFormProps {
  projectId: string;
  candidates: readonly AdjudicationSessionCandidate[];
}

const initialState: StartSessionActionState = {};

function sessionPath(projectId: string, sessionId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/adjudication-sessions/${encodeURIComponent(sessionId)}`;
}

function StartButton() {
  const { pending } = useFormStatus();

  return (
    <button
      className="w-fit rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Opening session…' : 'Open adjudication session'}
    </button>
  );
}

/**
 * The client submits opaque source selectors only. It never sends a copied
 * requirement string, a claim, or a proposed judgment back to the server.
 */
export function StartAdjudicationSessionForm({ projectId, candidates }: StartSessionFormProps) {
  const [state, formAction] = useActionState(startAdjudicationSessionAction, initialState);
  const [selectedId, setSelectedId] = useState(candidates[0]?.sourceRequirementId ?? '');
  const selected = candidates.find((candidate) => candidate.sourceRequirementId === selectedId);

  if (candidates.length === 0 || !selected) {
    return (
      <p className="m-0 text-sm text-muted">
        No unassessed frozen requirements are available for this project. A new session cannot
        silently reuse an existing authoritative assessment.
      </p>
    );
  }

  return (
    <form action={formAction} className="grid gap-3" data-testid="adjudication-session-start-form">
      <input name="projectId" type="hidden" value={projectId} />
      <input name="requirementSetId" type="hidden" value={selected.requirementSetId} />
      <input name="sourceRequirementId" type="hidden" value={selected.sourceRequirementId} />

      <label className="grid gap-1 text-sm" htmlFor="adjudication-session-requirement">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Previously unassessed frozen requirement
        </span>
        <select
          className="rounded-md border border-line bg-background px-3 py-2"
          id="adjudication-session-requirement"
          onChange={(event) => {
            setSelectedId(event.target.value);
          }}
          value={selectedId}
        >
          {candidates.map((candidate) => (
            <option key={candidate.sourceRequirementId} value={candidate.sourceRequirementId}>
              {candidate.sourceTag}
            </option>
          ))}
        </select>
      </label>

      <p className="m-0 text-sm text-muted">
        ForgeOps will verify the selected requirement, synthetic-session scope, engagement pack, and
        your authorization before creating anything.
      </p>

      <StartButton />

      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}

      {state.createdSessionId ? (
        <Link
          className="w-fit rounded-md border border-accent px-4 py-2 text-sm font-semibold text-accent hover:bg-accent/10"
          href={sessionPath(projectId, state.createdSessionId)}
        >
          Open the new session
        </Link>
      ) : null}
    </form>
  );
}
