// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES cockpit actions
 * Purpose: Provides server-owned MES3-MES5 commands for the synthetic cockpit.
 *
 * Browser form fields are intent only. The session, current revision, resource
 * snapshots, actual timestamps, and buyoff content digest are resolved here or
 * by the authenticated API; a client cannot promote an identity or role by
 * changing hidden fields.
 */

'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import {
  type AuthenticatedPrincipal,
  MES0_DISPLAY,
  MES0_SYNTHETIC_VISIBILITY,
  MES0_TERMINAL_ID,
  Mes0EquipmentSnapshotSchema,
  Mes0FixtureSnapshotSchema,
  Mes0MetrologySnapshotSchema,
  Mes0OperationStateSchema,
  Mes0ValueCaptureSourceSchema,
  Mes0ValueRoleSchema,
  Mes4aCaptureActualRequestSchema,
  Mes4aRecordBuyoffRequestSchema,
  Mes4aStartOperationRequestSchema,
  Mes4aTransitionOperationRequestSchema,
  Mes4bBoardProposalRequestSchema,
  Mes4bBoardVoteRequestSchema,
  Mes4bClosureRequestSchema,
  Mes4bNcrContainmentActionSchema,
  Mes4bNcrContainmentKindSchema,
  Mes4bDispositionOperationRequestSchema,
  Mes4bNcrBoardClassSchema,
  Mes4bNcrTriggerKindSchema,
  Mes4bRaiseRequestSchema,
  Mes4bReopenVoidRequestSchema,
  Mes4bNcrScopeDecisionSchema,
  Mes5AcceptanceRequestSchema,
  Mes5AsBuiltExportRequestSchema,
  Mes5GenealogyCommandSchema,
  hashCanonicalJson,
} from '@forgeops/shared';

import {
  appendMesDispositionOperation,
  appendMesGenealogy,
  captureMesActual,
  closeMesNcr,
  evaluateMesAcceptance,
  exportMesAsBuilt,
  fetchMesGenealogy,
  fetchMesNcr,
  fetchMesOperationExecution,
  fetchMesTravelerInstance,
  raiseMesNcr,
  recordMesBuyoff,
  recordMesNcrDecision,
  recordMesNcrVote,
  reopenMesNcr,
  startMesOperation,
  transitionMesNcr,
  transitionMesOperation,
  updateMesNcrContainment,
  updateMesNcrScope,
  voidMesNcr,
} from '../../../lib/mes-api';
import { fetchPrincipal, ForgeOpsApiError } from '../../../lib/forgeops-api';
import { requireSessionToken } from '../../../lib/session';
import { resolveTravelerGenealogyIdentity } from '../../../lib/traveler-genealogy-identity';

export type MesActionState = {
  readonly status: 'idle' | 'success' | 'error';
  readonly message: string;
  readonly code?: string;
  readonly artifactId?: string;
};

function text(formData: FormData, name: string): string {
  return `${formData.get(name) ?? ''}`.trim();
}

function idempotencyKey(formData: FormData, scope: string): string {
  const submitted = text(formData, 'idempotencyKey');
  return submitted || `mes6-${scope}-${randomUUID()}`;
}

function reviewIdempotencyKey(formData: FormData): string {
  const submitted = text(formData, 'idempotencyKey');
  if (submitted.length < 8 || submitted.length > 200)
    throw new Error('This review needs a retained retry key. Reload the form before submitting.');
  return submitted;
}

function timestamp(): { value: string; source: 'OPERATOR_ENTERED'; role: 'OBSERVATION' } {
  return { value: new Date().toISOString(), source: 'OPERATOR_ENTERED', role: 'OBSERVATION' };
}

function errorState(error: unknown): MesActionState {
  if (error instanceof ForgeOpsApiError) {
    return { status: 'error', message: error.message, code: error.code };
  }
  if (error instanceof Error) {
    return { status: 'error', message: error.message };
  }
  return { status: 'error', message: 'The MES command could not be recorded.' };
}

function successState(message: string, artifactId?: string): MesActionState {
  return artifactId === undefined
    ? { status: 'success', message }
    : { status: 'success', message, artifactId };
}

function authenticatedAuthority(principal: AuthenticatedPrincipal): string {
  const roles = [...new Set(principal.roleKeys)].sort().join(', ');
  return `Authenticated ${principal.displayName} (${roles})`;
}

function refreshTraveler(): void {
  revalidatePath('/command');
  revalidatePath('/travelers');
  revalidatePath('/travelers/[unitDisplayId]', 'page');
}

