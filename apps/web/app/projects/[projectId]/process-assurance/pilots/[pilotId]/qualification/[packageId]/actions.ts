// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import type { QualificationPackageDetail } from '@forgeops/shared';

import {
  evaluateProcessAssuranceQualificationG4,
  ForgeOpsApiError,
  issueProcessAssuranceQualificationClaim,
  reviewProcessAssuranceQualification,
  reviewProcessAssuranceQualificationDeviation,
} from '../../../../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../../../../lib/session';

export interface QualificationActionState {
  error?: string;
  detail?: QualificationPackageDetail;
}

export async function approveQualificationAction(
  _previous: QualificationActionState,
  formData: FormData,
): Promise<QualificationActionState> {
  return mutate(formData, 'review', async (token, packageId, key) =>
    reviewProcessAssuranceQualification(
      token,
      packageId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        seat: formText(formData, 'seat'),
        decision: formText(formData, 'decision'),
      },
      key,
    ),
  );
}

export async function approveQualificationDeviationAction(
  _previous: QualificationActionState,
  formData: FormData,
): Promise<QualificationActionState> {
  return mutate(formData, 'deviation-review', async (token, packageId, key) =>
    reviewProcessAssuranceQualificationDeviation(
      token,
      packageId,
      formText(formData, 'deviationId'),
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        seat: formText(formData, 'seat'),
        decision: formText(formData, 'decision'),
      },
      key,
    ),
  );
}

export async function evaluateQualificationAction(
  _previous: QualificationActionState,
  formData: FormData,
): Promise<QualificationActionState> {
  return mutate(formData, 'evaluate', async (token, packageId, key) =>
    evaluateProcessAssuranceQualificationG4(
      token,
      packageId,
      { expectedRevision: Number(formText(formData, 'expectedRevision')), persistGaps: true },
      key,
    ),
  );
}

export async function issueQualificationAction(
  _previous: QualificationActionState,
  formData: FormData,
): Promise<QualificationActionState> {
  return mutate(formData, 'issue', async (token, packageId, key) =>
    issueProcessAssuranceQualificationClaim(
      token,
      packageId,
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
  command: (token: string, packageId: string, key: string) => Promise<QualificationPackageDetail>,
): Promise<QualificationActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const packageId = formText(formData, 'packageId');
  try {
    const token = await requireSessionToken();
    const fields = [...formData.entries()]
      .map(([name, value]) => [name, typeof value === 'string' ? value : value.name] as const)
      .sort(([left], [right]) => left.localeCompare(right));
    const key = createHash('sha256')
      .update(
        JSON.stringify({ action: `process-assurance.qualification.${action}`, fields, token }),
      )
      .digest('hex');
    const detail = await command(token, packageId, key);
    revalidatePath(
      `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}/qualification/${encodeURIComponent(packageId)}`,
    );
    return { detail };
  } catch (error) {
    return {
      error:
        error instanceof ForgeOpsApiError
          ? error.message
          : 'The qualification command failed closed.',
    };
  }
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}
