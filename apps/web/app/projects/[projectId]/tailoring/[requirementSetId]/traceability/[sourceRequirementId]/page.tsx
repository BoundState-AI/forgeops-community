// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  TailoringMatrixQuerySchema,
  TraceRequestSchema,
  type RequirementTrace,
  type TraceActionSummary,
  type TraceDecisionRef,
  type TraceEvidenceSummary,
  type TraceOwnerSummary,
  type TraceResult,
  type TraceRiskRef,
  type TraceVerificationMethod,
} from '@forgeops/shared';

import { TOUR_SCENARIO_ID } from '../../../../../../../components/tour/launch';
import { TOUR_PUMP_COVER_REQUIREMENT_SOURCE_TAG } from '../../../../../../../components/tour/scenario';
import { fetchRequirementTrace } from '../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../lib/session';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function traceabilityPath(projectId: string, requirementSetId: string): string {
  return `${matrixPath(projectId, requirementSetId)}/traceability`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function sourceLocatorLabel(req: RequirementTrace['requirement']): string {
  const parts: string[] = [req.sourceTag];
  if (req.sourceLocator) {
    parts.push(req.sourceLocator);
  }
  return parts.join(' ');
}

function gapLabel(code: string): string {
  switch (code) {
    case 'MISSING_OWNER':
      return 'Missing owner';
    case 'MISSING_METHOD':
      return 'Missing method';
    case 'MISSING_RESULT':
      return 'Missing result';
    case 'MISSING_EVIDENCE':
      return 'Missing evidence';
    default:
      return code;
  }
}

function renderOwner(owner: TraceOwnerSummary) {
  return (
    <div key={owner.workItemId} className="rounded border border-line px-2 py-1 text-xs">
      <div className="font-mono text-accent">{owner.displayId}</div>
      <div className="text-muted">
        {owner.accountableOwnerName ?? 'No accountable owner recorded'}
      </div>
    </div>
  );
}

function renderAction(action: TraceActionSummary) {
  const pinNote = action.pinCurrent ? null : (
    <span className="ml-2 rounded border border-warning/60 px-1 text-[10px] text-warning">
      pinned v{action.pinnedVersion} (current v{action.currentVersion})
    </span>
  );
  return (
    <div key={action.relationshipId} className="rounded border border-line px-2 py-1 text-xs">
      <div>
        <span className="font-mono text-accent">{action.displayId}</span>
        {pinNote}
      </div>
      <div className="text-foreground">{action.title}</div>
      <div className="text-muted">State: {action.state}</div>
    </div>
  );
}

function renderMethod(method: TraceVerificationMethod) {
  const pinNote = method.pinCurrent ? null : (
    <span className="ml-2 rounded border border-warning/60 px-1 text-[10px] text-warning">
      pinned v{method.pinnedVersion} (current v{method.currentVersion})
    </span>
  );
  return (
    <div key={method.relationshipId} className="rounded border border-line px-2 py-1 text-xs">
      <div>
        <span className="font-mono text-accent">{method.displayId}</span>
        <span className="ml-1 text-muted">({method.type})</span>
        {pinNote}
      </div>
      <div className="text-foreground">{method.description}</div>
      {method.acceptanceCriteria ? (
        <div className="mt-0.5 text-muted">Acceptance: {method.acceptanceCriteria}</div>
      ) : null}
    </div>
  );
}

function renderResult(result: TraceResult) {
  return (
    <div key={result.workItemId} className="rounded border border-line px-2 py-1 text-xs">
      <div className="font-mono text-accent">{result.displayId}</div>
      <div>State: {result.state}</div>
      <div className="text-muted">Verified: {formatDate(result.verifiedAt)}</div>
    </div>
  );
}

function renderEvidence(ev: TraceEvidenceSummary) {
  const supported = ev.supported && ev.latestVerificationOutcome === 'VERIFIED';
  const outcome = ev.latestVerificationOutcome ?? 'none';
  return (
    <div key={ev.evidenceObjectId} className="rounded border border-line px-2 py-1 text-xs">
      <div className="flex items-center gap-2">
        <span className="font-mono text-accent">{ev.evidenceObjectType}</span>
        <span
          className={
            supported
              ? 'rounded bg-emerald-950 px-1 text-[10px] text-emerald-400'
              : 'rounded border border-line px-1 text-[10px] text-muted'
          }
        >
          {supported ? 'SUPPORTED' : 'NOT SUPPORTED'}
        </span>
      </div>
      <div className="text-muted">
        Latest verification: {outcome} · bundleRev: {ev.bundleRevisionId ?? '—'}
      </div>
      {ev.kind ? <div className="text-foreground">Kind: {ev.kind}</div> : null}
      <div className="break-all font-mono text-[10px] text-muted">SHA-256: {ev.contentSha256}</div>
    </div>
  );
}

function renderDecision(dec: TraceDecisionRef) {
  return (
    <div key={dec.relationshipId} className="rounded border border-line px-2 py-1 text-xs">
      <span className="font-mono text-accent">{dec.displayId}</span>
      <span className="ml-2 text-foreground">{dec.selectedOption}</span>
      <div className="break-all font-mono text-[10px] text-muted">
        Pinned decision revision: {dec.revisionId}
      </div>
    </div>
  );
}

function renderRisk(risk: TraceRiskRef) {
  return (
    <div key={risk.relationshipId} className="rounded border border-line px-2 py-1 text-xs">
      <span className="font-mono text-accent">{risk.displayId}</span>
      <span className="ml-2 text-muted">
        state {risk.state} · score {risk.score}
      </span>
      <div className="break-all font-mono text-[10px] text-muted">
        Pinned risk revision: {risk.revisionId}
      </div>
    </div>
  );
}

export default async function TraceabilityDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; requirementSetId: string; sourceRequirementId: string }>;
}) {
  const raw = await params;
  const matrix = TailoringMatrixQuerySchema.safeParse({
    projectId: raw.projectId,
    requirementSetId: raw.requirementSetId,
  });
  const traceReq = TraceRequestSchema.safeParse({
    projectId: raw.projectId,
    requirementSetId: raw.requirementSetId,
    sourceRequirementId: raw.sourceRequirementId,
  });

  if (!matrix.success || !traceReq.success) {
    notFound();
  }

  let trace: RequirementTrace;
  try {
    trace = await withSession((sessionToken: string) =>
      fetchRequirementTrace(sessionToken, traceReq.data),
    );
  } catch (error: unknown) {
    // Safe failure: any transport or authorization error for an id that is not
    // resolvable for the caller becomes a 404. Do not leak internal details.
    if (
      error &&
      typeof error === 'object' &&
      'status' in error &&
      ((error as { status?: number }).status === 404 ||
        (error as { status?: number }).status === 403)
    ) {
      notFound();
    }
    throw error;
  }

  const {
    requirement,
    interpretation,
    applicability,
    owners,
    actions,
    methods,
    results,
    evidence,
    decisions,
    risks,
    gaps,
  } = trace;

  const backToList = traceabilityPath(matrix.data.projectId, matrix.data.requirementSetId);
  const isTourTrace =
    requirement.sourceTag === TOUR_PUMP_COVER_REQUIREMENT_SOURCE_TAG &&
    actions.length > 0 &&
    owners.length > 0 &&
    evidence.some((record) => record.supported && record.latestVerificationOutcome === 'VERIFIED');

  return (
    <main
      className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12"
      data-forgeops-tour={isTourTrace ? 'traceability.chain' : undefined}
      data-forgeops-tour-scenario={isTourTrace ? TOUR_SCENARIO_ID : undefined}
      data-forgeops-tour-state={isTourTrace ? 'SYNTHETIC_TRACE_CHAIN_READY' : undefined}
    >
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={matrixPath(matrix.data.projectId, matrix.data.requirementSetId)}
          >
            Tailoring matrix
          </Link>
          <Link className="text-muted hover:text-accent" href={backToList}>
            Traceability
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Requirements tailoring
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">
            Trace · {requirement.sourceTag}
          </h1>
          <p className="mb-0 mt-1 font-mono text-xs text-muted">
            {sourceLocatorLabel(requirement)}
          </p>
        </div>
      </header>

      <section className="border-b border-line py-5" aria-label="Source wording">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">Source</p>
        <div className="mt-2 whitespace-pre-wrap rounded border border-line bg-surface p-3 text-sm text-foreground">
          {requirement.verbatimText}
        </div>
        <p className="mt-1 text-[10px] text-muted">
          Document revision: <span className="font-mono">{requirement.documentRevisionId}</span>
        </p>
      </section>

      <section className="border-b border-line py-5" aria-label="Interpretation and applicability">
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
              Interpretation
            </p>
            <div className="mt-2 text-sm">
              {interpretation.rationale ? (
                <div className="whitespace-pre-wrap">{interpretation.rationale}</div>
              ) : interpretation.tailoringCodeLabel ? (
                <div>
                  <span className="font-medium">{interpretation.tailoringCodeLabel}</span>
                  {interpretation.tailoringCodeDefinition ? (
                    <div className="mt-1 text-muted">{interpretation.tailoringCodeDefinition}</div>
                  ) : null}
                </div>
              ) : (
                <span className="text-muted">No interpretation recorded.</span>
              )}
            </div>
            {interpretation.assessmentId ? (
              <p className="mt-1 text-[10px] text-muted">
                Assessment: {interpretation.assessmentId}
              </p>
            ) : null}
          </div>
          <div>
            <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
              Applicability
            </p>
            <div className="mt-2">
              <span className="rounded border border-line px-2 py-0.5 text-sm font-semibold">
                {applicability.value}
              </span>
            </div>
            <p className="mt-1 text-[10px] text-muted">
              Assessment: {applicability.assessmentId ?? '—'} · Approver:{' '}
              {applicability.approverPersonId ?? '—'}
            </p>
          </div>
        </div>
      </section>

      <section className="border-b border-line py-5" aria-label="Implementation actions and owners">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Implementation actions and owners
        </p>
        {actions.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No implementation actions linked.</p>
        ) : (
          <div className="mt-2 space-y-2">{actions.map(renderAction)}</div>
        )}
        <div className="mt-3">
          <p className="m-0 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
            Accountable owners
          </p>
          {owners.length === 0 ? (
            <p className="mt-1 text-sm text-muted">No owner summaries resolved.</p>
          ) : (
            <div className="mt-1 flex flex-wrap gap-2">{owners.map(renderOwner)}</div>
          )}
        </div>
      </section>

      <section className="border-b border-line py-5" aria-label="Verification methods and results">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Verification methods
        </p>
        {methods.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No verification methods linked.</p>
        ) : (
          <div className="mt-2 space-y-2">{methods.map(renderMethod)}</div>
        )}

        <div className="mt-4">
          <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">Results</p>
          {results.length === 0 ? (
            <p className="mt-2 text-sm text-muted">
              No verified results present for linked methods.
            </p>
          ) : (
            <div className="mt-2 space-y-2">{results.map(renderResult)}</div>
          )}
        </div>
      </section>

      <section className="border-b border-line py-5" aria-label="Evidence">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Evidence (latest verification shown)
        </p>
        <p className="mt-1 text-[10px] text-muted">
          Only VERIFIED + supported evidence satisfies the MISSING_EVIDENCE gap rule. Unverified,
          failed, or retracted records remain visible but do not close gaps.
        </p>
        {evidence.length === 0 ? (
          <p className="mt-2 text-sm text-muted">
            No evidence linked to this requirement, its actions, or its verification methods.
          </p>
        ) : (
          <div className="mt-2 space-y-2">{evidence.map(renderEvidence)}</div>
        )}
      </section>

      <section className="border-b border-line py-5" aria-label="Decision and risk context">
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
              Decisions affecting this requirement or its work
            </p>
            {decisions.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No decision links.</p>
            ) : (
              <div className="mt-2 space-y-2">{decisions.map(renderDecision)}</div>
            )}
          </div>
          <div>
            <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
              Risks affecting this requirement or its work
            </p>
            {risks.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No risk links.</p>
            ) : (
              <div className="mt-2 space-y-2">{risks.map(renderRisk)}</div>
            )}
          </div>
        </div>
      </section>

      <section className="py-5" aria-label="Derived gaps">
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Derived gaps (APPLICABLE only)
        </p>
        {gaps.length === 0 ? (
          <p className="mt-2 text-sm">No derived gaps for this requirement.</p>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            {gaps.map((code) => (
              <span
                key={code}
                className="rounded border border-warning/70 px-2 py-0.5 font-mono text-xs uppercase tracking-[0.1em] text-warning"
              >
                {gapLabel(code)}
              </span>
            ))}
          </div>
        )}
      </section>

      <footer className="border-t border-line py-5 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted">
        Trace computed from authoritative services at read time. Stale pins and unverified evidence
        are shown but do not satisfy completeness.
        <div className="mt-2">
          <Link className="text-accent hover:underline" href={backToList}>
            ← Back to traceability list
          </Link>
        </div>
      </footer>
    </main>
  );
}
