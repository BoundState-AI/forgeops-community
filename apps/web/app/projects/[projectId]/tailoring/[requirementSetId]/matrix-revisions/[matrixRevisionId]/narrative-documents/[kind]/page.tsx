// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NarrativeDocumentSelectorSchema, TailoringMatrixQuerySchema } from '@forgeops/shared';

import {
  fetchMatrixRevision,
  fetchNarrativeDocumentDraft,
} from '../../../../../../../../../lib/forgeops-api';
import { withSession } from '../../../../../../../../../lib/session';
import { NARRATIVE_KIND_LABELS } from './narrative-document-fields';
import {
  CreateNarrativeDocumentDraftForm,
  NarrativeDocumentDraftForm,
} from './narrative-document-form';

export const dynamic = 'force-dynamic';

function matrixPath(projectId: string, requirementSetId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}`;
}

function revisionPath(
  projectId: string,
  requirementSetId: string,
  matrixRevisionId: string,
): string {
  return `${matrixPath(projectId, requirementSetId)}/matrix-revisions/${encodeURIComponent(matrixRevisionId)}`;
}

/**
 * A deliberately narrow authoring surface: people can author the narrative
 * document around a frozen report, never the report's technical/quality facts.
 */
export default async function NarrativeDocumentPage({
  params,
}: {
  params: Promise<{
    projectId: string;
    requirementSetId: string;
    matrixRevisionId: string;
    kind: string;
  }>;
}) {
  const raw = await params;
  // Both schemas are strict. Project the nested route's two distinct selector
  // shapes instead of passing extra path keys that would turn a valid
  // narrative-document URL into a false 404.
  const matrix = TailoringMatrixQuerySchema.safeParse({
    projectId: raw.projectId,
    requirementSetId: raw.requirementSetId,
  });
  const documentSelector = NarrativeDocumentSelectorSchema.safeParse({
    matrixRevisionId: raw.matrixRevisionId,
    kind: raw.kind,
  });

  if (!matrix.success || !documentSelector.success) {
    notFound();
  }

  const { revision, draft } = await withSession(async (sessionToken) => {
    const revision = await fetchMatrixRevision(
      sessionToken,
      documentSelector.data.matrixRevisionId,
    );

    return {
      revision,
      // Null means nobody has created this kind's draft yet — an ordinary
      // pre-authoring state, not an error.
      draft: await fetchNarrativeDocumentDraft(
        sessionToken,
        documentSelector.data.matrixRevisionId,
        documentSelector.data.kind,
      ),
    };
  });

  if (
    revision.projectId !== matrix.data.projectId ||
    revision.requirementSetId !== matrix.data.requirementSetId
  ) {
    notFound();
  }

  const kindLabel = NARRATIVE_KIND_LABELS[documentSelector.data.kind];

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
            href={matrixPath(matrix.data.projectId, matrix.data.requirementSetId)}
          >
            Tailoring matrix
          </Link>
          <Link
            className="text-muted hover:text-accent"
            href={revisionPath(matrix.data.projectId, matrix.data.requirementSetId, revision.id)}
          >
            Frozen report
          </Link>
        </nav>
        <div>
          <p className="m-0 font-mono text-xs uppercase tracking-[0.18em] text-accent">
            Narrative document
          </p>
          <h1 className="mb-0 mt-2 text-4xl font-semibold tracking-[-0.04em]">{kindLabel}</h1>
          <p className="mb-0 mt-2 max-w-3xl text-muted">
            This human-authored draft is layered over frozen report <code>{revision.id}</code>. Each
            saved version is rendered server-side into an immutable Word document. Editing it cannot
            change the frozen report or its underlying assessments.
          </p>
        </div>
      </header>

      <section className="py-8">
        {draft ? (
          <NarrativeDocumentDraftForm
            draft={draft}
            matrixRevisionId={revision.id}
            projectId={matrix.data.projectId}
            requirementSetId={matrix.data.requirementSetId}
          />
        ) : (
          <CreateNarrativeDocumentDraftForm
            kind={documentSelector.data.kind}
            matrixRevisionId={revision.id}
            projectId={matrix.data.projectId}
            requirementSetId={matrix.data.requirementSetId}
          />
        )}
      </section>
    </main>
  );
}
