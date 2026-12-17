// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  Mes0BuyoffRole,
  Mes0OperationKind,
  Mes2AssignmentEligibilitySnapshot,
  Mes2AttainQualificationRequest,
  Mes2AuthorizationDecision,
  Mes2AuthorizationPurpose,
  Mes2BindEvidenceRequest,
  Mes2Certification,
  Mes2CompetencyMatrixResponse,
  Mes2CreateCertificationRequest,
  Mes2CreateDelegationRequest,
  Mes2CreateScopeRequest,
  Mes2CreateScopeRevisionRequest,
  Mes2CreateSkillRequest,
  Mes2DeputyDelegation,
  Mes2EligibilityRequest,
  Mes2LifecycleEvent,
  Mes2LifecycleRequest,
  Mes2OperationCompetencyRequirement,
  Mes2PersonQualification,
  Mes2PinOperationRequirementRequest,
  Mes2QualificationEvidence,
  Mes2QualificationScope,
  Mes2QualificationScopeRevision,
  Mes2RevokeDelegationRequest,
  Mes2Skill,
} from '@forgeops/shared';

export const MES_COMPETENCY_STORE = Symbol('MES_COMPETENCY_STORE');

export type MesCompetencyMutationContext = {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
};

export type Mes2PersonCompetencyDetail = {
  personId: string;
  qualifications: Mes2PersonQualification[];
  evidence: Mes2QualificationEvidence[];
  delegations: Mes2DeputyDelegation[];
};

export type Mes2AuthorizeCommand = {
  projectId: string;
  personId: string;
  purpose: Mes2AuthorizationPurpose;
  operationKind: Mes0OperationKind;
  travelerRevisionOperationId?: string;
  operationInstanceId?: string;
  buyoffRole?: Mes0BuyoffRole | null;
  requiredScopeRevisionIds?: string[];
  allowDeputy?: boolean;
  independenceRequired?: boolean;
  priorBuyoffPersonIds?: string[];
  asOf?: string;
  actingAsDeputyForPersonId?: string;
  decisionId: string;
};

export type Mes2ExecutionBoundaryResult =
  { mode: 'MES0_FALLBACK' } | { mode: 'MES2'; decision: Mes2AuthorizationDecision };

export interface MesCompetencyStore {
  listSkills(organizationId: string): Promise<Mes2Skill[]>;
  listCertifications(organizationId: string): Promise<Mes2Certification[]>;
  loadMatrix(
    organizationId: string,
    projectId: string,
    asOf: string,
  ): Promise<Mes2CompetencyMatrixResponse>;
  loadPersonDetail(
    organizationId: string,
    personId: string,
  ): Promise<Mes2PersonCompetencyDetail | null>;
  listOperationRequirements(
    organizationId: string,
    travelerRevisionOperationId: string,
    purpose?: Mes2AuthorizationPurpose,
    buyoffRole?: Mes0BuyoffRole | null,
  ): Promise<Mes2OperationCompetencyRequirement[]>;

  createSkill(
    params: MesCompetencyMutationContext & {
      skillId: string;
      request: Mes2CreateSkillRequest;
    },
  ): Promise<Mes2Skill>;

  createCertification(
    params: MesCompetencyMutationContext & {
      certificationId: string;
      request: Mes2CreateCertificationRequest;
    },
  ): Promise<Mes2Certification>;

  createScope(
    params: MesCompetencyMutationContext & {
      scopeId: string;
      request: Mes2CreateScopeRequest;
    },
  ): Promise<Mes2QualificationScope>;

  createScopeRevision(
    params: MesCompetencyMutationContext & {
      scopeId: string;
      revisionId: string;
      request: Mes2CreateScopeRevisionRequest;
    },
  ): Promise<Mes2QualificationScopeRevision>;

  attainQualification(
    params: MesCompetencyMutationContext & {
      qualificationId: string;
      request: Mes2AttainQualificationRequest;
    },
  ): Promise<Mes2PersonQualification>;

  applyLifecycle(
    params: MesCompetencyMutationContext & {
      qualificationId: string;
      eventId: string;
      request: Mes2LifecycleRequest;
    },
  ): Promise<{ qualification: Mes2PersonQualification; event: Mes2LifecycleEvent }>;

  bindEvidence(
    params: MesCompetencyMutationContext & {
      qualificationId: string;
      evidenceId: string;
      request: Mes2BindEvidenceRequest;
    },
  ): Promise<Mes2QualificationEvidence>;

  createDelegation(
    params: MesCompetencyMutationContext & {
      delegationId: string;
      request: Mes2CreateDelegationRequest;
    },
  ): Promise<Mes2DeputyDelegation>;

  revokeDelegation(
    params: MesCompetencyMutationContext & {
      delegationId: string;
      request: Mes2RevokeDelegationRequest;
    },
  ): Promise<Mes2DeputyDelegation>;

  pinOperationRequirement(
    params: MesCompetencyMutationContext & {
      requirementId: string;
      travelerRevisionOperationId: string;
      request: Mes2PinOperationRequirementRequest;
    },
  ): Promise<Mes2OperationCompetencyRequirement>;

  recordEligibility(
    params: MesCompetencyMutationContext & {
      snapshotId: string;
      request: Mes2EligibilityRequest;
    },
  ): Promise<Mes2AssignmentEligibilitySnapshot>;

  authorize(
    params: MesCompetencyMutationContext & Mes2AuthorizeCommand,
  ): Promise<Mes2AuthorizationDecision>;

  authorizeExecutionBoundary(
    params: MesCompetencyMutationContext & {
      projectId: string;
      personId: string;
      purpose: Extract<Mes2AuthorizationPurpose, 'EXECUTION_START' | 'BUYOFF'>;
      operationKind: Mes0OperationKind;
      travelerRevisionOperationId: string;
      operationInstanceId?: string;
      buyoffRole?: Mes0BuyoffRole | null;
      priorBuyoffPersonIds?: string[];
      asOf?: string;
      actingAsDeputyForPersonId?: string;
      decisionId: string;
    },
  ): Promise<Mes2ExecutionBoundaryResult>;
}
