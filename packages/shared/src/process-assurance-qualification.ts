// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  ApprovalDecisionSchema,
  AuthoritySeatKeySchema,
  DataClassificationSchema,
  GateEvaluationResultSchema,
  GateStatusSchema,
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  ProcessAssuranceAiRoleSchema,
  ProcessAssuranceGapOriginSchema,
  ProcessAssuranceGapStateSchema,
  ProcessAssuranceGapWorkItemSchema,
  ProcessAssuranceValiditySchema,
  hashCanonicalJson,
} from './process-assurance';

const FrozenText = (max: number) => z.string().trim().min(1).max(max);
const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const UniqueSeatArray = z
  .array(AuthoritySeatKeySchema)
  .min(1)
  .refine((seats) => new Set(seats).size === seats.length, {
    message: 'Qualification authority seats must be unique.',
  });

export const QUALIFICATION_GENERATOR_VERSION = 'forgeops-cs5-qualification/1.0.0';
export const QUALIFICATION_DEFINITION_VERSION = 'forgeops-cs5-qualification-definition/1.0.0';

export const QUALIFICATION_EVIDENCE_RECORD_KINDS = {
  POWDER: 'CS5_POWDER_EVIDENCE',
  PROCESS: 'CS5_PROCESS_EVIDENCE',
  COUPON: 'CS5_COUPON_EVIDENCE',
  NDT: 'CS5_NDT_EVIDENCE',
  DESTRUCTIVE: 'CS5_DESTRUCTIVE_EVIDENCE',
  APPLICATION: 'CS5_APPLICATION_EVIDENCE',
} as const;

export const QUALIFICATION_EVIDENCE_SOURCE_TYPES = [
  'EvidenceRecord',
  'FeedstockPassport',
  'ProcessEnvelope',
  'EquipmentConfiguration',
  'ProcessConfiguration',
  'Coupon',
  'TestResult',
  'GateEvaluation',
] as const;
export const QualificationEvidenceSourceTypeSchema = z.enum(QUALIFICATION_EVIDENCE_SOURCE_TYPES);
export type QualificationEvidenceSourceType = z.infer<typeof QualificationEvidenceSourceTypeSchema>;

export const QualificationDomainSchema = z.enum(['POWDER', 'PROCESS', 'APPLICATION']);
export type QualificationDomain = z.infer<typeof QualificationDomainSchema>;

export const QualificationEvidenceClassSchema = z.enum([
  'POWDER',
  'PROCESS',
  'COUPON',
  'NDT',
  'DESTRUCTIVE',
  'APPLICATION',
]);
export type QualificationEvidenceClass = z.infer<typeof QualificationEvidenceClassSchema>;

/**
 * Classification persisted on an EvidenceRecord's dataReference. Qualification
 * callers may select a record, but they cannot relabel or self-accept it.
 */
export const QualificationEvidenceRecordMetadataSchema = z
  .object({
    evidenceClass: QualificationEvidenceClassSchema,
    representative: z.boolean(),
    dataClassification: DataClassificationSchema,
  })
  .strict();
export type QualificationEvidenceRecordMetadata = z.infer<
  typeof QualificationEvidenceRecordMetadataSchema
>;

export const QualificationPackageStateSchema = z.enum([
  'DRAFT',
  'IN_REVIEW',
  'PASS',
  'PASS_WITH_CONSTRAINT',
  'FAIL',
  'INVALIDATED',
  'SUPERSEDED',
]);
export type QualificationPackageState = z.infer<typeof QualificationPackageStateSchema>;

export const QualificationRequirementDispositionSchema = z.enum([
  'OPEN',
  'SATISFIED',
  'DEVIATED',
  'NOT_APPLICABLE',
]);
export type QualificationRequirementDisposition = z.infer<
  typeof QualificationRequirementDispositionSchema
>;

export const QualificationApprovalSchema = z.object({
  personId: z.uuid(),
  seat: AuthoritySeatKeySchema,
  decision: ApprovalDecisionSchema,
  approvalEventId: z.uuid(),
  targetRevision: z.number().int().positive(),
});
export type QualificationApproval = z.infer<typeof QualificationApprovalSchema>;

export const QualificationEvidenceLinkInputSchema = z
  .object({
    evidenceClass: QualificationEvidenceClassSchema,
    sourceRecordType: z.literal('EvidenceRecord'),
    sourceRecordId: z.uuid(),
    sourceRevision: z.number().int().positive(),
    title: FrozenText(240),
    contentSha256: Sha256Schema,
    acceptanceRationale: FrozenText(1000).nullable(),
  })
  .strict();
