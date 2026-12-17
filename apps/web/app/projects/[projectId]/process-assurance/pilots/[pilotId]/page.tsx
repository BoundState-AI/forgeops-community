// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssurancePilotParamsSchema,
} from '@forgeops/shared';

import {
  fetchProcessAssuranceCases,
  fetchProcessAssurancePilot,
} from '../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../lib/session';
import { CaseCreateForm } from './case-create-form';

export const dynamic = 'force-dynamic';

export default async function ProcessAssurancePilotPage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string }>;
}) {
  const parsed = ProcessAssurancePilotParamsSchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const { projectId, pilotId } = parsed.data;
  const { pilot, identities, cases } = await withSession(async (sessionToken) => {
    const [pilotResult, caseRows] = await Promise.all([
      fetchProcessAssurancePilot(sessionToken, pilotId),
      fetchProcessAssuranceCases(sessionToken, pilotId),
    ]);
    return { ...pilotResult, cases: caseRows };
  });

  if (pilot.projectId !== projectId) {
    notFound();
  }

  const analogueIdentityKey =
    identities.find((identity) => identity.designation === '4340')?.identityKey ?? '';

  return (
    <main className="mx-auto min-h-screen w-full max-w-[72rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance`}
          >
            Process assurance
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">{pilot.displayKey}</h1>
        <p className="m-0 flex flex-wrap gap-4">
          <Link
            className="text-sm font-semibold text-accent hover:underline"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/feedstock`}
          >
            Open feedstock passports
          </Link>
          <Link
            className="text-sm font-semibold text-accent hover:underline"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/process`}
          >
            Open transfer and process evidence
          </Link>
          <Link
            className="text-sm font-semibold text-accent hover:underline"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/readiness`}
          >
            Open pre-spray readiness
          </Link>
          <Link
            className="text-sm font-semibold text-accent hover:underline"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/qualification`}
          >
            Open qualification pack
          </Link>
        </p>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          AI role {PROCESS_ASSURANCE_AI_ROLE} · {PILOT_NOT_PRODUCTION_RELEASE_LABEL} ·{' '}
          {pilot.dataClassification}
        </p>
      </header>

      <section className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div>
          <h2 className="mt-0 text-2xl font-semibold">Application cases</h2>
          {cases.length === 0 ? (
            <p className="text-sm text-muted">
              No application cases exist on this pilot. Create intake below. UNCLASSIFIED
              criticality fails closed at G0.
            </p>
          ) : (
            <ul className="grid list-none gap-3 p-0">
              {cases.map((applicationCase) => (
                <li className="rounded-md border border-line p-4" key={applicationCase.id}>
                  <p className="m-0 font-semibold">{applicationCase.displayKey}</p>
                  <p className="m-0 mt-1 font-mono text-xs uppercase tracking-[0.12em] text-muted">
                    {applicationCase.state} · {applicationCase.criticality} · revision{' '}
                    {applicationCase.revision}
                  </p>
                  <Link
                    className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                    href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/cases/${encodeURIComponent(applicationCase.id)}`}
                  >
                    Review case
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <aside className="rounded-md border border-line p-4">
          <h2 className="mt-0 text-xl font-semibold">Create case</h2>
          <CaseCreateForm
            analogueIdentityKey={analogueIdentityKey}
            pilotId={pilotId}
            projectId={projectId}
          />
        </aside>
      </section>
    </main>
  );
}
