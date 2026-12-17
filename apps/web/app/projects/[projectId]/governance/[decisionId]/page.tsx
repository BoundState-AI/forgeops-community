// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  DecisionIdParamSchema,
  DecisionListQuerySchema,
  type DecisionDetail,
  type EndpointRevisionRef,
  type Person,
  type RelationshipListItem,
} from '@forgeops/shared';

import { fetchDecision, fetchDirectory } from '../../../../../lib/forgeops-api';
import { withSession } from '../../../../../lib/session';
import { DecisionRevisionForm } from '../decision-revision-form';
import { DecisionRelationshipForm } from '../decision-relationship-form';
import { RelationshipPinWarning } from '../relationship-pin-warning';

export const dynamic = 'force-dynamic';

function governancePath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/governance`;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(iso));
}

function revisionLabel(revision: EndpointRevisionRef | null): string {
  if (revision === null) return 'unversioned';
  switch (revision.kind) {
    case 'DOCUMENT_REVISION':
    case 'DECISION_REVISION':
    case 'RISK_REVISION':
      return `${revision.kind}:${revision.revisionId}`;
    case 'WORK_ITEM_VERSION':
      return `${revision.kind}:${revision.version}`;
    case 'EVIDENCE_BUNDLE_REV':
      return `${revision.kind}:${revision.bundleRevisionId}`;
    case 'CONFIGURATION_BASELINE':
      return `${revision.kind}:${revision.baselineId}`;
  }
}

function relationshipLabel(relationship: RelationshipListItem): string {
  return `${relationship.type} ${relationship.source.objectType}:${relationship.source.objectId} @ ${revisionLabel(relationship.source.revision)} -> ${relationship.target.objectType}:${relationship.target.objectId} @ ${revisionLabel(relationship.target.revision)} (${relationship.effectiveState})`;
}

async function loadDetail(
  projectId: string,
  decisionId: string,
): Promise<{
  detail: DecisionDetail;
  people: Person[];
}> {
  return withSession(async (sessionToken) => {
    const [detail, directory] = await Promise.all([
      fetchDecision(sessionToken, decisionId),
      fetchDirectory(sessionToken),
    ]);
    return { detail, people: directory.people };
  });
}

export default async function DecisionDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; decisionId: string }>;
}) {
  const rawParams = await params;
  const project = DecisionListQuerySchema.safeParse({ projectId: rawParams.projectId });
  const parsedDecision = DecisionIdParamSchema.safeParse(rawParams.decisionId);

  if (!project.success || !parsedDecision.success) {
    notFound();
  }

  const projectId = project.data.projectId;
  const decisionId = parsedDecision.data;
  const { detail, people } = await loadDetail(projectId, decisionId);

  if (detail.decision.projectId !== projectId) {
    notFound();
  }

  const {
    decision,
    latestRevision,
    revisions,
    alternatives,
    consultedParticipants,
    affectedLinks,
    evidenceLinks,
  } = detail;
  const peopleById = new Map(people.map((person) => [person.id, person]));

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <Link className="text-muted hover:text-accent" href={governancePath(projectId)}>
            Governance
          </Link>
        </nav>
        <div className="mt-4 flex items-baseline justify-between">
          <div>
            <h1 className="text-3xl font-semibold tracking-[-0.03em]">{decision.displayId}</h1>
            <p className="mt-1 text-sm text-muted">Created {formatDate(decision.createdAt)}</p>
          </div>
          <Link className="text-sm text-accent hover:underline" href={governancePath(projectId)}>
            Back to list
          </Link>
        </div>
      </header>

      <section className="py-6">
        <h2 className="text-xl font-semibold">Latest revision</h2>
        <div className="mt-3 rounded-md border border-line bg-surface p-4 text-sm">
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <div>
              <span className="text-muted">Revision:</span> {latestRevision.revisionNumber}
            </div>
            <div>
              <span className="text-muted">Decision date:</span>{' '}
              {formatDate(latestRevision.decisionDate)}
            </div>
            <div>
              <span className="text-muted">Owner:</span>{' '}
              {peopleById.get(latestRevision.decisionOwnerPersonId)?.displayName ??
                latestRevision.decisionOwnerPersonId}
            </div>
            <div>
              <span className="text-muted">Authority:</span>{' '}
              {peopleById.get(latestRevision.decisionAuthorityPersonId)?.displayName ??
                latestRevision.decisionAuthorityPersonId}
            </div>
          </div>
          <div className="mt-3">
            <span className="text-muted">Question:</span> {latestRevision.question}
          </div>
          {latestRevision.context ? (
            <div className="mt-1">
              <span className="text-muted">Context:</span> {latestRevision.context}
            </div>
          ) : null}
          {latestRevision.constraints ? (
            <div className="mt-1">
              <span className="text-muted">Constraints:</span> {latestRevision.constraints}
            </div>
          ) : null}
          <div className="mt-3">
            <span className="text-muted">Selected:</span> {latestRevision.selectedOption}
          </div>
          <div className="mt-2 whitespace-pre-wrap rounded border border-line bg-background p-3">
            {latestRevision.rationale}
          </div>
          {latestRevision.evidenceSummary ? (
            <div className="mt-2 text-xs text-muted">
              Evidence: {latestRevision.evidenceSummary}
            </div>
          ) : null}
          {latestRevision.dissentOrUncertainty ? (
            <div className="mt-1 text-xs text-amber-700">
              Dissent: {latestRevision.dissentOrUncertainty}
            </div>
          ) : null}
        </div>

        <h3 className="mt-6 text-lg font-semibold">Alternatives</h3>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {alternatives.map((a) => (
            <li key={a.id} className={a.selected ? 'font-semibold' : ''}>
              {a.label}
              {a.description ? ` — ${a.description}` : ''}
              {a.selected ? ' (selected)' : ''}
            </li>
          ))}
        </ul>

        {consultedParticipants.length > 0 ? (
          <>
            <h3 className="mt-6 text-lg font-semibold">Consulted</h3>
            <ul className="mt-1 text-sm text-muted">
              {consultedParticipants.map((c) => (
                <li key={c.id}>{peopleById.get(c.personId)?.displayName ?? c.personId}</li>
              ))}
            </ul>
          </>
        ) : null}

        <div className="mt-8">
          <h3 className="text-lg font-semibold">Append revision (optimistic concurrency)</h3>
          <DecisionRevisionForm projectId={projectId} decision={detail} people={people} />
        </div>
      </section>

      <section className="py-6">
        <h2 className="text-xl font-semibold">Active affected links</h2>
        {affectedLinks.length === 0 ? (
          <p className="mt-2 text-sm text-muted">None.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {affectedLinks.map((r) => (
              <li key={r.id} className="rounded border border-line p-2">
                <span className="break-all font-mono text-xs">{relationshipLabel(r)}</span>
                <RelationshipPinWarning relationship={r} />
              </li>
            ))}
          </ul>
        )}

        <h2 className="mt-8 text-xl font-semibold">Active evidence links</h2>
        {evidenceLinks.length === 0 ? (
          <p className="mt-2 text-sm text-muted">None.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {evidenceLinks.map((r) => (
              <li key={r.id} className="rounded border border-line p-2">
                <span className="break-all font-mono text-xs">{relationshipLabel(r)}</span>
                <RelationshipPinWarning relationship={r} />
              </li>
            ))}
          </ul>
        )}

        <div className="mt-8">
          <h3 className="text-lg font-semibold">
            Link decision revision to affected work/document/requirement/project or evidence
          </h3>
          <DecisionRelationshipForm
            projectId={projectId}
            decisionId={decision.id}
            currentRevisionId={latestRevision.id}
          />
        </div>
      </section>

      <section className="py-6">
        <h2 className="text-xl font-semibold">Revision history</h2>
        <ol className="mt-3 space-y-2 text-sm">
          {revisions
            .slice()
            .reverse()
            .map((rev) => (
              <li key={rev.id} className="rounded border border-line p-3">
                <div>
                  Rev {rev.revisionNumber} — {formatDate(rev.decisionDate)} — {rev.selectedOption}
                </div>
                <div className="text-xs text-muted">
                  Predecessor: {rev.predecessorRevisionId ?? '—'}
                </div>
              </li>
            ))}
        </ol>
      </section>
    </main>
  );
}
