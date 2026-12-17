// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';

import Link from 'next/link';

import {
  fetchBuildInitiationPrincipal,
  fetchBuildInitiationPrograms,
  fetchBuildInitiations,
} from '../../../lib/build-initiations-api';
import { withSession } from '../../../lib/session';
import { BuildInitiationStartForm } from './build-initiation-start-form';

export const dynamic = 'force-dynamic';

export default async function BuildInitiationsPage() {
  const data = await withSession(async (sessionToken) => {
    const principal = await fetchBuildInitiationPrincipal(sessionToken);
    if (!principal.roleKeys.includes('PROGRAM_PROJECT_MANAGER')) {
      return { authorized: false as const, principal };
    }
    const [list, portfolio] = await Promise.all([
      fetchBuildInitiations(sessionToken, principal.organizationId),
      fetchBuildInitiationPrograms(sessionToken, principal.organizationId),
    ]);
    return { authorized: true as const, principal, list, portfolio };
  }, '/projects/builds');

  return (
    <main className="mx-auto grid min-h-screen w-full max-w-[92rem] gap-6 px-5 py-6 sm:px-8 lg:px-12">
      <header className="border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <span className="text-accent">Build initiations</span>
        </nav>
        <h1 className="mb-0 mt-3 text-4xl font-semibold tracking-[-0.04em]">Build initiation</h1>
        <p className="mb-0 mt-2 text-sm text-muted">
          Resumable BUILD-02 intake, readiness validation, and controlled atomic release into the
          downstream project, build, work-plan, assurance, and traveler records.
        </p>
      </header>

      {!data.authorized ? (
        <section className="rounded-md border border-line bg-surface p-5">
          <h2 className="m-0 text-xl font-semibold">Program manager authority required</h2>
          <p className="mb-0 mt-2 text-sm text-muted">
            Draft contents and creation remain unavailable until a server-owned collaborator ACL
            exists.
          </p>
        </section>
      ) : (
        <>
          <BuildInitiationStartForm
            initialIdempotencyKey={`build02-create-${randomUUID()}`}
            principalOrganizationId={data.principal.organizationId}
            principalPersonId={data.principal.personId}
            programs={data.portfolio.programs
              .filter((program) => program.status === 'ACTIVE')
              .map(({ id, name }) => ({ id, name }))}
          />
          <section aria-labelledby="build-drafts-heading" className="grid gap-3">
            <h2 className="m-0 text-2xl font-semibold" id="build-drafts-heading">
              Resumable drafts
            </h2>
            {data.list.drafts.length === 0 ? (
              <p className="m-0 rounded-md border border-line bg-surface p-5 text-sm text-muted">
                No BUILD-02 drafts are visible in this organization.
              </p>
            ) : (
              <ul className="m-0 grid list-none gap-3 p-0">
                {data.list.drafts.map((draft) => (
                  <li className="rounded-md border border-line bg-surface p-5" key={draft.id}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="m-0 font-semibold">
                          {draft.sections.scope.projectName ?? 'Unnamed build initiation'}
                        </p>
                        <p className="mb-0 mt-1 font-mono text-[0.66rem] uppercase tracking-[0.13em] text-muted">
                          {draft.currentStep} · version {draft.version} · {draft.state}
                        </p>
                      </div>
                      <Link
                        className="font-semibold text-accent hover:underline"
                        href={`/projects/builds/${encodeURIComponent(draft.id)}`}
                      >
                        Resume draft
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
