// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import { TailoringSchemeCreateRequestSchema, TailoringSchemePathSchema } from '@forgeops/shared';

import {
  activateTailoringScheme,
  createTailoringScheme,
  ForgeOpsApiError,
} from '../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../lib/session';

export interface SchemeCreateActionState {
  createdSchemeId?: string;
  error?: string;
}

export interface SchemeActivateActionState {
  activatedSchemeId?: string;
  error?: string;
}

function tailoringPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/tailoring`;
}

function schemesPath(projectId: string): string {
  return `${tailoringPath(projectId)}/schemes`;
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);

  return typeof value === 'string' ? value : '';
}

function nullWhenBlank(value: string): string | null {
  const trimmed = value.trim();

  return trimmed === '' ? null : trimmed;
}

function parseCodes(formData: FormData): unknown {
  const encoded = formText(formData, 'codes');

  try {
    return JSON.parse(encoded);
  } catch {
    return null;
  }
}

function validationMessage(issue: { path: PropertyKey[]; message: string } | undefined): string {
  if (!issue) {
    return 'The tailoring scheme is not well formed.';
  }

  const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';

  return `${path}${issue.message}`;
}

/**
 * Schemes are deliberately created rather than edited: completed assessments
 * retain the exact code semantics they were decided under. The API also owns
 * the role check and tenant/project boundary.
 */
export async function createTailoringSchemeAction(
  _previous: SchemeCreateActionState,
  formData: FormData,
): Promise<SchemeCreateActionState> {
  const request = TailoringSchemeCreateRequestSchema.safeParse({
    projectId: formText(formData, 'projectId'),
    name: formText(formData, 'name'),
    description: nullWhenBlank(formText(formData, 'description')),
    codes: parseCodes(formData),
    activate: formData.get('activate') === 'on',
  });

  if (!request.success) {
    return { error: validationMessage(request.error.issues[0]) };
  }

  try {
    const created = await createTailoringScheme(await requireSessionToken(), request.data);

    revalidatePath(tailoringPath(request.data.projectId));
    revalidatePath(schemesPath(request.data.projectId));

    return { createdSchemeId: created.id };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}

/** Activating a predecessor is explicit; the server atomically deactivates the prior scheme. */
export async function activateTailoringSchemeAction(
  _previous: SchemeActivateActionState,
  formData: FormData,
): Promise<SchemeActivateActionState> {
  const selector = TailoringSchemePathSchema.safeParse({
    projectId: formText(formData, 'projectId'),
    tailoringSchemeId: formText(formData, 'tailoringSchemeId'),
  });

  if (!selector.success) {
    return { error: 'The tailoring scheme reference is not valid.' };
  }

  try {
    const activated = await activateTailoringScheme(
      await requireSessionToken(),
      selector.data.projectId,
      selector.data.tailoringSchemeId,
    );

    revalidatePath(tailoringPath(selector.data.projectId));
    revalidatePath(schemesPath(selector.data.projectId));

    return { activatedSchemeId: activated.id };
  } catch (error) {
    if (error instanceof ForgeOpsApiError) {
      return { error: error.message };
    }

    throw error;
  }
}
