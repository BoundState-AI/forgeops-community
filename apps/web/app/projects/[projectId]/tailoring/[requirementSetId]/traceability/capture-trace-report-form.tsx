// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';

import { captureTraceabilityReportAction, type TraceabilityCaptureActionState } from '../actions';

const initialState: TraceabilityCaptureActionState = {};

export function CaptureTraceReportForm({
  projectId,
  requirementSetId,
}: {
  projectId: string;
  requirementSetId: string;
}) {
  const [state, formAction, pending] = useActionState(
    captureTraceabilityReportAction,
    initialState,
  );

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="requirementSetId" value={requirementSetId} />
      <button
        type="submit"
        className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-60"
        disabled={pending}
      >
        {pending ? 'Capturing…' : 'Capture traceability report'}
      </button>
      <p className="m-0 text-sm text-muted">
        Stores the exact snapshot and canonical CSV/XLSX bytes. Report is immutable.
      </p>
      {state.capturedReportId ? (
        <p className="m-0 text-sm text-accent" role="status">
          Report captured.
        </p>
      ) : null}
      {state.error ? (
        <p className="m-0 text-sm text-warning" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
