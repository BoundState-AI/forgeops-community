// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import { createHash } from 'node:crypto';
import { ApplicationCriticalitySchema, type FeedstockPassportDetail } from '@forgeops/shared';

import {
  evaluateProcessAssuranceFeedstockG1,
  ForgeOpsApiError,
  issueProcessAssuranceFeedstockPassport,
} from '../../../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../../../lib/session';

export interface FeedstockActionState {
  error?: string;
  detail?: FeedstockPassportDetail;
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

export async function evaluateFeedstockG1Action(
  _previous: FeedstockActionState,
  formData: FormData,
): Promise<FeedstockActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const containerId = formText(formData, 'containerId');
  const criticality = ApplicationCriticalitySchema.safeParse(formText(formData, 'criticality'));
  if (!criticality.success) {
    return { error: 'Criticality must be an explicit classified value.' };
  }
  let expectedRevision = Number(formText(formData, 'expectedRevision'));
  const versionsRaw = formText(formData, 'containerVersions');
  if (versionsRaw) {
    try {
      const versions = JSON.parse(versionsRaw) as Record<string, number>;
      expectedRevision = versions[containerId] ?? expectedRevision;
    } catch {
      return { error: 'Container revisions could not be parsed.' };
    }
  }
  try {
    const mutation = await mutationContext('process-assurance.feedstock.g1', formData);
    const detail = await evaluateProcessAssuranceFeedstockG1(
      mutation.sessionToken,
      containerId,
      {
        containerId,
        expectedRevision,
        criticality: criticality.data,
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/feedstock`,
    );
    return { detail };
  } catch (error) {
    return {
      error: error instanceof ForgeOpsApiError ? error.message : 'G1 evaluation failed closed.',
    };
  }
}

export async function issueFeedstockPassportAction(
  _previous: FeedstockActionState,
  formData: FormData,
): Promise<FeedstockActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  try {
    const mutation = await mutationContext('process-assurance.feedstock.passport', formData);
    const detail = await issueProcessAssuranceFeedstockPassport(
      mutation.sessionToken,
      {
        containerId: formText(formData, 'containerId'),
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        evaluationId: formText(formData, 'evaluationId'),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/feedstock/${encodeURIComponent(detail.id)}`,
    );
    return { detail };
  } catch (error) {
    return {
      error:
        error instanceof ForgeOpsApiError
          ? error.message
          : 'The feedstock passport could not be issued.',
    };
  }
}
