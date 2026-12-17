// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import type { NarrativeDocumentDraft, NarrativeDocumentKind } from '@forgeops/shared';

import {
  createNarrativeDocumentDraftAction,
  updateNarrativeDocumentDraftAction,
  type NarrativeDocumentCreateActionState,
  type NarrativeDocumentUpdateActionState,
} from './actions';
import {
  NARRATIVE_ENTRIES_FIELD,
  NARRATIVE_KIND_LABELS,
  NARRATIVE_SECTION_FIELDS,
  submittedFromContent,
} from './narrative-document-fields';

const initialCreateState: NarrativeDocumentCreateActionState = {};
const initialUpdateState: NarrativeDocumentUpdateActionState = {};

const inputClass =
  'w-full rounded-md border border-line bg-background px-3 py-2 text-sm outline-none focus:border-accent';
const labelClass = 'mb-1 block font-mono text-xs uppercase tracking-[0.14em] text-muted';

function documentPath(
  projectId: string,
  requirementSetId: string,
  matrixRevisionId: string,
  kind: NarrativeDocumentKind,
): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring/${encodeURIComponent(requirementSetId)}/matrix-revisions/${encodeURIComponent(matrixRevisionId)}/narrative-documents/${encodeURIComponent(kind)}`;
}

function artifactPath(
  narrativeDocumentDraftId: string,
  version: number,
  kind: NarrativeDocumentKind,
): string {
  return `/api/narrative-documents/${encodeURIComponent(narrativeDocumentDraftId)}/artifacts/${encodeURIComponent(String(version))}?kind=${encodeURIComponent(kind)}`;
}

/**
 * A draft is opt-in. Opening a frozen report remains read-only until a person
 * with authoring authority explicitly asks to create the one human-authored
 * draft of this kind.
 */
export function CreateNarrativeDocumentDraftForm({
  projectId,
  requirementSetId,
  matrixRevisionId,
  kind,
}: {
  projectId: string;
  requirementSetId: string;
  matrixRevisionId: string;
  kind: NarrativeDocumentKind;
}) {
  const [state, formAction, pending] = useActionState(
    createNarrativeDocumentDraftAction,
    initialCreateState,
  );
  const kindLabel = NARRATIVE_KIND_LABELS[kind];

  return (
    <section
      aria-label={`Create ${kindLabel.toLowerCase()} draft`}
      className="grid gap-4 rounded-md border border-line bg-surface p-5"
    >
      <div>
        <h2 className="m-0 text-xl font-semibold">Create {kindLabel.toLowerCase()} draft</h2>
        <p className="mb-0 mt-2 max-w-3xl text-sm leading-6 text-muted">
          This creates one editable, human-authored Word deliverable over the frozen status report.
          It cannot change the frozen report or any assessment.
        </p>
      </div>
      <form action={formAction} className="flex flex-wrap items-center gap-3">
        <input name="projectId" type="hidden" value={projectId} />
        <input name="requirementSetId" type="hidden" value={requirementSetId} />
        <input name="matrixRevisionId" type="hidden" value={matrixRevisionId} />
        <input name="kind" type="hidden" value={kind} />
        <button
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? 'Creating draft…' : `Create ${kindLabel.toLowerCase()} draft`}
        </button>
        {state.createdDraftId ? (
          <p className="m-0 text-sm text-accent" role="status">
            {kindLabel} draft created.{' '}
            <Link
              className="font-semibold underline"
              href={documentPath(projectId, requirementSetId, matrixRevisionId, kind)}
            >
              Open editor
            </Link>
          </p>
        ) : null}
        {state.error ? (
          <p className="m-0 text-sm text-warning" role="alert">
            {state.error}
          </p>
        ) : null}
      </form>
    </section>
  );
}

/**
 * The form intentionally edits only the human narrative around the frozen
 * report. The deterministic DOCX renderer owns frozen facts and always reads
 * the immutable matrix revision, never this form as technical authority.
 */
export function NarrativeDocumentDraftForm({
  projectId,
  requirementSetId,
  matrixRevisionId,
  draft,
}: {
  projectId: string;
  requirementSetId: string;
  matrixRevisionId: string;
  draft: NarrativeDocumentDraft;
}) {
  const [state, formAction, pending] = useActionState(
    updateNarrativeDocumentDraftAction,
    initialUpdateState,
  );
  const currentDraft = state.updatedDraft ?? draft;
  const kind = currentDraft.kind;
  const kindLabel = NARRATIVE_KIND_LABELS[kind];
  const submitted = state.submitted ?? submittedFromContent(currentDraft.content);
  const entriesField = NARRATIVE_ENTRIES_FIELD[kind];
  const artifacts = [...currentDraft.artifacts].sort((a, b) => b.version - a.version);

  return (
    <section
      aria-label={`${kindLabel} draft`}
      className="grid gap-5 rounded-md border border-line bg-surface p-5"
    >
      <div>
        <h2 className="m-0 text-xl font-semibold">{kindLabel} draft</h2>
        <p className="mb-0 mt-2 max-w-3xl text-sm leading-6 text-muted">
          Version {currentDraft.version}. Each save renders an immutable DOCX artifact for that
          version, with your human-authored narrative layered over the frozen report. No AI is used.
        </p>
      </div>

      <form
        action={formAction}
        className="grid gap-5"
        data-testid="narrative-document-draft-form"
        key={`${currentDraft.id}-${currentDraft.version}`}
      >
        <input name="projectId" type="hidden" value={projectId} />
        <input name="requirementSetId" type="hidden" value={requirementSetId} />
        <input name="matrixRevisionId" type="hidden" value={matrixRevisionId} />
        <input name="kind" type="hidden" value={kind} />
        <input name="narrativeDocumentDraftId" type="hidden" value={currentDraft.id} />
        <input name="expectedVersion" type="hidden" value={currentDraft.version} />

        <label className="grid gap-1" htmlFor="narrative-document-title">
          <span className={labelClass}>Document title</span>
          <input
            className={inputClass}
            defaultValue={submitted.title}
            id="narrative-document-title"
            maxLength={200}
            name="title"
            required
          />
        </label>

        {NARRATIVE_SECTION_FIELDS[kind].map((field) => (
          <label
            className="grid gap-1"
            htmlFor={`narrative-document-${field.name}`}
            key={field.name}
          >
            <span className={labelClass}>{field.label} (optional)</span>
            <textarea
              className={inputClass}
              defaultValue={submitted.sections[field.name] ?? ''}
              id={`narrative-document-${field.name}`}
              maxLength={20_000}
              name={field.name}
              rows={4}
            />
          </label>
        ))}

        <label className="grid gap-1" htmlFor={`narrative-document-${entriesField.name}`}>
          <span className={labelClass}>{entriesField.label} (JSON array)</span>
          <textarea
            className={`${inputClass} font-mono`}
            defaultValue={submitted.entriesJson}
            id={`narrative-document-${entriesField.name}`}
            name={entriesField.name}
            rows={14}
            spellCheck={false}
          />
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={pending}
            type="submit"
          >
            {pending ? 'Saving draft…' : 'Save draft and render DOCX'}
          </button>
          {state.updatedDraft ? (
            <p className="m-0 text-sm text-accent" role="status">
              Saved version {state.updatedDraft.version}. Its stored DOCX is ready to download.
            </p>
          ) : null}
          {state.reloadRequired ? (
            <Link
              className="rounded-md border border-warning/50 px-4 py-2 text-sm font-semibold text-warning hover:border-warning"
              href={documentPath(projectId, requirementSetId, matrixRevisionId, kind)}
            >
              Reload latest draft before saving
            </Link>
          ) : null}
          {state.error ? (
            <p className="m-0 text-sm text-warning" role="alert">
              {state.error}
            </p>
          ) : null}
        </div>
      </form>

      <div className="grid gap-2 border-t border-line pt-4">
        <h3 className="m-0 text-sm font-semibold">Rendered DOCX artifacts</h3>
        {artifacts.length === 0 ? (
          <p className="m-0 text-sm text-muted">No stored DOCX artifact exists yet.</p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {artifacts.map((artifact) => (
              <li
                className="flex flex-wrap items-center gap-3 rounded-md border border-line px-4 py-2"
                key={artifact.id}
              >
                <a
                  className="text-sm font-semibold text-accent hover:underline"
                  download
                  href={artifactPath(currentDraft.id, artifact.version, kind)}
                >
                  Download DOCX v{artifact.version}
                </a>
                <span className="break-all font-mono text-[0.65rem] uppercase tracking-[0.1em] text-muted">
                  SHA-256 {artifact.contentSha256}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
