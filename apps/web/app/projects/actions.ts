// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import {
  ProgramCreateRequestSchema,
  ProgramMutationIdempotencyKeySchema,
  ProgramSchema,
  ProjectCreateRequestSchema,
  ProjectMembershipCreateRequestSchema,
  ProjectMembershipSchema,
  ProjectSetupSchema,
} from '@forgeops/shared';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { apiRequest, ForgeOpsApiError } from '../../lib/forgeops-api';
import type { ProjectSetupActionState } from './project-setup-action-state';

export async function createProgramAction(
  _previous: ProjectSetupActionState,
  formData: FormData,
): Promise<ProjectSetupActionState> {
  const request = ProgramCreateRequestSchema.safeParse({
    name: formData.get('name'),
    description: formData.get('description'),
  });
  const idempotencyKey = parseIdempotencyKey(formData);
  if (!request.success || !idempotencyKey) {
    return invalid('Enter a program name and description.');
  }
  const sessionToken = await sessionTokenOrNull();
  if (!sessionToken) return expired();

  try {
    ProgramSchema.parse(
      await apiRequest('/programs', sessionToken, {
        method: 'POST',
        headers: jsonHeaders(idempotencyKey),
        body: JSON.stringify(request.data),
      }),
    );
    revalidatePath('/projects');
  } catch (error) {
    return mutationFailure(error, 'The program could not be created.');
  }

  redirect('/projects?updated=program');
}

export async function createProjectAction(
  _previous: ProjectSetupActionState,
  formData: FormData,
): Promise<ProjectSetupActionState> {
  const programId = formData.get('programId');
  const request = ProjectCreateRequestSchema.safeParse({
    name: formData.get('name'),
    description: formData.get('description'),
    leadPersonId: nullable(formData.get('leadPersonId')),
    customerReference: nullable(formData.get('customerReference')),
    contractReference: nullable(formData.get('contractReference')),
    governanceClassification: formData.get('governanceClassification'),
  });
  const idempotencyKey = parseIdempotencyKey(formData);
  if (typeof programId !== 'string' || !request.success || !idempotencyKey) {
    return invalid('Complete the project identity and governance fields.');
  }
  const sessionToken = await sessionTokenOrNull();
  if (!sessionToken) return expired();

  try {
    ProjectSetupSchema.parse(
      await apiRequest(`/programs/${encodeURIComponent(programId)}/projects`, sessionToken, {
        method: 'POST',
        headers: jsonHeaders(idempotencyKey),
        body: JSON.stringify(request.data),
      }),
    );
    revalidatePath('/projects');
  } catch (error) {
    return mutationFailure(error, 'The project could not be created.');
  }

  redirect('/projects?updated=project');
}

export async function createProjectMembershipAction(
  _previous: ProjectSetupActionState,
  formData: FormData,
): Promise<ProjectSetupActionState> {
  const projectId = formData.get('projectId');
  const request = ProjectMembershipCreateRequestSchema.safeParse({
    personId: formData.get('personId'),
    roleId: formData.get('roleId'),
  });
  const idempotencyKey = parseIdempotencyKey(formData);
  if (typeof projectId !== 'string' || !request.success || !idempotencyKey) {
    return invalid('Select a project member and one of their existing roles.');
  }
  const sessionToken = await sessionTokenOrNull();
  if (!sessionToken) return expired();

  try {
    ProjectMembershipSchema.parse(
      await apiRequest(
        `/programs/projects/${encodeURIComponent(projectId)}/memberships`,
        sessionToken,
        {
          method: 'POST',
          headers: jsonHeaders(idempotencyKey),
          body: JSON.stringify(request.data),
        },
      ),
    );
    revalidatePath('/projects');
  } catch (error) {
    return mutationFailure(error, 'The project membership could not be assigned.');
  }

  redirect('/projects?updated=membership');
}

function nullable(value: FormDataEntryValue | null): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function parseIdempotencyKey(formData: FormData): string | null {
  const result = ProgramMutationIdempotencyKeySchema.safeParse(formData.get('idempotencyKey'));
  return result.success ? result.data : null;
}

async function sessionTokenOrNull(): Promise<string | null> {
  return (await cookies()).get('forgeops_session')?.value ?? null;
}

function jsonHeaders(idempotencyKey: string): HeadersInit {
  return { 'content-type': 'application/json', 'idempotency-key': idempotencyKey };
}

function invalid(message: string): ProjectSetupActionState {
  return { status: 'error', message };
}

function expired(): ProjectSetupActionState {
  return invalid('Your session has ended. Sign in again.');
}

function mutationFailure(error: unknown, fallback: string): ProjectSetupActionState {
  if (!(error instanceof ForgeOpsApiError)) return invalid(fallback);
  if (error.status === 401) return expired();
  if (error.status === 403) return invalid('Your current role cannot administer project setup.');
  if (error.status === 503) {
    return invalid('Project setup is temporarily unavailable. Try again later.');
  }
  if (
    error.status === 400 ||
    error.status === 404 ||
    error.status === 409 ||
    error.status === 422
  ) {
    return invalid(error.message);
  }
  return invalid(fallback);
}
