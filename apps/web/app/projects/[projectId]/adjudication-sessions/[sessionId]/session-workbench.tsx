// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { selectEngagementPackReadinessMapping } from '@forgeops/shared';
import type {
  AdjudicationAdvisorQuestionOutput,
  AdjudicationAdvisorProposalOutput,
  AdjudicationSessionDetail,
  AdvisorTurn,
  WorkItem,
} from '@forgeops/shared';

import {
  answerAdjudicationAdvisorAction,
  askAdjudicationAdvisorAction,
  confirmActionWorkItemLinkAction,
  recordHumanJudgmentsAction,
  recordSessionClaimAction,
  retryAdjudicationAdvisorProposalAction,
  type ActionConfirmationActionState,
  type AdvisorAnswerActionState,
  type AdvisorProposalRetryActionState,
  type AdvisorQuestionActionState,
  type HumanJudgmentActionState,
  type SessionClaimActionState,
} from './actions';

interface SessionWorkbenchProps {
  projectId: string;
  workspace: AdjudicationSessionDetail;
  workItems: readonly WorkItem[];
  /** UI affordance only; the ForgeOps API remains the authorization boundary. */
  canAdjudicate: boolean;
}

const initialQuestionState: AdvisorQuestionActionState = {};
const initialAnswerState: AdvisorAnswerActionState = {};
const initialProposalRetryState: AdvisorProposalRetryActionState = {};
const initialClaimState: SessionClaimActionState = {};
const initialJudgmentState: HumanJudgmentActionState = {};
const initialConfirmationState: ActionConfirmationActionState = {};

type SubmittedJudgmentValues = NonNullable<HumanJudgmentActionState['submitted']>;
type SubmittedJudgmentArrayField =
  | 'evidenceDocumentRevisionIds'
  | 'openActionRecordIds'
  | 'readinessBasisSessionClaimIds'
  | 'responsibilityBasisSessionClaimIds';
type SubmittedJudgmentScalarField = Exclude<
  keyof SubmittedJudgmentValues,
  SubmittedJudgmentArrayField
>;

