// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TailoringAssessmentInputSchema, TailoringMatrixQuerySchema } from '@forgeops/shared';

import {
  fetchProjectWorkItems,
  fetchTailoringEvidenceArtifacts,
  fetchTailoringMatrix,
} from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';
import { AssessmentEvidencePanel } from '../assessment-evidence-panel';
import { AssistantPanel } from '../assistant-panel';
import { AssessmentForm } from '../assessment-form';
import { GapPanel } from '../gap-panel';
import { walkthroughPosition } from '../walkthrough-selection';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function walkthroughPath(
  projectId: string,
  requirementSetId: string,
  requirementId?: string,
): string {
  const base = `${matrixPath(projectId, requirementSetId)}/walkthrough`;
  return requirementId === undefined
    ? base
    : `${base}?requirement=${encodeURIComponent(requirementId)}`;
}

function singleSearchParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = params[key];

  return Array.isArray(value) ? value[0] : value;
}

/**
 * The guided walk: one requirement at a time in frozen source order, with the
 * assistant proposal and the human assessment form side by side. The walk is a
 * view over the same durable assessments as the matrix — it adds sequence, not
 * authority.
 */
export default async function TailoringWalkthroughPage({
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
  const search = (await searchParams) ?? {};
  const requestedRequirement = TailoringAssessmentInputSchema.shape.sourceRequirementId.safeParse(
    singleSearchParam(search, 'requirement'),
  );
  const { rows, evidenceArtifacts, workItems } = await withSession(async (sessionToken) => {
    const [rows, evidenceArtifacts, workItems] = await Promise.all([
      fetchTailoringMatrix(sessionToken, query),
      fetchTailoringEvidenceArtifacts(sessionToken),
      fetchProjectWorkItems(sessionToken, query.projectId),
    ]);

    return { rows, evidenceArtifacts, workItems };
  });
  const position = walkthroughPosition(
    rows,
    requestedRequirement.success ? requestedRequirement.data : null,
  );
  const row = position.current;

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-5 py-6 sm:px-8">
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
            href={matrixPath(query.projectId, query.requirementSetId)}
          >
            Assessment matrix
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Requirements tailoring
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">
            Guided walkthrough
          </h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            One requirement at a time, in source order. The assistant may propose; only your
            recorded assessment decides.
          </p>
        </div>
        {position.total > 0 ? (
          <p className="m-0 font-mono text-xs uppercase tracking-[0.13em] text-muted">
            Requirement {position.index + 1} of {position.total} · {position.decidedCount} decided ·{' '}
            {position.total - position.decidedCount} open
          </p>
        ) : null}
      </header>

      {row === null ? (
        <p className="m-0 mt-8 rounded-md border border-line bg-surface px-5 py-4 text-sm text-muted">
          No requirements are available for this project and requirement set.
        </p>
      ) : (
        <section className="grid gap-3 py-8" aria-label="Guided requirement walkthrough">
          <article className="rounded-md border border-line bg-surface">
            <div className="p-5">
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
              <p className="mb-0 mt-3 whitespace-pre-wrap text-sm leading-6 text-foreground">
                {row.requirement.verbatimText}
              </p>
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

          <nav className="flex flex-wrap items-center gap-3" aria-label="Walkthrough navigation">
            {position.previousId ? (
              <Link
                className="rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent"
                href={walkthroughPath(query.projectId, query.requirementSetId, position.previousId)}
              >
                Previous
              </Link>
            ) : null}
            {position.nextId ? (
              <Link
                className="rounded-md border border-line px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent"
                href={walkthroughPath(query.projectId, query.requirementSetId, position.nextId)}
              >
                Next
              </Link>
            ) : null}
            {position.nextUndecidedId ? (
              <Link
                className="rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-[#08100e]"
                href={walkthroughPath(
                  query.projectId,
                  query.requirementSetId,
                  position.nextUndecidedId,
                )}
              >
                Next undecided
              </Link>
            ) : position.decidedCount === position.total ? (
              <p className="m-0 text-sm font-semibold text-accent">
                Every requirement in this set has a terminal assessment.
              </p>
            ) : (
              <p className="m-0 text-sm text-muted">
                This is the last undecided requirement in the set.
              </p>
            )}
          </nav>
        </section>
      )}

      <footer className="border-t border-line py-5 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted">
        The walkthrough records the same auditable assessments as the matrix
      </footer>
    </main>
  );
}
