// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  RiskIdParamSchema,
  RiskListQuerySchema,
  type EndpointRevisionRef,
  type Person,
  type RelationshipListItem,
  type RiskDetail,
} from '@forgeops/shared';

import { fetchDirectory, fetchRisk } from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';
import { RiskRevisionForm } from '../../risk-revision-form';
import { RiskRelationshipForm } from '../../risk-relationship-form';
import { RelationshipPinWarning } from '../../relationship-pin-warning';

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

async function loadDetail(riskId: string): Promise<{
  detail: RiskDetail;
  people: Person[];
}> {
  return withSession(async (sessionToken) => {
    const [detail, directory] = await Promise.all([
      fetchRisk(sessionToken, riskId),
      fetchDirectory(sessionToken),
    ]);
    return { detail, people: directory.people };
  });
}

export default async function RiskDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; riskId: string }>;
}) {
  const rawParams = await params;
  const project = RiskListQuerySchema.safeParse({ projectId: rawParams.projectId });
  const parsedRisk = RiskIdParamSchema.safeParse(rawParams.riskId);

  if (!project.success || !parsedRisk.success) {
    notFound();
  }

  const projectId = project.data.projectId;
  const riskId = parsedRisk.data;
  const { detail, people } = await loadDetail(riskId);

  if (detail.risk.projectId !== projectId) {
    notFound();
  }

  const { risk, latestRevision, revisions, affectedLinks, mitigationLinks, evidenceLinks } = detail;
  const peopleById = new Map(people.map((person) => [person.id, person]));

  const currentScore = latestRevision.riskScore;
  const residual = latestRevision.residualScore;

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
            <h1 className="text-3xl font-semibold tracking-[-0.03em]">{risk.displayId}</h1>
            <p className="mt-1 text-sm text-muted">Created {formatDate(risk.createdAt)}</p>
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
              <span className="text-muted">State:</span> {latestRevision.state}
            </div>
            <div>
              <span className="text-muted">Current score:</span> {currentScore}
            </div>
            <div>
              <span className="text-muted">Residual score:</span>{' '}
              {residual !== null && residual !== undefined ? residual : '—'}
            </div>
            <div>
              <span className="text-muted">Review date:</span>{' '}
              {formatDate(latestRevision.reviewDate)}
            </div>
            <div>
              <span className="text-muted">Mitigation owner:</span>{' '}
              {peopleById.get(latestRevision.mitigationOwnerPersonId)?.displayName ??
                latestRevision.mitigationOwnerPersonId}
            </div>
          </div>

          <div className="mt-3">
            <span className="text-muted">Title:</span> {latestRevision.title}
          </div>
          <div className="mt-1">
            <span className="text-muted">Description:</span> {latestRevision.description}
          </div>
          <div className="mt-1">
            <span className="text-muted">Cause:</span> {latestRevision.cause}
          </div>
          <div className="mt-1">
            <span className="text-muted">Event:</span> {latestRevision.event}
          </div>
          <div className="mt-1">
            <span className="text-muted">Consequence:</span> {latestRevision.consequence}
          </div>

          <div className="mt-2 text-xs text-muted">
            L:{latestRevision.likelihood} S:{latestRevision.severity}
            {latestRevision.detectability !== null ? ` D:${latestRevision.detectability}` : ''}
          </div>

          <div className="mt-3 whitespace-pre-wrap rounded border border-line bg-background p-3">
            {latestRevision.rationale}
          </div>

          <div className="mt-2">
            <span className="text-muted">Mitigation plan:</span> {latestRevision.mitigationPlan}
          </div>
        </div>

        <div className="mt-8">
          <h3 className="text-lg font-semibold">Append revision (optimistic concurrency)</h3>
          <RiskRevisionForm projectId={projectId} risk={detail} people={people} />
        </div>
      </section>

      <section className="py-6">
        <h2 className="text-xl font-semibold">Active affected links</h2>
        {affectedLinks.length === 0 ? (
          <p className="mt-2 text-sm text-muted">None.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {affectedLinks.map((relationship) => (
              <li key={relationship.id} className="rounded border border-line p-2">
                <span className="break-all font-mono text-xs">
                  {relationshipLabel(relationship)}
                </span>
                <RelationshipPinWarning relationship={relationship} />
              </li>
            ))}
          </ul>
        )}

        <h2 className="text-xl font-semibold">Active mitigation links (WorkItem MITIGATES)</h2>
        {mitigationLinks.length === 0 ? (
          <p className="mt-2 text-sm text-muted">None.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {mitigationLinks.map((r) => (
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
            Link Risk revision (AFFECTS), attach mitigation (WorkItem MITIGATES), or evidence
            (EVIDENCE_FOR)
          </h3>
          <RiskRelationshipForm
            projectId={projectId}
            riskId={risk.id}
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
                  Rev {rev.revisionNumber} — {rev.state} — L{rev.likelihood}×S{rev.severity} ={' '}
                  {rev.riskScore}
                  {rev.residualScore !== null ? ` (residual ${rev.residualScore})` : ''}
                </div>
                <div className="text-xs text-muted">
                  Predecessor: {rev.predecessorRevisionId ?? '—'} · Review:{' '}
                  {formatDate(rev.reviewDate)}
                </div>
              </li>
            ))}
        </ol>
      </section>
    </main>
  );
}