export type QualificationEvidenceLinkInput = z.infer<typeof QualificationEvidenceLinkInputSchema>;

export const QualificationEvidenceLinkSchema = QualificationEvidenceLinkInputSchema.extend({
  id: z.uuid(),
  organizationId: z.uuid(),
  packageId: z.uuid(),
  requirementId: z.uuid(),
  accepted: z.boolean(),
  current: z.boolean(),
  representative: z.boolean(),
  acceptedByPersonId: z.uuid().nullable(),
  acceptedAt: z.iso.datetime().nullable(),
  dataClassification: DataClassificationSchema,
  createdAt: z.iso.datetime(),
});
export type QualificationEvidenceLink = z.infer<typeof QualificationEvidenceLinkSchema>;

export const QualificationDeviationInputSchema = z
  .object({
    reason: FrozenText(2000),
    limits: z.array(FrozenText(500)).min(1),
    expiresAt: z.iso.datetime().nullable(),
  })
  .strict();
export type QualificationDeviationInput = z.infer<typeof QualificationDeviationInputSchema>;

export const QualificationDeviationSchema = QualificationDeviationInputSchema.extend({
  id: z.uuid(),
  organizationId: z.uuid(),
  packageId: z.uuid(),
  requirementId: z.uuid(),
  approved: z.boolean(),
  approvedByPersonId: z.uuid().nullable(),
  approvalEventId: z.uuid().nullable(),
  boundPackageRevision: z.number().int().positive(),
  boundSnapshotSha256: Sha256Schema,
  createdAt: z.iso.datetime(),
});
export type QualificationDeviation = z.infer<typeof QualificationDeviationSchema>;

export const QualificationRequirementInputSchema = z
  .object({
    requirementKey: FrozenText(120),
    title: FrozenText(240),
    domain: QualificationDomainSchema,
    scoped: z.boolean(),
    scope: FrozenText(1000),
    limits: z.array(FrozenText(500)).min(1),
    requiredEvidenceClasses: z
      .array(QualificationEvidenceClassSchema)
      .min(1)
      .refine((values) => new Set(values).size === values.length, {
        message: 'Required evidence classes must be unique.',
      }),
    disposition: QualificationRequirementDispositionSchema,
    ownerSeat: AuthoritySeatKeySchema,
    ownerPersonId: z.uuid().nullable(),
    evidenceLinks: z.array(QualificationEvidenceLinkInputSchema),
    deviation: QualificationDeviationInputSchema.nullable(),
  })
  .superRefine((requirement, context) => {
    if (requirement.disposition === 'DEVIATED' && requirement.deviation === null) {
      context.addIssue({
        code: 'custom',
        path: ['deviation'],
        message: 'A deviated qualification requirement requires a deviation record.',
      });
    }
    if (requirement.disposition !== 'DEVIATED' && requirement.deviation !== null) {
      context.addIssue({
        code: 'custom',
        path: ['deviation'],
        message: 'A deviation record is only valid for a DEVIATED requirement.',
      });
    }
  });
export type QualificationRequirementInput = z.infer<typeof QualificationRequirementInputSchema>;

export const QualificationRequirementSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    packageId: z.uuid(),
    ordinal: z.number().int().nonnegative(),
    requirementKey: FrozenText(120),
    title: FrozenText(240),
    domain: QualificationDomainSchema,
    scoped: z.boolean(),
    scope: FrozenText(1000),
    limits: z.array(FrozenText(500)).min(1),
    requiredEvidenceClasses: z
      .array(QualificationEvidenceClassSchema)
      .min(1)
      .refine((values) => new Set(values).size === values.length, {
        message: 'Required evidence classes must be unique.',
      }),
    disposition: QualificationRequirementDispositionSchema,
    ownerSeat: AuthoritySeatKeySchema,
    ownerPersonId: z.uuid().nullable(),
    evidenceLinks: z.array(QualificationEvidenceLinkSchema),
    deviation: QualificationDeviationSchema.nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((requirement, context) => {
    if (requirement.disposition === 'DEVIATED' && requirement.deviation === null) {
      context.addIssue({
        code: 'custom',
        path: ['deviation'],
        message: 'A deviated qualification requirement requires a deviation record.',
      });
    }
    if (requirement.disposition !== 'DEVIATED' && requirement.deviation !== null) {
      context.addIssue({
        code: 'custom',
        path: ['deviation'],
        message: 'A deviation record is only valid for a DEVIATED requirement.',
      });
    }
  });
