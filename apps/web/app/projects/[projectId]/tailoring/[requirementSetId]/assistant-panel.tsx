// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import {
  ApplicabilitySchema,
  type AssistantDispositionAction,
  type AssistantRunSummary,
  type TailoringAssistantProposal,
  type TailoringEvidenceArtifact,
} from '@forgeops/shared';

import {
  askTailoringAssistantAction,
  recordAssistantDispositionAction,
  type AssistantDispositionActionState,
  type AssistantRequestActionState,
} from './actions';
import { ApplicabilityApprovalFields } from './applicability-approval-fields';
import { EvidenceFields } from './evidence-fields';

interface AssistantPanelProps {
  projectId: string;
  requirementSetId: string;
  sourceRequirementId: string;
  currentAssessmentId: string | null;
  assistantRun: AssistantRunSummary | null;
  evidenceArtifacts: readonly TailoringEvidenceArtifact[];
}

interface RequestFormProps {
  projectId: string;
  requirementSetId: string;
  sourceRequirementId: string;
  idPrefix: string;
  retryOfAssistantRunId?: string;
}

interface ProposalControlsProps {
  projectId: string;
  requirementSetId: string;
  assistantRunId: string;
  proposal: TailoringAssistantProposal;
  idPrefix: string;
  evidenceArtifacts: readonly TailoringEvidenceArtifact[];
  currentAssessmentId: string | null;
  sourceRequirementId: string;
  tailoringSchemeId: string;
}

const initialRequestState: AssistantRequestActionState = {};
const initialDispositionState: AssistantDispositionActionState = {};

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function humanize(value: string): string {
  return value.toLowerCase().replace(/_/g, ' ');
}

function AssistantRequestButton({ retry }: { retry: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button
      className="w-fit rounded-md border border-accent px-4 py-2 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Asking assistant…' : retry ? 'Retry assistant' : 'Ask assistant'}
    </button>
  );
}

function DispositionButton({
  action,
  children,
}: {
  action: AssistantDispositionAction;
  children: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      className={
        action === 'REJECT'
          ? 'w-fit rounded-md border border-warning/50 px-4 py-2 text-sm font-semibold text-warning disabled:opacity-60'
          : 'w-fit rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:opacity-60'
      }
      disabled={pending}
      type="submit"
    >
      {pending ? 'Recording…' : children}
    </button>
  );
}

function ActionFeedback({
  state,
  projectId,
  requirementSetId,
}: {
  state: AssistantDispositionActionState;
  projectId: string;
  requirementSetId: string;
}) {
  if (state.reloadRequired) {
    return (
      <Link
        className="w-fit rounded-md border border-warning/50 px-4 py-2 text-sm font-semibold text-warning hover:border-warning"
        href={matrixPath(projectId, requirementSetId)}
      >
        Reload matrix before deciding
      </Link>
    );
  }

  if (state.error) {
    return (
      <p
        className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
        role="alert"
      >
        {state.error}
      </p>
    );
  }

  if (state.completed) {
    return (
      <p className="m-0 text-sm text-muted" role="status">
        {humanize(state.completed)} recorded. The refreshed row is authoritative.
      </p>
    );
  }

  return null;
}

/** A row-local request form. It sends identifiers, never authoritative context. */
function AssistantRequestForm({
  projectId,
  requirementSetId,
  sourceRequirementId,
  idPrefix,
  retryOfAssistantRunId,
}: RequestFormProps) {
  const [state, formAction] = useActionState(askTailoringAssistantAction, initialRequestState);
  const retry = retryOfAssistantRunId !== undefined;
  const question = state.submitted?.humanQuestion ?? '';
  const additionalContext = state.submitted?.additionalContext ?? '';

  return (
    <form action={formAction} className="grid gap-3" data-testid="tailoring-assistant-request-form">
      <input name="projectId" type="hidden" value={projectId} />
      <input name="requirementSetId" type="hidden" value={requirementSetId} />
      <input name="sourceRequirementId" type="hidden" value={sourceRequirementId} />
      <input name="retryOfAssistantRunId" type="hidden" value={retryOfAssistantRunId ?? ''} />

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-assistant-question`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Question for assistant (optional)
        </span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={question}
          id={`${idPrefix}-assistant-question`}
          key={`question-${question}`}
          maxLength={8_000}
          name="humanQuestion"
          rows={2}
        />
      </label>

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-assistant-context`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Additional context (optional)
        </span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={additionalContext}
          id={`${idPrefix}-assistant-context`}
          key={`context-${additionalContext}`}
          maxLength={8_000}
          name="additionalContext"
          rows={2}
        />
      </label>

      <AssistantRequestButton retry={retry} />

      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}

      {state.requested ? (
        <p className="m-0 text-sm text-muted" role="status">
          Assistant request recorded. The refreshed row will show its proposal or visible failure.
        </p>
      ) : null}
    </form>
  );
}