function syntheticStartSnapshots() {
  return {
    equipment: Mes0EquipmentSnapshotSchema.parse({
      kind: 'MES0_EQUIPMENT_SNAPSHOT',
      equipmentId: MES0_DISPLAY.equipment,
      configurationRevision: 'SYNTHETIC-1',
      allowlisted: true,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    }),
    fixture: Mes0FixtureSnapshotSchema.parse({
      kind: 'MES0_FIXTURE_SNAPSHOT',
      fixtureId: MES0_DISPLAY.fixture,
      revision: 'SYNTHETIC-1',
      allowlisted: true,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    }),
    metrology: Mes0MetrologySnapshotSchema.parse({
      kind: 'MES0_METROLOGY_SNAPSHOT',
      instrumentId: MES0_DISPLAY.instrument,
      method: 'SYNTHETIC-CMM-VERIFICATION',
      validity: 'VALID',
      allowlisted: true,
      visibility: MES0_SYNTHETIC_VISIBILITY,
    }),
  };
}

export async function startMesOperationAction(
  instanceId: string,
  sequence: number,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const detail = await fetchMesTravelerInstance(sessionToken, instanceId);
    const request = Mes4aStartOperationRequestSchema.parse({
      expectedRevisionId: detail.currentBinding.travelerRevisionId,
      terminalId: MES0_TERMINAL_ID,
      ...syntheticStartSnapshots(),
    });
    await startMesOperation(
      sessionToken,
      instanceId,
      sequence,
      request,
      idempotencyKey(formData, `start-${sequence}`),
    );
    refreshTraveler();
    return successState(
      `Operation ${sequence} started with a server-owned synthetic resource snapshot.`,
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function transitionMesOperationAction(
  instanceId: string,
  operationInstanceId: string,
  toState: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const parsedState = Mes0OperationStateSchema.parse(toState);
    const request = Mes4aTransitionOperationRequestSchema.parse({
      toState: parsedState,
      terminalId: text(formData, 'terminalId') || MES0_TERMINAL_ID,
      ...(parsedState === 'SKIPPED' && text(formData, 'rationale')
        ? { skipRationale: text(formData, 'rationale') }
        : {}),
    });
    await transitionMesOperation(
      sessionToken,
      operationInstanceId,
      request,
      idempotencyKey(formData, `transition-${parsedState.toLowerCase()}`),
    );
    refreshTraveler();
    return successState(`Operation transition ${parsedState} was submitted to the governed API.`);
  } catch (error) {
    return errorState(error);
  }
}

export async function captureMesActualAction(
  instanceId: string,
  operationInstanceId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const operation = await fetchMesOperationExecution(sessionToken, operationInstanceId);
    const request = Mes4aCaptureActualRequestSchema.parse({
      name:
        text(formData, 'name') ||
        operation.executionContract.requiredActualNames[0] ||
        'synthetic_process_value',
      numericValue: text(formData, 'numericValue'),
      unit: text(formData, 'unit') || operation.executionContract.disagreementTolerance.unit,
      qualifier: text(formData, 'qualifier') || 'SYNTHETIC_OPERATOR_CAPTURE',
      valueRole: Mes0ValueRoleSchema.parse('MEASURED_ACTUAL'),
      captureSource: Mes0ValueCaptureSourceSchema.parse('OPERATOR_ENTERED'),
      instrumentId: MES0_DISPLAY.instrument,
      method: 'SYNTHETIC-CMM-VERIFICATION',
      sampleTime: timestamp(),
      captureStatus: 'COMPLETE',
      samplingBasis: 'single server-timestamped operator observation',
    });
    await captureMesActual(
      sessionToken,
      operationInstanceId,
      request,
      idempotencyKey(formData, 'actual'),
    );
    refreshTraveler();
    return successState('The actual-value record was appended immutably by MES4A.');
  } catch (error) {
    return errorState(error);
  }
}