export type QualificationRequirement = z.infer<typeof QualificationRequirementSchema>;

export const RequalificationTriggerInputSchema = z.object({
  triggerKey: FrozenText(120),
  description: FrozenText(1000),
  monitoredRecordType: z.literal('ProcessEnvelope'),
  monitoredRecordId: z.uuid(),
  baselineRevision: z.number().int().positive(),
  baselineSha256: Sha256Schema,
  active: z.literal(true),
  ownerSeat: AuthoritySeatKeySchema,
});
export type RequalificationTriggerInput = z.infer<typeof RequalificationTriggerInputSchema>;

export const RequalificationTriggerSchema = RequalificationTriggerInputSchema.extend({
  id: z.uuid(),
  organizationId: z.uuid(),
  packageId: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type RequalificationTrigger = z.infer<typeof RequalificationTriggerSchema>;

export const QualificationBindingSchema = z.object({
  materialIdentityId: z.uuid(),
  materialIdentityKey: FrozenText(120),
  g0EvaluationId: z.uuid(),
  g0SnapshotSha256: Sha256Schema,
  passportId: z.uuid(),
  g1EvaluationId: z.uuid(),
  g1SnapshotSha256: Sha256Schema,
  processEnvelopeId: z.uuid(),
  g2EvaluationId: z.uuid(),
  g2SnapshotSha256: Sha256Schema,
  readinessReviewId: z.uuid(),
  g3EvaluationId: z.uuid(),
  g3SnapshotSha256: Sha256Schema,
});
export type QualificationBinding = z.infer<typeof QualificationBindingSchema>;

export const QualificationPackageSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  revision: z.number().int().positive(),
  state: QualificationPackageStateSchema,
  scope: FrozenText(2000),
  limits: z.array(FrozenText(500)).min(1),
  approvalMethod: FrozenText(1000),
  binding: QualificationBindingSchema,
  requiredSeats: UniqueSeatArray,
  snapshotSha256: Sha256Schema,
  validity: ProcessAssuranceValiditySchema,
  invalidationReason: FrozenText(1000).nullable(),
  gateEvaluationId: z.uuid().nullable(),
  powderQualificationState: QualificationPackageStateSchema,
  processQualificationState: QualificationPackageStateSchema,
  applicationQualificationState: QualificationPackageStateSchema,
  productionReleaseState: z.literal('NOT_AUTHORIZED'),
  createdByPersonId: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type QualificationPackage = z.infer<typeof QualificationPackageSchema>;
export const QualificationPackageListSchema = z.array(QualificationPackageSchema);

export const G4GateSnapshotSchema = z.object({
  gate: z.literal('G4'),
  packageId: z.uuid(),
  packageRevision: z.number().int().positive(),
  packageSnapshotSha256: Sha256Schema,
  packageCurrent: z.boolean(),
  configurationDriftDetected: z.boolean(),
  scope: FrozenText(2000),
  limits: z.array(FrozenText(500)).min(1),
  approvalMethod: FrozenText(1000),
  binding: QualificationBindingSchema,
  bindingMatches: z.boolean(),
  g0Status: GateStatusSchema.nullable(),
  g0Stale: z.boolean(),
  g1Status: GateStatusSchema.nullable(),
  g1Stale: z.boolean(),
  g2Status: GateStatusSchema.nullable(),
  g2Stale: z.boolean(),
  g3Status: GateStatusSchema.nullable(),
  g3Stale: z.boolean(),
  evidenceBindingMatches: z.boolean(),
  evaluatedAt: z.iso.datetime(),
  requiredSeats: UniqueSeatArray,
  occupiedSeats: z.array(AuthoritySeatKeySchema),
  approvals: z.array(QualificationApprovalSchema),
  packageCreatorPersonId: z.uuid(),
  requirements: z.array(QualificationRequirementSchema).min(1),
  triggers: z.array(RequalificationTriggerSchema).min(1),
  productionReleaseRequested: z.boolean(),
  productionReleaseState: z.literal('NOT_AUTHORIZED'),
  dataClassification: DataClassificationSchema,
});
export type G4GateSnapshot = z.infer<typeof G4GateSnapshotSchema>;

export const CreateQualificationPackageRequestSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  displayKey: FrozenText(120),
  scope: FrozenText(2000),
  limits: z.array(FrozenText(500)).min(1),
  approvalMethod: FrozenText(1000),
  binding: QualificationBindingSchema,
  requiredSeats: UniqueSeatArray,
  requirements: z.array(QualificationRequirementInputSchema).min(1),
  triggers: z.array(RequalificationTriggerInputSchema).min(1),
});
export type CreateQualificationPackageRequest = z.infer<
  typeof CreateQualificationPackageRequestSchema
