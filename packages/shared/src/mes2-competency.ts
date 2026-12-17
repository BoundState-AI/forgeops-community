// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  MES0_SYNTHETIC_VISIBILITY,
  Mes0BuyoffRoleSchema,
  Mes0OperationKindSchema,
  type Mes0BuyoffRole,
  type Mes0OperationKind,
  type Mes0Visibility,
} from './mes0';

export const MES2_CONTRACT_VERSION = 'forgeops-mes2-competency/1.0.0' as const;
export const MES2_SYNTHETIC_VISIBILITY: Mes0Visibility = MES0_SYNTHETIC_VISIBILITY;

const UUID = z.uuid();
const NON_BLANK = (max: number) => z.string().trim().min(1).max(max);
const SHA256 = z.string().regex(/^[0-9a-f]{64}$/);
const Instant = z.string().datetime({ offset: true });

export const Mes2FailureCodeSchema = z.enum([
  'SCOPE_MISMATCH',
  'PROJECT_MISMATCH',
  'REVISION_MISMATCH',
  'QUALIFICATION_EXPIRED',
  'QUALIFICATION_NOT_YET_EFFECTIVE',
  'QUALIFICATION_SUSPENDED',
  'QUALIFICATION_REVOKED',
  'QUALIFICATION_STALE',
  'EVIDENCE_MISMATCH',
  'EVIDENCE_REQUIRED',
  'DEPUTY_INVALID',
  'DEPUTY_EXPIRED',
  'DEPUTY_REVOKED',
  'DEPUTY_SCOPE_MISMATCH',
  'REQUIREMENT_UNSATISFIED',
  'UNKNOWN_PERSON',
  'UNKNOWN_REQUIREMENT',
  'INDEPENDENCE_VIOLATION',
  'TENANT_MISMATCH',
  'INDETERMINATE_INPUT',
  'NOT_AUTHORIZED',
]);
export type Mes2FailureCode = z.infer<typeof Mes2FailureCodeSchema>;

export type Mes2Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: Mes2FailureCode; readonly message: string };

function ok<T>(value: T): Mes2Result<T> {
  return { ok: true, value };
}

function fail<T>(code: Mes2FailureCode, message: string): Mes2Result<T> {
  return { ok: false, code, message };
}

export const Mes2QualificationStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED']);
export type Mes2QualificationStatus = z.infer<typeof Mes2QualificationStatusSchema>;

export const Mes2LifecycleActionSchema = z.enum([
  'SUSPEND',
  'REVOKE',
  'REINSTATE',
  'CORRECT_EXPIRY',
]);
export type Mes2LifecycleAction = z.infer<typeof Mes2LifecycleActionSchema>;

export const Mes2AuthorizationPurposeSchema = z.enum([
  'EXECUTION_START',
  'BUYOFF',
  'ASSIGNMENT_PREVIEW',
]);
export type Mes2AuthorizationPurpose = z.infer<typeof Mes2AuthorizationPurposeSchema>;

