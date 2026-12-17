// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { BuildInitiationDraftSchema } from '@forgeops/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  fetchBuildInitiation,
  fetchBuildInitiationDirectory,
  fetchBuildInitiationPrincipal,
  fetchBuildInitiationReleaseReceipt,
} from '../../../../lib/build-initiations-api';
import { ForgeOpsApiError } from '../../../../lib/forgeops-api';
import { withSession } from '../../../../lib/session';
import { BuildInitiationWizard } from '../build-initiation-wizard';
import { ImmutableReleaseReceipt } from '../build-initiation-release-panel';

export const dynamic = 'force-dynamic';

export default async function BuildInitiationDraftPage({
  params,
}: {
  readonly params: Promise<{ buildInitiationId: string }>;
}) {
  const route = await params;
  const id = BuildInitiationDraftSchema.shape.id.safeParse(route.buildInitiationId);
  if (!id.success) {
    notFound();
    return null;
  }
  const canonicalId = id.data.toLowerCase();

  const returnTo = `/projects/builds/${encodeURIComponent(canonicalId)}`;
  let data;
  try {
    data = await withSession(async (sessionToken) => {
      const principal = await fetchBuildInitiationPrincipal(sessionToken);
      const [draft, directory] = await Promise.all([
        fetchBuildInitiation(sessionToken, canonicalId, principal.organizationId),
        fetchBuildInitiationDirectory(sessionToken, principal.organizationId),
      ]);
      const releaseReceipt =
        draft.state === 'RELEASED'
          ? await fetchBuildInitiationReleaseReceipt(sessionToken, draft)
          : null;
      return {
        draft,
        principal,
        releaseReceipt,
        people: directory.people.filter(({ status }) => status === 'ACTIVE'),
      };
    }, returnTo);
  } catch (error) {
    if (error instanceof ForgeOpsApiError && (error.status === 403 || error.status === 404)) {
      notFound();
      return null;
    }
    throw error;
  }
  const { draft, people, principal, releaseReceipt } = data;

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-[92rem] gap-6 px-5 py-6 sm:px-8 lg:px-12">
      <header className="border-b border-line pb-6">
        <Link
          className="font-mono text-xs uppercase tracking-[0.18em] text-accent"
          href="/projects/builds"
        >
          Build initiations
        </Link>
        <h1 className="mb-0 mt-3 text-3xl font-semibold tracking-[-0.03em]">
          {draft.sections.scope.projectName ?? 'Unnamed build initiation'}
        </h1>
        <p className="mb-0 mt-2 text-sm text-muted">
          {draft.state === 'RELEASED'
            ? `Released initiation version ${String(draft.version)}. This record is read-only.`
            : `Resumable draft version ${String(draft.version)}. Release requires an exact validated report and explicit confirmation.`}
        </p>
      </header>
      {releaseReceipt ? <ImmutableReleaseReceipt receipt={releaseReceipt} /> : null}
      <BuildInitiationWizard
        initialDraft={draft}
        people={people}
        principalOrganizationId={principal.organizationId}
        principalPersonId={principal.personId}
      />
    </main>
  );
}
