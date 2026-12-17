// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  TailoringAssessmentInputSchema,
  TailoringMatrixQuerySchema,
  type MatrixRow,
} from '@forgeops/shared';

import { TOUR_SCENARIO_ID } from '../../../../../components/tour/launch';
import { TOUR_PUMP_COVER_REQUIREMENT_SOURCE_TAG } from '../../../../../components/tour/scenario';
import {
  fetchPrincipal,
  fetchProjectWorkItems,
  fetchTailoringEvidenceArtifacts,
  fetchTailoringMatrix,
} from '../../../../../lib/forgeops-api';
import { withSession } from '../../../../../lib/session';
import { AssessmentEvidencePanel } from './assessment-evidence-panel';
import { AssistantPanel } from './assistant-panel';
import { AssessmentForm } from './assessment-form';
import { FreezeMatrixRevisionForm } from './freeze-matrix-revision-form';
import { GapPanel } from './gap-panel';
import { RequirementLineage, RequirementStatusAxes } from './requirement-status-axes';
import { isUndecided } from './walkthrough-selection';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function gapHistoryPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/gaps`;
}

function matrixRevisionsPath(projectId: string, requirementSetId: string): string {
  return `${matrixPath(projectId, requirementSetId)}/matrix-revisions`;
}

function traceabilityPath(projectId: string, requirementSetId: string): string {
  return `${matrixPath(projectId, requirementSetId)}/traceability`;
}

function traceabilityDetailPath(
  projectId: string,
  requirementSetId: string,
  sourceRequirementId: string,
): string {
  return `${traceabilityPath(projectId, requirementSetId)}/${encodeURIComponent(sourceRequirementId)}`;
}

function singleSearchParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = params[key];

  return Array.isArray(value) ? value[0] : value;
}

function assessmentSummary(row: MatrixRow): string {
  if (!row.assessment) {
    return 'Unassessed';
  }

  return row.assessment.code
    ? `${row.assessment.applicability.replace(/_/g, ' ')} · ${row.assessment.code}`
    : row.assessment.applicability.replace(/_/g, ' ');
}

const matrixFilters = [
  'all',
  'undecided',
  'gaps',
  'missing-evidence',
  'open-closure-actions',
] as const;
type MatrixFilter = (typeof matrixFilters)[number];

function selectedFilter(value: string | undefined): MatrixFilter {
  return matrixFilters.includes(value as MatrixFilter) ? (value as MatrixFilter) : 'all';
}

function filterLabel(filter: MatrixFilter): string {
  return filter.replaceAll('-', ' ');
}

function filterRows(
  rows: readonly MatrixRow[],
  filter: MatrixFilter,
  workItemStateById: ReadonlyMap<string, string>,
): MatrixRow[] {
  if (filter === 'all') {
    return [...rows];
  }

  return rows.filter((row) => {
    if (filter === 'undecided') {
      return isUndecided(row);
    }

    if (filter === 'gaps') {
      return row.gap?.state === 'OPEN';
    }

    if (filter === 'missing-evidence') {
      return row.assessmentCode?.requiresEvidence === true && row.evidenceLinks.length === 0;
    }

    return (
      row.gap?.state === 'OPEN' &&
      (row.gap.closureActions.length === 0 ||
        row.gap.closureActions.some(
          (action) => workItemStateById.get(action.workItemId) !== 'CLOSED',
        ))
    );
  });
}

export default async function TailoringMatrixPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; requirementSetId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const matrix = TailoringMatrixQuerySchema.safeParse(await params);

  if (!matrix.success) {
    notFound();
  }

  const query = matrix.data;
  const pagePath = matrixPath(query.projectId, query.requirementSetId);
  const search = (await searchParams) ?? {};
  const rawEditId = singleSearchParam(search, 'edit');
  const filter = selectedFilter(singleSearchParam(search, 'filter'));
  const { rows, evidenceArtifacts, workItems, principal } = await withSession(
    async (sessionToken) => {
      const [rows, evidenceArtifacts, workItems, principal] = await Promise.all([
        fetchTailoringMatrix(sessionToken, query),
        fetchTailoringEvidenceArtifacts(sessionToken),
        fetchProjectWorkItems(sessionToken, query.projectId),
        fetchPrincipal(sessionToken),
      ]);

      return { rows, evidenceArtifacts, workItems, principal };
    },
  );
  const canFreeze = principal.roleKeys.some(
    (role) => role === 'ENGINEER' || role === 'QUALITY_ENGINEER',
  );
  const canExport = canFreeze || principal.roleKeys.includes('PROGRAM_PROJECT_MANAGER');
  const visibleRows = filterRows(
    rows,
    filter,
    new Map(workItems.map((item) => [item.id, item.state])),
  );
  const selectedRequirementId =
    TailoringAssessmentInputSchema.shape.sourceRequirementId.safeParse(rawEditId);
  const editingId = selectedRequirementId.success ? selectedRequirementId.data : null;

  const requirementById = new Map(
    rows.map((row) => [row.requirement.id, row.requirement] as const),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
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
            href={`/projects/${encodeURIComponent(query.projectId)}/tailoring/schemes`}
          >
            Schemes
          </Link>
          <Link className="text-muted hover:text-accent" href={gapHistoryPath(query.projectId)}>
            Gap history
          </Link>
          <Link className="text-muted hover:text-accent" href={`${pagePath}/walkthrough`}>
            Walkthrough
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={traceabilityPath(query.projectId, query.requirementSetId)}
          >
            Traceability
          </Link>
          {canExport ? (
            <Link
              className="text-muted hover:text-accent"
              href={matrixRevisionsPath(query.projectId, query.requirementSetId)}
            >
              Frozen revisions
            </Link>
          ) : null}
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Requirements tailoring
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">Assessment matrix</h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Current project assessments against the selected frozen requirement set. Decisions are
            recorded as new assessments; the prior record remains history.
          </p>
        </div>
      </header>

      {canFreeze ? (
        <div className="border-b border-line py-5">
          <FreezeMatrixRevisionForm
            projectId={query.projectId}
            requirementSetId={query.requirementSetId}
          />
        </div>
      ) : null}

      <nav className="flex flex-wrap gap-2 border-b border-line py-4" aria-label="Matrix filters">
        {matrixFilters.map((candidate) => {
          const href =
            candidate === 'all' ? pagePath : `${pagePath}?filter=${encodeURIComponent(candidate)}`;
          const selected = candidate === filter;

          return (
            <Link
              className={
                selected
                  ? 'rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-[#08100e]'
                  : 'rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent'
              }
              href={href}
              key={candidate}
            >
              {filterLabel(candidate)}
            </Link>
          );
        })}
      </nav>

      <section className="grid gap-3 py-8" aria-label="Requirement assessment matrix">
        {visibleRows.map((row) => {
          const isEditing = row.requirement.id === editingId;
          const isTourRequirement =
            row.requirement.sourceTag === TOUR_PUMP_COVER_REQUIREMENT_SOURCE_TAG;
          const editHref = `${pagePath}?edit=${encodeURIComponent(row.requirement.id)}`;

          return (
            <article className="rounded-md border border-line bg-surface" key={row.requirement.id}>
              <div className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_15rem]">
                <div style={{ paddingInlineStart: `${row.depth * 1.25}rem` }}>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-xs uppercase tracking-[0.13em] text-muted">
                    <span className="text-accent">{row.requirement.sourceTag}</span>
                    {row.requirement.sourceModality ? (
                      <span>{row.requirement.sourceModality}</span>
                    ) : null}
                    {row.requirement.locator.section ? (
                      <span>§ {row.requirement.locator.section}</span>
                    ) : null}
                    {row.requirement.locator.page ? (
                      <span>p. {row.requirement.locator.page}</span>
                    ) : null}
                  </div>
                  <RequirementLineage
                    parentId={row.requirement.parentId}
                    parentTag={
                      row.requirement.parentId
                        ? (requirementById.get(row.requirement.parentId)?.sourceTag ?? null)
                        : null
                    }
                  />
                  <p
                    className="mb-0 mt-3 whitespace-pre-wrap text-sm leading-6 text-foreground"
                    data-forgeops-tour={isTourRequirement ? 'tailoring.source-text' : undefined}
                    data-forgeops-tour-scenario={isTourRequirement ? TOUR_SCENARIO_ID : undefined}
                    data-forgeops-tour-state={
                      isTourRequirement ? 'SYNTHETIC_REQUIREMENT_SOURCE_READY' : undefined
                    }
                  >
                    {row.requirement.verbatimText}
                  </p>
                </div>

                <div
                  className="flex flex-col items-start gap-3 border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0"
                  data-forgeops-tour={
                    isTourRequirement ? 'tailoring.assessment-lineage' : undefined
                  }
                  data-forgeops-tour-scenario={isTourRequirement ? TOUR_SCENARIO_ID : undefined}
                  data-forgeops-tour-state={
                    isTourRequirement ? 'SYNTHETIC_REQUIREMENT_SOURCE_READY' : undefined
                  }
                >
                  <p className="m-0 font-mono text-xs uppercase tracking-[0.13em] text-muted">
                    {assessmentSummary(row)}
                  </p>
                  {row.assessment?.rationale ? (
                    <p className="m-0 text-sm leading-5 text-muted">{row.assessment.rationale}</p>
                  ) : null}
                  {row.assessmentCode ? (
                    <p className="m-0 text-xs text-muted">
                      {row.assessmentCode.requiresEvidence
                        ? 'Evidence required'
                        : 'Evidence optional'}
                      {row.assessmentCode.countsAsGap ? ' · Creates gap' : ''}
                      {row.assessmentCode.isTerminal ? ' · Terminal' : ''}
                    </p>
                  ) : null}
                  {isEditing ? (
                    <Link
                      className="text-sm font-semibold text-accent hover:underline"
                      href={pagePath}
                    >
                      Close editor
                    </Link>
                  ) : (
                    <Link
                      className="text-sm font-semibold text-accent hover:underline"
                      href={editHref}
                    >
                      {row.assessment ? 'Revise assessment' : 'Assess requirement'}
                    </Link>
                  )}
                  <Link
                    className="text-sm font-semibold text-accent hover:underline"
                    href={traceabilityDetailPath(
                      query.projectId,
                      query.requirementSetId,
                      row.requirement.id,
                    )}
                    data-forgeops-tour={
                      isTourRequirement ? 'tailoring.synthetic-trace-link' : undefined
                    }
                  >
                    View trace
                  </Link>
                </div>
              </div>

              <div className="border-t border-line px-5 py-4">
                <RequirementStatusAxes
                  inheritedFromLabel={
                    row.requirementStatus.applicability.inheritedFromRequirementId
                      ? (requirementById.get(
                          row.requirementStatus.applicability.inheritedFromRequirementId,
                        )?.sourceTag ?? null)
                      : null
                  }
                  status={row.requirementStatus}
                />
              </div>

              <div className="border-t border-line bg-surface-raised p-5">
                <AssistantPanel
                  assistantRun={row.assistantRun}
                  currentAssessmentId={row.assessment?.id ?? null}
                  evidenceArtifacts={evidenceArtifacts}
                  projectId={query.projectId}
                  requirementSetId={query.requirementSetId}
                  sourceRequirementId={row.requirement.id}
                />
              </div>

              {isEditing ? (
                <div className="border-t border-line bg-surface-raised p-5">
                  <AssessmentForm
                    activeTailoringScheme={row.activeTailoringScheme}
                    currentAssessment={row.assessment}
                    evidenceArtifacts={evidenceArtifacts}
                    projectId={query.projectId}
                    requirementSetId={query.requirementSetId}
                    sourceRequirementId={row.requirement.id}
                  />
                </div>
              ) : null}

              {row.assessment ? (
                <AssessmentEvidencePanel
                  evidenceArtifacts={evidenceArtifacts}
                  evidenceLinks={row.evidenceLinks}
                  projectId={query.projectId}
                  requirementSetId={query.requirementSetId}
                  tailoringAssessmentId={row.assessment.id}
                />
              ) : null}

              {row.gap ? (
                <GapPanel
                  gap={row.gap}
                  projectId={query.projectId}
                  requirementSetId={query.requirementSetId}
                  workItems={workItems}
                />
              ) : null}
            </article>
          );
        })}

        {visibleRows.length === 0 ? (
          <p className="m-0 rounded-md border border-line bg-surface px-5 py-4 text-sm text-muted">
            {rows.length === 0
              ? 'No requirements are available for this project and requirement set.'
              : 'No requirements match this matrix filter.'}
          </p>
        ) : null}
      </section>

      <footer className="border-t border-line py-5 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted">
        Current assessments are tenant-scoped and auditable
      </footer>
    </main>
  );
}
