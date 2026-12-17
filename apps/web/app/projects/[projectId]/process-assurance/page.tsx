// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssuranceProjectParamsSchema,
} from '@forgeops/shared';

import { fetchProcessAssurancePilots } from '../../../../lib/forgeops-api';
import { withSession } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export default async function ProcessAssuranceProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const parsed = ProcessAssuranceProjectParamsSchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const { projectId } = parsed.data;
  const { pilots } = await withSession((sessionToken) =>
    fetchProcessAssurancePilots(sessionToken, projectId),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[72rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">Process assurance</h1>
        <p className="m-0 text-sm text-muted">
          AI role {PROCESS_ASSURANCE_AI_ROLE}. {PILOT_NOT_PRODUCTION_RELEASE_LABEL}.
        </p>
      </header>
      {pilots.length === 0 ? (
        <p className="mt-8 text-sm text-muted">
          No process-assurance pilots are visible in this project. A pilot must exist before an
          application case can be created.
        </p>
      ) : (
        <ul className="mt-8 grid list-none gap-3 p-0">
          {pilots.map((pilot) => (
            <li className="rounded-md border border-line p-4" key={pilot.id}>
              <p className="m-0 font-semibold">{pilot.displayKey}</p>
              <Link
                className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilot.id)}`}
              >
                Open application cases
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