const implementationFacts = ['NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'NOT_REQUIRED'] as const;
const verificationFacts = ['NOT_STARTED', 'PLANNED', 'VERIFIED', 'NOT_REQUIRED'] as const;
const evidenceFacts = ['NOT_COLLECTED', 'COLLECTED', 'ACCEPTED', 'NOT_REQUIRED'] as const;
const claimConfidences = ['CONFIRMED', 'ASSUMED', 'TBD'] as const;
const claimKinds = [
  'SCOPE_BASIS',
  'CONTEXT',
  'READINESS_BASIS',
  'AUTHORITY_BASIS',
  'OTHER',
] as const;

function humanize(value: string): string {
  return value.toLowerCase().replaceAll('_', ' ');
}

function renderedAt(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function locatorLabel(locator: AdjudicationSessionDetail['requirement']['locator']): string | null {
  const pieces = [
    locator.section ? `§ ${locator.section}` : null,
    locator.page ? `p. ${String(locator.page)}` : null,
    ...Object.entries(locator.additional).map(([key, value]) => `${key}: ${value}`),
  ].filter((value): value is string => value !== null);

  return pieces.length > 0 ? pieces.join(' · ') : null;
}

function citationLabel(
  citation: AdjudicationAdvisorProposalOutput['citedSupportingSourceText'][number],
): string {
  const locator = citation.locator ? locatorLabel(citation.locator) : null;

  return [citation.sourceTag, locator]
    .filter((value): value is string => value !== null)
    .join(' · ');
}

function SubmitButton({ children, pendingLabel }: { children: string; pendingLabel: string }) {
  const { pending } = useFormStatus();

  return (
    <button
      className="w-fit rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

function CitationList({
  citations,
}: {
  citations: readonly AdjudicationAdvisorProposalOutput['citedSupportingSourceText'][number][];
}) {
  if (citations.length === 0) {
    return <p className="m-0 text-sm text-muted">No supporting source text was cited.</p>;
  }

  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {citations.map((citation, index) => (
        <li
          className="rounded-md border border-line bg-background px-3 py-2 text-sm"
          key={`${citation.sourceId}-${String(index)}`}
        >
          <p className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
            {citationLabel(citation) || citation.sourceKind}
          </p>
          <pre className="mb-0 mt-2 whitespace-pre-wrap font-sans text-sm leading-5 text-foreground">
            {citation.quotedText}
          </pre>
        </li>
      ))}
    </ul>
  );
}

function RequirementCard({ workspace }: { workspace: AdjudicationSessionDetail }) {
  const locator = locatorLabel(workspace.requirement.locator);

  return (
    <section
      aria-labelledby="adjudication-requirement-heading"
      className="border-b border-line py-7"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="m-0 text-xl font-semibold" id="adjudication-requirement-heading">
          Immutable source requirement
        </h2>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          {workspace.requirement.sourceTag}
          {workspace.requirement.sourceModality ? ` · ${workspace.requirement.sourceModality}` : ''}
          {locator ? ` · ${locator}` : ''}
        </p>
      </div>
      <article className="mt-4 rounded-md border border-line bg-surface p-5">
        <pre
          className="m-0 whitespace-pre-wrap font-sans text-sm leading-6 text-foreground"
          data-testid="adjudication-source-verbatim"
        >
          {workspace.requirement.verbatimText}
        </pre>
        <p className="mb-0 mt-4 text-sm text-muted">
          This is the exact frozen source text. The workbench sends selectors to the API; neither an
          advisor nor a human editor can alter these words here.
        </p>
      </article>
    </section>
  );
}

function RecordSessionClaimForm({
  projectId,
  sessionId,
  sourceRequirementId,
}: {
  projectId: string;
  sessionId: string;
  sourceRequirementId: string;
}) {
  const [state, formAction] = useActionState(recordSessionClaimAction, initialClaimState);

  return (
    <form
      action={formAction}
      className="mt-4 grid gap-3 rounded-md border border-line bg-surface p-4"
    >
      <input name="projectId" type="hidden" value={projectId} />
      <input name="sessionId" type="hidden" value={sessionId} />
      <input name="sourceRequirementId" type="hidden" value={sourceRequirementId} />
      <p className="m-0 text-sm font-semibold">Record a human claim</p>
      <p className="m-0 text-sm text-muted">
        Claims are immutable context for the session. The API verifies the project, session, and
        requirement scope before it records one.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm" htmlFor="adjudication-claim-kind">
          <span>Claim kind</span>
          <select
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={state.submittedKind ?? 'SCOPE_BASIS'}
            id="adjudication-claim-kind"
            name="kind"
          >
            {claimKinds.map((kind) => (
              <option key={kind} value={kind}>
                {humanize(kind)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-claim-confidence">
          <span>Evidence confidence (informational)</span>
          <select
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={state.submittedConfidence ?? 'TBD'}
            id="adjudication-claim-confidence"
            name="confidence"
          >
            {claimConfidences.map((confidence) => (
              <option key={confidence} value={confidence}>
                {humanize(confidence)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="grid gap-1 text-sm" htmlFor="adjudication-claim-statement">
        <span>Claim statement — immutable once recorded</span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={state.submittedStatement ?? ''}
          id="adjudication-claim-statement"
          maxLength={8_000}
          name="statement"
          required
          rows={3}
        />
      </label>
      <label className="grid gap-1 text-sm" htmlFor="adjudication-claim-source-label">
        <span>Source label (optional)</span>
        <input
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={state.submittedSourceLabel ?? ''}
          id="adjudication-claim-source-label"
          maxLength={300}
          name="sourceLabel"
          type="text"
        />
      </label>
      <SubmitButton pendingLabel="Recording claim…">Record claim</SubmitButton>
      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}
      {state.recorded ? (
        <p className="m-0 text-sm text-muted" role="status">
          Claim recorded. Reloaded session context will show the immutable claim.
        </p>
      ) : null}
    </form>
  );
}

function SessionAndClaims({
  projectId,
  workspace,
  canAdjudicate,
}: {
  projectId: string;
  workspace: AdjudicationSessionDetail;
  canAdjudicate: boolean;
}) {
  const terminology = Object.entries(workspace.engagementPackRevision.configuration.terminology);

  return (
    <section aria-labelledby="adjudication-context-heading" className="border-b border-line py-7">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="m-0 text-xl font-semibold" id="adjudication-context-heading">
          Session context and claims
        </h2>
        <span className="rounded-full border border-line px-2 py-1 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
          {humanize(workspace.session.status)}
        </span>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <aside className="rounded-md border border-line bg-surface p-4 text-sm">
          <p className="m-0 font-mono text-xs uppercase tracking-[0.13em] text-accent">
            Engagement pack revision
          </p>
          <p className="mb-0 mt-2 font-semibold">
            Revision {String(workspace.engagementPackRevision.revision)}
          </p>
          <p className="mb-0 mt-1 text-muted">Controlled scheme {workspace.tailoringScheme.name}</p>
          {terminology.length > 0 ? (
            <dl className="mb-0 mt-3 grid gap-1 text-xs text-muted">
              {terminology.map(([key, value]) => (
                <div className="grid gap-1" key={key}>
                  <dt className="font-mono uppercase tracking-[0.13em]">{key}</dt>
                  <dd className="m-0">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </aside>

        <div className="grid gap-3">
          {workspace.claims.map((claim) => (
            <article className="rounded-md border border-line bg-surface p-4" key={claim.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
                  {humanize(claim.kind)}
                </p>
                <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
                  {humanize(claim.approvalState)} · {humanize(claim.confidence)}
                </p>
              </div>
              <p className="mb-0 mt-2 text-sm leading-6">{claim.statement}</p>
              {claim.sourceLabel ? (
                <p className="mb-0 mt-2 text-xs text-muted">Source: {claim.sourceLabel}</p>
              ) : null}
            </article>
          ))}

          {workspace.claims.length === 0 ? (
            <p className="m-0 rounded-md border border-warning/50 bg-warning/10 px-4 py-3 text-sm text-warning">
              This session has no approved claims yet. The advisor must not infer a missing scope
              basis as an authority to mark a requirement not applicable.
            </p>
          ) : null}

          {canAdjudicate ? (
            <RecordSessionClaimForm
              projectId={projectId}
              sessionId={workspace.session.id}
              sourceRequirementId={workspace.requirement.id}
            />
          ) : (
            <p className="m-0 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted">
              You have read-only access to this adjudication session. Only an engineer or quality
              engineer can record claims or decisions.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function ProposalCard({
  proposal,
  turn,
  configuration,
}: {
  proposal: AdjudicationAdvisorProposalOutput;
  turn: Extract<AdvisorTurn, { kind: 'ASSISTANT_PROPOSAL' }>;
  configuration: AdjudicationSessionDetail['engagementPackRevision']['configuration'];
}) {
  const readinessMapping = selectEngagementPackReadinessMapping(
    configuration,
    proposal.proposedExecutionReadiness,
  );

  return (
    <article
      className="rounded-md border border-accent/50 bg-accent/5 p-4"
      data-testid="adjudication-advisor-proposal"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
            Advisor proposal · non-authoritative
          </p>
          <p className="mb-0 mt-1 text-sm text-muted">Recorded {renderedAt(turn.createdAt)}</p>
        </div>
        <span className="rounded-full border border-accent/40 px-2 py-1 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-accent">
          Confidence {proposal.confidence === null ? 'not stated' : String(proposal.confidence)}
        </span>
      </div>

      <p className="mb-0 mt-3 text-sm font-semibold text-foreground">
        This is advice only. Confidence never authorizes acceptance; only the human judgment form
        below can write an authoritative record.
      </p>
      <pre className="mb-0 mt-3 whitespace-pre-wrap font-sans text-sm leading-6">
        {proposal.renderedMessage}
      </pre>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
            Contract disposition
          </dt>
          <dd className="mb-0 mt-1">
            {humanize(proposal.proposedContractDisposition.applicability)}
            {proposal.proposedContractDisposition.tailoringCodeId
              ? ` · ${proposal.proposedContractDisposition.tailoringCodeId}`
              : ''}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
            Execution facts
          </dt>
          <dd className="mb-0 mt-1">
            {humanize(proposal.proposedExecutionReadiness.implementationFact)} ·{' '}
            {humanize(proposal.proposedExecutionReadiness.verificationFact)} ·{' '}
            {humanize(proposal.proposedExecutionReadiness.evidenceFact)}
          </dd>
          <dd className="mb-0 mt-1 text-muted">
            {readinessMapping === null
              ? 'No controlled pack mapping matches these proposed facts.'
              : `Controlled mapping: ${readinessMapping.label}`}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
            Responsibility
          </dt>
          <dd className="mb-0 mt-1">
            {proposal.proposedResponsibilityAuthority.obligatedActor} ·{' '}
            {proposal.proposedResponsibilityAuthority.decisionAuthority}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
            Evidence needs
          </dt>
          <dd className="mb-0 mt-1">
            {proposal.identifiedEvidenceNeeds.join(' · ') || 'None stated'}
          </dd>
        </div>
      </dl>

      {proposal.proposedContractDisposition.rationale ? (
        <div className="mt-4">
          <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
            Proposed rationale
          </h4>
          <p className="mb-0 mt-1 whitespace-pre-wrap text-sm leading-6">
            {proposal.proposedContractDisposition.rationale}
          </p>
        </div>
      ) : null}

      {proposal.possibleGap || proposal.proposedClosureAction ? (
        <div className="mt-4 grid gap-3 rounded-md border border-warning/40 bg-warning/5 p-3">
          <p className="m-0 text-sm font-semibold">
            Advisory gap and closure idea — not an authoritative nonconformance or action
          </p>
          {proposal.possibleGap ? (
            <div>
              <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
                Possible gap
              </h4>
              <pre className="mb-0 mt-1 whitespace-pre-wrap font-sans text-sm leading-6">
                {proposal.possibleGap}
              </pre>
            </div>
          ) : null}
          {proposal.proposedClosureAction ? (
            <div>
              <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
                Proposed closure action
              </h4>
              <pre className="mb-0 mt-1 whitespace-pre-wrap font-sans text-sm leading-6">
                {proposal.proposedClosureAction}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3">
        {proposal.proposedWorkPackage ? (
          <div className="rounded-md border border-line bg-background p-3">
            <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
              Proposed work package
            </h4>
            <p className="mb-0 mt-1 font-semibold">{proposal.proposedWorkPackage.title}</p>
            <p className="mb-0 mt-1 text-sm text-muted">{proposal.proposedWorkPackage.objective}</p>
          </div>
        ) : null}
        {proposal.proposedActions.map((action, index) => (
          <div
            className="rounded-md border border-line bg-background p-3"
            key={`${action.title}-${String(index)}`}
          >
            <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
              Proposed action
            </h4>
            <p className="mb-0 mt-1 font-semibold">{action.title}</p>
            <p className="mb-0 mt-1 whitespace-pre-wrap text-sm text-muted">{action.description}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
            Cited supporting source text
          </h4>
          <div className="mt-2">
            <CitationList citations={proposal.citedSupportingSourceText} />
          </div>
        </div>
        <div className="grid content-start gap-4">
          <div>
            <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
              Assumptions
            </h4>
            {proposal.assumptions.length > 0 ? (
              <ul className="mb-0 mt-2 grid gap-1 pl-5 text-sm text-muted">
                {proposal.assumptions.map((assumption, index) => (
                  <li key={`${assumption}-${String(index)}`}>{assumption}</li>
                ))}
              </ul>
            ) : (
              <p className="mb-0 mt-2 text-sm text-muted">No assumptions were stated.</p>
            )}
          </div>
          <div>
            <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
              Uncertainty
            </h4>
            <p className="mb-0 mt-2 whitespace-pre-wrap text-sm text-muted">
              {proposal.uncertainty ?? 'No uncertainty was stated.'}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

function AdvisorQuestionGrounding({ question }: { question: AdjudicationAdvisorQuestionOutput }) {
  return (
    <div className="mt-4 grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
      <div>
        <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
          Cited supporting source text
        </h4>
        <div className="mt-2">
          <CitationList citations={question.citedSupportingSourceText} />
        </div>
      </div>
      <div className="grid content-start gap-4">
        <div>
          <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
            Assumptions
          </h4>
          {question.assumptions.length > 0 ? (
            <ul className="mb-0 mt-2 grid gap-1 pl-5 text-sm text-muted">
              {question.assumptions.map((assumption, index) => (
                <li key={`${assumption}-${String(index)}`}>{assumption}</li>
              ))}
            </ul>
          ) : (
            <p className="mb-0 mt-2 text-sm text-muted">No assumptions were stated.</p>
          )}
        </div>
        <div>
          <h4 className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-muted">
            Uncertainty
          </h4>
          <p className="mb-0 mt-2 whitespace-pre-wrap text-sm text-muted">
            {question.uncertainty ?? 'No uncertainty was stated.'}
          </p>
        </div>
      </div>
    </div>
  );
}

function AdvisorTranscript({ workspace }: { workspace: AdjudicationSessionDetail }) {
  return (
    <div className="grid gap-3" aria-label="Advisor transcript">
      {workspace.advisorTurns.map((turn) => {
        if (turn.kind === 'ASSISTANT_PROPOSAL') {
          return (
            <ProposalCard
              configuration={workspace.engagementPackRevision.configuration}
              key={turn.id}
              proposal={turn.proposal}
              turn={turn}
            />
          );
        }

        const isHumanAnswer = turn.kind === 'HUMAN_ANSWER';
        const text = isHumanAnswer ? turn.answer.answer : turn.question.renderedMessage;
        const title = isHumanAnswer ? 'Human answer' : 'Advisor focused question';
        const advisorQuestion = turn.kind === 'ASSISTANT_QUESTION' ? turn.question : null;

        return (
          <article
            className={
              isHumanAnswer
                ? 'rounded-md border border-line bg-surface p-4'
                : 'rounded-md border border-line bg-surface-raised p-4'
            }
            data-testid={
              isHumanAnswer ? 'adjudication-human-answer' : 'adjudication-advisor-question'
            }
            key={turn.id}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
                {title}
              </p>
              <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
                {renderedAt(turn.createdAt)}
              </p>
            </div>
            <pre className="mb-0 mt-3 whitespace-pre-wrap font-sans text-sm leading-6">{text}</pre>
            {advisorQuestion ? (
              <>
                <p className="mb-0 mt-3 text-sm text-muted">
                  Focused question: {advisorQuestion.focusedQuestion}
                </p>
                <AdvisorQuestionGrounding question={advisorQuestion} />
              </>
            ) : null}
          </article>
        );
      })}

      {workspace.advisorTurns.length === 0 ? (
        <p className="m-0 rounded-md border border-line bg-surface px-4 py-3 text-sm text-muted">
          No advisor turn has been recorded. Asking the advisor creates a run and records its exact
          focused question before any human response.
        </p>
      ) : null}
    </div>
  );
}

function AdvisorRunStatus({ workspace }: { workspace: AdjudicationSessionDetail }) {
  const run = workspace.latestAdvisorRun;

  if (!run) {
    return null;
  }

  if (run.status === 'FAILED') {
    return (
      <p
        className="m-0 rounded-md border border-warning/50 bg-warning/10 px-4 py-3 text-sm"
        data-testid="adjudication-advisor-failure"
        role="alert"
      >
        Advisor run requested {renderedAt(run.requestedAt)} failed visibly:{' '}
        {run.failure?.message ?? 'No failure detail was returned.'} No judgment or action changed.
        Retrying creates a new linked run.
      </p>
    );
  }

  if (run.status === 'PENDING') {
    return (
      <p
        className="m-0 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted"
        data-testid="adjudication-advisor-pending"
        role="status"
      >
        Advisor run requested {renderedAt(run.requestedAt)} is pending. ForgeOps will not open a
        second unanswered focused question while it waits.
      </p>
    );
  }

  return null;
}

function AskAdvisorForm({
  projectId,
  sessionId,
  sourceRequirementId,
  retryOfAssistantRunId = null,
}: {
  projectId: string;
  sessionId: string;
  sourceRequirementId: string;
  retryOfAssistantRunId?: string | null;
}) {
  const [state, formAction] = useActionState(askAdjudicationAdvisorAction, initialQuestionState);
  const humanQuestion = state.submittedHumanQuestion ?? '';
  const additionalContext = state.submittedAdditionalContext ?? '';

  return (
    <form
      action={formAction}
      className="mt-5 grid gap-3"
      data-testid="adjudication-ask-advisor-form"
    >
      <input name="projectId" type="hidden" value={projectId} />
      <input name="sessionId" type="hidden" value={sessionId} />
      <input name="sourceRequirementId" type="hidden" value={sourceRequirementId} />
      <input name="retryOfAssistantRunId" type="hidden" value={retryOfAssistantRunId ?? ''} />
      <label className="grid gap-1 text-sm" htmlFor="adjudication-human-question">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Question for advisor (optional)
        </span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={humanQuestion}
          id="adjudication-human-question"
          key={`advisor-question-${humanQuestion}`}
          maxLength={8_000}
          name="humanQuestion"
          rows={2}
        />
      </label>
      <label className="grid gap-1 text-sm" htmlFor="adjudication-advisor-context">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Additional human context (optional)
        </span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={additionalContext}
          id="adjudication-advisor-context"
          key={`advisor-context-${additionalContext}`}
          maxLength={8_000}
          name="additionalContext"
          rows={3}
        />
      </label>
      <p className="m-0 text-sm text-muted">
        The advisor receives the controlled session snapshot. It will ask one focused question; it
        cannot create a judgment, an action, or a source edit.
      </p>
      <SubmitButton pendingLabel="Asking advisor…">
        {retryOfAssistantRunId ? 'Retry advisor' : 'Ask advisor'}
      </SubmitButton>
      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}
      {state.asked ? (
        <p className="m-0 text-sm text-muted" role="status">
          Advisor run recorded. The refreshed workbench will show its exact question or visible
          failure.
        </p>
      ) : null}
    </form>
  );
}

function AnswerAdvisorForm({
  projectId,
  sessionId,
  questionTurn,
  retryOfAssistantRunId = null,
}: {
  projectId: string;
  sessionId: string;
  questionTurn: Extract<AdvisorTurn, { kind: 'ASSISTANT_QUESTION' }>;
  retryOfAssistantRunId?: string | null;
}) {
  const [state, formAction] = useActionState(answerAdjudicationAdvisorAction, initialAnswerState);
  const answer = state.submittedAnswerText ?? '';

  return (
    <form
      action={formAction}
      className="mt-5 grid gap-3"
      data-testid="adjudication-answer-advisor-form"
    >
      <input name="projectId" type="hidden" value={projectId} />
      <input name="sessionId" type="hidden" value={sessionId} />
      <input name="advisorQuestionTurnId" type="hidden" value={questionTurn.id} />
      <input name="retryOfAssistantRunId" type="hidden" value={retryOfAssistantRunId ?? ''} />
      <label className="grid gap-1 text-sm" htmlFor="adjudication-advisor-answer">
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Your answer — retained exactly
        </span>
        <textarea
          className="rounded-md border border-line bg-background px-3 py-2"
          defaultValue={answer}
          id="adjudication-advisor-answer"
          key={`advisor-answer-${answer}`}
          maxLength={12_000}
          name="answer"
          required
          rows={6}
        />
      </label>
      <p className="m-0 text-sm text-muted">
        Leading spaces, line breaks, and other entered characters are preserved; blank-only text is
        rejected without replacing what you typed.
      </p>
      <SubmitButton pendingLabel="Recording answer…">
        Record answer and request proposal
      </SubmitButton>
      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}
      {state.answered ? (
        <p className="m-0 text-sm text-muted" role="status">
          Your exact answer is recorded. The separate advisor proposal will appear after its run
          completes, or the failure will remain visible.
        </p>
      ) : null}
    </form>
  );
}

function RetryProposalForm({
  projectId,
  sessionId,
  retryOfAssistantRunId,
}: {
  projectId: string;
  sessionId: string;
  retryOfAssistantRunId: string;
}) {
  const [state, formAction] = useActionState(
    retryAdjudicationAdvisorProposalAction,
    initialProposalRetryState,
  );

  return (
    <form
      className="mt-5 grid gap-3"
      action={formAction}
      data-testid="adjudication-retry-proposal-form"
    >
      <input name="projectId" type="hidden" value={projectId} />
      <input name="sessionId" type="hidden" value={sessionId} />
      <input name="retryOfAssistantRunId" type="hidden" value={retryOfAssistantRunId} />
      <p className="m-0 text-sm text-muted">
        Retry only the failed proposal. ForgeOps reuses the original immutable focused question and
        exact human answer; it does not create a second answer turn.
      </p>
      <SubmitButton pendingLabel="Retrying proposal…">Retry proposal</SubmitButton>
      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}
      {state.retried ? (
        <p className="m-0 text-sm text-muted" role="status">
          A new linked proposal run is recorded. The refreshed workbench will show its proposal or
          visible failure.
        </p>
      ) : null}
    </form>
  );
}

function AdvisorSection({ projectId, workspace, canAdjudicate }: SessionWorkbenchProps) {
  const answeredQuestionIds = new Set(
    workspace.advisorTurns
      .filter((turn) => turn.kind === 'HUMAN_ANSWER')
      .map((turn) => turn.replyToAdvisorTurnId),
  );
  const unansweredQuestion =
    workspace.advisorTurns.find(
      (turn): turn is Extract<AdvisorTurn, { kind: 'ASSISTANT_QUESTION' }> =>
        turn.kind === 'ASSISTANT_QUESTION' && !answeredQuestionIds.has(turn.id),
    ) ?? null;
  const hasProposal = workspace.advisorTurns.some((turn) => turn.kind === 'ASSISTANT_PROPOSAL');
  const latestRun = workspace.latestAdvisorRun;
  const pendingRun = latestRun?.status === 'PENDING';
  const retryOfAssistantRunId = latestRun?.status === 'FAILED' ? latestRun.id : null;
  const canRetryProposal =
    retryOfAssistantRunId !== null && latestRun?.operation === 'PROPOSE_AFTER_ANSWER';

  return (
    <section aria-labelledby="adjudication-advisor-heading" className="border-b border-line py-7">
      <h2 className="m-0 text-xl font-semibold" id="adjudication-advisor-heading">
        Advisor transcript and recommendation
      </h2>
      <p className="mb-0 mt-2 max-w-3xl text-sm text-muted">
        Each assistant call has a recorded run and immutable transcript turn. A proposal stays
        separate from the human authoritative record.
      </p>

      <div className="mt-4">
        <AdvisorRunStatus workspace={workspace} />
      </div>
      <div className="mt-4">
        <AdvisorTranscript workspace={workspace} />
      </div>

      {!canAdjudicate ? (
        <p className="mb-0 mt-5 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted">
          You have read-only access to the transcript and recommendation. Only an engineer or
          quality engineer can request or answer advisor prompts.
        </p>
      ) : pendingRun ? null : unansweredQuestion ? (
        <AnswerAdvisorForm
          projectId={projectId}
          questionTurn={unansweredQuestion}
          retryOfAssistantRunId={retryOfAssistantRunId}
          sessionId={workspace.session.id}
        />
      ) : canRetryProposal ? (
        <RetryProposalForm
          projectId={projectId}
          retryOfAssistantRunId={retryOfAssistantRunId}
          sessionId={workspace.session.id}
        />
      ) : hasProposal ? (
        <p className="mb-0 mt-5 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted">
          The Phase 1 focused advisor exchange is complete. Review or edit its values below before
          recording any human judgment.
        </p>
      ) : (
        <AskAdvisorForm
          projectId={projectId}
          retryOfAssistantRunId={retryOfAssistantRunId}
          sessionId={workspace.session.id}
          sourceRequirementId={workspace.requirement.id}
        />
      )}
    </section>
  );
}

function CurrentJudgments({ workspace }: { workspace: AdjudicationSessionDetail }) {
  const judgments = workspace.currentJudgments;
  const readinessMapping = judgments.executionReadiness
    ? selectEngagementPackReadinessMapping(
        workspace.engagementPackRevision.configuration,
        judgments.executionReadiness.value,
      )
    : null;
  const values = [
    judgments.contractDisposition
      ? {
          id: judgments.contractDisposition.id,
          title: 'Contract disposition',
          body: [
            humanize(judgments.contractDisposition.value.applicability),
            judgments.contractDisposition.value.tailoringCodeId,
            judgments.contractDisposition.value.rationale,
          ]
            .filter((value): value is string => value !== null)
            .join(' · '),
          at: judgments.contractDisposition.adjudicatedAt,
        }
      : null,
    judgments.executionReadiness
      ? {
          id: judgments.executionReadiness.id,
          title: 'Execution readiness facts',
          body: [
            humanize(judgments.executionReadiness.value.implementationFact),
            humanize(judgments.executionReadiness.value.verificationFact),
            humanize(judgments.executionReadiness.value.evidenceFact),
            readinessMapping === null
              ? 'No controlled pack mapping matches these facts'
              : `Controlled mapping: ${readinessMapping.label}`,
          ].join(' · '),
          at: judgments.executionReadiness.adjudicatedAt,
        }
      : null,
    judgments.responsibilityAuthority
      ? {
          id: judgments.responsibilityAuthority.id,
          title: 'Responsibility and authority',
          body: [
            judgments.responsibilityAuthority.value.obligatedActor,
            judgments.responsibilityAuthority.value.performingOrganization,
            judgments.responsibilityAuthority.value.decisionAuthority,
          ].join(' · '),
          at: judgments.responsibilityAuthority.adjudicatedAt,
        }
      : null,
  ].filter((value): value is NonNullable<typeof value> => value !== null);

  return (
    <div className="grid gap-3">
      {values.map((judgment) => (
        <article className="rounded-md border border-line bg-surface p-4" key={judgment.id}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
              {judgment.title}
            </p>
            <p className="m-0 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
              Human record · {renderedAt(judgment.at)}
            </p>
          </div>
          <p className="mb-0 mt-2 whitespace-pre-wrap text-sm leading-6">{judgment.body}</p>
        </article>
      ))}

      {values.length === 0 ? (
        <p className="m-0 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted">
          No human authoritative judgments have been recorded. Advisor output alone does not fill
          this section.
        </p>
      ) : null}
    </div>
  );
}

function HumanJudgmentForm({
  projectId,
  workspace,
}: Pick<SessionWorkbenchProps, 'projectId' | 'workspace'>) {
  const [state, formAction] = useActionState(recordHumanJudgmentsAction, initialJudgmentState);
  const contractJudgment = workspace.currentJudgments.contractDisposition;
  const readinessJudgment = workspace.currentJudgments.executionReadiness;
  const responsibilityJudgment = workspace.currentJudgments.responsibilityAuthority;
  // An edit must remain attributable to the proposal that underpins the
  // current human decision. Falling through to a later proposal would make an
  // accepted action from the original proposal ineligible by design.
  const currentProposalTurnId =
    contractJudgment?.advisorProposalTurnId ??
    readinessJudgment?.advisorProposalTurnId ??
    responsibilityJudgment?.advisorProposalTurnId ??
    null;
  const proposalTurn =
    (currentProposalTurnId === null
      ? [...workspace.advisorTurns].reverse()
      : workspace.advisorTurns
    ).find(
      (turn): turn is Extract<AdvisorTurn, { kind: 'ASSISTANT_PROPOSAL' }> =>
        turn.kind === 'ASSISTANT_PROPOSAL' &&
        (currentProposalTurnId === null || turn.id === currentProposalTurnId),
    ) ?? null;
  const proposal = proposalTurn?.proposal ?? null;
  const submitted = state.submitted;
  const submittedValue = (name: SubmittedJudgmentScalarField, fallback: string): string => {
    const value = submitted?.[name];

    return typeof value === 'string' ? value : fallback;
  };
  const submittedValues = (
    name: SubmittedJudgmentArrayField,
    fallback: readonly string[],
  ): readonly string[] => submitted?.[name] ?? fallback;
  const contract = contractJudgment?.value;
  const readiness = readinessJudgment?.value;
  const responsibility = responsibilityJudgment?.value;

  if (!proposalTurn || !proposal) {
    return (
      <p className="mb-0 mt-5 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted">
        A human can review claims at any time, but Phase 1 requires a recorded advisor proposal to
        anchor this particular human acceptance command. The proposal will remain immutable after
        the human decides.
      </p>
    );
  }

  const contractValues = contract ?? proposal.proposedContractDisposition;
  const readinessValues = readiness ?? proposal.proposedExecutionReadiness;
  const responsibilityValues = responsibility ?? proposal.proposedResponsibilityAuthority;
  const proposedCode = contractValues.tailoringCodeId ?? '';
  const tailoringCodeId = workspace.tailoringScheme.codes.some((code) => code.id === proposedCode)
    ? proposedCode
    : '';
  const approvedClaims = workspace.claims.filter((claim) => claim.approvalState === 'APPROVED');
  const approvedScopeBasisClaims = approvedClaims.filter((claim) => claim.kind === 'SCOPE_BASIS');
  const lifecycleTrigger = readinessValues.lifecycleTrigger;
  const selectedEvidenceDocumentRevisionIds = submittedValues(
    'evidenceDocumentRevisionIds',
    contractValues.evidenceDocumentRevisionIds,
  );
  const evidenceSummaryByDocumentRevisionId = new Map(
    workspace.linkedEvidenceSummaries.flatMap((summary) =>
      summary.artifactDocumentRevisionId === null
        ? []
        : [[summary.artifactDocumentRevisionId, summary] as const],
    ),
  );
  const evidenceOptions = [
    ...evidenceSummaryByDocumentRevisionId.entries(),
    ...selectedEvidenceDocumentRevisionIds
      .filter((id) => !evidenceSummaryByDocumentRevisionId.has(id))
      .map((id) => [id, null] as const),
  ];
  const selectedOpenActionIds = submittedValues(
    'openActionRecordIds',
    readinessValues.openActionRecordIds,
  );
  const selectedReadinessBasisIds = submittedValues(
    'readinessBasisSessionClaimIds',
    readinessValues.basisSessionClaimIds,
  );
  const selectedResponsibilityBasisIds = submittedValues(
    'responsibilityBasisSessionClaimIds',
    responsibilityValues.basisSessionClaimIds,
  );

  return (
    <form
      action={formAction}
      className="mt-5 grid gap-5"
      data-testid="adjudication-human-judgment-form"
    >
      <input name="projectId" type="hidden" value={projectId} />
      <input name="sessionId" type="hidden" value={workspace.session.id} />
      <input name="sourceRequirementId" type="hidden" value={workspace.requirement.id} />
      <input name="advisorProposalTurnId" type="hidden" value={proposalTurn.id} />
      <input name="tailoringSchemeId" type="hidden" value={workspace.tailoringScheme.id} />
      <input
        name="expectedContractDispositionJudgmentId"
        type="hidden"
        value={contractJudgment?.id ?? ''}
      />
      <input
        name="expectedExecutionReadinessJudgmentId"
        type="hidden"
        value={readinessJudgment?.id ?? ''}
      />
      <input
        name="expectedResponsibilityAuthorityJudgmentId"
        type="hidden"
        value={responsibilityJudgment?.id ?? ''}
      />

      <p className="m-0 rounded-md border border-accent/40 bg-accent/5 px-4 py-3 text-sm">
        <strong>Human authoritative decision.</strong> The advisor proposal may prefill this form,
        but it is not accepted as-is. Review, edit, and submit all three dimensions together.
      </p>

      <fieldset className="grid gap-3 rounded-md border border-line bg-surface p-4">
        <legend className="px-1 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
          Contract disposition
        </legend>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-applicability">
          <span>Human disposition</span>
          <select
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue('applicability', contractValues.applicability)}
            id="adjudication-applicability"
            name="applicability"
          >
            <option value="APPLICABLE">applicable</option>
            <option value="NOT_APPLICABLE">not applicable</option>
            <option value="UNDETERMINED">undetermined</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-tailoring-code">
          <span>Defined tailoring code (optional)</span>
          <select
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue('tailoringCodeId', tailoringCodeId)}
            id="adjudication-tailoring-code"
            name="tailoringCodeId"
          >
            <option value="">No code selected</option>
            {workspace.tailoringScheme.codes.map((code) => (
              <option key={code.id} value={code.id}>
                {code.id} · {code.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-contract-rationale">
          <span>Human rationale (required for not applicable)</span>
          <textarea
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue('contractRationale', contractValues.rationale ?? '')}
            id="adjudication-contract-rationale"
            maxLength={12_000}
            name="contractRationale"
            rows={4}
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-scope-basis-claim">
          <span>Approved scope-basis claim (required for not applicable)</span>
          <select
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'scopeBasisSessionClaimId',
              contractValues.scopeBasisSessionClaimId ?? '',
            )}
            id="adjudication-scope-basis-claim"
            name="scopeBasisSessionClaimId"
          >
            <option value="">No scope-basis claim selected</option>
            {approvedScopeBasisClaims.map((claim) => (
              <option key={claim.id} value={claim.id}>
                {claim.statement}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-evidence-revisions">
          <span>Linked evidence document revisions (optional)</span>
          <select
            className="min-h-24 rounded-md border border-line bg-background px-3 py-2"
            defaultValue={selectedEvidenceDocumentRevisionIds}
            id="adjudication-evidence-revisions"
            multiple
            name="evidenceDocumentRevisionIds"
          >
            {evidenceOptions.map(([documentRevisionId, summary]) => (
              <option key={documentRevisionId} value={documentRevisionId}>
                {summary
                  ? `${summary.sourceLabel ?? 'Linked evidence'} · ${summary.summary}`
                  : `Unavailable evidence revision · ${documentRevisionId}`}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset className="grid gap-3 rounded-md border border-line bg-surface p-4">
        <legend className="px-1 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
          Execution readiness facts
        </legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm" htmlFor="adjudication-implementation-fact">
            <span>Implementation</span>
            <select
              className="rounded-md border border-line bg-background px-3 py-2"
              defaultValue={submittedValue(
                'implementationFact',
                readinessValues.implementationFact,
              )}
              id="adjudication-implementation-fact"
              name="implementationFact"
            >
              {implementationFacts.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm" htmlFor="adjudication-verification-fact">
            <span>Verification</span>
            <select
              className="rounded-md border border-line bg-background px-3 py-2"
              defaultValue={submittedValue('verificationFact', readinessValues.verificationFact)}
              id="adjudication-verification-fact"
              name="verificationFact"
            >
              {verificationFacts.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm" htmlFor="adjudication-evidence-fact">
            <span>Evidence</span>
            <select
              className="rounded-md border border-line bg-background px-3 py-2"
              defaultValue={submittedValue('evidenceFact', readinessValues.evidenceFact)}
              id="adjudication-evidence-fact"
              name="evidenceFact"
            >
              {evidenceFacts.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-lifecycle-trigger">
          <span>Lifecycle trigger or review condition (optional)</span>
          <textarea
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'lifecycleTriggerDescription',
              lifecycleTrigger?.description ?? '',
            )}
            id="adjudication-lifecycle-trigger"
            maxLength={2_000}
            name="lifecycleTriggerDescription"
            rows={2}
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-lifecycle-trigger-at">
          <span>Lifecycle trigger expected at (ISO 8601, optional)</span>
          <input
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'lifecycleTriggerExpectedAt',
              lifecycleTrigger?.expectedAt ?? '',
            )}
            id="adjudication-lifecycle-trigger-at"
            name="lifecycleTriggerExpectedAt"
            placeholder="2026-08-07T16:00:00.000Z"
            type="text"
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-lifecycle-trigger-claim">
          <span>Lifecycle trigger basis claim (optional)</span>
          <select
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'lifecycleTriggerSourceSessionClaimId',
              lifecycleTrigger?.sourceSessionClaimId ?? '',
            )}
            id="adjudication-lifecycle-trigger-claim"
            name="lifecycleTriggerSourceSessionClaimId"
          >
            <option value="">No lifecycle basis claim selected</option>
            {approvedClaims.map((claim) => (
              <option key={claim.id} value={claim.id}>
                {claim.statement}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-readiness-dependency">
          <span>External dependency (optional)</span>
          <textarea
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'externalDependency',
              readinessValues.externalDependency ?? '',
            )}
            id="adjudication-readiness-dependency"
            maxLength={2_000}
            name="externalDependency"
            rows={2}
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-open-actions">
          <span>Proposed actions to accept with this human judgment</span>
          <select
            className="min-h-24 rounded-md border border-line bg-background px-3 py-2"
            defaultValue={selectedOpenActionIds}
            id="adjudication-open-actions"
            multiple
            name="openActionRecordIds"
          >
            {workspace.actionRecords
              .filter(
                (action) =>
                  action.advisorProposalTurnId === proposalTurn.id &&
                  (action.state === 'PROPOSED' ||
                    action.state === 'ACCEPTED' ||
                    action.state === 'CONFIRMED'),
              )
              .map((action) => (
                <option key={action.id} value={action.id}>
                  {action.title} · {humanize(action.state)}
                </option>
              ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-readiness-claims">
          <span>Basis claims (optional)</span>
          <select
            className="min-h-24 rounded-md border border-line bg-background px-3 py-2"
            defaultValue={selectedReadinessBasisIds}
            id="adjudication-readiness-claims"
            multiple
            name="readinessBasisSessionClaimIds"
          >
            {approvedClaims.map((claim) => (
              <option key={claim.id} value={claim.id}>
                {claim.statement}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset className="grid gap-3 rounded-md border border-line bg-surface p-4">
        <legend className="px-1 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
          Responsibility and authority facts
        </legend>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-obligated-actor">
          <span>Obligated actor</span>
          <input
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue('obligatedActor', responsibilityValues.obligatedActor)}
            id="adjudication-obligated-actor"
            maxLength={300}
            name="obligatedActor"
            required
            type="text"
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-performing-organization">
          <span>Performing organization</span>
          <input
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'performingOrganization',
              responsibilityValues.performingOrganization,
            )}
            id="adjudication-performing-organization"
            maxLength={300}
            name="performingOrganization"
            required
            type="text"
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-decision-authority">
          <span>Decision authority</span>
          <input
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'decisionAuthority',
              responsibilityValues.decisionAuthority,
            )}
            id="adjudication-decision-authority"
            maxLength={300}
            name="decisionAuthority"
            required
            type="text"
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-supporting-organization">
          <span>Supporting organization (optional)</span>
          <input
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'supportingOrganization',
              responsibilityValues.supportingOrganization ?? '',
            )}
            id="adjudication-supporting-organization"
            maxLength={300}
            name="supportingOrganization"
            type="text"
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-responsibility-dependency">
          <span>External dependency (optional)</span>
          <textarea
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'responsibilityExternalDependency',
              responsibilityValues.externalDependency ?? '',
            )}
            id="adjudication-responsibility-dependency"
            maxLength={2_000}
            name="responsibilityExternalDependency"
            rows={2}
          />
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-responsibility-confidence">
          <span>Evidence confidence (informational only, never authorization)</span>
          <select
            className="rounded-md border border-line bg-background px-3 py-2"
            defaultValue={submittedValue(
              'responsibilityConfidence',
              responsibilityValues.confidence,
            )}
            id="adjudication-responsibility-confidence"
            name="responsibilityConfidence"
          >
            {claimConfidences.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm" htmlFor="adjudication-responsibility-claims">
          <span>Basis claims (optional)</span>
          <select
            className="min-h-24 rounded-md border border-line bg-background px-3 py-2"
            defaultValue={selectedResponsibilityBasisIds}
            id="adjudication-responsibility-claims"
            multiple
            name="responsibilityBasisSessionClaimIds"
          >
            {approvedClaims.map((claim) => (
              <option key={claim.id} value={claim.id}>
                {claim.statement}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <SubmitButton pendingLabel="Recording human judgments…">Record human judgments</SubmitButton>

      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}
      {state.accepted ? (
        <p className="m-0 text-sm text-muted" role="status">
          Human judgments recorded. The refreshed cards above are the authoritative current records;
          the advisor proposal remains unchanged as provenance.
        </p>
      ) : null}
    </form>
  );
}

function ActionConfirmationForm({
  projectId,
  sessionId,
  actionRecordId,
  workItems,
}: {
  projectId: string;
  sessionId: string;
  actionRecordId: string;
  workItems: readonly WorkItem[];
}) {
  const [state, formAction] = useActionState(
    confirmActionWorkItemLinkAction,
    initialConfirmationState,
  );

  if (workItems.length === 0) {
    return (
      <p className="mb-0 mt-3 text-sm text-warning">
        No existing project WorkItem is available to confirm this action link. This workbench does
        not create WorkItems.
      </p>
    );
  }

  return (
    <form action={formAction} className="mt-3 grid gap-3">
      <input name="projectId" type="hidden" value={projectId} />
      <input name="sessionId" type="hidden" value={sessionId} />
      <input name="actionRecordId" type="hidden" value={actionRecordId} />
      <label className="grid gap-1 text-sm" htmlFor={`adjudication-work-item-${actionRecordId}`}>
        <span>Existing WorkItem to confirm</span>
        <select
          className="rounded-md border border-line bg-background px-3 py-2"
          id={`adjudication-work-item-${actionRecordId}`}
          name="workItemId"
        >
          {workItems.map((workItem) => (
            <option key={workItem.id} value={workItem.id}>
              {workItem.displayId} · {workItem.title} · {humanize(workItem.state)}
            </option>
          ))}
        </select>
      </label>
      <SubmitButton pendingLabel="Confirming action link…">Confirm WorkItem link</SubmitButton>
      {state.error ? (
        <p
          className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}
      {state.confirmed ? (
        <p className="m-0 text-sm text-muted" role="status">
          The action link is confirmed. The refreshed action record carries the durable WorkItem
          reference.
        </p>
      ) : null}
    </form>
  );
}

function ActionRecords({ projectId, workspace, workItems, canAdjudicate }: SessionWorkbenchProps) {
  const workItemById = new Map(workItems.map((workItem) => [workItem.id, workItem]));

  return (
    <div className="grid gap-3">
      {workspace.workPackages.map((workPackage) => (
        <article className="rounded-md border border-line bg-surface p-4" key={workPackage.id}>
          <p className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
            Work package · {humanize(workPackage.state)}
          </p>
          <h4 className="mb-0 mt-2 text-base font-semibold">{workPackage.title}</h4>
          <p className="mb-0 mt-2 whitespace-pre-wrap text-sm text-muted">
            {workPackage.objective}
          </p>
        </article>
      ))}

      {workspace.actionRecords.map((action) => {
        const linkedWorkItem = action.confirmationLink
          ? workItemById.get(action.confirmationLink.workItemId)
          : null;

        return (
          <article className="rounded-md border border-line bg-surface p-4" key={action.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <p className="m-0 font-mono text-[0.68rem] uppercase tracking-[0.13em] text-accent">
                  Action record
                </p>
                <h4 className="mb-0 mt-2 text-base font-semibold">{action.title}</h4>
              </div>
              <span className="rounded-full border border-line px-2 py-1 font-mono text-[0.65rem] uppercase tracking-[0.13em] text-muted">
                {humanize(action.state)}
              </span>
            </div>
            <p className="mb-0 mt-2 whitespace-pre-wrap text-sm text-muted">{action.description}</p>
            {action.confirmationLink ? (
              <p className="mb-0 mt-3 text-sm text-muted">
                Confirmed {renderedAt(action.confirmationLink.confirmedAt)}
                {linkedWorkItem ? ` · linked to ${linkedWorkItem.displayId}` : ''}
              </p>
            ) : action.state === 'ACCEPTED' && canAdjudicate ? (
              <ActionConfirmationForm
                actionRecordId={action.id}
                projectId={projectId}
                sessionId={workspace.session.id}
                workItems={workItems}
              />
            ) : action.state === 'ACCEPTED' ? (
              <p className="mb-0 mt-3 text-sm text-muted">
                Only an engineer or quality engineer can confirm this action’s WorkItem link.
              </p>
            ) : action.state === 'PROPOSED' ? (
              <p className="mb-0 mt-3 text-sm text-muted">
                This proposed action is not yet a human-accepted action record and cannot be linked
                to a WorkItem.
              </p>
            ) : null}
          </article>
        );
      })}

      {workspace.workPackages.length === 0 && workspace.actionRecords.length === 0 ? (
        <p className="m-0 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted">
          No human-created package or action record exists. A model-proposed action remains advice
          until the controlled API records it as a human-owned action.
        </p>
      ) : null}
    </div>
  );
}

function HumanAuthoritySection({
  projectId,
  workspace,
  workItems,
  canAdjudicate,
}: SessionWorkbenchProps) {
  return (
    <section aria-labelledby="adjudication-human-authority-heading" className="py-7">
      <h2 className="m-0 text-xl font-semibold" id="adjudication-human-authority-heading">
        Human authoritative judgments and actions
      </h2>
      <p className="mb-0 mt-2 max-w-3xl text-sm text-muted">
        Contract disposition, execution facts, and responsibility/authority remain separate current
        records. An action link is confirmed only against an existing project WorkItem.
      </p>

      <div className="mt-5 grid gap-8 xl:grid-cols-2">
        <div>
          <h3 className="m-0 text-base font-semibold">Current authoritative judgments</h3>
          <div className="mt-3">
            <CurrentJudgments workspace={workspace} />
          </div>
          {canAdjudicate ? (
            <HumanJudgmentForm projectId={projectId} workspace={workspace} />
          ) : (
            <p className="mb-0 mt-5 rounded-md border border-line bg-surface-raised px-4 py-3 text-sm text-muted">
              Current human records are visible, but only an engineer or quality engineer can edit
              or supersede them.
            </p>
          )}
        </div>
        <div>
          <h3 className="m-0 text-base font-semibold">Action records and WorkItem confirmation</h3>
          <div className="mt-3">
            <ActionRecords
              canAdjudicate={canAdjudicate}
              projectId={projectId}
              workspace={workspace}
              workItems={workItems}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export function SessionWorkbench({
  projectId,
  workspace,
  workItems,
  canAdjudicate,
}: SessionWorkbenchProps) {
  return (
    <div>
      <RequirementCard workspace={workspace} />
      <SessionAndClaims canAdjudicate={canAdjudicate} projectId={projectId} workspace={workspace} />
      <AdvisorSection
        canAdjudicate={canAdjudicate}
        projectId={projectId}
        workspace={workspace}
        workItems={workItems}
      />
      <HumanAuthoritySection
        canAdjudicate={canAdjudicate}
        projectId={projectId}
        workspace={workspace}
        workItems={workItems}
      />
    </div>
  );
}