export const Mes2SkillSchema = z
  .object({
    kind: z.literal('MES2_SKILL'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    displayId: NON_BLANK(80),
    name: NON_BLANK(160),
    description: NON_BLANK(1000),
    visibility: z.unknown(),
    createdAt: Instant,
  })
  .strict();
export type Mes2Skill = z.infer<typeof Mes2SkillSchema>;

export const Mes2CertificationSchema = z
  .object({
    kind: z.literal('MES2_CERTIFICATION'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    displayId: NON_BLANK(80),
    name: NON_BLANK(160),
    issuingBody: NON_BLANK(160),
    description: NON_BLANK(1000),
    visibility: z.unknown(),
    createdAt: Instant,
  })
  .strict();
export type Mes2Certification = z.infer<typeof Mes2CertificationSchema>;

export const Mes2QualificationScopeSchema = z
  .object({
    kind: z.literal('MES2_QUALIFICATION_SCOPE'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    displayId: NON_BLANK(80),
    name: NON_BLANK(160),
    currentRevisionId: UUID.nullable(),
    visibility: z.unknown(),
    createdAt: Instant,
  })
  .strict();
export type Mes2QualificationScope = z.infer<typeof Mes2QualificationScopeSchema>;

export const Mes2QualificationScopeRevisionSchema = z
  .object({
    kind: z.literal('MES2_QUALIFICATION_SCOPE_REVISION'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    scopeId: UUID,
    revisionNumber: z.number().int().positive(),
    operationKinds: z.array(Mes0OperationKindSchema).min(1),
    processFamily: NON_BLANK(120),
    buyoffRoles: z.array(Mes0BuyoffRoleSchema).min(1),
    skillIds: z.array(UUID).default([]),
    certificationIds: z.array(UUID).default([]),
    requiresEvidence: z.boolean(),
    contentDigestSha256: SHA256,
    effectiveAt: Instant,
    supersedesRevisionId: UUID.nullable(),
    visibility: z.unknown(),
    createdAt: Instant,
  })
  .strict();
export type Mes2QualificationScopeRevision = z.infer<typeof Mes2QualificationScopeRevisionSchema>;

export const Mes2PersonQualificationSchema = z
  .object({
    kind: z.literal('MES2_PERSON_QUALIFICATION'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    personId: UUID,
    scopeRevisionId: UUID,
    skillId: UUID.nullable(),
    certificationId: UUID.nullable(),
    status: Mes2QualificationStatusSchema,
    effectiveAt: Instant,
    expiresAt: Instant.nullable(),
    evidenceRequired: z.boolean(),
    evidenceSatisfied: z.boolean(),
    visibility: z.unknown(),
    createdAt: Instant,
  })
  .strict();
export type Mes2PersonQualification = z.infer<typeof Mes2PersonQualificationSchema>;

export const Mes2LifecycleEventSchema = z
  .object({
    kind: z.literal('MES2_QUALIFICATION_LIFECYCLE_EVENT'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    qualificationId: UUID,
    action: Mes2LifecycleActionSchema,
    effectiveAt: Instant,
    rationale: NON_BLANK(2000),
    authorityPersonId: UUID,
    authoritySessionId: UUID,
    correctedExpiresAt: Instant.nullable(),
    createdAt: Instant,
  })
  .strict();
export type Mes2LifecycleEvent = z.infer<typeof Mes2LifecycleEventSchema>;

export const Mes2DeputyDelegationSchema = z
  .object({
    kind: z.literal('MES2_DEPUTY_DELEGATION'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    principalPersonId: UUID,
    deputyPersonId: UUID,
    scopeRevisionId: UUID,
    effectiveAt: Instant,
    expiresAt: Instant.nullable(),
    revokedAt: Instant.nullable(),
    rationale: NON_BLANK(2000),
    createdAt: Instant,
  })
  .strict();
export type Mes2DeputyDelegation = z.infer<typeof Mes2DeputyDelegationSchema>;

export const Mes2QualificationEvidenceSchema = z
  .object({
    kind: z.literal('MES2_QUALIFICATION_EVIDENCE'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    qualificationId: UUID,
    evidenceRecordId: UUID,
    contentDigestSha256: SHA256,
    boundAt: Instant,
    actorPersonId: UUID,
    actorSessionId: UUID,
  })
  .strict();
export type Mes2QualificationEvidence = z.infer<typeof Mes2QualificationEvidenceSchema>;

export const Mes2OperationCompetencyRequirementSchema = z
  .object({
    kind: z.literal('MES2_OPERATION_COMPETENCY_REQUIREMENT'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    travelerRevisionOperationId: UUID,
    operationKind: Mes0OperationKindSchema,
    purpose: Mes2AuthorizationPurposeSchema,
    buyoffRole: Mes0BuyoffRoleSchema.nullable(),
    requiredScopeRevisionIds: z.array(UUID).min(1),
    allowDeputy: z.boolean(),
    independenceRequired: z.boolean(),
    createdAt: Instant,
  })
  .strict();
export type Mes2OperationCompetencyRequirement = z.infer<
  typeof Mes2OperationCompetencyRequirementSchema
>;

export const Mes2AssignmentEligibilitySnapshotSchema = z
  .object({
    kind: z.literal('MES2_ASSIGNMENT_ELIGIBILITY_SNAPSHOT'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    personId: UUID,
    travelerRevisionOperationId: UUID,
    requirementId: UUID,
    asOf: Instant,
    authorized: z.boolean(),
    refusalCode: Mes2FailureCodeSchema.nullable(),
    refusalMessage: NON_BLANK(1000).nullable(),
    qualificationIds: z.array(UUID),
    deputyDelegationId: UUID.nullable(),
    actorPersonId: UUID,
    actorSessionId: UUID,
    createdAt: Instant,
  })
  .strict();
export type Mes2AssignmentEligibilitySnapshot = z.infer<
  typeof Mes2AssignmentEligibilitySnapshotSchema
>;

export const Mes2AuthorizationDecisionSchema = z
  .object({
    kind: z.literal('MES2_AUTHORIZATION_DECISION'),
    contractVersion: z.literal(MES2_CONTRACT_VERSION),
    id: UUID,
    organizationId: UUID,
    projectId: UUID,
    personId: UUID,
    purpose: Mes2AuthorizationPurposeSchema,
    operationKind: Mes0OperationKindSchema,
    travelerRevisionOperationId: UUID.nullable(),
    operationInstanceId: UUID.nullable(),
    buyoffRole: Mes0BuyoffRoleSchema.nullable(),
    asOf: Instant,
    authorized: z.boolean(),
    refusalCode: Mes2FailureCodeSchema.nullable(),
    refusalMessage: NON_BLANK(1000).nullable(),
    qualificationIds: z.array(UUID),
    deputyDelegationId: UUID.nullable(),
    requirementIds: z.array(UUID),
    actorPersonId: UUID,
    actorSessionId: UUID,
    createdAt: Instant,
  })
  .strict();
export type Mes2AuthorizationDecision = z.infer<typeof Mes2AuthorizationDecisionSchema>;

export const Mes2CreateSkillRequestSchema = z
  .object({
    displayId: NON_BLANK(80),
    name: NON_BLANK(160),
    description: NON_BLANK(1000),
  })
  .strict();
export type Mes2CreateSkillRequest = z.infer<typeof Mes2CreateSkillRequestSchema>;

export const Mes2CreateCertificationRequestSchema = z
  .object({
    displayId: NON_BLANK(80),
    name: NON_BLANK(160),
    issuingBody: NON_BLANK(160),
    description: NON_BLANK(1000),
  })
  .strict();
export type Mes2CreateCertificationRequest = z.infer<typeof Mes2CreateCertificationRequestSchema>;

export const Mes2CreateScopeRequestSchema = z
  .object({
    projectId: UUID,
    displayId: NON_BLANK(80),
    name: NON_BLANK(160),
  })
  .strict();
export type Mes2CreateScopeRequest = z.infer<typeof Mes2CreateScopeRequestSchema>;

export const Mes2CreateScopeRevisionRequestSchema = z
  .object({
    operationKinds: z.array(Mes0OperationKindSchema).min(1),
    processFamily: NON_BLANK(120),
    buyoffRoles: z.array(Mes0BuyoffRoleSchema).min(1),
    skillIds: z.array(UUID).default([]),
    certificationIds: z.array(UUID).default([]),
    requiresEvidence: z.boolean().default(true),
    effectiveAt: Instant,
    supersedesRevisionId: UUID.optional(),
  })
  .strict();
export type Mes2CreateScopeRevisionRequest = z.infer<typeof Mes2CreateScopeRevisionRequestSchema>;

export const Mes2AttainQualificationRequestSchema = z
  .object({
    projectId: UUID,
    personId: UUID,
    scopeRevisionId: UUID,
    skillId: UUID.optional(),
    certificationId: UUID.optional(),
    effectiveAt: Instant,
    expiresAt: Instant.nullable().optional(),
    evidenceRequired: z.boolean().default(true),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.expiresAt && Date.parse(request.expiresAt) <= Date.parse(request.effectiveAt)) {
      context.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'Qualification expiry must be later than its effective instant.',
      });
    }
  });
export type Mes2AttainQualificationRequest = z.infer<typeof Mes2AttainQualificationRequestSchema>;

export const Mes2LifecycleRequestSchema = z
  .object({
    action: Mes2LifecycleActionSchema,
    effectiveAt: Instant,
    rationale: NON_BLANK(2000),
    correctedExpiresAt: Instant.optional(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.action === 'CORRECT_EXPIRY' && !request.correctedExpiresAt) {
      context.addIssue({
        code: 'custom',
        path: ['correctedExpiresAt'],
        message: 'Expiry correction requires correctedExpiresAt.',
      });
    }
  });
export type Mes2LifecycleRequest = z.infer<typeof Mes2LifecycleRequestSchema>;

export const Mes2BindEvidenceRequestSchema = z
  .object({
    evidenceRecordId: UUID,
    contentDigestSha256: SHA256,
  })
  .strict();
export type Mes2BindEvidenceRequest = z.infer<typeof Mes2BindEvidenceRequestSchema>;

export const Mes2CreateDelegationRequestSchema = z
  .object({
    projectId: UUID,
    principalPersonId: UUID,
    deputyPersonId: UUID,
    scopeRevisionId: UUID,
    effectiveAt: Instant,
    expiresAt: Instant.nullable().optional(),
    rationale: NON_BLANK(2000),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.principalPersonId === request.deputyPersonId) {
      context.addIssue({
        code: 'custom',
        path: ['deputyPersonId'],
        message: 'A person cannot be their own deputy.',
      });
    }
    if (request.expiresAt && Date.parse(request.expiresAt) <= Date.parse(request.effectiveAt)) {
      context.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'Deputy expiry must be later than its effective instant.',
      });
    }
  });
export type Mes2CreateDelegationRequest = z.infer<typeof Mes2CreateDelegationRequestSchema>;

export const Mes2RevokeDelegationRequestSchema = z
  .object({
    revokedAt: Instant,
    rationale: NON_BLANK(2000),
  })
  .strict();
export type Mes2RevokeDelegationRequest = z.infer<typeof Mes2RevokeDelegationRequestSchema>;

export const Mes2PinOperationRequirementRequestSchema = z
  .object({
    projectId: UUID,
    operationKind: Mes0OperationKindSchema,
    purpose: Mes2AuthorizationPurposeSchema,
    buyoffRole: Mes0BuyoffRoleSchema.nullable().optional(),
    requiredScopeRevisionIds: z.array(UUID).min(1),
    allowDeputy: z.boolean().default(false),
    independenceRequired: z.boolean().default(true),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.purpose === 'BUYOFF' && !request.buyoffRole) {
      context.addIssue({
        code: 'custom',
        path: ['buyoffRole'],
        message: 'Buyoff requirements require a buyoff role.',
      });
    }
    if (request.purpose !== 'BUYOFF' && request.buyoffRole) {
      context.addIssue({
        code: 'custom',
        path: ['buyoffRole'],
        message: 'Only buyoff requirements may name a buyoff role.',
      });
    }
  });
export type Mes2PinOperationRequirementRequest = z.infer<
  typeof Mes2PinOperationRequirementRequestSchema
>;

export const Mes2EligibilityRequestSchema = z
  .object({
    projectId: UUID,
    personId: UUID,
    travelerRevisionOperationId: UUID,
    requirementId: UUID,
    actingAsDeputyForPersonId: UUID.optional(),
  })
  .strict();
export type Mes2EligibilityRequest = z.infer<typeof Mes2EligibilityRequestSchema>;

export const Mes2AuthorizeRequestSchema = z
  .object({
    projectId: UUID,
    personId: UUID,
    purpose: Mes2AuthorizationPurposeSchema,
    operationKind: Mes0OperationKindSchema,
    travelerRevisionOperationId: UUID.optional(),
    operationInstanceId: UUID.optional(),
    buyoffRole: Mes0BuyoffRoleSchema.nullable().optional(),
    requiredScopeRevisionIds: z.array(UUID).optional(),
    allowDeputy: z.boolean().optional(),
    independenceRequired: z.boolean().optional(),
    priorBuyoffPersonIds: z.array(UUID).default([]),
    actingAsDeputyForPersonId: UUID.optional(),
  })
  .strict()
  .superRefine((request, context) => {
    if (request.purpose === 'BUYOFF' && !request.buyoffRole) {
      context.addIssue({
        code: 'custom',
        path: ['buyoffRole'],
        message: 'Buyoff authorization requires a buyoff role.',
      });
    }
    if (request.purpose !== 'BUYOFF' && request.buyoffRole) {
      context.addIssue({
        code: 'custom',
        path: ['buyoffRole'],
        message: 'Only buyoff authorization may name a buyoff role.',
      });
    }
  });
export type Mes2AuthorizeRequest = z.infer<typeof Mes2AuthorizeRequestSchema>;

export type Mes2AuthorizationContext = {
  organizationId: string;
  projectId: string;
  personId: string;
  purpose: Mes2AuthorizationPurpose;
  operationKind: Mes0OperationKind;
  buyoffRole: Mes0BuyoffRole | null;
  asOf: string;
  requirements: readonly Mes2OperationCompetencyRequirement[];
  qualifications: readonly Mes2PersonQualification[];
  scopeRevisions: readonly Mes2QualificationScopeRevision[];
  evidenceByQualificationId: ReadonlyMap<string, readonly Mes2QualificationEvidence[]>;
  delegations: readonly Mes2DeputyDelegation[];
  actingAsDeputyForPersonId?: string | null;
  priorBuyoffPersonIds?: readonly string[];
};

export function evaluateMes2QualificationAt(
  qualification: Mes2PersonQualification,
  asOf: string,
  evidence: readonly Mes2QualificationEvidence[],
): Mes2Result<true> {
  const asOfMs = Date.parse(asOf);
  if (!Number.isFinite(asOfMs)) {
    return fail('INDETERMINATE_INPUT', 'Authorization asOf must be a valid instant.');
  }
  if (qualification.status === 'REVOKED') {
    return fail('QUALIFICATION_REVOKED', 'The qualification has been revoked.');
  }
  if (qualification.status === 'SUSPENDED') {
    return fail('QUALIFICATION_SUSPENDED', 'The qualification is suspended.');
  }
  const effectiveMs = Date.parse(qualification.effectiveAt);
  if (!Number.isFinite(effectiveMs) || asOfMs < effectiveMs) {
    return fail(
      'QUALIFICATION_NOT_YET_EFFECTIVE',
      'The qualification is not yet effective at the authorization time.',
    );
  }
  if (qualification.expiresAt) {
    const expiresMs = Date.parse(qualification.expiresAt);
    if (!Number.isFinite(expiresMs)) {
      return fail('INDETERMINATE_INPUT', 'Qualification expiry is indeterminate.');
    }
    if (asOfMs >= expiresMs) {
      return fail('QUALIFICATION_EXPIRED', 'The qualification expired before authorization.');
    }
  }
  if (qualification.status === 'EXPIRED') {
    return fail('QUALIFICATION_EXPIRED', 'The qualification is marked expired.');
  }
  if (qualification.evidenceRequired) {
    if (!qualification.evidenceSatisfied || evidence.length === 0) {
      return fail('EVIDENCE_REQUIRED', 'The qualification requires bound evidence.');
    }
  }
  return ok(true);
}

export function evaluateMes2DeputyAt(
  delegation: Mes2DeputyDelegation,
  input: {
    organizationId: string;
    projectId: string;
    deputyPersonId: string;
    principalPersonId: string;
    scopeRevisionId: string;
    asOf: string;
  },
): Mes2Result<true> {
  if (delegation.organizationId !== input.organizationId) {
    return fail('TENANT_MISMATCH', 'Deputy delegation organization mismatch.');
  }
  if (delegation.projectId !== input.projectId) {
    return fail('PROJECT_MISMATCH', 'Deputy delegation project mismatch.');
  }
  if (delegation.deputyPersonId !== input.deputyPersonId) {
    return fail('DEPUTY_INVALID', 'Deputy person does not match the delegation.');
  }
  if (delegation.principalPersonId !== input.principalPersonId) {
    return fail('DEPUTY_INVALID', 'Principal person does not match the delegation.');
  }
  if (delegation.scopeRevisionId !== input.scopeRevisionId) {
    return fail('DEPUTY_SCOPE_MISMATCH', 'Deputy scope revision mismatch.');
  }
  if (delegation.revokedAt) {
    const revokedMs = Date.parse(delegation.revokedAt);
    const asOfMs = Date.parse(input.asOf);
    if (Number.isFinite(revokedMs) && Number.isFinite(asOfMs) && asOfMs >= revokedMs) {
      return fail('DEPUTY_REVOKED', 'The deputy delegation has been revoked.');
    }
  }
  const asOfMs = Date.parse(input.asOf);
  const effectiveMs = Date.parse(delegation.effectiveAt);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(effectiveMs) || asOfMs < effectiveMs) {
    return fail('DEPUTY_INVALID', 'The deputy delegation is not yet effective.');
  }
  if (delegation.expiresAt) {
    const expiresMs = Date.parse(delegation.expiresAt);
    if (!Number.isFinite(expiresMs) || asOfMs >= expiresMs) {
      return fail('DEPUTY_EXPIRED', 'The deputy delegation has expired.');
    }
  }
  return ok(true);
}

function scopeRevisionMatches(
  revision: Mes2QualificationScopeRevision,
  operationKind: Mes0OperationKind,
  buyoffRole: Mes0BuyoffRole | null,
  purpose: Mes2AuthorizationPurpose,
  asOf: string,
): boolean {
  const effectiveMs = Date.parse(revision.effectiveAt);
  const asOfMs = Date.parse(asOf);
  if (!Number.isFinite(effectiveMs) || !Number.isFinite(asOfMs) || asOfMs < effectiveMs) {
    return false;
  }
  if (!revision.operationKinds.includes(operationKind)) return false;
  if (purpose === 'BUYOFF') {
    if (!buyoffRole) return false;
    return revision.buyoffRoles.includes(buyoffRole);
  }
  return true;
}

export function evaluateMes2Authorization(context: Mes2AuthorizationContext): Mes2Result<{
  qualificationIds: string[];
  deputyDelegationId: string | null;
  requirementIds: string[];
}> {
  if (!context.organizationId || !context.projectId || !context.personId) {
    return fail('INDETERMINATE_INPUT', 'Authorization requires tenant, project, and person.');
  }

  const requirements = context.requirements.filter((requirement) => {
    if (requirement.organizationId !== context.organizationId) return false;
    if (requirement.projectId !== context.projectId) return false;
    if (requirement.operationKind !== context.operationKind) return false;
    if (requirement.purpose !== context.purpose) return false;
    if (context.purpose === 'BUYOFF') {
      return requirement.buyoffRole === context.buyoffRole;
    }
    return true;
  });

  if (requirements.length === 0) {
    return fail(
      'UNKNOWN_REQUIREMENT',
      'No competency requirement is pinned for this authorization boundary.',
    );
  }

  if (
    context.purpose === 'BUYOFF' &&
    context.requirements.some((requirement) => requirement.independenceRequired) &&
    (context.priorBuyoffPersonIds ?? []).includes(context.personId)
  ) {
    return fail(
      'INDEPENDENCE_VIOLATION',
      'The same person cannot satisfy an independent buyoff role on this operation.',
    );
  }

  const matchedQualificationIds: string[] = [];
  const matchedRequirementIds: string[] = [];
  let deputyDelegationId: string | null = null;
  const actingAsDeputy = Boolean(
    context.actingAsDeputyForPersonId && context.actingAsDeputyForPersonId !== context.personId,
  );

  if (
    actingAsDeputy &&
    new Set(requirements.flatMap((requirement) => requirement.requiredScopeRevisionIds)).size > 1
  ) {
    return fail(
      'DEPUTY_INVALID',
      'One deputy authorization cannot span multiple qualification scope revisions.',
    );
  }

  for (const requirement of requirements) {
    matchedRequirementIds.push(requirement.id);
    for (const scopeRevisionId of requirement.requiredScopeRevisionIds) {
      const revision = context.scopeRevisions.find(
        (candidate) =>
          candidate.id === scopeRevisionId &&
          candidate.organizationId === context.organizationId &&
          candidate.projectId === context.projectId,
      );
      if (!revision) {
        return fail('REVISION_MISMATCH', `Required scope revision ${scopeRevisionId} is unknown.`);
      }
      if (
        !scopeRevisionMatches(
          revision,
          context.operationKind,
          context.buyoffRole,
          context.purpose,
          context.asOf,
        )
      ) {
        return fail(
          'SCOPE_MISMATCH',
          'The qualification scope revision does not cover this operation or buyoff role.',
        );
      }

      const principalPersonId = context.actingAsDeputyForPersonId ?? context.personId;

      if (actingAsDeputy) {
        if (!requirement.allowDeputy) {
          return fail('DEPUTY_INVALID', 'This requirement does not allow deputy authorization.');
        }
        const delegation = context.delegations.find(
          (candidate) =>
            candidate.deputyPersonId === context.personId &&
            candidate.principalPersonId === principalPersonId &&
            candidate.scopeRevisionId === scopeRevisionId,
        );
        if (!delegation) {
          return fail('DEPUTY_INVALID', 'No valid deputy delegation covers this authorization.');
        }
        const deputy = evaluateMes2DeputyAt(delegation, {
          organizationId: context.organizationId,
          projectId: context.projectId,
          deputyPersonId: context.personId,
          principalPersonId,
          scopeRevisionId,
          asOf: context.asOf,
        });
        if (!deputy.ok) return deputy;
        deputyDelegationId = delegation.id;
      }

      const qualification = context.qualifications.find(
        (candidate) =>
          candidate.personId === principalPersonId &&
          candidate.scopeRevisionId === scopeRevisionId &&
          candidate.organizationId === context.organizationId &&
          candidate.projectId === context.projectId,
      );
      if (!qualification) {
        return fail(
          'REQUIREMENT_UNSATISFIED',
          'No matching person qualification covers the required scope revision.',
        );
      }
      if (
        revision.skillIds.length > 0 &&
        (!qualification.skillId || !revision.skillIds.includes(qualification.skillId))
      ) {
        return fail(
          'REQUIREMENT_UNSATISFIED',
          'The qualification does not carry a skill required by the scope revision.',
        );
      }
      if (
        revision.certificationIds.length > 0 &&
        (!qualification.certificationId ||
          !revision.certificationIds.includes(qualification.certificationId))
      ) {
        return fail(
          'REQUIREMENT_UNSATISFIED',
          'The qualification does not carry a certification required by the scope revision.',
        );
      }
      if (revision.requiresEvidence && !qualification.evidenceRequired) {
        return fail(
          'EVIDENCE_REQUIRED',
          'The qualification cannot weaken the scope revision evidence requirement.',
        );
      }
      const evidence = context.evidenceByQualificationId.get(qualification.id) ?? [];
      const validity = evaluateMes2QualificationAt(qualification, context.asOf, evidence);
      if (!validity.ok) return validity;

      if (qualification.evidenceRequired) {
        const digestMismatch = evidence.some(
          (row) => !SHA256.safeParse(row.contentDigestSha256).success,
        );
        if (digestMismatch) {
          return fail('EVIDENCE_MISMATCH', 'Bound evidence digest is malformed.');
        }
      }

      matchedQualificationIds.push(qualification.id);
    }
  }

  return ok({
    qualificationIds: [...new Set(matchedQualificationIds)],
    deputyDelegationId,
    requirementIds: matchedRequirementIds,
  });
}

export type Mes2MatrixRow = {
  personId: string;
  scopeRevisionId: string;
  status: Mes2QualificationStatus;
  expiresAt: string | null;
  blocked: boolean;
  blockReason: Mes2FailureCode | null;
};

export function deriveMes2CompetencyMatrix(input: {
  asOf: string;
  qualifications: readonly Mes2PersonQualification[];
  evidenceByQualificationId: ReadonlyMap<string, readonly Mes2QualificationEvidence[]>;
}): Mes2MatrixRow[] {
  return input.qualifications.map((qualification) => {
    const evidence = input.evidenceByQualificationId.get(qualification.id) ?? [];
    const validity = evaluateMes2QualificationAt(qualification, input.asOf, evidence);
    return {
      personId: qualification.personId,
      scopeRevisionId: qualification.scopeRevisionId,
      status: qualification.status,
      expiresAt: qualification.expiresAt,
      blocked: !validity.ok,
      blockReason: validity.ok ? null : validity.code,
    };
  });
}

export function applyMes2LifecycleStatus(
  current: Mes2QualificationStatus,
  action: Mes2LifecycleAction,
): Mes2Result<Mes2QualificationStatus> {
  switch (action) {
    case 'SUSPEND':
      if (current !== 'ACTIVE') {
        return fail('NOT_AUTHORIZED', 'Only active qualifications can be suspended.');
      }
      return ok('SUSPENDED');
    case 'REVOKE':
      if (current === 'REVOKED') {
        return fail('NOT_AUTHORIZED', 'The qualification is already revoked.');
      }
      return ok('REVOKED');
    case 'REINSTATE':
      if (current !== 'SUSPENDED') {
        return fail('NOT_AUTHORIZED', 'Only suspended qualifications can be reinstated.');
      }
      return ok('ACTIVE');
    case 'CORRECT_EXPIRY':
      if (current === 'REVOKED') {
        return fail('NOT_AUTHORIZED', 'Revoked qualifications cannot receive expiry corrections.');
      }
      return ok(current === 'EXPIRED' ? 'ACTIVE' : current);
    default:
      return fail('INDETERMINATE_INPUT', 'Unknown lifecycle action.');
  }
}

export const Mes2CompetencyMatrixResponseSchema = z
  .object({
    asOf: Instant,
    rows: z.array(
      z
        .object({
          personId: UUID,
          scopeRevisionId: UUID,
          status: Mes2QualificationStatusSchema,
          expiresAt: Instant.nullable(),
          blocked: z.boolean(),
          blockReason: Mes2FailureCodeSchema.nullable(),
        })
        .strict(),
    ),
  })
  .strict();
export type Mes2CompetencyMatrixResponse = z.infer<typeof Mes2CompetencyMatrixResponseSchema>;
