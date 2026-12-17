// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import {
  AddHumanCandidateRequestSchema,
  RecordCandidateDispositionRequestSchema,
} from '@forgeops/shared';

import {
  addHumanExtractionCandidate,
  attestEmptyExtractionRun,
  ForgeOpsApiError,
  promoteExtractionRun,
  recordCandidateDisposition,
} from '../../../lib/forgeops-api';
import { requireSessionToken } from '../../../lib/session';

export interface ReviewActionState {
  error?: string;
  ok?: boolean;
  message?: string;
}

function reviewPath(extractionRunId: string): string {
  return `/extraction-runs/${encodeURIComponent(extractionRunId)}`;
}

export async function disposeCandidateAction(
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const extractionRunId = String(formData.get('extractionRunId') ?? '');
  const requirementCandidateId = String(formData.get('requirementCandidateId') ?? '');
  const kind = String(formData.get('kind') ?? '');
  const reasonRaw = String(formData.get('reason') ?? '').trim();
  const sourceTag = String(formData.get('sourceTag') ?? '').trim();
  const sourceModality = String(formData.get('sourceModality') ?? '').trim();
  const parentSourceTag = String(formData.get('parentSourceTag') ?? '').trim();
  const selectedByteStartRaw = String(formData.get('selectedByteStart') ?? '').trim();
  const selectedByteEndRaw = String(formData.get('selectedByteEnd') ?? '').trim();

  const body = {
    kind,
    reason: reasonRaw.length > 0 ? reasonRaw : null,
    sourceTag: sourceTag.length > 0 ? sourceTag : null,
    sourceModality: sourceModality.length > 0 ? sourceModality : null,
    parentSourceTag: parentSourceTag.length > 0 ? parentSourceTag : null,
    selectedByteStart:
      selectedByteStartRaw.length > 0 ? Number.parseInt(selectedByteStartRaw, 10) : null,
    selectedByteEnd: selectedByteEndRaw.length > 0 ? Number.parseInt(selectedByteEndRaw, 10) : null,
    locator: null,
  };

  const parsed = RecordCandidateDispositionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return { error: 'The disposition request is not well formed.' };
  }

  try {
    const sessionToken = await requireSessionToken();
    await recordCandidateDisposition(sessionToken, requirementCandidateId, parsed.data);
    revalidatePath(reviewPath(extractionRunId));
    return { ok: true, message: `Recorded ${parsed.data.kind}.` };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function addHumanCandidateAction(
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const extractionRunId = String(formData.get('extractionRunId') ?? '');
  const claimedSourceTag = String(formData.get('claimedSourceTag') ?? '').trim();
  const byteStart = Number.parseInt(String(formData.get('byteStart') ?? ''), 10);
  const byteEnd = Number.parseInt(String(formData.get('byteEnd') ?? ''), 10);
  const sourceModality = String(formData.get('sourceModality') ?? '').trim();

  const parsed = AddHumanCandidateRequestSchema.safeParse({
    claimedSourceTag: claimedSourceTag.length > 0 ? claimedSourceTag : null,
    byteStart,
    byteEnd,
    sourceModality: sourceModality.length > 0 ? sourceModality : null,
    parentSourceTag: null,
    locator: { page: null, section: null, additional: {} },
  });
  if (!parsed.success) {
    return { error: 'The human-added miss is not well formed (span required).' };
  }

  try {
    const sessionToken = await requireSessionToken();
    await addHumanExtractionCandidate(sessionToken, extractionRunId, parsed.data);
    revalidatePath(reviewPath(extractionRunId));
    return { ok: true, message: 'Added human-entered span-bound candidate.' };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function promoteExtractionAction(
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const extractionRunId = String(formData.get('extractionRunId') ?? '');
  try {
    const sessionToken = await requireSessionToken();
    const result = await promoteExtractionRun(sessionToken, extractionRunId);
    revalidatePath(reviewPath(extractionRunId));
    return {
      ok: true,
      message: result.alreadyPromoted
        ? `Already promoted to requirement set ${result.requirementSetId}.`
        : `Promoted ${String(result.importedCount)} requirements to set ${result.requirementSetId}.`,
    };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}

export async function attestEmptyExtractionAction(
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const extractionRunId = String(formData.get('extractionRunId') ?? '');
  const rationale = String(formData.get('rationale') ?? '').trim();
  if (rationale === '') {
    return { error: 'Empty-corpus attestation requires a non-blank rationale.' };
  }
  try {
    const sessionToken = await requireSessionToken();
    await attestEmptyExtractionRun(sessionToken, extractionRunId, { rationale });
    revalidatePath(reviewPath(extractionRunId));
    return {
      ok: true,
      message: 'Recorded terminal empty-corpus attestation. Promote when ready.',
    };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }
    throw error;
  }
}