function DispositionFields({
  projectId,
  requirementSetId,
  assistantRunId,
}: Pick<ProposalControlsProps, 'projectId' | 'requirementSetId' | 'assistantRunId'>) {
  return (
    <>
      <input name="projectId" type="hidden" value={projectId} />
      <input name="requirementSetId" type="hidden" value={requirementSetId} />
      <input name="assistantRunId" type="hidden" value={assistantRunId} />
    </>
  );
}

function ApplicabilityRequestBindingFields({
  currentAssessmentId,
  sourceRequirementId,
  tailoringSchemeId,
}: Pick<
  ProposalControlsProps,
  'currentAssessmentId' | 'sourceRequirementId' | 'tailoringSchemeId'
>) {
  return (
    <>
      <input name="sourceRequirementId" type="hidden" value={sourceRequirementId} />
      <input name="tailoringSchemeId" type="hidden" value={tailoringSchemeId} />
      <input name="supersedesAssessmentId" type="hidden" value={currentAssessmentId ?? ''} />
    </>
  );
}

function AcceptProposalForm({
  projectId,
  requirementSetId,
  assistantRunId,
  proposal,
  idPrefix,
  evidenceArtifacts,
  currentAssessmentId,
  sourceRequirementId,
  tailoringSchemeId,
}: ProposalControlsProps) {
  const [state, formAction] = useActionState(
    recordAssistantDispositionAction,
    initialDispositionState,
  );

  return (
    <form action={formAction} className="grid gap-2">
      <DispositionFields
        assistantRunId={assistantRunId}
        projectId={projectId}
        requirementSetId={requirementSetId}
      />
      <ApplicabilityRequestBindingFields
        currentAssessmentId={currentAssessmentId}
        sourceRequirementId={sourceRequirementId}
        tailoringSchemeId={tailoringSchemeId}
      />
      <input name="action" type="hidden" value="ACCEPT" />
      <input name="applicability" type="hidden" value={proposal.proposedApplicability} />
      <input name="code" type="hidden" value={proposal.proposedTailoringCodeId ?? ''} />
      <input name="rationale" type="hidden" value={proposal.proposedRationale ?? ''} />
      <ApplicabilityApprovalFields
        defaultRequestId={state.submitted?.applicabilityRequestId}
        idPrefix={`${idPrefix}-assistant-accept`}
        isNotApplicable={proposal.proposedApplicability === 'NOT_APPLICABLE'}
      />
      <EvidenceFields
        artifacts={evidenceArtifacts}
        defaultArtifactDocumentRevisionId={state.submitted?.evidenceArtifactDocumentRevisionId}
        defaultSourceLabel={state.submitted?.evidenceSourceLabel}
        defaultSummary={state.submitted?.evidenceSummary}
        idPrefix={`${assistantRunId}-accept`}
        surface="surface"
      />
      <DispositionButton action="ACCEPT">Accept proposal</DispositionButton>
      <ActionFeedback projectId={projectId} requirementSetId={requirementSetId} state={state} />
    </form>
  );
}

