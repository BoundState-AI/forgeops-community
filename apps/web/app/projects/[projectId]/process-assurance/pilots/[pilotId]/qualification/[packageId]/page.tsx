// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProcessAssuranceQualificationParamsSchema } from '@forgeops/shared';

import { fetchProcessAssuranceQualificationPackage } from '../../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../../lib/session';
import { QualificationWorkbench } from './qualification-workbench';

export const dynamic = 'force-dynamic';

export default async function QualificationPackagePage({
  params,
}: {
  params: Promise<{ projectId: string; pilotId: string; packageId: string }>;
}) {
  const parsed = ProcessAssuranceQualificationParamsSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const { projectId, pilotId, packageId } = parsed.data;
  const detail = await withSession((token) =>
    fetchProcessAssuranceQualificationPackage(token, packageId),
  );
  if (detail.projectId !== projectId || detail.pilotId !== pilotId) notFound();

  return (
    <main className="mx-auto min-h-screen w-full max-w-[76rem] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-col gap-5 border-b border-line pb-6">
        <nav className="flex flex-wrap gap-4 font-mono text-xs uppercase tracking-[0.18em]">
          <Link
            className="text-accent"
            href={`/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/qualification`}
          >
            Qualification
          </Link>
        </nav>
        <h1 className="mb-0 text-4xl font-semibold tracking-[-0.04em]">{detail.displayKey}</h1>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          G4 {detail.authorityStrip.gates.G4 ?? 'NOT_EVALUATED'} · {detail.state} ·{' '}
          {detail.authorityStrip.productionReleaseLabel}
        </p>
      </header>
      <QualificationWorkbench detail={detail} />
    </main>
  );
}
