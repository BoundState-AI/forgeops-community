// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { useActionState } from 'react';

import { freezeMatrixRevisionAction, type MatrixRevisionFreezeActionState } from './actions';

const initialState: MatrixRevisionFreezeActionState = {};

function revisionsPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}/matrix-revisions`;
}

/**
 * This intentionally says what it does: capture a status report. It does not
 * imply that every assessment is decided or every gap is resolved.
 */
export function FreezeMatrixRevisionForm({
  projectId,
  requirementSetId,
}: {
  projectId: string;
  requirementSetId: string;
}) {
  const [state, formAction, pending] = useActionState(freezeMatrixRevisionAction, initialState);

  return (
    <section
      aria-label="Freeze matrix status report"
      className="grid gap-3 rounded-md border border-line bg-surface p-4"
    >
      <div>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-accent">
          Frozen status report
        </p>
        <p className="mb-0 mt-2 max-w-3xl text-sm leading-6 text-muted">
          Capture this matrix exactly as it stands. Undecided requirements, open gaps, and open
          closure actions remain visible in the report; freezing does not assert completion.
        </p>
      </div>
      <form action={formAction} className="flex flex-wrap items-center gap-3">
        <input name="projectId" type="hidden" value={projectId} />
        <input name="requirementSetId" type="hidden" value={requirementSetId} />
        <button
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? 'Freezing status report…' : 'Freeze status report'}
        </button>
        {state.frozenMatrixRevisionId ? (
          <p className="m-0 text-sm text-accent" role="status">
            Status report frozen.{' '}
            <Link
              className="font-semibold underline"
              href={`${revisionsPath(projectId, requirementSetId)}/${encodeURIComponent(
                state.frozenMatrixRevisionId,
              )}`}
            >
              View stored report
            </Link>
          </p>
        ) : null}
        {state.error ? (
          <p className="m-0 text-sm text-warning" role="alert">
            {state.error}
          </p>
        ) : null}
      </form>
    </section>
  );
}
