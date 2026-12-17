// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  PROCESS_ASSURANCE_AI_ROLE,
  ProcessAssurancePassportParamsSchema,
} from '@forgeops/shared';

import {
  fetchProcessAssuranceContainer,
  fetchProcessAssurancePassport,
} from '../../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../../lib/session';
import { PassportWorkbench } from './passport-workbench';

export const dynamic = 'force-dynamic';

export default async function FeedstockPassportPage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string; passportId: string }>;
}) {
  const parsed = ProcessAssurancePassportParamsSchema.safeParse(await params);
  if (!parsed.success) {
    notFound();
  }
  const { projectId, pilotId, passportId } = parsed.data;
  const detail = await withSession(async (sessionToken) => {
    try {
      return await fetchProcessAssurancePassport(sessionToken, passportId);
    } catch {
      return fetchProcessAssuranceContainer(sessionToken, passportId);
    }
  });

  if (detail.projectId !== projectId || detail.pilotId !== pilotId) {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-[72rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link
            className="text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/feedstock`}
          >
            Feedstock
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">{detail.displayKey}</h1>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          G1 {detail.authorityStrip.gateStatus ?? 'NOT_EVALUATED'} · AI role{' '}
          {PROCESS_ASSURANCE_AI_ROLE} · {PILOT_NOT_PRODUCTION_RELEASE_LABEL}
        </p>
      </header>
      <PassportWorkbench detail={detail} />
    </main>
  );
}
