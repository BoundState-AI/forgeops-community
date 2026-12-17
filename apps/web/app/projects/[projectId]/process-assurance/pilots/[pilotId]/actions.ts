// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use server';

import { revalidatePath } from 'next/cache';
import { createHash } from 'node:crypto';
import {
  ApplicationCriticalitySchema,
  AuthoritySeatKeySchema,
  FeasibilityOutcomeSchema,
  RequestedFeasibilityDispositionSchema,
  type ApplicationCaseDetail,
} from '@forgeops/shared';

import {
  createProcessAssuranceCase,
  createProcessAssuranceDisposition,
  createProcessAssuranceGapCommand,
  evaluateProcessAssuranceCaseG0,
  exportProcessAssuranceFeasibility,
  freezeProcessAssuranceCase,
  ForgeOpsApiError,
  updateProcessAssuranceCase,
} from '../../../../../../lib/forgeops-api';
import { requireSessionToken } from '../../../../../../lib/session';

export interface ProcessAssuranceActionState {
  error?: string;
  caseId?: string;
  detail?: ApplicationCaseDetail;
}

function formText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function parseAssumptions(raw: string) {
  if (raw.trim() === '') {
    return [];
  }

  return JSON.parse(raw) as unknown;
}

function parseAnalogues(raw: string) {
  if (raw.trim() === '') {
    return [];
  }

  return JSON.parse(raw) as unknown;
}

function actionError(error: unknown, fallback: string): ProcessAssuranceActionState {
  if (error instanceof ForgeOpsApiError) {
    return { error: error.message };
  }

  if (error instanceof SyntaxError) {
    return { error: 'Assumptions and analogues must be valid JSON arrays.' };
  }

  return { error: fallback };
}

function casePath(projectId: string, pilotId: string, caseId?: string): string {
  const base = `/projects/${encodeURIComponent(projectId)}/process-assurance/pilots/${encodeURIComponent(pilotId)}`;
  return caseId ? `${base}/cases/${encodeURIComponent(caseId)}` : base;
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

export async function createApplicationCaseAction(
  _previous: ProcessAssuranceActionState,
  formData: FormData,
): Promise<ProcessAssuranceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const criticality = ApplicationCriticalitySchema.safeParse(formText(formData, 'criticality'));

  if (!criticality.success) {
    return { error: 'Criticality must be an explicit classified value.' };
  }

  try {
    const mutation = await mutationContext('process-assurance.case.create', formData);
    const created = await createProcessAssuranceCase(
      mutation.sessionToken,
      {
        projectId,
        pilotId,
        displayKey: formText(formData, 'displayKey'),
        function: formText(formData, 'function'),
        criticality: criticality.data,
        substrate: formText(formData, 'substrate'),
        substrateCondition: formText(formData, 'substrateCondition'),
        geometryAccess: formText(formData, 'geometryAccess'),
        environment: formText(formData, 'environment'),
        requiredProperties: formText(formData, 'requiredProperties'),
        finishingInspection: formText(formData, 'finishingInspection'),
        assumptions: parseAssumptions(formText(formData, 'assumptionsJson')) as never,
        analogues: parseAnalogues(formText(formData, 'analoguesJson')) as never,
        requirementsBaselineRevisionId: formText(formData, 'requirementsBaselineRevisionId'),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(casePath(projectId, pilotId));
    return { caseId: created.id };
  } catch (error) {
    return actionError(error, 'The application case could not be created.');
  }
}

export async function updateApplicationCaseAction(
  _previous: ProcessAssuranceActionState,
  formData: FormData,
): Promise<ProcessAssuranceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const caseId = formText(formData, 'caseId');
  const criticality = ApplicationCriticalitySchema.safeParse(formText(formData, 'criticality'));

  if (!criticality.success) {
    return { error: 'Criticality must be an explicit classified value.' };
  }

  try {
    const mutation = await mutationContext('process-assurance.case.update', formData);
    await updateProcessAssuranceCase(
      mutation.sessionToken,
      caseId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        displayKey: formText(formData, 'displayKey'),
        function: formText(formData, 'function'),
        criticality: criticality.data,
        substrate: formText(formData, 'substrate'),
        substrateCondition: formText(formData, 'substrateCondition'),
        geometryAccess: formText(formData, 'geometryAccess'),
        environment: formText(formData, 'environment'),
        requiredProperties: formText(formData, 'requiredProperties'),
        finishingInspection: formText(formData, 'finishingInspection'),
        assumptions: parseAssumptions(formText(formData, 'assumptionsJson')) as never,
        analogues: parseAnalogues(formText(formData, 'analoguesJson')) as never,
        requirementsBaselineRevisionId: formText(formData, 'requirementsBaselineRevisionId'),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(casePath(projectId, pilotId, caseId));
    return { caseId };
  } catch (error) {
    return actionError(error, 'The application case could not be updated.');
  }
}

export async function freezeApplicationCaseAction(
  _previous: ProcessAssuranceActionState,
  formData: FormData,
): Promise<ProcessAssuranceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const caseId = formText(formData, 'caseId');

  try {
    const mutation = await mutationContext('process-assurance.case.freeze', formData);
    await freezeProcessAssuranceCase(
      mutation.sessionToken,
      caseId,
      { expectedRevision: Number(formText(formData, 'expectedRevision')) },
      mutation.idempotencyKey,
    );
    revalidatePath(casePath(projectId, pilotId, caseId));
    return { caseId };
  } catch (error) {
    return actionError(error, 'The application case could not be frozen.');
  }
}

export async function evaluateG0Action(
  _previous: ProcessAssuranceActionState,
  formData: FormData,
): Promise<ProcessAssuranceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const caseId = formText(formData, 'caseId');
  const requestedDisposition = RequestedFeasibilityDispositionSchema.safeParse(
    formText(formData, 'requestedDisposition'),
  );

  if (!requestedDisposition.success) {
    return { error: 'A valid requested G0 disposition is required.' };
  }

  try {
    const mutation = await mutationContext('process-assurance.case.g0', formData);
    const detail = await evaluateProcessAssuranceCaseG0(
      mutation.sessionToken,
      caseId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        requestedDisposition: requestedDisposition.data,
        persistGaps: true,
      },
      mutation.idempotencyKey,
    );
    revalidatePath(casePath(projectId, pilotId, caseId));
    return { caseId, detail };
  } catch (error) {
    return actionError(error, 'G0 evaluation failed closed.');
  }
}

