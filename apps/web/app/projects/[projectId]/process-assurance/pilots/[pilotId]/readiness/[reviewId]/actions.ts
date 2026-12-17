// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import type { ReadinessReviewDetail } from '@forgeops/shared';

import {
  evaluateProcessAssuranceReadinessG3,
  ForgeOpsApiError,
  issueProcessAssuranceReadinessGo,
  reviewProcessAssuranceReadiness,
} from '../../../../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../../../../lib/session';

export interface ReadinessActionState {
  error?: string;
  review?: ReadinessReviewDetail;
}

export async function approveReadinessAction(
  _previous: ReadinessActionState,
  formData: FormData,
): Promise<ReadinessActionState> {
  return mutate(formData, 'review', async (token, reviewId, key) =>
    reviewProcessAssuranceReadiness(
      token,
      reviewId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        seat: formText(formData, 'seat'),
        decision: formText(formData, 'decision'),
      },
      key,
    ),
  );
}

export async function evaluateReadinessAction(
  _previous: ReadinessActionState,
  formData: FormData,
): Promise<ReadinessActionState> {
  return mutate(formData, 'evaluate', async (token, reviewId, key) =>
    evaluateProcessAssuranceReadinessG3(
      token,
      reviewId,
      { expectedRevision: Number(formText(formData, 'expectedRevision')), persistGaps: true },
      key,
    ),
  );
}

export async function issueReadinessAction(
  _previous: ReadinessActionState,
  formData: FormData,
): Promise<ReadinessActionState> {
  return mutate(formData, 'issue', async (token, reviewId, key) =>
    issueProcessAssuranceReadinessGo(
      token,
      reviewId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        evaluationId: formText(formData, 'evaluationId'),
      },
      key,
    ),
  );
}

async function mutate(
  formData: FormData,
  action: string,
  command: (token: string, reviewId: string, key: string) => Promise<ReadinessReviewDetail>,
): Promise<ReadinessActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const reviewId = formText(formData, 'reviewId');
  try {
    const token = await requireSessionToken();
    const fields = [...formData.entries()]
      .map(([name, value]) => [name, typeof value === 'string' ? value : value.name] as const)
      .sort(([left], [right]) => left.localeCompare(right));
    const key = createHash('sha256')
      .update(JSON.stringify({ action: `process-assurance.readiness.${action}`, fields, token }))
      .digest('hex');
    const review = await command(token, reviewId, key);
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/readiness/${encodeURIComponent(reviewId)}`,
    );
    return { review };
  } catch (error) {
    return {
      error:
        error instanceof ForgeOpsApiError ? error.message : 'The readiness command failed closed.',
    };
  }
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}
