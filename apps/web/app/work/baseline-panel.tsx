// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import type { BaselineImpactBatch, ConfigurationBaseline } from '@forgeops/shared';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';

import {
  captureBaselineAction,
  reproduceAndEvaluateBaselineAction,
  type BaselineActionState,
} from './m24-actions';

export interface BaselineView {
  baseline: ConfigurationBaseline;
  impactBatches: readonly BaselineImpactBatch[];
}

interface BaselinePanelProps {
  workItemId: string;
  projectId: string;
  baselines: readonly BaselineView[];
}

const initialState: BaselineActionState = {};

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Working…' : children}
    </button>
  );
}

export function BaselinePanel({ workItemId, projectId, baselines }: BaselinePanelProps) {
  const [captureState, captureAction] = useActionState(captureBaselineAction, initialState);
  const [reproduceState, reproduceAction] = useActionState(
    reproduceAndEvaluateBaselineAction,
    initialState,
  );
  const [showCapture, setShowCapture] = useState(false);

  return (
    <section
      className="mt-6 rounded-md border border-line bg-surface p-5"
      aria-labelledby="base-heading"
    >
      <div className="flex items-baseline justify-between">
        <h2 id="base-heading" className="text-lg font-semibold">
          Baselines
        </h2>
        <button
          type="button"
          className="text-sm text-accent hover:underline"
          onClick={() => setShowCapture((visible) => !visible)}
        >
          {showCapture ? 'Cancel' : 'Capture baseline'}
        </button>
      </div>

      {baselines.length === 0 ? (
        <p className="mt-3 text-sm text-muted" data-testid="base-empty">
          You have not captured a baseline for this project yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-3" data-testid="base-list">
          {baselines.map(({ baseline, impactBatches }) => (
            <li key={baseline.id} className="rounded border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 font-mono text-xs text-muted">
                <span>{baseline.purpose}</span>
                <span>{new Date(baseline.capturedAt).toLocaleString()}</span>
              </div>
              <p className="mt-1 break-all">snapshot sha {baseline.snapshotSha256}</p>
              <p className="mt-1 break-all text-xs text-muted">
                requirement set {baseline.requirementSetId}
              </p>

              <form action={reproduceAction} className="mt-2 flex flex-wrap items-center gap-2">
                <input type="hidden" name="baselineId" value={baseline.id} />
                <input type="hidden" name="workItemId" value={workItemId} />
                <label className="text-xs">
                  <input type="checkbox" name="doEvaluate" value="true" className="mr-1" />
                  evaluate bounded impact
                </label>
                <label className="text-xs">
                  Max depth
                  <input
                    name="maxDepth"
                    type="number"
                    min="1"
                    max="5"
                    defaultValue="3"
                    className="ml-1 w-14 rounded border border-line bg-background px-1 py-0.5"
                  />
                </label>
                <Submit>Reproduce</Submit>
              </form>

              {impactBatches.length > 0 ? (
                <ul className="mt-2 space-y-1 text-xs text-muted">
                  {impactBatches.map((batch) => (
                    <li key={batch.id}>
                      {batch.status} · {String(batch.itemCount)} items · depth{' '}
                      {String(batch.maxDepth)}
                      {batch.status === 'TRUNCATED' ? ' · overflow surfaced' : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-muted">No impact evaluations yet.</p>
              )}
            </li>
          ))}
        </ul>
      )}

      {showCapture ? (
        <form action={captureAction} className="mt-4 space-y-2 border-t border-line pt-4">
          <input type="hidden" name="workItemId" value={workItemId} />
          <input type="hidden" name="projectId" value={projectId} />
          <label className="block text-sm">
            Requirement set id
            <input
              name="requirementSetId"
              className="mt-1 w-full rounded border border-line bg-background px-2 py-1 font-mono text-sm"
              required
            />
          </label>
          <label className="block text-sm">
            Purpose
            <select
              name="purpose"
              className="mt-1 w-full rounded border border-line bg-background px-2 py-1 text-sm"
              defaultValue="VERIFICATION"
            >
              <option value="VERIFICATION">VERIFICATION</option>
              <option value="RELEASE">RELEASE</option>
              <option value="QUALIFICATION">QUALIFICATION</option>
              <option value="APPROVAL">APPROVAL</option>
              <option value="AUDIT_SNAPSHOT">AUDIT_SNAPSHOT</option>
            </select>
          </label>
          <Submit>Capture</Submit>
          {captureState.error ? <p className="text-sm text-danger">{captureState.error}</p> : null}
          {captureState.captured ? (
            <p className="text-sm text-accent">Captured {captureState.captured.id}</p>
          ) : null}
        </form>
      ) : null}

      {reproduceState.error ? (
        <p className="mt-2 text-sm text-danger">{reproduceState.error}</p>
      ) : null}
      {reproduceState.reproduced ? (
        <div className="mt-2 text-sm">
          <p>
            Stored hash valid: {String(reproduceState.reproduced.storedSnapshotHashValid)} · current
            state match: {String(reproduceState.reproduced.matchesCurrent)}
          </p>
          {reproduceState.reproduced.delta.length > 0 ? (
            <p className="text-amber-700">
              Delta entries: {String(reproduceState.reproduced.delta.length)}
            </p>
          ) : null}
          {reproduceState.evaluated ? (
            <p>Impact batch items: {String(reproduceState.evaluated.itemCount)}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