>;

export const ReviewQualificationPackageRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  seat: AuthoritySeatKeySchema,
  decision: ApprovalDecisionSchema,
});
export type ReviewQualificationPackageRequest = z.infer<
  typeof ReviewQualificationPackageRequestSchema
>;

export const ApproveQualificationDeviationRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  seat: AuthoritySeatKeySchema,
  decision: ApprovalDecisionSchema,
});
export type ApproveQualificationDeviationRequest = z.infer<
  typeof ApproveQualificationDeviationRequestSchema
>;

export const EvaluateQualificationG4RequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  persistGaps: z.literal(true).default(true),
});
export type EvaluateQualificationG4Request = z.infer<typeof EvaluateQualificationG4RequestSchema>;

export const IssueQualificationClaimRequestSchema = z.object({
  expectedRevision: z.number().int().positive(),
  evaluationId: z.uuid(),
});
export type IssueQualificationClaimRequest = z.infer<typeof IssueQualificationClaimRequestSchema>;

export const IssuedQualificationClaimSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  projectId: z.uuid(),
  pilotId: z.uuid(),
  qualificationPackageId: z.uuid(),
  kind: z.literal('QUALIFICATION_CLAIM'),
  generatorVersion: z.literal(QUALIFICATION_GENERATOR_VERSION),
  contentSha256: Sha256Schema,
  inputSnapshotSha256: Sha256Schema,
  approvalState: FrozenText(80),
  dataClassification: DataClassificationSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  productionReleaseState: z.literal('NOT_AUTHORIZED'),
  createdAt: z.iso.datetime(),
});
export type IssuedQualificationClaim = z.infer<typeof IssuedQualificationClaimSchema>;

export const QualificationExactExportSchema = z.object({
  generatorVersion: z.literal(QUALIFICATION_GENERATOR_VERSION),
  packageId: z.uuid(),
  packageRevision: z.number().int().positive(),
  packageSnapshotSha256: Sha256Schema,
  evaluation: GateEvaluationResultSchema,
  requirements: z.array(QualificationRequirementSchema),
  triggers: z.array(RequalificationTriggerSchema),
  approvals: z.array(QualificationApprovalSchema),
  dataClassification: DataClassificationSchema,
  productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  productionReleaseState: z.literal('NOT_AUTHORIZED'),
});
export type QualificationExactExport = z.infer<typeof QualificationExactExportSchema>;

export const QualificationPackageDetailSchema = QualificationPackageSchema.extend({
  requirements: z.array(QualificationRequirementSchema),
  triggers: z.array(RequalificationTriggerSchema),
  approvals: z.array(QualificationApprovalSchema),
  evaluation: GateEvaluationResultSchema.nullable(),
  evaluationValidity: ProcessAssuranceValiditySchema.nullable(),
  gaps: z.array(
    z.object({
      id: z.uuid(),
      code: FrozenText(80),
      message: FrozenText(500),
      ownerSeat: AuthoritySeatKeySchema,
      ownerPersonId: z.uuid().nullable(),
      origin: ProcessAssuranceGapOriginSchema,
      state: ProcessAssuranceGapStateSchema,
    }),
  ),
  gapWorkItems: z.array(ProcessAssuranceGapWorkItemSchema),
  artifact: IssuedQualificationClaimSchema.nullable(),
  failedPredicates: z.array(
    z.object({
      code: FrozenText(80),
      message: FrozenText(500),
      ownerSeat: AuthoritySeatKeySchema,
      ownerPersonId: z.uuid().nullable(),
      workItemDisplayId: FrozenText(24).nullable(),
    }),
  ),
  authorityStrip: z.object({
    gates: z.object({
      G0: GateStatusSchema.nullable(),
      G1: GateStatusSchema.nullable(),
      G2: GateStatusSchema.nullable(),
      G3: GateStatusSchema.nullable(),
      G4: GateStatusSchema.nullable(),
    }),
    snapshotHash: Sha256Schema,
    validity: ProcessAssuranceValiditySchema,
    aiRole: ProcessAssuranceAiRoleSchema,
    namedApproverPersonId: z.uuid().nullable(),
    productionReleaseState: z.literal('NOT_AUTHORIZED'),
    productionReleaseLabel: z.literal(PILOT_NOT_PRODUCTION_RELEASE_LABEL),
  }),
});
export type QualificationPackageDetail = z.infer<typeof QualificationPackageDetailSchema>;

