// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  Mes2AttainQualificationRequestSchema,
  Mes2AuthorizeRequestSchema,
  Mes2CreateCertificationRequestSchema,
  Mes2CreateDelegationRequestSchema,
  Mes2CreateSkillRequestSchema,
  Mes2EligibilityRequestSchema,
  Mes2LifecycleRequestSchema,
} from '@forgeops/shared';

import {
  applyMes2QualificationLifecycle,
  attainMes2Qualification,
  authorizeMes2Competency,
  createMes2Certification,
  createMes2Delegation,
  createMes2Skill,
  recordMes2AssignmentEligibility,
} from '../../../lib/mes-api';
import { ForgeOpsApiError } from '../../../lib/forgeops-api';
import { requireSessionToken } from '../../../lib/session';

export type Mes2CompetencyActionState = {
  readonly status: 'idle' | 'success' | 'error';
  readonly message: string;
  readonly code?: string;
};

function text(formData: FormData, name: string): string {
  return `${formData.get(name) ?? ''}`.trim();
}

function optionalText(formData: FormData, name: string): string | undefined {
  const value = text(formData, name);
  return value.length > 0 ? value : undefined;
}

function optionalInstant(formData: FormData, name: string): string | undefined {
  const value = optionalText(formData, name);
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? value : parsed.toISOString();
}

function idempotencyKey(formData: FormData, scope: string): string {
  const submitted = text(formData, 'idempotencyKey');
  return submitted || `mes2-${scope}-${randomUUID()}`;
}

function errorState(error: unknown): Mes2CompetencyActionState {
  if (error instanceof ForgeOpsApiError && error.status === 401) {
    redirect('/login?next=%2Fcompetency');
  }
  if (error instanceof ForgeOpsApiError) {
    return { status: 'error', message: error.message, code: error.code };
  }
  if (error instanceof Error) {
    return { status: 'error', message: error.message };
  }
  return { status: 'error', message: 'The competency command could not be recorded.' };
}

function refreshCompetency(personId?: string): void {
  revalidatePath('/competency');
  revalidatePath('/travelers/[unitDisplayId]', 'page');
  if (personId) {
    revalidatePath(`/competency/people/${personId}`);
  }
}

export async function createSkillAction(
  _previous: Mes2CompetencyActionState,
  formData: FormData,
): Promise<Mes2CompetencyActionState> {
  const sessionToken = await requireSessionToken('/competency');
  try {
    const request = Mes2CreateSkillRequestSchema.parse({
      displayId: text(formData, 'displayId'),
      name: text(formData, 'name'),
      description: text(formData, 'description'),
    });
    const skill = await createMes2Skill(
      sessionToken,
      request,
      idempotencyKey(formData, 'create-skill'),
    );
    refreshCompetency();
    return { status: 'success', message: `Skill ${skill.displayId} recorded.` };
  } catch (error) {
    return errorState(error);
  }
}

export async function createCertificationAction(
  _previous: Mes2CompetencyActionState,
  formData: FormData,
): Promise<Mes2CompetencyActionState> {
  const sessionToken = await requireSessionToken('/competency');
  try {
    const request = Mes2CreateCertificationRequestSchema.parse({
      displayId: text(formData, 'displayId'),
      name: text(formData, 'name'),
      issuingBody: text(formData, 'issuingBody'),
      description: text(formData, 'description'),
    });
    const certification = await createMes2Certification(
      sessionToken,
      request,
      idempotencyKey(formData, 'create-certification'),
    );
    refreshCompetency();
    return { status: 'success', message: `Certification ${certification.displayId} recorded.` };
  } catch (error) {
    return errorState(error);
  }
}

export async function attainQualificationAction(
  _previous: Mes2CompetencyActionState,
  formData: FormData,
): Promise<Mes2CompetencyActionState> {
  const sessionToken = await requireSessionToken('/competency');
  try {
    const request = Mes2AttainQualificationRequestSchema.parse({
      projectId: text(formData, 'projectId'),
      personId: text(formData, 'personId'),
      scopeRevisionId: text(formData, 'scopeRevisionId'),
      skillId: optionalText(formData, 'skillId'),
      certificationId: optionalText(formData, 'certificationId'),
      effectiveAt: optionalInstant(formData, 'effectiveAt') ?? text(formData, 'effectiveAt'),
      expiresAt: optionalInstant(formData, 'expiresAt') ?? null,
      evidenceRequired: text(formData, 'evidenceRequired') !== 'false',
    });
    await attainMes2Qualification(sessionToken, request, idempotencyKey(formData, 'attain'));
    refreshCompetency(request.personId);
    return { status: 'success', message: 'Qualification attainment recorded.' };
  } catch (error) {
    return errorState(error);
  }
}

