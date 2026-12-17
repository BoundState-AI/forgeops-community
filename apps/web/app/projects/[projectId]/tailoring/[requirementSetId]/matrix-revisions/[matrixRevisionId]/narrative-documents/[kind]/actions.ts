// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import {
  NarrativeDocumentContentSchema,
  NarrativeDocumentDraftPathSchema,
  NarrativeDocumentSelectorSchema,
  NarrativeDocumentUpdateRequestSchema,
  TailoringMatrixQuerySchema,
  type NarrativeDocumentKind,
  type NarrativeDocumentDraft,
} from '@forgeops/shared';

import {
  createNarrativeDocumentDraft,
  ForgeOpsApiError,
  updateNarrativeDocumentDraft,
} from '../../../../../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../../../../../lib/session';
import {
  NARRATIVE_ENTRIES_FIELD,
  NARRATIVE_SECTION_FIELDS,
  type SubmittedNarrativeDocumentContent,
} from './narrative-document-fields';

export interface NarrativeDocumentCreateActionState {
  error?: string;
  createdDraftId?: string;
}

export interface NarrativeDocumentUpdateActionState {
  error?: string;
  submitted?: SubmittedNarrativeDocumentContent;
  updatedDraft?: NarrativeDocumentDraft;
  /** A different editor saved first; show their version before another write. */
  reloadRequired?: boolean;
}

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

function documentPath(
  projectId: string,
  requirementSetId: string,
  matrixRevisionId: string,
  kind: NarrativeDocumentKind,
): string {
  return `${revisionPath(projectId, requirementSetId, matrixRevisionId)}/narrative-documents/${encodeURIComponent(kind)}`;
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === 'string' ? value : '';
}

function nullWhenBlank(value: string): string | null {
  const trimmed = value.trim();

  return trimmed === '' ? null : trimmed;
}

function selectors(formData: FormData) {
  const matrix = TailoringMatrixQuerySchema.safeParse({
    projectId: formText(formData, 'projectId'),
    requirementSetId: formText(formData, 'requirementSetId'),
  });
  const document = NarrativeDocumentSelectorSchema.safeParse({
    matrixRevisionId: formText(formData, 'matrixRevisionId'),
    kind: formText(formData, 'kind'),
  });

  return { matrix, document };
}

/**
 * Create is idempotent at the API boundary so an interrupted click cannot
 * create competing drafts of one kind for the same frozen matrix revision.
 */
export async function createNarrativeDocumentDraftAction(
  _previous: NarrativeDocumentCreateActionState,
  formData: FormData,
): Promise<NarrativeDocumentCreateActionState> {
  const { matrix, document } = selectors(formData);

  if (!matrix.success || !document.success) {
    return { error: 'The narrative document reference is not valid.' };
  }

  try {
    const draft = await createNarrativeDocumentDraft(
      await requireSessionToken(),
      document.data.matrixRevisionId,
      document.data.kind,
    );

    revalidatePath(
      revisionPath(
        matrix.data.projectId,
        matrix.data.requirementSetId,
        document.data.matrixRevisionId,
      ),
    );
    revalidatePath(
      documentPath(
        matrix.data.projectId,
        matrix.data.requirementSetId,
        document.data.matrixRevisionId,
        document.data.kind,
      ),
    );

    return { createdDraftId: draft.id };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}

/**
 * A draft can change, while the referenced matrix revision cannot. The full
 * content object — scalar sections plus the JSON-authored array section — is
 * validated here with the kind's shared Zod schema before anything leaves the
 * form, and the API still owns authorization, reference membership, and the
 * expected version before it emits the next immutable DOCX artifact.
 */
export async function updateNarrativeDocumentDraftAction(
  _previous: NarrativeDocumentUpdateActionState,
  formData: FormData,
): Promise<NarrativeDocumentUpdateActionState> {
  const { matrix, document } = selectors(formData);
  const draftId = NarrativeDocumentDraftPathSchema.shape.narrativeDocumentDraftId.safeParse(
    formText(formData, 'narrativeDocumentDraftId'),
  );

  if (!matrix.success || !document.success || !draftId.success) {
    return { error: 'The narrative document draft contains an invalid reference or value.' };
  }

  const kind = document.data.kind;
  const sections: Record<string, string> = {};

  for (const field of NARRATIVE_SECTION_FIELDS[kind]) {
    sections[field.name] = formText(formData, field.name);
  }

  const submitted: SubmittedNarrativeDocumentContent = {
    title: formText(formData, 'title'),
    sections,
    entriesJson: formText(formData, NARRATIVE_ENTRIES_FIELD[kind].name),
  };

  let entries: unknown;

  try {
    entries = JSON.parse(submitted.entriesJson);
  } catch (parseError) {
    return {
      error: `The ${NARRATIVE_ENTRIES_FIELD[kind].label.toLowerCase()} field is not valid JSON: ${
        parseError instanceof Error ? parseError.message : String(parseError)
      }`,
      submitted,
    };
  }

  const authored: Record<string, unknown> = { kind, title: submitted.title };

  for (const field of NARRATIVE_SECTION_FIELDS[kind]) {
    authored[field.name] = nullWhenBlank(sections[field.name] ?? '');
  }

  authored[NARRATIVE_ENTRIES_FIELD[kind].name] = entries;

  const content = NarrativeDocumentContentSchema.safeParse(authored);

  if (!content.success) {
    return {
      error: content.error.issues[0]?.message ?? 'The narrative document content is not valid.',
      submitted,
    };
  }

  const request = NarrativeDocumentUpdateRequestSchema.safeParse({
    expectedVersion: Number(formText(formData, 'expectedVersion')),
    content: content.data,
  });

  if (!request.success) {
    return {
      error: 'The narrative document draft contains an invalid reference or value.',
      submitted,
    };
  }

  try {
    const updatedDraft = await updateNarrativeDocumentDraft(
      await requireSessionToken(),
      draftId.data,
      request.data,
    );

    revalidatePath(
      revisionPath(
        matrix.data.projectId,
        matrix.data.requirementSetId,
        document.data.matrixRevisionId,
      ),
    );
    revalidatePath(
      documentPath(
        matrix.data.projectId,
        matrix.data.requirementSetId,
        document.data.matrixRevisionId,
        kind,
      ),
    );

    return { updatedDraft };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return {
        error: error.message,
        submitted,
        reloadRequired: error.code === 'VERSION_CONFLICT',
      };
    }

    throw error;
  }
}
