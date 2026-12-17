// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SourceRequirementSchema, TailoringRequirementSetListQuerySchema } from '@forgeops/shared';

import { fetchAdjudicationSession } from '../../../../../lib/adjudication-api';
import { fetchPrincipal, fetchProjectWorkItems } from '../../../../../lib/forgeops-api';
import { withSession } from '../../../../../lib/session';
import { SessionWorkbench } from './session-workbench';

export const dynamic = 'force-dynamic';

function sessionsPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/adjudication-sessions`;
}

/**
 * This is intentionally a generic session workbench, not a variation of the
 * tailoring matrix row. The API returns a tenant-scoped, immutable snapshot of
 * the source requirement and the session's separately authoritative records.
 */
export default async function AdjudicationSessionPage({
  params,
}: {
  params: Promise<{ projectId: string; sessionId: string }>;
}) {
  const route = await params;
  const project = TailoringRequirementSetListQuerySchema.safeParse({ projectId: route.projectId });
  const sessionId = SourceRequirementSchema.shape.id.safeParse(route.sessionId);

  if (!project.success || !sessionId.success) {
    notFound();
  }

  const { workspace, workItems, canAdjudicate } = await withSession(async (sessionToken) => {
    const [workspace, workItems, principal] = await Promise.all([
      fetchAdjudicationSession(sessionToken, project.data.projectId, sessionId.data),
      fetchProjectWorkItems(sessionToken, project.data.projectId),
      fetchPrincipal(sessionToken),
    ]);

    return {
      workspace,
      workItems,
      canAdjudicate:
        principal.roleKeys.includes('ENGINEER') || principal.roleKeys.includes('QUALITY_ENGINEER'),
    };
  });

  // The API enforces this scope. Keeping the check at the rendering boundary
  // also avoids ever composing an untrusted project route with another
  // project's workbench link.
  if (workspace.session.projectId !== project.data.projectId) {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-[92rem] px-5 py-6 sm:px-8 lg:px-12">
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
            href={sessionsPath(project.data.projectId)}
          >
            Adjudication sessions
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Controlled adjudication
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">
            {workspace.requirement.sourceTag}
          </h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            Advisor material is retained as a proposal beside the separately recorded human
            judgments. It cannot change a requirement or authorize itself.
          </p>
        </div>
      </header>

      <SessionWorkbench
        canAdjudicate={canAdjudicate}
        projectId={project.data.projectId}
        workItems={workItems}
        workspace={workspace}
      />
    </main>
  );
}
