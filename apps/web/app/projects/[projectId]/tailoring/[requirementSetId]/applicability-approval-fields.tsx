// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { startTransition, useActionState, type MouseEvent } from 'react';

import {
  approveApplicabilityRequestAction,
  createApplicabilityRequestAction,
  type ApplicabilityApprovalActionState,
  type ApplicabilityRequestActionState,
} from './actions';

interface ApplicabilityApprovalFieldsProps {
  defaultRequestId: string | undefined;
  idPrefix: string;
  isNotApplicable: boolean;
}

const initialRequestState: ApplicabilityRequestActionState = {};
const initialApprovalState: ApplicabilityApprovalActionState = {};

function dispatchParentForm(
  event: MouseEvent<HTMLButtonElement>,
  action: (formData: FormData) => void,
) {
  const form = event.currentTarget.form;

  if (form === null) {
    return;
  }

  startTransition(() => {
    action(new FormData(form));
  });
}

/**
 * The request id is intentionally copyable and editable. The requester must
 * hand it to a different Quality Engineer, who may approve it in another
 * authenticated browser before the requester records the bound assessment.
 */
export function ApplicabilityApprovalFields({
  defaultRequestId,
  idPrefix,
  isNotApplicable,
}: ApplicabilityApprovalFieldsProps) {
  const [requestState, requestAction, requestPending] = useActionState(
    createApplicabilityRequestAction,
    initialRequestState,
  );
  const [approvalState, approvalAction, approvalPending] = useActionState(
    approveApplicabilityRequestAction,
    initialApprovalState,
  );
  const requestId =
    approvalState.approvedRequestId ??
    approvalState.submittedRequestId ??
    requestState.requestId ??
    defaultRequestId ??
    '';

  if (!isNotApplicable) {
    return <input name="applicabilityRequestId" type="hidden" value="" />;
  }

  const requestError = requestState.error;
  const approvalError = approvalState.error;

  return (
    <fieldset
      className="grid gap-3 rounded-md border border-warning/40 bg-warning/5 p-4"
      data-testid="not-applicable-approval"
    >
      <legend className="px-1 font-mono text-xs uppercase tracking-[0.14em] text-warning">
        Independent NOT_APPLICABLE approval
      </legend>
      <p className="m-0 text-sm leading-5 text-muted">
        First create a request bound to these exact assessment values. A different Quality Engineer
        must approve its ID before the requester saves the assessment.
      </p>

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-applicability-request-id`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Approval request ID
        </span>
        <input
          autoComplete="off"
          className="rounded-md border border-line bg-background px-3 py-2 font-mono text-sm"
          defaultValue={requestId}
          id={`${idPrefix}-applicability-request-id`}
          key={requestId}
          name="applicabilityRequestId"
          placeholder="Create a request or paste its ID"
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <button
          className="w-fit rounded-md border border-accent px-3 py-2 text-sm font-semibold text-accent disabled:opacity-60"
          disabled={requestPending || approvalPending}
          onClick={(event) => {
            dispatchParentForm(event, requestAction);
          }}
          type="button"
        >
          {requestPending ? 'Creating request…' : 'Create approval request'}
        </button>
        <button
          className="w-fit rounded-md border border-warning/60 px-3 py-2 text-sm font-semibold text-warning disabled:opacity-60"
          disabled={requestPending || approvalPending}
          onClick={(event) => {
            dispatchParentForm(event, approvalAction);
          }}
          type="button"
        >
          {approvalPending ? 'Approving request…' : 'Approve as Quality Engineer'}
        </button>
      </div>

      {requestState.requestId ? (
        <p className="m-0 text-sm text-muted" role="status">
          Request created. Give this ID to a different Quality Engineer, then keep it here for the
          final save.
        </p>
      ) : null}
      {approvalState.approvedRequestId ? (
        <p className="m-0 text-sm text-muted" role="status">
          Independent approval recorded. The requester can now save the unchanged assessment.
        </p>
      ) : null}
      {requestError ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {requestError}
        </p>
      ) : null}
      {approvalError ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {approvalError}
        </p>
      ) : null}
    </fieldset>
  );
}
