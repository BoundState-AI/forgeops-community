// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssuranceEnvelopeParamsSchema,
} from '@forgeops/shared';

import { fetchProcessAssuranceEnvelope } from '../../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../../lib/session';
import { EnvelopeWorkbench } from './envelope-workbench';

export const dynamic = 'force-dynamic';

export default async function ProcessEnvelopePage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string; envelopeId: string }>;
}) {
  const parsed = ProcessAssuranceEnvelopeParamsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }
  const { projectId, pilotId, envelopeId } = parsed.data;
  const detail = await withSession((sessionToken) =>
    fetchProcessAssuranceEnvelope(sessionToken, envelopeId),
  );

  if (detail.projectId !== projectId || detail.pilotId !== pilotId) {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-[72rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link
            className="text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/process`}
          >
            Process evidence
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">{detail.displayKey}</h1>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          {detail.state} · G2 {detail.authorityStrip.gateStatus ?? 'NOT_EVALUATED'} · AI role{' '}
          {PROCESS_ASSURANCE_AI_ROLE} · {PILOT_NOT_PRODUCTION_RELEASE_LABEL}
        </p>
      </header>
      <EnvelopeWorkbench detail={detail} />
    </main>
  );
}
