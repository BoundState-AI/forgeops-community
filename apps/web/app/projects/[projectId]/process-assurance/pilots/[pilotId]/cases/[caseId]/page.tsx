// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssuranceCaseParamsSchema,
  type ApplicationCaseDetail,
} from '@forgeops/shared';

import { fetchProcessAssuranceCase } from '../../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../../lib/session';
import { CaseWorkbench } from './case-workbench';

export const dynamic = 'force-dynamic';

function AuthorityStrip({ detail }: { detail: ApplicationCaseDetail }) {
  const strip = detail.authorityStrip;

  return (
    <section
      aria-label="Authority strip"
      className="grid gap-2 rounded-md border border-accent bg-accent-soft px-4 py-3 font-mono text-xs uppercase tracking-[0.12em]"
    >
      <p className="m-0">Gate {strip.gate}</p>
      <p className="m-0">Status {strip.gateStatus ?? 'NONE'}</p>
      <p className="m-0">Snapshot {strip.snapshotHash ?? 'NONE'}</p>
      <p className="m-0">Validity {strip.validity}</p>
      <p className="m-0">AI role {strip.aiRole}</p>
      <p className="m-0">Approver {strip.namedApproverPersonId ?? 'NONE'}</p>
      <p className="m-0">TECHNICAL seat {strip.technicalSeatOccupied ? 'OCCUPIED' : 'VACANT'}</p>
      <p className="m-0">{strip.productionReleaseLabel}</p>
      <p className="m-0">Production release {strip.productionReleaseState}</p>
    </section>
  );
}

export default async function ApplicationCasePage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string; caseId: string }>;
}) {
  const parsed = ProcessAssuranceCaseParamsSchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const { projectId, pilotId, caseId } = parsed.data;
  const detail = await withSession((sessionToken) =>
    fetchProcessAssuranceCase(sessionToken, caseId),
  );

  if (detail.projectId !== projectId || detail.pilotId !== pilotId) {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-[72rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}`}
          >
            Pilot
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">{detail.displayKey}</h1>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          {detail.state} · {detail.criticality} · revision {detail.revision} · AI role{' '}
          {PROCESS_ASSURANCE_AI_ROLE}
        </p>
        <AuthorityStrip detail={detail} />
      </header>

      {detail.state === 'INVALIDATED' ? (
        <p className="mt-6 rounded-md border border-line px-4 py-3 text-sm">
          This frozen case has been invalidated. Issued artifacts remain immutable. Production
          release remains NOT_AUTHORIZED.
        </p>
      ) : null}

      <section className="grid gap-4 py-8">
        <h2 className="mt-0 text-2xl font-semibold">Failed predicates</h2>
        {detail.failedPredicates.length === 0 ? (
          <p className="text-sm text-muted">
            No failed G0 predicates are recorded for this revision. This records predicates only.
          </p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {detail.failedPredicates.map((predicate) => (
              <li className="rounded-md border border-line px-4 py-3" key={predicate.code}>
                <p className="m-0 font-semibold">{predicate.code}</p>
                <p className="m-0 mt-1 text-sm">{predicate.message}</p>
                <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  Owner seat {predicate.ownerSeat}
                  {predicate.ownerPersonId ? ` · ${predicate.ownerPersonId}` : ''}
                  {predicate.workItemDisplayId ? ` · ${predicate.workItemDisplayId}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-4 pb-8">
        <h2 className="mt-0 text-2xl font-semibold">Dispositions</h2>
        {detail.dispositions.length === 0 ? (
          <p className="text-sm text-muted">
            No feasibility disposition has been recorded. DEVELOPMENT_REQUIRED and UNSUPPORTED
            remain valid preliminary fail-closed outcomes.
          </p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {detail.dispositions.map((disposition) => (
              <li className="rounded-md border border-line px-4 py-3" key={disposition.id}>
                <p className="m-0 font-semibold">{disposition.outcome}</p>
                <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  {disposition.validity} · {disposition.productionReleaseState}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-4 pb-8">
        <h2 className="mt-0 text-2xl font-semibold">Issued feasibility artifacts</h2>
        {detail.artifacts.length === 0 ? (
          <p className="text-sm text-muted">
            No immutable feasibility export has been issued for this case.
          </p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {detail.artifacts.map((artifact) => (
              <li className="rounded-md border border-line px-4 py-3" key={artifact.id}>
                <p className="m-0 font-semibold">{artifact.productionReleaseLabel}</p>
                <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                  {artifact.generatorVersion} · {artifact.approvalState} ·{' '}
                  {artifact.dataClassification}
                </p>
                <p className="m-0 mt-1 break-all font-mono text-xs">{artifact.contentSha256}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="mb-8 font-mono text-xs uppercase tracking-[0.14em] text-muted">
        {PILOT_NOT_PRODUCTION_RELEASE_LABEL}
      </p>

      <CaseWorkbench detail={detail} />
    </main>
  );
}