export const ProcessAssuranceQualificationParamsSchema = z.object({
  projectId: z.uuid(),
  pilotId: z.uuid(),
  packageId: z.uuid(),
});

export const ProcessAssuranceQualificationArtifactParamsSchema = z.object({
  packageId: z.uuid(),
});

export function canonicalQualificationPackageDefinition(input: {
  id: string;
  displayKey: string;
  scope: string;
  limits: readonly string[];
  approvalMethod: string;
  binding: QualificationBinding;
  requiredSeats: readonly string[];
  requirements: ReadonlyArray<{
    requirementKey: string;
    title: string;
    domain: QualificationDomain;
    scoped: boolean;
    scope: string;
    limits: readonly string[];
    requiredEvidenceClasses: readonly QualificationEvidenceClass[];
    disposition: QualificationRequirementDisposition;
    ownerSeat: string;
    ownerPersonId: string | null;
    evidenceLinks: ReadonlyArray<{
      evidenceClass: QualificationEvidenceClass;
      sourceRecordType: string;
      sourceRecordId: string;
      sourceRevision: number;
      title: string;
      contentSha256: string;
    }>;
    deviation: {
      reason: string;
      limits: readonly string[];
      expiresAt: string | null;
    } | null;
  }>;
  triggers: ReadonlyArray<{
    triggerKey: string;
    description: string;
    monitoredRecordType: string;
    monitoredRecordId: string;
    baselineRevision: number;
    baselineSha256: string;
    active: boolean;
    ownerSeat: string;
  }>;
}): Record<string, unknown> {
  return {
    schema: QUALIFICATION_DEFINITION_VERSION,
    id: input.id,
    displayKey: input.displayKey,
    scope: input.scope,
    limits: [...input.limits],
    approvalMethod: input.approvalMethod,
    binding: input.binding,
    requiredSeats: [...input.requiredSeats],
    revision: 1,
    productionReleaseState: 'NOT_AUTHORIZED',
    requirements: input.requirements.map((requirement) => ({
      requirementKey: requirement.requirementKey,
      title: requirement.title,
      domain: requirement.domain,
      scoped: requirement.scoped,
      scope: requirement.scope,
      limits: [...requirement.limits],
      requiredEvidenceClasses: [...requirement.requiredEvidenceClasses],
      disposition: requirement.disposition,
      ownerSeat: requirement.ownerSeat,
      ownerPersonId: requirement.ownerPersonId,
      evidenceLinks: requirement.evidenceLinks.map((link) => ({
        evidenceClass: link.evidenceClass,
        sourceRecordType: link.sourceRecordType,
        sourceRecordId: link.sourceRecordId,
        sourceRevision: link.sourceRevision,
        title: link.title,
        contentSha256: link.contentSha256,
      })),
      deviation:
        requirement.deviation === null
          ? null
          : {
              reason: requirement.deviation.reason,
              limits: [...requirement.deviation.limits],
              expiresAt: requirement.deviation.expiresAt,
            },
    })),
    triggers: input.triggers.map((trigger) => ({
      triggerKey: trigger.triggerKey,
      description: trigger.description,
      monitoredRecordType: trigger.monitoredRecordType,
      monitoredRecordId: trigger.monitoredRecordId,
      baselineRevision: trigger.baselineRevision,
      baselineSha256: trigger.baselineSha256,
      active: trigger.active,
      ownerSeat: trigger.ownerSeat,
    })),
  };
}

export function hashQualificationPackageDefinition(
  input: Parameters<typeof canonicalQualificationPackageDefinition>[0],
): string {
  return hashCanonicalJson(canonicalQualificationPackageDefinition(input));
}

export function qualificationPackageStateForEvaluation(
  evaluation: z.infer<typeof GateEvaluationResultSchema>,
): QualificationPackageState {
  if (evaluation.gate !== 'G4') return 'FAIL';
  if (evaluation.status === 'PASS') return 'PASS';
  if (evaluation.status === 'PASS_WITH_CONSTRAINT') return 'PASS_WITH_CONSTRAINT';
  if (evaluation.status === 'INVALIDATED' || evaluation.status === 'SUPERSEDED') {
    return 'INVALIDATED';
  }
  return 'FAIL';
}
