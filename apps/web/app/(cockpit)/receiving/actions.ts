// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES1 receiving cockpit actions
 * Purpose: Server-owned certificate, inspection, hold, and release commands.
 */

'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import {
  hashCanonicalJson,
  Mes1CertificateReviewRequestSchema,
  Mes1HoldKindSchema,
  Mes1HoldRequestSchema,
  Mes1InspectionDispositionSchema,
  Mes1InspectionRequestSchema,
  Mes1ReleaseDispositionSchema,
  Mes1ReleaseRequestSchema,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';

import {
  placeHold,
  recordInspection,
  releaseReceipt,
  reviewCertificate,
} from '../../../lib/mes-api';
import { fetchPrincipal, ForgeOpsApiError } from '../../../lib/forgeops-api';
import { requireSessionToken } from '../../../lib/session';

export type Mes1ReceivingActionState = {
  readonly status: 'idle' | 'success' | 'error';
  readonly message: string;
  readonly code?: string;
};

function text(formData: FormData, name: string): string {
  return `${formData.get(name) ?? ''}`.trim();
}

function optionalText(formData: FormData, name: string): string | null {
  const value = text(formData, name);
  return value.length === 0 ? null : value;
}

function idempotencyKey(formData: FormData, scope: string): string {
  const submitted = text(formData, 'idempotencyKey');
  return submitted || `mes1-${scope}-${randomUUID()}`;
}

function errorState(error: unknown): Mes1ReceivingActionState {
  if (error instanceof ForgeOpsApiError) {
    return { status: 'error', message: error.message, code: error.code };
  }
  if (error instanceof Error) {
    return { status: 'error', message: error.message };
  }
  return { status: 'error', message: 'The MES1 receiving command could not be recorded.' };
}

function successState(message: string): Mes1ReceivingActionState {
  return { status: 'success', message };
}

function authenticatedAuthority(principal: AuthenticatedPrincipal): string {
  const roles = [...new Set(principal.roleKeys)].sort().join(', ');
  return `Authenticated ${principal.displayName} (${roles})`;
}

function refreshReceipt(receiptId: string): void {
  revalidatePath('/receiving');
  revalidatePath(`/receiving/${receiptId}`);
  revalidatePath('/suppliers');
  revalidatePath('/travelers');
  revalidatePath('/travelers/[unitDisplayId]', 'page');
}

export async function reviewCertificateAction(
  receiptId: string,
  _previous: Mes1ReceivingActionState,
  formData: FormData,
): Promise<Mes1ReceivingActionState> {
  try {
    const sessionToken = await requireSessionToken(`/receiving/${receiptId}`);
    const principal = await fetchPrincipal(sessionToken);
    const certificateType = text(formData, 'certificateType') || 'COC';
    const state = text(formData, 'state') || 'ACCEPTED';
    const rationale = text(formData, 'rationale');
    const evidenceDigestSha256 =
      optionalText(formData, 'evidenceDigestSha256') ??
      hashCanonicalJson({ certificateType, state, rationale, receiptId });
    const request = Mes1CertificateReviewRequestSchema.parse({
      displayId: text(formData, 'displayId'),
      certificateType,
      state,
      evidenceRecordId: optionalText(formData, 'evidenceRecordId'),
      documentRevisionId: optionalText(formData, 'documentRevisionId'),
      evidenceDigestSha256,
      rationale,
      authority:
        state === 'WAIVED_WITH_AUTHORITY' || state === 'ACCEPTED'
          ? (optionalText(formData, 'authority') ?? authenticatedAuthority(principal))
          : optionalText(formData, 'authority'),
    });
    const review = await reviewCertificate(
      sessionToken,
      receiptId,
      request,
      idempotencyKey(formData, 'certificate-review'),
    );
    refreshReceipt(receiptId);
    return successState(`Certificate ${review.displayId} recorded as ${review.state}.`);
  } catch (error) {
    return errorState(error);
  }
}

export async function recordInspectionAction(
  receiptId: string,
  _previous: Mes1ReceivingActionState,
  formData: FormData,
): Promise<Mes1ReceivingActionState> {
  try {
    const sessionToken = await requireSessionToken(`/receiving/${receiptId}`);
    const disposition = Mes1InspectionDispositionSchema.parse(
      text(formData, 'disposition') || 'PASS',
    );
    const resultsSummary = text(formData, 'resultsSummary');
    const request = Mes1InspectionRequestSchema.parse({
      displayId: text(formData, 'displayId'),
      disposition,
      methodId: optionalText(formData, 'methodId'),
      instrumentId: optionalText(formData, 'instrumentId'),
      evidenceRecordId: optionalText(formData, 'evidenceRecordId'),
      evidenceDigestSha256:
        optionalText(formData, 'evidenceDigestSha256') ??
        hashCanonicalJson({ disposition, resultsSummary, receiptId }),
      resultsSummary,
    });
    const inspection = await recordInspection(
      sessionToken,
      receiptId,
      request,
      idempotencyKey(formData, 'incoming-inspection'),
    );
    refreshReceipt(receiptId);
    return successState(
      `Inspection ${inspection.displayId} recorded as ${inspection.disposition}.`,
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function placeHoldAction(
  receiptId: string,
  holdKind: 'RECORD_HOLD' | 'PHYSICAL_QUARANTINE',
  action: 'PLACE' | 'RELEASE',
  _previous: Mes1ReceivingActionState,
  formData: FormData,
): Promise<Mes1ReceivingActionState> {
  try {
    const sessionToken = await requireSessionToken(`/receiving/${receiptId}`);
    const request = Mes1HoldRequestSchema.parse({
      holdKind: Mes1HoldKindSchema.parse(holdKind),
      action,
      rationale: text(formData, 'rationale'),
    });
    await placeHold(sessionToken, receiptId, request, idempotencyKey(formData, 'receipt-hold'));
    refreshReceipt(receiptId);
    return successState(`${holdKind} ${action.toLowerCase()} recorded.`);
  } catch (error) {
    return errorState(error);
  }
}

export async function releaseReceiptAction(
  receiptId: string,
  _previous: Mes1ReceivingActionState,
  formData: FormData,
): Promise<Mes1ReceivingActionState> {
  try {
    const sessionToken = await requireSessionToken(`/receiving/${receiptId}`);
    const principal = await fetchPrincipal(sessionToken);
    const request = Mes1ReleaseRequestSchema.parse({
      displayId: text(formData, 'displayId'),
      disposition: Mes1ReleaseDispositionSchema.parse(
        text(formData, 'disposition') || 'AUTHORIZED_RELEASE',
      ),
      authority: optionalText(formData, 'authority') ?? authenticatedAuthority(principal),
      rationale: text(formData, 'rationale'),
      observedAt: text(formData, 'observedAt') || new Date().toISOString(),
    });
    const release = await releaseReceipt(
      sessionToken,
      receiptId,
      request,
      idempotencyKey(formData, 'receipt-release'),
    );
    refreshReceipt(receiptId);
    return successState(`Release ${release.displayId} recorded as ${release.disposition}.`);
  } catch (error) {
    return errorState(error);
  }
}