function EditAndAcceptProposalForm({
  projectId,
  requirementSetId,
  assistantRunId,
  proposal,
  idPrefix,
  evidenceArtifacts,
  currentAssessmentId,
  sourceRequirementId,
  tailoringSchemeId,
}: ProposalControlsProps) {
  const [state, formAction] = useActionState(
    recordAssistantDispositionAction,
    initialDispositionState,
  );
  const submitted = state.submitted;
  const applicability = submitted?.applicability ?? proposal.proposedApplicability;
  const code = submitted?.code ?? proposal.proposedTailoringCodeId ?? '';
  const rationale = submitted?.rationale ?? proposal.proposedRationale ?? '';
  const [selectedApplicability, setSelectedApplicability] = useState(applicability);

  return (
    <form
      action={formAction}
      className="grid gap-3 rounded-md border border-line bg-background p-4"
    >
      <DispositionFields
        assistantRunId={assistantRunId}
        projectId={projectId}
        requirementSetId={requirementSetId}
      />
      <ApplicabilityRequestBindingFields
        currentAssessmentId={currentAssessmentId}
        sourceRequirementId={sourceRequirementId}
        tailoringSchemeId={tailoringSchemeId}
      />
      <input name="action" type="hidden" value="EDIT_AND_ACCEPT" />
      <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
        Edit before accepting
      </p>

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-assistant-edit-applicability`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Applicability
        </span>
        <select
          className="rounded-md border border-line bg-surface px-3 py-2"
          id={`${idPrefix}-assistant-edit-applicability`}
          name="applicability"
          onChange={(event) => {
            setSelectedApplicability(event.target.value);
          }}
          value={selectedApplicability}
        >
          {ApplicabilitySchema.options.map((option) => (
            <option key={option} value={option}>
              {humanize(option)}
            </option>
          ))}
        </select>
      </label>

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-assistant-edit-code`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Tailoring code ID (optional)
        </span>
        <input
          className="rounded-md border border-line bg-surface px-3 py-2"
          defaultValue={code}
          id={`${idPrefix}-assistant-edit-code`}
          key={`code-${code}`}
          maxLength={60}
          name="code"
        />
      </label>

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-assistant-edit-rationale`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Rationale (optional)
        </span>
        <textarea
          className="rounded-md border border-line bg-surface px-3 py-2"
          defaultValue={rationale}
          id={`${idPrefix}-assistant-edit-rationale`}
          key={`rationale-${rationale}`}
          maxLength={12_000}
          name="rationale"
          rows={4}
        />
      </label>

      <ApplicabilityApprovalFields
        defaultRequestId={submitted?.applicabilityRequestId}
        idPrefix={`${idPrefix}-assistant-edit`}
        isNotApplicable={selectedApplicability === 'NOT_APPLICABLE'}
      />

      <EvidenceFields
        artifacts={evidenceArtifacts}
        defaultArtifactDocumentRevisionId={submitted?.evidenceArtifactDocumentRevisionId}
        defaultSourceLabel={submitted?.evidenceSourceLabel}
        defaultSummary={submitted?.evidenceSummary}
        idPrefix={`${idPrefix}-edit`}
        surface="surface"
      />

      <DispositionButton action="EDIT_AND_ACCEPT">Edit and accept</DispositionButton>
      <ActionFeedback projectId={projectId} requirementSetId={requirementSetId} state={state} />
    </form>
  );
}

function RejectProposalForm({
  projectId,
  requirementSetId,
  assistantRunId,
  idPrefix,
}: Pick<ProposalControlsProps, 'projectId' | 'requirementSetId' | 'assistantRunId' | 'idPrefix'>) {
  const [state, formAction] = useActionState(
    recordAssistantDispositionAction,
    initialDispositionState,
  );
  const rejectionReason = state.submitted?.rejectionReason ?? '';

  return (
    <form action={formAction} className="grid gap-3">
      <DispositionFields
        assistantRunId={assistantRunId}
        projectId={projectId}
        requirementSetId={requirementSetId}
      />
      <input name="action" type="hidden" value="REJECT" />
      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-assistant-rejection-reason`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Rejection reason (optional)
        </span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={rejectionReason}
          id={`${idPrefix}-assistant-rejection-reason`}
          key={`rejection-${rejectionReason}`}
          maxLength={2_000}
          name="rejectionReason"
          rows={2}
        />
      </label>
      <DispositionButton action="REJECT">Reject proposal</DispositionButton>
      <ActionFeedback projectId={projectId} requirementSetId={requirementSetId} state={state} />
    </form>
  );
}

