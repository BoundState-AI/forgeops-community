// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import type { TailoringEvidenceArtifact } from '@forgeops/shared';

interface EvidenceFieldsProps {
  artifacts: readonly TailoringEvidenceArtifact[];
  idPrefix: string;
  defaultArtifactDocumentRevisionId?: string | undefined;
  defaultSummary?: string | undefined;
  defaultSourceLabel?: string | undefined;
  surface?: 'background' | 'surface';
}

/**
 * A deliberately small evidence editor shared by manual assessments and
 * assistant dispositions. The submitted values identify one immutable
 * document revision; the API turns that into an assessment-bound evidence
 * record in the same transaction as the human decision.
 */
export function EvidenceFields({
  artifacts,
  idPrefix,
  defaultArtifactDocumentRevisionId = '',
  defaultSummary = '',
  defaultSourceLabel = '',
  surface = 'background',
}: EvidenceFieldsProps) {
  const inputSurface = surface === 'surface' ? 'bg-surface' : 'bg-background';

  return (
    <fieldset className="grid gap-3 rounded-md border border-line p-4">
      <legend className="px-1 font-mono text-xs uppercase tracking-[0.14em] text-muted">
        Supporting evidence (optional unless selected code requires it)
      </legend>
      <p className="m-0 text-sm leading-5 text-muted">
        Select a frozen document revision and explain how it supports this assessment. Evidence is
        linked to this decision, not stored as free text alone.
      </p>

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-evidence-artifact`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Frozen artifact revision
        </span>
        <select
          className={`rounded-md border border-line px-3 py-2 ${inputSurface}`}
          defaultValue={defaultArtifactDocumentRevisionId}
          id={`${idPrefix}-evidence-artifact`}
          key={`artifact-${defaultArtifactDocumentRevisionId}`}
          name="evidenceArtifactDocumentRevisionId"
        >
          <option value="">No evidence link</option>
          {artifacts.map((artifact) => (
            <option key={artifact.id} value={artifact.id}>
              {artifact.documentNumber} rev {artifact.revisionLabel} — {artifact.documentTitle}
            </option>
          ))}
        </select>
      </label>

      {artifacts.length === 0 ? (
        <p className="m-0 text-sm text-warning">
          No frozen document revisions are available to cite. Create or release an artifact before
          recording a code that requires evidence.
        </p>
      ) : null}

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-evidence-summary`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Evidence summary
        </span>
        <textarea
          className={`rounded-md border border-line px-3 py-2 ${inputSurface}`}
          defaultValue={defaultSummary}
          id={`${idPrefix}-evidence-summary`}
          key={`summary-${defaultSummary}`}
          maxLength={8_000}
          name="evidenceSummary"
          rows={3}
        />
      </label>

      <label className="grid gap-1 text-sm" htmlFor={`${idPrefix}-evidence-source-label`}>
        <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted">
          Source label (optional)
        </span>
        <input
          className={`rounded-md border border-line px-3 py-2 ${inputSurface}`}
          defaultValue={defaultSourceLabel}
          id={`${idPrefix}-evidence-source-label`}
          key={`label-${defaultSourceLabel}`}
          maxLength={300}
          name="evidenceSourceLabel"
        />
      </label>
    </fieldset>
  );
}
