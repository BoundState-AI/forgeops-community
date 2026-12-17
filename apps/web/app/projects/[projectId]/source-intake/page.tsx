// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ProgramSetupPortfolioSchema } from '@forgeops/shared';
import Link from 'next/link';

import { apiRequest, fetchDirectory, fetchPrincipal } from '../../../../lib/forgeops-api';
import { withSession } from '../../../../lib/session';
import { sourceIntakeProjectVisibility } from '../../project-setup-visibility';
import { SourceIntakeUploader } from './source-intake-uploader';

export const dynamic = 'force-dynamic';

export default async function SourceIntakePage({
  params,
}: {
  readonly params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const returnTo = `/projects/${encodeURIComponent(projectId)}/source-intake`;
  const { directory, portfolio, principal } = await withSession(async (sessionToken) => {
    const [currentPrincipal, setupPortfolio, currentDirectory] = await Promise.all([
      fetchPrincipal(sessionToken),
      apiRequest('/programs/setup', sessionToken).then((response) =>
        ProgramSetupPortfolioSchema.parse(response),
      ),
      fetchDirectory(sessionToken),
    ]);
    return {
      directory: currentDirectory,
      portfolio: setupPortfolio,
      principal: currentPrincipal,
    };
  }, returnTo);
  const project = portfolio.programs
    .flatMap((program) => program.projects)
    .find((candidate) => candidate.id === projectId);
  const visibility = project
    ? sourceIntakeProjectVisibility(
        project,
        principal.personId,
        principal.roleKeys,
        directory.roles,
      )
    : { read: false, mutate: false };

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="mb-6 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/projects">
            Projects
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/tailoring`}
          >
            Tailoring
          </Link>
        </nav>
        <p className="mb-0 mt-5 font-mono text-[0.65rem] uppercase tracking-[0.15em] text-accent">
          Project source control
        </p>
        <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">Document intake</h1>
        <p className="mb-0 mt-3 max-w-3xl text-sm text-muted">
          Upload intents, object lineage, digest validation, duplicate handling, and malware
          quarantine remain visible across retries and reloads.
        </p>
      </header>
      {visibility.read ? (
        <SourceIntakeUploader
          canMutate={visibility.mutate}
          canExtract={principal.roleKeys.some(
            (role) => role === 'ENGINEER' || role === 'QUALITY_ENGINEER',
          )}
          projectId={projectId}
        />
      ) : (
        <p className="rounded-sm border border-line bg-surface p-5 text-sm text-muted" role="alert">
          Source intake is unavailable without an active project-scoped role.
        </p>
      )}
    </main>
  );
}