export async function createDispositionAction(
  _previous: ProcessAssuranceActionState,
  formData: FormData,
): Promise<ProcessAssuranceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const caseId = formText(formData, 'caseId');
  const outcome = FeasibilityOutcomeSchema.safeParse(formText(formData, 'outcome'));

  if (!outcome.success) {
    return { error: 'A feasibility outcome is required.' };
  }

  try {
    const mutation = await mutationContext('process-assurance.disposition.create', formData);
    const claimsRaw = formText(formData, 'claimsJson').trim();
    const limitsRaw = formText(formData, 'limitsJson').trim();
    const detail = await createProcessAssuranceDisposition(
      mutation.sessionToken,
      caseId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        outcome: outcome.data,
        gateEvaluationId: formText(formData, 'gateEvaluationId'),
        claims: claimsRaw === '' ? [] : (JSON.parse(claimsRaw) as never),
        limits: limitsRaw === '' ? [] : (JSON.parse(limitsRaw) as never),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(casePath(projectId, pilotId, caseId));
    return { caseId, detail };
  } catch (error) {
    return actionError(error, 'The feasibility disposition could not be recorded.');
  }
}

export async function createGapCommandAction(
  _previous: ProcessAssuranceActionState,
  formData: FormData,
): Promise<ProcessAssuranceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const caseId = formText(formData, 'caseId');
  const ownerSeat = AuthoritySeatKeySchema.safeParse(formText(formData, 'ownerSeat'));

  if (!ownerSeat.success) {
    return { error: 'A named owner seat is required.' };
  }

  try {
    const mutation = await mutationContext('process-assurance.gap.command', formData);
    const detail = await createProcessAssuranceGapCommand(
      mutation.sessionToken,
      caseId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        code: formText(formData, 'code'),
        message: formText(formData, 'message'),
        ownerSeat: ownerSeat.data,
        domain: null,
      },
      mutation.idempotencyKey,
    );
    revalidatePath(casePath(projectId, pilotId, caseId));
    return { caseId, detail };
  } catch (error) {
    return actionError(error, 'The governed gap could not be created.');
  }
}

export async function exportFeasibilityAction(
  _previous: ProcessAssuranceActionState,
  formData: FormData,
): Promise<ProcessAssuranceActionState> {
  const projectId = formText(formData, 'projectId');
  const pilotId = formText(formData, 'pilotId');
  const caseId = formText(formData, 'caseId');

  try {
    const mutation = await mutationContext('process-assurance.artifact.export', formData);
    await exportProcessAssuranceFeasibility(
      mutation.sessionToken,
      caseId,
      {
        expectedRevision: Number(formText(formData, 'expectedRevision')),
        dispositionId: formText(formData, 'dispositionId'),
      },
      mutation.idempotencyKey,
    );
    revalidatePath(casePath(projectId, pilotId, caseId));
    return { caseId };
  } catch (error) {
    return actionError(error, 'The feasibility artifact could not be issued.');
  }
}
