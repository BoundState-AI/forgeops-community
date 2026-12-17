// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssurancePilotParamsSchema,
} from '@forgeops/shared';

import { fetchProcessAssuranceFeedstock } from '../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../lib/session';
import { FeedstockWorkbench } from './feedstock-workbench';

export const dynamic = 'force-dynamic';

export default async function FeedstockPage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string }>;
}) {
  const parsed = ProcessAssurancePilotParamsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }
  const { projectId, pilotId } = parsed.data;
  const workbench = await withSession((sessionToken) =>
    fetchProcessAssuranceFeedstock(sessionToken, projectId, pilotId),
  );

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
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">Feedstock passport</h1>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          AI role {PROCESS_ASSURANCE_AI_ROLE} · {PILOT_NOT_PRODUCTION_RELEASE_LABEL}
        </p>
      </header>
      <FeedstockWorkbench
        projectId={projectId}
        pilotId={pilotId}
        evaluationIntentId={randomUUID()}
        workbench={workbench}
      />
    </main>
  );
}
