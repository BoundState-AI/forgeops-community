// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'server-only';

import {
  Mes2AssignmentEligibilitySnapshotSchema,
  Mes2AttainQualificationRequestSchema,
  Mes2AuthorizationDecisionSchema,
  Mes2AuthorizeRequestSchema,
  Mes2CertificationSchema,
  Mes2CompetencyMatrixResponseSchema,
  Mes2CreateCertificationRequestSchema,
  Mes2CreateDelegationRequestSchema,
  Mes2CreateSkillRequestSchema,
  Mes2DeputyDelegationSchema,
  Mes2EligibilityRequestSchema,
  Mes2LifecycleEventSchema,
  Mes2LifecycleRequestSchema,
  Mes2PersonQualificationSchema,
  Mes2QualificationEvidenceSchema,
  Mes2SkillSchema,
  Mes2aAdapterObservationSchema,
  Mes2aEquipmentAssetSchema,
  Mes2aEvaluateReadinessRequestSchema,
  Mes2aFixtureAssetSchema,
  Mes2aGunAssetSchema,
  Mes2aMetrologyAssetSchema,
  Mes2aMethodRevisionSchema,
  Mes2aNozzleAssetSchema,
  Mes2aObserveAdapterRequestSchema,
  Mes2aOperationReadinessSchema,
  Mes2aQualityHoldSchema,
  Mes2aToolingAssetSchema,
  Mes3TravelerInstanceSchema,
  Mes3TravelerRevisionBindingSchema,
  Mes3TravelerRevisionSchema,
  Mes3ErpWorkOrderAssociationSchema,
  Mes3ErpWorkOrderObservationSchema,
  Mes3SupersessionDispositionSchema,
  Mes4aCaptureActualRequestSchema,
  Mes4aExecutionDetailSchema,
  Mes4aRecordBuyoffRequestSchema,
  Mes4aStartOperationRequestSchema,
  Mes4aTransitionOperationRequestSchema,
  Mes4bBoardProposalRequestSchema,
  Mes4bBoardVoteRequestSchema,
  Mes4bClosureRequestSchema,
  Mes4bContainmentRequestSchema,
  Mes4bDispositionOperationRequestSchema,
  Mes4bNcrDetailSchema,
  Mes4bNcrStateSchema,
  Mes4bRaiseRequestSchema,
  Mes4bReopenVoidRequestSchema,
  Mes4bScopeRequestSchema,
  Mes5AcceptanceRequestSchema,
  Mes5AcceptanceResultSchema,
  Mes5AsBuiltExportRequestSchema,
  Mes5AsBuiltManifestSchema,
  Mes5GenealogyCommandSchema,
  Mes5IdentityCreateRequestSchema,
  Mes5IdentitySchema,
  Mes5PersistedGenealogyEdgeSchema,
  type Mes2AttainQualificationRequest,
  type Mes2AuthorizeRequest,
  type Mes2CreateCertificationRequest,
  type Mes2CreateDelegationRequest,
  type Mes2CreateSkillRequest,
  type Mes2EligibilityRequest,
  type Mes2LifecycleRequest,
  type Mes2aEvaluateReadinessRequest,
  type Mes2aObserveAdapterRequest,
  type Mes4aCaptureActualRequest,
  type Mes4aRecordBuyoffRequest,
  type Mes4aStartOperationRequest,
  type Mes4aTransitionOperationRequest,
  type Mes4bBoardProposalRequest,
  type Mes4bBoardVoteRequest,
  type Mes4bClosureRequest,
  type Mes4bContainmentRequest,
  type Mes4bDispositionOperationRequest,
  type Mes4bRaiseRequest,
  type Mes4bReopenVoidRequest,
  type Mes4bScopeRequest,
  type Mes5AcceptanceRequest,
  type Mes5AsBuiltExportRequest,
  type Mes5GenealogyCommand,
  type Mes5IdentityCreateRequest,
} from '@forgeops/shared';
import { z } from 'zod';