function ProposalDetails({ proposal }: { proposal: TailoringAssistantProposal }) {
  return (
    <div className="grid gap-4 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Proposed applicability
          </dt>
          <dd className="m-0 mt-1">{humanize(proposal.proposedApplicability)}</dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Proposed tailoring code ID
          </dt>
          <dd className="m-0 mt-1">{proposal.proposedTailoringCodeId ?? 'No code proposed'}</dd>
        </div>
      </dl>

      <section>
        <h4 className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Proposed rationale
        </h4>
        <p className="mb-0 mt-1 whitespace-pre-wrap leading-5">
          {proposal.proposedRationale ?? 'No rationale proposed.'}
        </p>
      </section>

      <section>
        <h4 className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Cited supporting source text
        </h4>
        <ul className="mb-0 mt-1 grid gap-2 pl-5">
          {proposal.citedSupportingSourceText.map((citation) => (
            <li className="whitespace-pre-wrap leading-5" key={citation}>
              {citation}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h4 className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Evidence needs
        </h4>
        {proposal.identifiedEvidenceNeeds.length === 0 ? (
          <p className="mb-0 mt-1 text-muted">No additional evidence needs identified.</p>
        ) : (
          <ul className="mb-0 mt-1 grid gap-2 pl-5">
            {proposal.identifiedEvidenceNeeds.map((need) => (
              <li key={need}>{need}</li>
            ))}
          </ul>
        )}
      </section>

      {proposal.possibleGap ? (
        <section>
          <h4 className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Possible gap
          </h4>
          <p className="mb-0 mt-1 whitespace-pre-wrap leading-5">{proposal.possibleGap}</p>
        </section>
      ) : null}

      {proposal.proposedClosureAction ? (
        <section>
          <h4 className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Proposed closure action
          </h4>
          <p className="mb-0 mt-1 whitespace-pre-wrap leading-5">
            {proposal.proposedClosureAction}
          </p>
        </section>
      ) : null}

      <section>
        <h4 className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Assumptions
        </h4>
        {proposal.assumptions.length === 0 ? (
          <p className="mb-0 mt-1 text-muted">No explicit assumptions recorded.</p>
        ) : (
          <ul className="mb-0 mt-1 grid gap-2 pl-5">
            {proposal.assumptions.map((assumption) => (
              <li key={assumption}>{assumption}</li>
            ))}
          </ul>
        )}
      </section>

      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="font-mono text-xs uppercase tracking-[0.14em] text-muted">Uncertainty</dt>
          <dd className="m-0 mt-1 whitespace-pre-wrap">
            {proposal.uncertainty ?? 'No uncertainty statement recorded.'}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            Confidence (informational only)
          </dt>
          <dd className="m-0 mt-1">
            {proposal.confidence === null
              ? 'Not provided'
              : `${Math.round(proposal.confidence * 100)}%`}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function ProposalControls({
  projectId,
  requirementSetId,
  assistantRunId,
  proposal,
  idPrefix,
  evidenceArtifacts,
  currentAssessmentId,
  sourceRequirementId,
  tailoringSchemeId,
}: ProposalControlsProps) {
  return (
    <div className="grid gap-4 border-t border-line pt-4">
      <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
        Human decision required
      </p>
      <AcceptProposalForm
        assistantRunId={assistantRunId}
        currentAssessmentId={currentAssessmentId}
        evidenceArtifacts={evidenceArtifacts}
        idPrefix={idPrefix}
        projectId={projectId}
        proposal={proposal}
        requirementSetId={requirementSetId}
        sourceRequirementId={sourceRequirementId}
        tailoringSchemeId={tailoringSchemeId}
      />
      <EditAndAcceptProposalForm
        assistantRunId={assistantRunId}
        currentAssessmentId={currentAssessmentId}
        idPrefix={idPrefix}
        projectId={projectId}
        proposal={proposal}
        requirementSetId={requirementSetId}
        sourceRequirementId={sourceRequirementId}
        tailoringSchemeId={tailoringSchemeId}
        evidenceArtifacts={evidenceArtifacts}
      />
      <RejectProposalForm
        assistantRunId={assistantRunId}
        idPrefix={idPrefix}
        projectId={projectId}
        requirementSetId={requirementSetId}
      />
    </div>
  );
}

function RecordedDisposition({
  action,
  rejectionReason,
}: {
  action: AssistantDispositionAction;
  rejectionReason: string | null;
}) {
  return (
    <div className="rounded-md border border-line bg-background px-3 py-2 text-sm">
      <p className="m-0 font-semibold">Human decision: {humanize(action)}</p>
      {rejectionReason ? <p className="mb-0 mt-1 text-muted">{rejectionReason}</p> : null}
    </div>
  );
}

/**
 * Keeps model output adjacent to, but visually distinct from, the authoritative
 * matrix assessment. Nothing rendered here changes the record until one of the
 * explicit disposition forms succeeds.
 */
export function AssistantPanel({
  projectId,
  requirementSetId,
  sourceRequirementId,
  currentAssessmentId,
  assistantRun,
  evidenceArtifacts,
}: AssistantPanelProps) {
  const idPrefix = `requirement-${sourceRequirementId}`;

  if (assistantRun === null) {
    return (
      <section className="grid gap-3" aria-label="Tailoring assistant">
        <p className="m-0 text-sm text-muted">
          Ask the assistant for a grounded proposal. It cannot change this assessment.
        </p>
        <AssistantRequestForm
          idPrefix={idPrefix}
          projectId={projectId}
          requirementSetId={requirementSetId}
          sourceRequirementId={sourceRequirementId}
        />
      </section>
    );
  }

  if (assistantRun.status === 'PENDING') {
    return (
      <section
        aria-label="Tailoring assistant request"
        className="grid gap-4 rounded-md border border-line bg-background p-4"
      >
        <div>
          <p className="m-0 font-semibold">Assistant request recorded</p>
          <p className="mb-0 mt-1 text-sm text-muted">
            The request is pending. Refresh the matrix to see its proposal or visible failure. If it
            was interrupted and never completes, ask again — the pending run stays on record and the
            new request is linked to it.
          </p>
        </div>
        <AssistantRequestForm
          idPrefix={`${idPrefix}-retry-pending`}
          projectId={projectId}
          requirementSetId={requirementSetId}
          retryOfAssistantRunId={assistantRun.id}
          sourceRequirementId={sourceRequirementId}
        />
      </section>
    );
  }

  if (assistantRun.status === 'FAILED' && assistantRun.failure) {
    return (
      <section
        aria-label="Tailoring assistant failure"
        className="grid gap-4 rounded-md border border-warning/50 bg-warning/10 p-4"
      >
        <div>
          <p className="m-0 font-semibold">Assistant request failed</p>
          <p className="mb-0 mt-1 text-sm">
            {humanize(assistantRun.failure.code)}: {assistantRun.failure.message}
          </p>
        </div>
        <AssistantRequestForm
          idPrefix={`${idPrefix}-retry`}
          projectId={projectId}
          requirementSetId={requirementSetId}
          retryOfAssistantRunId={assistantRun.id}
          sourceRequirementId={sourceRequirementId}
        />
      </section>
    );
  }

  if (assistantRun.status === 'PROPOSED' && assistantRun.proposal) {
    return (
      <section
        aria-label="Assistant proposal"
        className="grid gap-4 rounded-md border border-accent/40 bg-surface-raised p-4"
      >
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-accent">
            Assistant proposal — not authoritative
          </p>
          <p className="mb-0 mt-1 text-sm text-muted">
            Review the grounded recommendation before recording a human decision.
          </p>
        </div>
        <ProposalDetails proposal={assistantRun.proposal} />
        {assistantRun.disposition ? (
          <RecordedDisposition
            action={assistantRun.disposition.action}
            rejectionReason={assistantRun.disposition.rejectionReason}
          />
        ) : (
          <ProposalControls
            assistantRunId={assistantRun.id}
            currentAssessmentId={currentAssessmentId}
            idPrefix={idPrefix}
            projectId={projectId}
            proposal={assistantRun.proposal}
            requirementSetId={requirementSetId}
            sourceRequirementId={sourceRequirementId}
            tailoringSchemeId={assistantRun.tailoringSchemeId}
            evidenceArtifacts={evidenceArtifacts}
          />
        )}
      </section>
    );
  }

  // The shared contract rejects this state, but a defensive visible error is
  // preferable to silently dropping an auditable run if a future API changes.
  return (
    <section
      aria-label="Tailoring assistant result"
      className="rounded-md border border-warning/50 bg-warning/10 p-4 text-sm"
      role="alert"
    >
      The assistant returned an incomplete result. No assessment was changed.
    </section>
  );
}
