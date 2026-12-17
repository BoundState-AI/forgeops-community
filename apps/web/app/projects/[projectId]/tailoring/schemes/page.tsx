// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TailoringRequirementSetListQuerySchema } from '@forgeops/shared';

import { fetchTailoringSchemes } from '../../../../../lib/forgeops-api';
import { withSession } from '../../../../../lib/session';
import { SchemeAdministration } from './scheme-administration';

export const dynamic = 'force-dynamic';

function tailoringPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring`;
}

/**
 * The scheme page intentionally reads on the server. Its only client-side
 * state is the draft that has not yet become an immutable project record.
 */
export default async function TailoringSchemeAdministrationPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const parsed = TailoringRequirementSetListQuerySchema.safeParse(await params);

  if (!parsed.success) {
    notFound();
  }

  const projectId = parsed.data.projectId;
  const schemes = await withSession((sessionToken) =>
    fetchTailoringSchemes(sessionToken, projectId),
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link className="text-accent" href="/">
            ForgeOps
          </Link>
          <Link className="text-muted hover:text-accent" href="/projects">
            Projects
          </Link>
          <Link className="text-muted hover:text-accent" href={tailoringPath(projectId)}>
            Tailoring matrix
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Requirements tailoring
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">Tailoring schemes</h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Define the project’s immutable tailoring vocabulary before applying it to requirements.
            Code semantics determine when a decision needs rationale or evidence, creates a gap,
            needs external acceptance, or settles classification.
          </p>
        </div>
      </header>

      <SchemeAdministration projectId={projectId} schemes={schemes} />

      <footer className="border-t border-line py-5 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-muted">
        Scheme versions preserve the meaning of historic assessments
      </footer>
    </main>
  );
}