import { apiRequest } from './forgeops-api';

export {
  createReceipt,
  createScope,
  createSupplier,
  getReceipt,
  getSupplier,
  listReceipts,
  listSuppliers,
  observePo,
  placeHold,
  recordInspection,
  releaseReceipt,
  reviewCertificate,
  supplierStatus,
  transitionSupplier,
  Mes1SupplierDetailSchema,
  type Mes1SupplierDetail,
} from './mes1-api';

const MesTravelerInstanceDetailSchema = z.object({
  instance: Mes3TravelerInstanceSchema,
  currentBinding: Mes3TravelerRevisionBindingSchema,
  boundRevision: Mes3TravelerRevisionSchema,
  erpAssociation: Mes3ErpWorkOrderAssociationSchema.nullable(),
  associatedObservation: Mes3ErpWorkOrderObservationSchema.nullable(),
  revisionBindings: z.array(Mes3TravelerRevisionBindingSchema),
  erpObservations: z.array(Mes3ErpWorkOrderObservationSchema),
  dispositions: z.array(Mes3SupersessionDispositionSchema),
});

export type MesTravelerInstanceDetail = z.infer<typeof MesTravelerInstanceDetailSchema>;

export const Mes5GenealogyDetailSchema = z.object({
  identities: z.array(Mes5IdentitySchema),
  edges: z.array(Mes5PersistedGenealogyEdgeSchema),
});
export type Mes5GenealogyDetail = z.infer<typeof Mes5GenealogyDetailSchema>;

const Mes4bAcceptanceGateSchema = z.union([
  z.object({ accepted: z.literal(true) }),
  z.object({ accepted: z.literal(false), code: z.string(), message: z.string() }),
]);
export type Mes4bAcceptanceGate = z.infer<typeof Mes4bAcceptanceGateSchema>;

const Mes4bTransitionRequestSchema = z.object({
  toState: Mes4bNcrStateSchema,
  authority: z.string().trim().min(1).max(500).nullable().optional(),
  rationale: z.string().trim().min(1).max(2000).nullable().optional(),
});

const Mes5ArtifactResponseSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  travelerInstanceId: z.uuid(),
  cutoff: z.iso.datetime(),
  manifest: Mes5AsBuiltManifestSchema,
  content: z.string(),
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
  inputSnapshot: z.record(z.string(), z.unknown()),
  inputSnapshotSha256: z.string().regex(/^[0-9a-f]{64}$/),
  marking: z.unknown(),
  generatorVersion: z.string(),
  issuedByPersonId: z.uuid(),
  issuedBySessionId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type Mes5ArtifactResponse = z.infer<typeof Mes5ArtifactResponseSchema>;

export type MesExecutionRead = z.infer<typeof Mes4aExecutionDetailSchema>;
export type MesNcrRead = z.infer<typeof Mes4bNcrDetailSchema>;

function pathSegment(value: string): string {
  return encodeURIComponent(value);
}

function withProject(path: string, projectId?: string): string {
  return projectId === undefined ? path : `${path}?projectId=${pathSegment(projectId)}`;
}

export async function fetchMesTravelerInstances(
  sessionToken: string,
  projectId?: string,
): Promise<z.infer<typeof Mes3TravelerInstanceSchema>[]> {
  return z
    .array(Mes3TravelerInstanceSchema)
    .parse(await apiRequest(withProject('/mes/instances', projectId), sessionToken));
}

export async function fetchMesTravelerInstance(
  sessionToken: string,
  instanceId: string,
): Promise<MesTravelerInstanceDetail> {
  return MesTravelerInstanceDetailSchema.parse(
    await apiRequest(`/mes/instances/${pathSegment(instanceId)}`, sessionToken),
  );
}

export async function fetchMesExecution(
  sessionToken: string,
  instanceId: string,
): Promise<MesExecutionRead[]> {
  return z
    .array(Mes4aExecutionDetailSchema)
    .parse(await apiRequest(`/mes/instances/${pathSegment(instanceId)}/execution`, sessionToken));
}

