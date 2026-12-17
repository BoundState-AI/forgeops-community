// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import type { TailoringEvidenceArtifact, TailoringEvidenceSummary } from '@forgeops/shared';

import { recordTailoringEvidenceAction, type EvidenceActionState } from './actions';
import { resolveEvidenceArtifactIdentity } from './evidence-artifact-identity';
import { EvidenceFields } from './evidence-fields';

interface AssessmentEvidencePanelProps {
  projectId: string;
  requirementSetId: string;
  tailoringAssessmentId: string;
  evidenceLinks: readonly TailoringEvidenceSummary[];
  evidenceArtifacts: readonly TailoringEvidenceArtifact[];
}

const initialState: EvidenceActionState = {};

export function FrozenArtifactIdentity({
  evidence,
  artifactsById,
}: {
  evidence: TailoringEvidenceSummary;
  artifactsById: ReadonlyMap<string, TailoringEvidenceArtifact>;
}) {
  const resolved = resolveEvidenceArtifactIdentity(evidence, artifactsById);

  if (resolved.kind === 'legacy') {
    return (
      <p className="mb-0 mt-1 text-xs text-muted">
        Legacy evidence: no frozen artifact revision was recorded for this link.
      </p>
    );
  }

  if (resolved.kind === 'missing') {
    return (
      <p className="mb-0 mt-1 text-xs text-muted">
        Frozen artifact identity is unavailable from the current catalog. Revision ID:{' '}
        <code>{resolved.artifactDocumentRevisionId}</code>
      </p>
    );
  }

  return (
    <dl className="mb-0 mt-2 grid gap-x-3 gap-y-1 text-xs text-muted sm:grid-cols-[max-content_1fr]">
      <dt className="font-mono uppercase tracking-[0.1em]">Document</dt>
      <dd className="m-0">
        {resolved.artifact.documentNumber} — {resolved.artifact.documentTitle}
      </dd>
      <dt className="font-mono uppercase tracking-[0.1em]">Revision</dt>
      <dd className="m-0">{resolved.artifact.revisionLabel}</dd>
      <dt className="font-mono uppercase tracking-[0.1em]">Content hash</dt>
      <dd className="m-0 break-all">
        {resolved.artifact.contentHashAlgorithm}: {resolved.artifact.contentHashDigest}
      </dd>
      <dt className="font-mono uppercase tracking-[0.1em]">Revision ID</dt>
      <dd className="m-0 break-all">
        <code>{resolved.artifact.id}</code>
      </dd>
    </dl>
  );
}

function SaveEvidenceButton() {
  const { pending } = useFormStatus();

  return (
    <button
      className="w-fit rounded-md border border-accent px-3 py-1.5 text-sm font-semibold text-accent disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? 'Recording…' : 'Add evidence link'}
    </button>
  );
}

/** Evidence links are immutable claims about an existing human assessment. */
export function AssessmentEvidencePanel({
  projectId,
  requirementSetId,
  tailoringAssessmentId,
  evidenceLinks,
  evidenceArtifacts,
}: AssessmentEvidencePanelProps) {
  const [state, formAction] = useActionState(recordTailoringEvidenceAction, initialState);
  const artifactsById = new Map(evidenceArtifacts.map((artifact) => [artifact.id, artifact]));

  return (
    <section
      className="grid gap-4 border-t border-line bg-surface-raised p-5"
      aria-label="Assessment evidence"
    >
      <div>
        <p className="m-0 font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Assessment evidence
        </p>
        <p className="mb-0 mt-1 text-sm text-muted">
          Each link names the immutable artifact revision that supports this exact assessment.
        </p>
      </div>

      {evidenceLinks.length > 0 ? (
        <ul className="m-0 grid gap-2 pl-5 text-sm">
          {evidenceLinks.map((evidence) => (
            <li key={evidence.id}>
              <span className="font-semibold">{evidence.summary}</span>
              {evidence.sourceLabel ? (
                <span className="text-muted"> — {evidence.sourceLabel}</span>
              ) : null}
              <FrozenArtifactIdentity artifactsById={artifactsById} evidence={evidence} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted">No artifact-bound evidence links are recorded.</p>
      )}

      <form
        action={formAction}
        className="grid gap-3 rounded-md border border-line bg-background p-4"
      >
        <input name="projectId" type="hidden" value={projectId} />
        <input name="requirementSetId" type="hidden" value={requirementSetId} />
        <input name="tailoringAssessmentId" type="hidden" value={tailoringAssessmentId} />
        <EvidenceFields
          artifacts={evidenceArtifacts}
          defaultArtifactDocumentRevisionId={state.submitted?.artifactDocumentRevisionId}
          defaultSourceLabel={state.submitted?.sourceLabel}
          defaultSummary={state.submitted?.summary}
          idPrefix={`assessment-evidence-${tailoringAssessmentId}`}
          surface="surface"
        />
        <SaveEvidenceButton />
        {state.error ? (
          <p
            className="m-0 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
            role="alert"
          >
            {state.error}
          </p>
        ) : null}
        {state.saved ? (
          <p className="m-0 text-sm text-muted" role="status">
            Evidence link recorded.
          </p>
        ) : null}
      </form>
    </section>
  );
}
