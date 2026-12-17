// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { TestResult } from '@forgeops/shared';

import { reviewTestResultAction, type ProcessEvidenceActionState } from './actions';

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-fit rounded-md border border-accent px-2 py-1 text-xs font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Working…' : label}
    </button>
  );
}

export function TestResultReview({
  projectId,
  pilotId,
  result,
}: {
  projectId: string;
  pilotId: string;
  result: TestResult;
}) {
  const [state, action] = useActionState(reviewTestResultAction, {} as ProcessEvidenceActionState);
  const current = state.testResult ?? result;
  return (
    <div className="mt-2 grid gap-2 rounded-sm border border-line p-2">
      <p className="m-0 text-xs">
        {current.displayKey} · {current.methodKey} · {current.validity}
      </p>
      {current.validity === 'PENDING_REVIEW' ? (
        <div className="flex flex-wrap gap-2">
          {(['APPROVE', 'REJECT'] as const).map((decision) => (
            <form action={action} key={decision}>
              <input name="projectId" type="hidden" value={projectId} />
              <input name="pilotId" type="hidden" value={pilotId} />
              <input name="resultId" type="hidden" value={current.id} />
              <input name="decision" type="hidden" value={decision} />
              <Submit label={decision === 'APPROVE' ? 'Verify evidence' : 'Reject evidence'} />
            </form>
          ))}
        </div>
      ) : null}
      {state.error ? <p className="m-0 text-xs text-danger">{state.error}</p> : null}
    </div>
  );
}