export async function fetchMesOperationExecution(
  sessionToken: string,
  operationInstanceId: string,
): Promise<MesExecutionRead> {
  return Mes4aExecutionDetailSchema.parse(
    await apiRequest(`/mes/operations/${pathSegment(operationInstanceId)}/execution`, sessionToken),
  );
}

export async function fetchMesNcrs(
  sessionToken: string,
  projectId?: string,
): Promise<MesNcrRead[]> {
  return z
    .array(Mes4bNcrDetailSchema)
    .parse(await apiRequest(withProject('/mes/ncrs', projectId), sessionToken));
}

export async function fetchMesNcr(sessionToken: string, ncrId: string): Promise<MesNcrRead> {
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}`, sessionToken),
  );
}

export async function fetchMesNcrAcceptance(
  sessionToken: string,
  instanceId: string,
): Promise<Mes4bAcceptanceGate> {
  return Mes4bAcceptanceGateSchema.parse(
    await apiRequest(`/mes/instances/${pathSegment(instanceId)}/acceptance`, sessionToken),
  );
}

export async function fetchMesGenealogy(
  sessionToken: string,
  instanceId: string,
): Promise<Mes5GenealogyDetail> {
  return Mes5GenealogyDetailSchema.parse(
    await apiRequest(`/mes/instances/${pathSegment(instanceId)}/genealogy`, sessionToken),
  );
}

export async function fetchMesLatestAsBuilt(
  sessionToken: string,
  instanceId: string,
): Promise<Mes5ArtifactResponse | null> {
  try {
    return Mes5ArtifactResponseSchema.parse(
      await apiRequest(`/mes/instances/${pathSegment(instanceId)}/as-built`, sessionToken),
    );
  } catch (error) {
    if (
      error instanceof Error &&
      'status' in error &&
      (error as { status?: unknown }).status === 404
    ) {
      return null;
    }
    throw error;
  }
}

export async function fetchMesAsBuiltArtifact(
  sessionToken: string,
  artifactId: string,
): Promise<Mes5ArtifactResponse> {
  return Mes5ArtifactResponseSchema.parse(
    await apiRequest(`/mes/as-built/artifacts/${pathSegment(artifactId)}`, sessionToken),
  );
}

export async function startMesOperation(
  sessionToken: string,
  instanceId: string,
  sequence: number,
  request: Mes4aStartOperationRequest,
  idempotencyKey: string,
): Promise<MesExecutionRead> {
  const parsed = Mes4aStartOperationRequestSchema.parse(request);
  return Mes4aExecutionDetailSchema.parse(
    await apiRequest(
      `/mes/instances/${pathSegment(instanceId)}/operations/${sequence}/start`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function transitionMesOperation(
  sessionToken: string,
  operationInstanceId: string,
  request: Mes4aTransitionOperationRequest,
  idempotencyKey: string,
): Promise<MesExecutionRead> {
  const parsed = Mes4aTransitionOperationRequestSchema.parse(request);
  return Mes4aExecutionDetailSchema.parse(
    await apiRequest(
      `/mes/operations/${pathSegment(operationInstanceId)}/transitions`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function captureMesActual(
  sessionToken: string,
  operationInstanceId: string,
  request: Mes4aCaptureActualRequest,
  idempotencyKey: string,
): Promise<MesExecutionRead> {
  const parsed = Mes4aCaptureActualRequestSchema.parse(request);
  return Mes4aExecutionDetailSchema.parse(
    await apiRequest(`/mes/operations/${pathSegment(operationInstanceId)}/actuals`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function recordMesBuyoff(
  sessionToken: string,
  operationInstanceId: string,
  request: Mes4aRecordBuyoffRequest,
  idempotencyKey: string,
): Promise<MesExecutionRead> {
  const parsed = Mes4aRecordBuyoffRequestSchema.parse(request);
  return Mes4aExecutionDetailSchema.parse(
    await apiRequest(`/mes/operations/${pathSegment(operationInstanceId)}/buyoffs`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function raiseMesNcr(
  sessionToken: string,
  operationInstanceId: string,
  request: Mes4bRaiseRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bRaiseRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/operations/${pathSegment(operationInstanceId)}/ncrs`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function updateMesNcrContainment(
  sessionToken: string,
  ncrId: string,
  request: Mes4bContainmentRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bContainmentRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/containment`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function updateMesNcrScope(
  sessionToken: string,
  ncrId: string,
  request: Mes4bScopeRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bScopeRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/scope`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function recordMesNcrDecision(
  sessionToken: string,
  ncrId: string,
  request: Mes4bBoardProposalRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bBoardProposalRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/decision`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function recordMesNcrVote(
  sessionToken: string,
  ncrId: string,
  proposalId: string,
  request: Mes4bBoardVoteRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bBoardVoteRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(
      `/mes/ncrs/${pathSegment(ncrId)}/board-proposals/${pathSegment(proposalId)}/votes`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function appendMesDispositionOperation(
  sessionToken: string,
  ncrId: string,
  request: Mes4bDispositionOperationRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bDispositionOperationRequestSchema.parse(request);
  return z
    .object({ ncr: Mes4bNcrDetailSchema, operation: Mes4aExecutionDetailSchema })
    .strict()
    .parse(
      await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/disposition-operations`, sessionToken, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify(parsed),
      }),
    ).ncr;
}