export async function applyLifecycleAction(
  qualificationId: string,
  _previous: Mes2CompetencyActionState,
  formData: FormData,
): Promise<Mes2CompetencyActionState> {
  const sessionToken = await requireSessionToken('/competency');
  try {
    const request = Mes2LifecycleRequestSchema.parse({
      action: text(formData, 'action'),
      effectiveAt: optionalInstant(formData, 'effectiveAt') ?? new Date().toISOString(),
      rationale: text(formData, 'rationale'),
      correctedExpiresAt: optionalInstant(formData, 'correctedExpiresAt'),
    });
    const qualification = await applyMes2QualificationLifecycle(
      sessionToken,
      qualificationId,
      request,
      idempotencyKey(formData, `lifecycle-${request.action.toLowerCase()}`),
    );
    refreshCompetency(qualification.personId);
    return { status: 'success', message: `Lifecycle ${request.action} recorded.` };
  } catch (error) {
    return errorState(error);
  }
}

export async function createDelegationAction(
  _previous: Mes2CompetencyActionState,
  formData: FormData,
): Promise<Mes2CompetencyActionState> {
  const sessionToken = await requireSessionToken('/competency');
  try {
    const request = Mes2CreateDelegationRequestSchema.parse({
      projectId: text(formData, 'projectId'),
      principalPersonId: text(formData, 'principalPersonId'),
      deputyPersonId: text(formData, 'deputyPersonId'),
      scopeRevisionId: text(formData, 'scopeRevisionId'),
      effectiveAt: optionalInstant(formData, 'effectiveAt') ?? new Date().toISOString(),
      expiresAt: optionalInstant(formData, 'expiresAt') ?? null,
      rationale: text(formData, 'rationale'),
    });
    await createMes2Delegation(sessionToken, request, idempotencyKey(formData, 'delegate'));
    refreshCompetency(request.principalPersonId);
    return { status: 'success', message: 'Deputy delegation recorded.' };
  } catch (error) {
    return errorState(error);
  }
}

export async function recordEligibilityAction(
  _previous: Mes2CompetencyActionState,
  formData: FormData,
): Promise<Mes2CompetencyActionState> {
  const sessionToken = await requireSessionToken('/competency');
  try {
    const request = Mes2EligibilityRequestSchema.parse({
      projectId: text(formData, 'projectId'),
      personId: text(formData, 'personId'),
      travelerRevisionOperationId: text(formData, 'travelerRevisionOperationId'),
      requirementId: text(formData, 'requirementId'),
      actingAsDeputyForPersonId: optionalText(formData, 'actingAsDeputyForPersonId'),
    });
    const snapshot = await recordMes2AssignmentEligibility(
      sessionToken,
      request,
      idempotencyKey(formData, 'eligibility'),
    );
    refreshCompetency(request.personId);
    return {
      status: 'success',
      message: snapshot.authorized
        ? 'Eligibility snapshot recorded as authorized.'
        : `Eligibility snapshot recorded as blocked (${snapshot.refusalCode ?? 'NOT_AUTHORIZED'}).`,
    };
  } catch (error) {
    return errorState(error);
  }
}

export async function authorizeCompetencyAction(
  _previous: Mes2CompetencyActionState,
  formData: FormData,
): Promise<Mes2CompetencyActionState> {
  const sessionToken = await requireSessionToken('/competency');
  try {
    const request = Mes2AuthorizeRequestSchema.parse({
      projectId: text(formData, 'projectId'),
      personId: text(formData, 'personId'),
      purpose: text(formData, 'purpose') || 'ASSIGNMENT_PREVIEW',
      operationKind: text(formData, 'operationKind'),
      travelerRevisionOperationId: optionalText(formData, 'travelerRevisionOperationId'),
      operationInstanceId: optionalText(formData, 'operationInstanceId'),
      buyoffRole: optionalText(formData, 'buyoffRole') ?? null,
      actingAsDeputyForPersonId: optionalText(formData, 'actingAsDeputyForPersonId'),
      priorBuyoffPersonIds: [],
    });
    const decision = await authorizeMes2Competency(
      sessionToken,
      request,
      idempotencyKey(formData, 'authorize'),
    );
    refreshCompetency(request.personId);
    return {
      status: 'success',
      message: decision.authorized
        ? 'Authorization preview: AUTHORIZED'
        : `Authorization preview blocked: ${decision.refusalCode ?? 'NOT_AUTHORIZED'}`,
      ...(decision.refusalCode ? { code: decision.refusalCode } : {}),
    };
  } catch (error) {
    return errorState(error);
  }
}
