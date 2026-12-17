// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { WorkItemIdParamSchema } from '@forgeops/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  fetchBaselineImpact,
  fetchEvidenceBundleMembers,
  fetchEvidenceBundleRevisionVerifications,
  fetchEvidenceBundleRevisions,
  fetchEvidenceBundles,
  fetchEvidenceRecordVerifications,
  fetchEvidenceRecords,
  fetchOwnedBaselines,
  fetchRelationships,
  fetchWorkItem,
} from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';
import { BaselinePanel } from '../baseline-panel';
import { EvidencePanel } from '../evidence-panel';
import { RelationshipPanel } from '../relationship-panel';

export const dynamic = 'force-dynamic';

export default async function WorkItemPage({
  params,
}: {
  params: Promise<{ workItemId: string }>;
}) {
  const { workItemId: rawWorkItemId } = await params;
  const workItemId = WorkItemIdParamSchema.safeParse(rawWorkItemId).data;

  if (!workItemId) {
    notFound();
  }

  const { item, relationships, records, bundles, baselines } = await withSession(
    async (sessionToken) => {
      const item = await fetchWorkItem(sessionToken, workItemId);
      const [allRelationships, allRecords, allBundles, ownedBaselines] = await Promise.all([
        fetchRelationships(sessionToken),
        fetchEvidenceRecords(sessionToken),
        fetchEvidenceBundles(sessionToken),
        fetchOwnedBaselines(sessionToken, { projectId: item.projectId }),
      ]);

      const relationships = allRelationships.filter(
        (relationship) =>
          relationship.source.objectId === workItemId ||
          relationship.target.objectId === workItemId,
      );
      const linkedRecords = allRecords.filter((record) => record.linkedWorkItemId === workItemId);
      const linkedBundles = allBundles.filter((bundle) => bundle.linkedWorkItemId === workItemId);

      const [records, bundles, baselines] = await Promise.all([
        Promise.all(
          linkedRecords.map(async (record) => ({
            record,
            verifications: await fetchEvidenceRecordVerifications(sessionToken, record.id),
          })),
        ),
        Promise.all(
          linkedBundles.map(async (bundle) => {
            const revisions = await fetchEvidenceBundleRevisions(sessionToken, bundle.id);
            return {
              bundle,
              revisions: await Promise.all(
                revisions.map(async (revision) => {
                  const [members, verifications] = await Promise.all([
                    fetchEvidenceBundleMembers(sessionToken, revision.id),
                    fetchEvidenceBundleRevisionVerifications(sessionToken, revision.id),
                  ]);
                  return { revision, members, verifications };
                }),
              ),
            };
          }),
        ),
        Promise.all(
          ownedBaselines.map(async (baseline) => ({
            baseline,
            impactBatches: await fetchBaselineImpact(sessionToken, baseline.id),
          })),
        ),
      ]);

      return {
        item,
        relationships,
        records,
        bundles,
        baselines,
      };
    },
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[70rem] px-5 py-6 sm:px-8 lg:px-12">
      <nav className="flex gap-4 border-b border-line pb-5 font-mono text-xs uppercase tracking-[0.18em]">
        <Link className="text-accent" href="/work/dashboard">
          Dashboard
        </Link>
        <Link className="text-muted hover:text-accent" href="/work">
          Work queue
        </Link>
      </nav>

      <article className="mt-8 rounded-md border border-line bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
          <span className="font-mono text-sm text-accent">{item.displayId}</span>
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
            {item.state.toLowerCase().replace(/_/g, ' ')}
          </span>
        </div>
        <h1 className="mt-4 text-3xl font-semibold tracking-[-0.03em]">{item.title}</h1>
        <p className="mt-4 whitespace-pre-wrap leading-7 text-muted">{item.description}</p>
        <dl className="mt-8 grid gap-4 border-t border-line pt-6 sm:grid-cols-3">
          <div>
            <dt className="font-mono text-xs uppercase tracking-[0.14em] text-muted">Priority</dt>
            <dd className="mt-1">{item.priority ?? 'Not assigned'}</dd>
          </div>
          <div>
            <dt className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
              Target date
            </dt>
            <dd className="mt-1">
              {item.targetDate ? new Date(item.targetDate).toLocaleDateString() : 'Not set'}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-xs uppercase tracking-[0.14em] text-muted">Owner</dt>
            <dd className="mt-1">{item.accountableOwnerPersonId ?? 'Unassigned'}</dd>
          </div>
        </dl>
      </article>

      <RelationshipPanel
        workItemId={workItemId}
        workItemVersion={item.version}
        relationships={relationships}
      />

      <EvidencePanel
        workItemId={workItemId}
        workItemVersion={item.version}
        records={records}
        bundles={bundles}
      />

      <BaselinePanel workItemId={workItemId} projectId={item.projectId} baselines={baselines} />
    </main>
  );
}