export async function transitionMesNcr(
  sessionToken: string,
  ncrId: string,
  request: {
    toState: 'CONTAINED' | 'INVESTIGATING' | 'DISPOSITIONED' | 'VERIFIED';
    authority?: string | null;
    rationale?: string | null;
  },
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bTransitionRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/transitions`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function closeMesNcr(
  sessionToken: string,
  ncrId: string,
  request: Mes4bClosureRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bClosureRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/close`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function reopenMesNcr(
  sessionToken: string,
  ncrId: string,
  request: Mes4bReopenVoidRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bReopenVoidRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/reopen`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function voidMesNcr(
  sessionToken: string,
  ncrId: string,
  request: Mes4bReopenVoidRequest,
  idempotencyKey: string,
): Promise<MesNcrRead> {
  const parsed = Mes4bReopenVoidRequestSchema.parse(request);
  return Mes4bNcrDetailSchema.parse(
    await apiRequest(`/mes/ncrs/${pathSegment(ncrId)}/void`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function registerMesIdentity(
  sessionToken: string,
  projectId: string,
  request: Mes5IdentityCreateRequest,
  idempotencyKey: string,
) {
  const parsed = Mes5IdentityCreateRequestSchema.parse(request);
  return Mes5IdentitySchema.parse(
    await apiRequest(`/mes/projects/${pathSegment(projectId)}/genealogy/identities`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function appendMesGenealogy(
  sessionToken: string,
  projectId: string,
  request: Mes5GenealogyCommand,
  idempotencyKey: string,
): Promise<Mes5GenealogyDetail> {
  const parsed = Mes5GenealogyCommandSchema.parse(request);
  return Mes5GenealogyDetailSchema.parse(
    await apiRequest(`/mes/projects/${pathSegment(projectId)}/genealogy/edges`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function evaluateMesAcceptance(
  sessionToken: string,
  instanceId: string,
  request: Mes5AcceptanceRequest,
  idempotencyKey: string,
) {
  const parsed = Mes5AcceptanceRequestSchema.parse(request);
  return Mes5AcceptanceResultSchema.parse(
    await apiRequest(
      `/mes/instances/${pathSegment(instanceId)}/acceptance/evaluate`,
      sessionToken,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        body: JSON.stringify(parsed),
      },
    ),
  );
}

export async function exportMesAsBuilt(
  sessionToken: string,
  instanceId: string,
  request: Mes5AsBuiltExportRequest,
  idempotencyKey: string,
): Promise<Mes5ArtifactResponse> {
  const parsed = Mes5AsBuiltExportRequestSchema.parse(request);
  return Mes5ArtifactResponseSchema.parse(
    await apiRequest(`/mes/instances/${pathSegment(instanceId)}/as-built/export`, sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

const Mes2PersonCompetencyDetailSchema = z
  .object({
    personId: z.uuid(),
    qualifications: z.array(Mes2PersonQualificationSchema),
    evidence: z.array(Mes2QualificationEvidenceSchema),
    delegations: z.array(Mes2DeputyDelegationSchema),
  })
  .strict();
export type Mes2PersonCompetencyDetail = z.infer<typeof Mes2PersonCompetencyDetailSchema>;

export type Mes2CompetencyMatrix = z.infer<typeof Mes2CompetencyMatrixResponseSchema>;
export type Mes2AuthorizationDecision = z.infer<typeof Mes2AuthorizationDecisionSchema>;
export type Mes2Skill = z.infer<typeof Mes2SkillSchema>;
export type Mes2Certification = z.infer<typeof Mes2CertificationSchema>;

export async function listMes2Skills(sessionToken: string): Promise<Mes2Skill[]> {
  return z.array(Mes2SkillSchema).parse(await apiRequest('/mes/competency/skills', sessionToken));
}

export async function createMes2Skill(
  sessionToken: string,
  request: Mes2CreateSkillRequest,
  idempotencyKey: string,
): Promise<Mes2Skill> {
  const parsed = Mes2CreateSkillRequestSchema.parse(request);
  return Mes2SkillSchema.parse(
    await apiRequest('/mes/competency/skills', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function listMes2Certifications(sessionToken: string): Promise<Mes2Certification[]> {
  return z
    .array(Mes2CertificationSchema)
    .parse(await apiRequest('/mes/competency/certifications', sessionToken));
}

export async function createMes2Certification(
  sessionToken: string,
  request: Mes2CreateCertificationRequest,
  idempotencyKey: string,
): Promise<Mes2Certification> {
  const parsed = Mes2CreateCertificationRequestSchema.parse(request);
  return Mes2CertificationSchema.parse(
    await apiRequest('/mes/competency/certifications', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function fetchMes2CompetencyMatrix(
  sessionToken: string,
  projectId: string,
): Promise<Mes2CompetencyMatrix> {
  return Mes2CompetencyMatrixResponseSchema.parse(
    await apiRequest(withProject('/mes/competency/matrix', projectId), sessionToken),
  );
}

export async function fetchMes2PersonCompetency(
  sessionToken: string,
  personId: string,
): Promise<Mes2PersonCompetencyDetail> {
  return Mes2PersonCompetencyDetailSchema.parse(
    await apiRequest(`/mes/competency/people/${pathSegment(personId)}`, sessionToken),
  );
}

export async function authorizeMes2Competency(
  sessionToken: string,
  request: Mes2AuthorizeRequest,
  idempotencyKey: string,
): Promise<Mes2AuthorizationDecision> {
  const parsed = Mes2AuthorizeRequestSchema.parse(request);
  return Mes2AuthorizationDecisionSchema.parse(
    await apiRequest('/mes/competency/authorize', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function attainMes2Qualification(
  sessionToken: string,
  request: Mes2AttainQualificationRequest,
  idempotencyKey: string,
) {
  const parsed = Mes2AttainQualificationRequestSchema.parse(request);
  return Mes2PersonQualificationSchema.parse(
    await apiRequest('/mes/competency/qualifications', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function applyMes2QualificationLifecycle(
  sessionToken: string,
  qualificationId: string,
  request: Mes2LifecycleRequest,
  idempotencyKey: string,
) {
  const parsed = Mes2LifecycleRequestSchema.parse(request);
  return z
    .object({
      qualification: Mes2PersonQualificationSchema,
      event: Mes2LifecycleEventSchema,
    })
    .strict()
    .parse(
      await apiRequest(
        `/mes/competency/qualifications/${pathSegment(qualificationId)}/lifecycle`,
        sessionToken,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
          body: JSON.stringify(parsed),
        },
      ),
    ).qualification;
}

export async function createMes2Delegation(
  sessionToken: string,
  request: Mes2CreateDelegationRequest,
  idempotencyKey: string,
) {
  const parsed = Mes2CreateDelegationRequestSchema.parse(request);
  return Mes2DeputyDelegationSchema.parse(
    await apiRequest('/mes/competency/delegations', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function recordMes2AssignmentEligibility(
  sessionToken: string,
  request: Mes2EligibilityRequest,
  idempotencyKey: string,
) {
  const parsed = Mes2EligibilityRequestSchema.parse(request);
  return Mes2AssignmentEligibilitySnapshotSchema.parse(
    await apiRequest('/mes/competency/assignments/eligibility', sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

/** Project-scoped MES2A asset roster returned by GET /mes/equipment/assets. */
export const Mes2aAssetRosterSchema = z
  .object({
    equipment: z.array(Mes2aEquipmentAssetSchema),
    guns: z.array(Mes2aGunAssetSchema),
    nozzles: z.array(Mes2aNozzleAssetSchema),
    fixtures: z.array(Mes2aFixtureAssetSchema),
    tooling: z.array(Mes2aToolingAssetSchema),
    metrology: z.array(Mes2aMetrologyAssetSchema),
    methods: z.array(Mes2aMethodRevisionSchema),
    openHolds: z.array(Mes2aQualityHoldSchema),
    adapterObservations: z.array(Mes2aAdapterObservationSchema),
  })
  .strict();
export type Mes2aAssetRoster = z.infer<typeof Mes2aAssetRosterSchema>;

export const Mes2aAssetDetailSchema = z.discriminatedUnion('kind', [
  Mes2aEquipmentAssetSchema,
  Mes2aGunAssetSchema,
  Mes2aNozzleAssetSchema,
  Mes2aFixtureAssetSchema,
  Mes2aToolingAssetSchema,
  Mes2aMetrologyAssetSchema,
]);
export type Mes2aAssetDetail = z.infer<typeof Mes2aAssetDetailSchema>;

export async function listMes2aAssets(
  sessionToken: string,
  projectId: string,
): Promise<Mes2aAssetRoster> {
  return Mes2aAssetRosterSchema.parse(
    await apiRequest(withProject('/mes/equipment/assets', projectId), sessionToken),
  );
}

export async function getMes2aAsset(
  sessionToken: string,
  assetId: string,
): Promise<Mes2aAssetDetail> {
  return Mes2aAssetDetailSchema.parse(
    await apiRequest(`/mes/equipment/assets/${pathSegment(assetId)}`, sessionToken),
  );
}

export async function evaluateMes2aReadiness(
  sessionToken: string,
  projectId: string,
  body: Mes2aEvaluateReadinessRequest,
  idempotencyKey: string,
) {
  const parsed = Mes2aEvaluateReadinessRequestSchema.parse(body);
  return Mes2aOperationReadinessSchema.parse(
    await apiRequest(withProject('/mes/equipment/readiness/evaluate', projectId), sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function observeMes2aAdapter(
  sessionToken: string,
  projectId: string,
  body: Mes2aObserveAdapterRequest,
  idempotencyKey: string,
) {
  const parsed = Mes2aObserveAdapterRequestSchema.parse(body);
  return Mes2aAdapterObservationSchema.parse(
    await apiRequest(withProject('/mes/equipment/adapters/observe', projectId), sessionToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
      body: JSON.stringify(parsed),
    }),
  );
}

export async function getMes2aReadiness(sessionToken: string, id: string) {
  return Mes2aOperationReadinessSchema.parse(
    await apiRequest(`/mes/equipment/readiness/${pathSegment(id)}`, sessionToken),
  );
}
