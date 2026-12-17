// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import { createHash } from 'node:crypto';
import type { ProcessEnvelopeDetail, TestResult, TransferAssessmentDetail } from '@forgeops/shared';

import {
  evaluateProcessAssuranceG2,
  evaluateProcessAssuranceTransfer,
  exportProcessAssuranceDecisionPacket,
  exportProcessAssuranceTransfer,
  ForgeOpsApiError,
  promoteProcessAssuranceEnvelope,
  reviewProcessAssuranceTestResult,
  reviewProcessAssuranceTransfer,
} from '../../../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../../../lib/session';

export interface ProcessEvidenceActionState {
  error?: string;
  transfer?: TransferAssessmentDetail;
  envelope?: ProcessEnvelopeDetail;
  testResult?: TestResult;
}

export async function evaluateTransferAction(
  _previous: ProcessEvidenceActionState,
  formData: FormData,
): Promise<ProcessEvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const assessmentId = formText(formData, 'assessmentId');
  try {
    const mutation = await mutationContext('process-assurance.transfer.evaluate', formData);
    const transfer = await evaluateProcessAssuranceTransfer(
      mutation.sessionToken,
      assessmentId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        persistGaps: true,
      },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/transfer/${encodeURIComponent(assessmentId)}`,
    );
    return { transfer };
  } catch (error) {
    return {
      error:
        error instanceof ForgeOpsApiError ? error.message : 'Transfer screening failed closed.',
    };
  }
}

export async function reviewTransferAction(
  _previous: ProcessEvidenceActionState,
  formData: FormData,
): Promise<ProcessEvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const assessmentId = formText(formData, 'assessmentId');
  try {
    const mutation = await mutationContext('process-assurance.transfer.review', formData);
    const transfer = await reviewProcessAssuranceTransfer(
      mutation.sessionToken,
      assessmentId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        decision: formText(formData, 'decision'),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/transfer/${encodeURIComponent(assessmentId)}`,
    );
    return { transfer };
  } catch (error) {
    return {
      error: error instanceof ForgeOpsApiError ? error.message : 'Transfer review failed closed.',
    };
  }
}

export async function reviewTestResultAction(
  _previous: ProcessEvidenceActionState,
  formData: FormData,
): Promise<ProcessEvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const resultId = formText(formData, 'resultId');
  try {
    const mutation = await mutationContext('process-assurance.process.test.review', formData);
    const testResult = await reviewProcessAssuranceTestResult(
      mutation.sessionToken,
      resultId,
      { decision: formText(formData, 'decision') },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/process`,
    );
    return { testResult };
  } catch (error) {
    return {
      error: error instanceof ForgeOpsApiError ? error.message : 'Test review failed closed.',
    };
  }
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

async function mutationContext(action: string, formData: FormData) {
  const sessionToken = await requireSessionToken();
  const fields = [...formData.entries()]
    .map(([name, value]) => [name, typeof value === 'string' ? value : value.name] as const)
    .sort(([left], [right]) => left.localeCompare(right));
  const idempotencyKey = createHash('sha256')
    .update(JSON.stringify({ action, fields, sessionToken }))
    .digest('hex');
  return { sessionToken, idempotencyKey };
}

export async function exportTransferAction(
  _previous: ProcessEvidenceActionState,
  formData: FormData,
): Promise<ProcessEvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const assessmentId = formText(formData, 'assessmentId');
  try {
    const mutation = await mutationContext('process-assurance.transfer.export', formData);
    const transfer = await exportProcessAssuranceTransfer(
      mutation.sessionToken,
      assessmentId,
      { expectedRevision: Number(formText(formData, 'expectedRevision')) },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/transfer/${encodeURIComponent(assessmentId)}`,
    );
    return { transfer };
  } catch (error) {
    return {
      error:
        error instanceof ForgeOpsApiError
          ? error.message
          : 'The transfer export could not be issued.',
    };
  }
}

export async function evaluateEnvelopeG2Action(
  _previous: ProcessEvidenceActionState,
  formData: FormData,
): Promise<ProcessEvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const envelopeId = formText(formData, 'envelopeId');
  try {
    const mutation = await mutationContext('process-assurance.process.g2', formData);
    const envelope = await evaluateProcessAssuranceG2(
      mutation.sessionToken,
      envelopeId,
      {
        envelopeId,
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        targetState: formText(formData, 'targetState'),
        persistGaps: true,
      },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/envelopes/${encodeURIComponent(envelopeId)}`,
    );
    return { envelope };
  } catch (error) {
    return {
      error: error instanceof ForgeOpsApiError ? error.message : 'G2 evaluation failed closed.',
    };
  }
}

export async function promoteEnvelopeAction(
  _previous: ProcessEvidenceActionState,
  formData: FormData,
): Promise<ProcessEvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const envelopeId = formText(formData, 'envelopeId');
  try {
    const mutation = await mutationContext('process-assurance.envelope.promote', formData);
    const envelope = await promoteProcessAssuranceEnvelope(
      mutation.sessionToken,
      envelopeId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        targetState: formText(formData, 'targetState'),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/envelopes/${encodeURIComponent(envelopeId)}`,
    );
    return { envelope };
  } catch (error) {
    return {
      error:
        error instanceof ForgeOpsApiError ? error.message : 'Envelope promotion failed closed.',
    };
  }
}

export async function exportDecisionPacketAction(
  _previous: ProcessEvidenceActionState,
  formData: FormData,
): Promise<ProcessEvidenceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const envelopeId = formText(formData, 'envelopeId');
  try {
    const mutation = await mutationContext('process-assurance.process.packet', formData);
    const envelope = await exportProcessAssuranceDecisionPacket(
      mutation.sessionToken,
      envelopeId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        evaluationId: formText(formData, 'evaluationId'),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/envelopes/${encodeURIComponent(envelopeId)}`,
    );
    return { envelope };
  } catch (error) {
    return {
      error:
        error instanceof ForgeOpsApiError
          ? error.message
          : 'The process decision packet could not be issued.',
    };
  }
}