export async function recordMesBuyoffAction(
  instanceId: string,
  operationInstanceId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const operation = await fetchMesOperationExecution(sessionToken, operationInstanceId);
    const request = Mes4aRecordBuyoffRequestSchema.parse({
      role: text(formData, 'role') || 'INSPECTOR',
      terminalId: text(formData, 'terminalId') || MES0_TERMINAL_ID,
      contentDigestSha256: hashCanonicalJson({
        operation: operation.operation,
        actuals: operation.actuals,
        transitions: operation.transitions,
      }),
    });
    await recordMesBuyoff(
      sessionToken,
      operationInstanceId,
      request,
      idempotencyKey(formData, `buyoff-${request.role.toLowerCase()}`),
    );
    refreshTraveler();
    return successState(
      `${request.role} buyoff was submitted; executor/verifier independence remains server-enforced.`,
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function raiseMesNcrAction(
  instanceId: string,
  operationInstanceId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const operation = await fetchMesOperationExecution(sessionToken, operationInstanceId);
    if (operation.actuals.length === 0) {
      return {
        status: 'error',
        code: 'SOURCE_ACTUAL_REQUIRED',
        message:
          'Raise the NCR from a recorded actual; no client-supplied source record is accepted.',
      };
    }
    const request = Mes4bRaiseRequestSchema.parse({
      sourceOperationInstanceId: operationInstanceId,
      triggerKind: Mes4bNcrTriggerKindSchema.parse(
        text(formData, 'triggerKind') || 'OUT_OF_WINDOW',
      ),
      exceptionCode: text(formData, 'exceptionCode') || 'MES6_OPERATOR_REVIEW',
      sourceActualIds: operation.actuals.map((actual) => actual.id),
      boardClass: Mes4bNcrBoardClassSchema.parse(text(formData, 'boardClass') || 'INTERNAL'),
      rationale: text(formData, 'rationale') || 'Synthetic cockpit exception review.',
      observationTime: new Date().toISOString(),
    });
    await raiseMesNcr(
      sessionToken,
      operationInstanceId,
      request,
      idempotencyKey(formData, 'ncr-raise'),
    );
    refreshTraveler();
    return successState(
      'NCR raised from the selected operation actuals; the server captured the immutable snapshot.',
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function containMesNcrAction(
  instanceId: string,
  ncrId: string,
  kind: string,
  action: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const request = {
      kind: Mes4bNcrContainmentKindSchema.parse(kind),
      action: Mes4bNcrContainmentActionSchema.parse(action),
      location: text(formData, 'location') || 'SYNTHETIC-CELL-HOLD-AREA',
      rationale: text(formData, 'rationale') || 'Controlled synthetic containment.',
      observedAt: new Date().toISOString(),
    };
    await updateMesNcrContainment(
      sessionToken,
      ncrId,
      request,
      idempotencyKey(formData, `ncr-${kind.toLowerCase()}-${action.toLowerCase()}`),
    );
    refreshTraveler();
    return successState(
      `NCR ${kind.replace('_', ' ').toLowerCase()} ${action.toLowerCase()} was recorded.`,
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function scopeMesNcrAction(
  instanceId: string,
  ncrId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const ncr = await fetchMesNcr(sessionToken, ncrId);
    const decision = Mes4bNcrScopeDecisionSchema.parse(text(formData, 'decision') || 'CONFIRM');
    const unit = ncr.snapshot.unit;
    const identityDisplayId =
      typeof unit['displayId'] === 'string' ? unit['displayId'] : ncr.displayId;
    const request = {
      genealogyRevision: ncr.genealogyRevision,
      decision,
      acceptedItems:
        decision === 'REJECT'
          ? []
          : [
              {
                identityId: text(formData, 'editedIdentityId') || ncr.sourceIdentityId,
                identityDisplayId: text(formData, 'editedIdentityDisplayId') || identityDisplayId,
                unitRevision: null,
                source:
                  decision === 'EDIT' ? ('HUMAN_EDITED' as const) : ('HUMAN_CONFIRMED' as const),
              },
            ],
      rationale:
        text(formData, 'rationale') || 'Human reviewed the server-proposed affected scope.',
      observationTime: new Date().toISOString(),
    };
    await updateMesNcrScope(sessionToken, ncrId, request, idempotencyKey(formData, 'ncr-scope'));
    refreshTraveler();
    return successState(`NCR affected scope ${decision.toLowerCase()}d by an authorized human.`);
  } catch (error) {
    return errorState(error);
  }
}

export async function decideMesNcrAction(
  instanceId: string,
  ncrId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const commandKey = reviewIdempotencyKey(formData);
    const sessionToken = await requireSessionToken();
    const ncr = await fetchMesNcr(sessionToken, ncrId);
    if (ncr.sourceTravelerInstanceId !== instanceId)
      return {
        status: 'error',
        code: 'NOT_FOUND',
        message: 'The NCR does not belong to this traveler.',
      };
    const technicalSeat = text(formData, 'technicalSeat').split(':');
    const technicalRole = technicalSeat[1];
    if (
      technicalSeat.length !== 2 ||
      (technicalRole !== 'MANUFACTURING_ENGINEER' && technicalRole !== 'ENGINEER')
    )
      return {
        status: 'error',
        code: 'MISSING_REQUIRED_INPUT',
        message: 'Choose an authorized engineering or manufacturing reviewer.',
      };
    const request = Mes4bBoardProposalRequestSchema.parse({
      expectedVersion: Number(text(formData, 'expectedVersion')),
      boardType: ncr.boardType,
      disposition: text(formData, 'disposition'),
      boardMembers: [
        { personId: text(formData, 'qualityPersonId'), role: 'QUALITY_ENGINEER' },
        { personId: technicalSeat[0], role: technicalRole },
      ],
      quorum: 2,
      votingRule: 'UNANIMOUS',
      rationale: text(formData, 'rationale'),
      evidence: [
        {
          reference: `mes-ncr://${ncr.id}/snapshot`,
          digestSha256: ncr.snapshotSha256,
          observedAt: ncr.snapshot.capturedAt,
        },
      ],
    });
    await recordMesNcrDecision(sessionToken, ncrId, request, commandKey);
    refreshTraveler();
    return successState(
      'Board disposition proposed. Each assigned reviewer must submit their own authenticated decision.',
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function voteMesNcrAction(
  instanceId: string,
  ncrId: string,
  proposalId: string,
  contentDigestSha256: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const commandKey = reviewIdempotencyKey(formData);
    const sessionToken = await requireSessionToken();
    const ncr = await fetchMesNcr(sessionToken, ncrId);
    if (ncr.sourceTravelerInstanceId !== instanceId)
      return {
        status: 'error',
        code: 'NOT_FOUND',
        message: 'The NCR does not belong to this traveler.',
      };
    const proposal = ncr.boardProposals.find((candidate) => candidate.id === proposalId);
    if (!proposal || proposal.contentDigestSha256 !== contentDigestSha256)
      return {
        status: 'error',
        code: 'STALE_EVIDENCE',
        message: 'The exact reviewed board proposal is unavailable. Reload the NCR.',
      };
    const request = Mes4bBoardVoteRequestSchema.parse({
      contentDigestSha256,
      vote: text(formData, 'vote'),
      rationale: text(formData, 'rationale'),
      evidence: proposal.request.evidence,
    });
    const result = await recordMesNcrVote(sessionToken, ncrId, proposalId, request, commandKey);
    refreshTraveler();
    return successState(
      result.state === 'DISPOSITIONED'
        ? 'Your decision was recorded and the independent board quorum is complete.'
        : 'Your decision was recorded for the exact proposal. The current review status is shown below.',
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function appendMesDispositionOperationAction(
  instanceId: string,
  ncrId: string,
  _operationInstanceId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const traveler = await fetchMesTravelerInstance(sessionToken, instanceId);
    const request = Mes4bDispositionOperationRequestSchema.parse({
      kind: text(formData, 'kind') || 'REWORK',
      terminalId: text(formData, 'terminalId') || MES0_TERMINAL_ID,
      expectedRevisionId: traveler.currentBinding.travelerRevisionId,
      ...syntheticStartSnapshots(),
    });
    await appendMesDispositionOperation(
      sessionToken,
      ncrId,
      request,
      idempotencyKey(formData, `ncr-${request.kind.toLowerCase()}-operation`),
    );
    refreshTraveler();
    return successState(
      `The ${request.kind.toLowerCase()} operation was appended under the NCR; prior history was preserved.`,
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function transitionMesNcrAction(
  instanceId: string,
  ncrId: string,
  toState: 'CONTAINED' | 'INVESTIGATING' | 'DISPOSITIONED' | 'VERIFIED',
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    await transitionMesNcr(
      sessionToken,
      ncrId,
      {
        toState,
        authority: null,
        rationale: text(formData, 'rationale') || null,
      },
      idempotencyKey(formData, `ncr-transition-${toState.toLowerCase()}`),
    );
    refreshTraveler();
    return successState(`NCR transitioned to ${toState}; the API rechecked all lifecycle gates.`);
  } catch (error) {
    return errorState(error);
  }
}

export async function closeMesNcrAction(
  instanceId: string,
  ncrId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const reason = text(formData, 'waiverReason');
    const principal = await fetchPrincipal(sessionToken);
    const observedAt = new Date().toISOString();
    const request = Mes4bClosureRequestSchema.parse({
      closingWorkItemId: text(formData, 'closingWorkItemId') || null,
      waiver: reason
        ? {
            authority: authenticatedAuthority(principal),
            reason,
            evidence: [
              {
                reference: 'synthetic://mes6/closure-waiver',
                digestSha256: hashCanonicalJson({ ncrId, reason, observedAt }),
                observedAt,
              },
            ],
          }
        : null,
      effectivenessEvidence: [],
    });
    await closeMesNcr(sessionToken, ncrId, request, idempotencyKey(formData, 'ncr-close'));
    refreshTraveler();
    return successState(
      'NCR closure was submitted; corrective-action or waiver evidence remains server-gated.',
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function reopenMesNcrAction(
  instanceId: string,
  ncrId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const principal = await fetchPrincipal(sessionToken);
    const request = Mes4bReopenVoidRequestSchema.parse({
      authority: authenticatedAuthority(principal),
      rationale: text(formData, 'rationale') || 'Reopen for additional governed review.',
    });
    await reopenMesNcr(sessionToken, ncrId, request, idempotencyKey(formData, 'ncr-reopen'));
    refreshTraveler();
    return successState('NCR reopened; prior disposition history remains immutable.');
  } catch (error) {
    return errorState(error);
  }
}

export async function voidMesNcrAction(
  instanceId: string,
  ncrId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const principal = await fetchPrincipal(sessionToken);
    const request = Mes4bReopenVoidRequestSchema.parse({
      authority: authenticatedAuthority(principal),
      rationale: text(formData, 'rationale') || 'Void only after the controlled authority review.',
    });
    await voidMesNcr(sessionToken, ncrId, request, idempotencyKey(formData, 'ncr-void'));
    refreshTraveler();
    return successState(
      'NCR voided by the governed API; all prior history remains reconstructible.',
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function appendMesGenealogyAction(
  instanceId: string,
  operationInstanceId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const traveler = await fetchMesTravelerInstance(sessionToken, instanceId);
    const quantity = Number(text(formData, 'quantity'));
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return {
        status: 'error',
        code: 'INVALID_QUANTITY',
        message: 'Quantity must be a positive finite value.',
      };
    }
    const genealogy = await fetchMesGenealogy(sessionToken, instanceId);
    const descendantIdentityId = resolveTravelerGenealogyIdentity({
      organizationId: traveler.instance.organizationId,
      projectId: traveler.instance.projectId,
      travelerInstanceId: traveler.instance.id,
      serializedUnitIdentityId: traveler.instance.serializedUnitIdentityId,
      identities: genealogy.identities,
    });
    const request = Mes5GenealogyCommandSchema.parse({
      edgeType: 'CONSUME',
      ancestorIdentityId: text(formData, 'ancestorIdentityId'),
      descendantIdentityId,
      quantity,
      quantityUnit: text(formData, 'quantityUnit') || 'g',
      operationInstanceId,
      evidenceRecordIds: [],
    });
    await appendMesGenealogy(
      sessionToken,
      traveler.instance.projectId,
      request,
      idempotencyKey(formData, 'genealogy-consume'),
    );
    refreshTraveler();
    return successState(
      'The genealogy edge was appended; ERP inventory remains untouched by MES5.',
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function evaluateMesAcceptanceAction(
  instanceId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const request = Mes5AcceptanceRequestSchema.parse({});
    const result = await evaluateMesAcceptance(
      sessionToken,
      instanceId,
      request,
      idempotencyKey(formData, 'acceptance'),
    );
    refreshTraveler();
    return result.accepted
      ? successState('MES5 acceptance passed for the evaluated cutoff.')
      : result.reasons[0]?.code
        ? {
            status: 'error',
            code: result.reasons[0].code,
            message:
              result.reasons.map((reason) => reason.message).join(' ') ||
              'Acceptance remains blocked.',
          }
        : {
            status: 'error',
            message:
              result.reasons.map((reason) => reason.message).join(' ') ||
              'Acceptance remains blocked.',
          };
  } catch (error) {
    return errorState(error);
  }
}

export async function exportMesAsBuiltAction(
  instanceId: string,
  _previous: MesActionState,
  formData: FormData,
): Promise<MesActionState> {
  try {
    const sessionToken = await requireSessionToken();
    const request = Mes5AsBuiltExportRequestSchema.parse({});
    const artifact = await exportMesAsBuilt(
      sessionToken,
      instanceId,
      request,
      idempotencyKey(formData, 'as-built-export'),
    );
    refreshTraveler();
    return successState(
      'Immutable MES5 as-built artifact issued at the server cutoff.',
      artifact.id,
    );
  } catch (error) {
    return errorState(error);
  }
}
