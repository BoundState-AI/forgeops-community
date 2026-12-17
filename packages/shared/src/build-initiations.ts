// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { ProjectGovernanceClassificationSchema } from './programs';

const nullableText = (maximum: number) => z.string().trim().min(1).max(maximum).nullable();
const boundedTextList = (maximumItems: number, maximumLength: number) =>
  z.array(z.string().trim().min(1).max(maximumLength)).max(maximumItems);
const canonicalUuid = z.uuid().transform((value) => value.toLowerCase());

export const BuildDigestSha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

export const BuildInitiationStateSchema = z.enum(['DRAFT', 'RELEASED']);
export type BuildInitiationState = z.infer<typeof BuildInitiationStateSchema>;

export const BuildInitiationStepSchema = z.enum([
  'SCOPE',
  'PRODUCT',
  'CONTROLS',
  'TEAM',
  'SOURCES',
  'PROCESS',
  'QUALITY',
  'REVIEW_RELEASE',
]);
export type BuildInitiationStep = z.infer<typeof BuildInitiationStepSchema>;

export const BUILD_INITIATION_STEPS = BuildInitiationStepSchema.options;

export const BuildCriticalitySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'MISSION_CRITICAL']);
export const BuildSerialLotStrategySchema = z.enum([
  'SERIALIZED',
  'LOT_CONTROLLED',
  'SERIAL_AND_LOT',
  'NOT_APPLICABLE',
  'UNKNOWN',
]);
export const BuildExportControlStatusSchema = z.enum([
  'NOT_EVALUATED',
  'NOT_CONTROLLED',
  'CONTROLLED',
  'UNKNOWN',
]);
export const BuildItarStatusSchema = z.enum(['NOT_EVALUATED', 'NOT_ITAR', 'ITAR', 'UNKNOWN']);
export const BuildColdSprayApplicabilitySchema = z.enum([
  'APPLICABLE',
  'NOT_APPLICABLE',
  'UNKNOWN',
]);

export const BuildUnknownPathSchema = z.enum([
  // Retained for backward-compatible draft reads. These two values still must
  // be resolved before release because the Project identity cannot be fabricated.
  'scope.projectName',
  'scope.projectDescription',
  'scope.customerReference',
  'scope.contractReference',
  'scope.intendedUse',
  'scope.criticality',
  'product.partNumber',
  'product.revision',
  'product.quantity',
  'product.serialLotStrategy',
  'product.material',
  'product.drawingReferences',
  'product.specificationReferences',
  'controls.governanceClassification',
  'controls.exportControlStatus',
  'controls.itarStatus',
  'controls.qualityRegimes',
  'controls.retentionPolicy',
  'team.responsibleEngineerPersonId',
  'team.qualityEngineerPersonId',
  'team.manufacturingEngineerPersonId',
  'team.materialsEngineerPersonId',
  'team.approverPersonIds',
  'team.deputyPersonIds',
  'sources.plannedSources',
  'process.routeSummary',
  'process.coldSprayApplicability',
  'process.equipmentFamilies',
  'process.outsourcedOperations',
  'process.integrations',
  'quality.acceptanceBasis',
  'quality.specialProcesses',
  'quality.inspectionRequirements',
  'quality.ndtRequirements',
  'quality.metrologyRequirements',
  'quality.evidenceRequirements',
]);
export type BuildUnknownPath = z.infer<typeof BuildUnknownPathSchema>;

export const BuildUnknownDeclarationSchema = z
  .object({
    path: BuildUnknownPathSchema,
    reason: z.string().trim().min(1).max(500),
    resolutionOwnerPersonId: canonicalUuid.nullable(),
    resolutionPlan: nullableText(500),
  })
  .strict();
export type BuildUnknownDeclaration = z.infer<typeof BuildUnknownDeclarationSchema>;

const BuildUnknownDeclarationsSchema = z
  .array(BuildUnknownDeclarationSchema)
  .max(300)
  .superRefine((unknowns, context) => {
    const paths = unknowns.map(({ path }) => path);
    if (new Set(paths).size !== paths.length) {
      context.addIssue({
        code: 'custom',
        message: 'Each explicit unknown path may be declared only once.',
      });
    }
  });

const BuildAcknowledgedUnknownPathsSchema = z
  .array(BuildUnknownPathSchema)
  .max(300)
  .superRefine((paths, context) => {
    if (new Set(paths).size !== paths.length) {
      context.addIssue({
        code: 'custom',
        message: 'Each acknowledged unknown path may appear only once.',
      });
    }
  });

export const BuildScopeSectionSchema = z
  .object({
    programId: canonicalUuid,
    projectName: nullableText(160),
    projectDescription: nullableText(500),
    customerReference: nullableText(200),
    contractReference: nullableText(200),
    intendedUse: nullableText(500),
    criticality: BuildCriticalitySchema.nullable(),
  })
  .strict();
export type BuildScopeSection = z.infer<typeof BuildScopeSectionSchema>;

export const BuildProductSectionSchema = z
  .object({
    partNumber: nullableText(160),
    revision: nullableText(80),
    quantity: z.number().int().positive().max(10_000_000).nullable(),
    serialLotStrategy: BuildSerialLotStrategySchema.nullable(),
    material: nullableText(300),
    drawingReferences: boundedTextList(100, 300),
    specificationReferences: boundedTextList(100, 300),
  })
  .strict();
export type BuildProductSection = z.infer<typeof BuildProductSectionSchema>;

export const BuildControlsSectionSchema = z
  .object({
    governanceClassification: ProjectGovernanceClassificationSchema,
    exportControlStatus: BuildExportControlStatusSchema,
    itarStatus: BuildItarStatusSchema,
    qualityRegimes: boundedTextList(30, 160),
    retentionPolicy: nullableText(300),
  })
  .strict();
export type BuildControlsSection = z.infer<typeof BuildControlsSectionSchema>;

const BuildTeamPersonIdsSchema = z
  .array(canonicalUuid)
  .max(20)
  .superRefine((personIds, context) => {
    if (new Set(personIds).size !== personIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Each person may appear only once in a team assignment list.',
      });
    }
  });

export const BuildTeamSectionSchema = z
  .object({
    responsibleEngineerPersonId: canonicalUuid.nullable(),
    qualityEngineerPersonId: canonicalUuid.nullable(),
    manufacturingEngineerPersonId: canonicalUuid.nullable(),
    materialsEngineerPersonId: canonicalUuid.nullable(),
    approverPersonIds: BuildTeamPersonIdsSchema,
    deputyPersonIds: BuildTeamPersonIdsSchema,
  })
  .strict();
export type BuildTeamSection = z.infer<typeof BuildTeamSectionSchema>;

export const BuildPlannedSourceKindSchema = z.enum([
  'DRAWING',
  'SPECIFICATION',
  'STATEMENT_OF_WORK',
  'PROCESS_PLAN',
  'INSPECTION_PLAN',
  'CUSTOMER_DOCUMENT',
  'OTHER',
]);

export const BuildPlannedSourceSchema = z
  .object({
    kind: BuildPlannedSourceKindSchema,
    title: z.string().trim().min(1).max(300),
    reference: nullableText(300),
    notes: nullableText(500),
  })
  .strict();
export type BuildPlannedSource = z.infer<typeof BuildPlannedSourceSchema>;

export const BuildSourcesSectionSchema = z
  .object({
    plannedSources: z.array(BuildPlannedSourceSchema).max(200),
  })
  .strict();
export type BuildSourcesSection = z.infer<typeof BuildSourcesSectionSchema>;

export const BuildProcessSectionSchema = z
  .object({
    routeSummary: nullableText(2_000),
    coldSprayApplicability: BuildColdSprayApplicabilitySchema,
    equipmentFamilies: boundedTextList(50, 200),
    outsourcedOperations: boundedTextList(50, 300),
    integrations: boundedTextList(50, 200),
  })
  .strict();
export type BuildProcessSection = z.infer<typeof BuildProcessSectionSchema>;

export const BuildQualitySectionSchema = z
  .object({
    acceptanceBasis: nullableText(2_000),
    specialProcesses: boundedTextList(50, 300),
    inspectionRequirements: boundedTextList(100, 500),
    ndtRequirements: boundedTextList(50, 300),
    metrologyRequirements: boundedTextList(50, 300),
    evidenceRequirements: boundedTextList(100, 500),
  })
  .strict();
export type BuildQualitySection = z.infer<typeof BuildQualitySectionSchema>;

export const BuildReviewReleaseSectionSchema = z
  .object({
    reviewNotes: nullableText(2_000),
    acknowledgedUnknownPaths: BuildAcknowledgedUnknownPathsSchema,
  })
  .strict();
export type BuildReviewReleaseSection = z.infer<typeof BuildReviewReleaseSectionSchema>;

export const BuildInitiationSectionsSchema = z
  .object({
    scope: BuildScopeSectionSchema,
    product: BuildProductSectionSchema.nullable(),
    controls: BuildControlsSectionSchema.nullable(),
    team: BuildTeamSectionSchema.nullable(),
    sources: BuildSourcesSectionSchema.nullable(),
    process: BuildProcessSectionSchema.nullable(),
    quality: BuildQualitySectionSchema.nullable(),
    reviewRelease: BuildReviewReleaseSectionSchema.nullable(),
  })
  .strict();
export type BuildInitiationSections = z.infer<typeof BuildInitiationSectionsSchema>;

export const BuildInitiationDraftSchema = z
  .object({
    id: canonicalUuid,
    contractVersion: z.literal(1),
    organizationId: canonicalUuid,
    programId: canonicalUuid,
    state: BuildInitiationStateSchema,
    currentStep: BuildInitiationStepSchema,
    version: z.number().int().positive(),
    sections: BuildInitiationSectionsSchema,
    explicitUnknowns: BuildUnknownDeclarationsSchema,
    createdByPersonId: canonicalUuid,
    updatedByPersonId: canonicalUuid,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    releasedAt: z.iso.datetime().nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.programId !== value.sections.scope.programId) {
      context.addIssue({
        code: 'custom',
        path: ['sections', 'scope', 'programId'],
        message: 'The persisted program must match the scope section.',
      });
    }
    if (value.state === 'DRAFT' && value.releasedAt !== null) {
      context.addIssue({
        code: 'custom',
        path: ['releasedAt'],
        message: 'Drafts cannot be released.',
      });
    }
    if (value.state === 'RELEASED' && value.releasedAt === null) {
      context.addIssue({
        code: 'custom',
        path: ['releasedAt'],
        message: 'Released builds require a release timestamp.',
      });
    }
    const declaredPaths = value.explicitUnknowns.map(({ path }) => path);
    const acknowledgedPaths = value.sections.reviewRelease?.acknowledgedUnknownPaths ?? [];
    for (const path of acknowledgedPaths) {
      if (!declaredPaths.includes(path)) {
        context.addIssue({
          code: 'custom',
          path: ['sections', 'reviewRelease', 'acknowledgedUnknownPaths'],
          message: `Acknowledged path ${path} is not an explicit unknown.`,
        });
      }
    }
  });
export type BuildInitiationDraft = z.infer<typeof BuildInitiationDraftSchema>;

export const BuildInitiationCreateRequestSchema = z
  .object({
    scope: BuildScopeSectionSchema,
    explicitUnknowns: BuildUnknownDeclarationsSchema,
  })
  .strict();
export type BuildInitiationCreateRequest = z.infer<typeof BuildInitiationCreateRequestSchema>;

const stepUpdateBase = {
  expectedVersion: z.number().int().positive(),
  currentStep: BuildInitiationStepSchema,
  explicitUnknowns: BuildUnknownDeclarationsSchema,
};

export const BuildInitiationStepUpdateRequestSchema = z
  .discriminatedUnion('step', [
    z
      .object({ ...stepUpdateBase, step: z.literal('SCOPE'), data: BuildScopeSectionSchema })
      .strict(),
    z
      .object({ ...stepUpdateBase, step: z.literal('PRODUCT'), data: BuildProductSectionSchema })
      .strict(),
    z
      .object({ ...stepUpdateBase, step: z.literal('CONTROLS'), data: BuildControlsSectionSchema })
      .strict(),
    z.object({ ...stepUpdateBase, step: z.literal('TEAM'), data: BuildTeamSectionSchema }).strict(),
    z
      .object({ ...stepUpdateBase, step: z.literal('SOURCES'), data: BuildSourcesSectionSchema })
      .strict(),
    z
      .object({ ...stepUpdateBase, step: z.literal('PROCESS'), data: BuildProcessSectionSchema })
      .strict(),
    z
      .object({ ...stepUpdateBase, step: z.literal('QUALITY'), data: BuildQualitySectionSchema })
      .strict(),
    z
      .object({
        ...stepUpdateBase,
        step: z.literal('REVIEW_RELEASE'),
        data: BuildReviewReleaseSectionSchema,
      })
      .strict(),
  ])
  .superRefine((value, context) => {
    if (value.step !== 'REVIEW_RELEASE') return;
    const declared = new Set(value.explicitUnknowns.map(({ path }) => path));
    for (const path of value.data.acknowledgedUnknownPaths) {
      if (!declared.has(path)) {
        context.addIssue({
          code: 'custom',
          path: ['data', 'acknowledgedUnknownPaths'],
          message: `Acknowledged path ${path} is not an explicit unknown.`,
        });
      }
    }
  });
export type BuildInitiationStepUpdateRequest = z.infer<
  typeof BuildInitiationStepUpdateRequestSchema
>;

export const BuildCompletenessIssueCodeSchema = z.enum([
  'MISSING_SECTION',
  'MISSING_REQUIRED_VALUE',
  'UNKNOWN_NOT_DECLARED',
  'UNKNOWN_NOT_ACKNOWLEDGED',
  'UNKNOWN_ACKNOWLEDGEMENT_MISMATCH',
  'REFERENCE_UNAVAILABLE',
  'TEAM_ASSIGNMENT_UNAVAILABLE',
  'AUTHORITY_REQUIRED',
]);

export const BuildCompletenessIssueSchema = z
  .object({
    code: BuildCompletenessIssueCodeSchema,
    path: z.string().trim().min(1).max(180),
    message: z.string().trim().min(1).max(500),
  })
  .strict();
export type BuildCompletenessIssue = z.infer<typeof BuildCompletenessIssueSchema>;

export const BuildCompletenessReportSchema = z
  .object({
    contractVersion: z.literal(1),
    organizationId: canonicalUuid,
    programId: canonicalUuid,
    buildInitiationId: canonicalUuid,
    validatedVersion: z.number().int().positive(),
    validatedByPersonId: canonicalUuid,
    readyForRelease: z.boolean(),
    releaseAuthorized: z.boolean(),
    completedSteps: z.array(BuildInitiationStepSchema),
    explicitUnknownCount: z.number().int().nonnegative(),
    acknowledgedUnknownPaths: BuildAcknowledgedUnknownPathsSchema,
    issues: z.array(BuildCompletenessIssueSchema),
    draftDigestSha256: BuildDigestSha256Schema,
    validationDigestSha256: BuildDigestSha256Schema,
  })
  .strict()
  .superRefine((value, context) => {
    const orderedCompleted = BUILD_INITIATION_STEPS.filter((step) =>
      value.completedSteps.includes(step),
    );
    if (
      new Set(value.completedSteps).size !== value.completedSteps.length ||
      orderedCompleted.some((step, index) => step !== value.completedSteps[index])
    ) {
      context.addIssue({
        code: 'custom',
        path: ['completedSteps'],
        message: 'Completed steps must be unique and retain canonical wizard order.',
      });
    }
    const computedReady =
      value.releaseAuthorized &&
      value.completedSteps.length === BUILD_INITIATION_STEPS.length &&
      value.issues.length === 0;
    if (value.readyForRelease !== computedReady) {
      context.addIssue({
        code: 'custom',
        path: ['readyForRelease'],
        message: 'Release readiness must match authority, completeness, and issue state.',
      });
    }
  });
export type BuildCompletenessReport = z.infer<typeof BuildCompletenessReportSchema>;

export const BuildInitiationValidateRequestSchema = z
  .object({ expectedVersion: z.number().int().positive() })
  .strict();

export const BuildInitiationReleaseBindingsSchema = z
  .object({
    sourceSetId: canonicalUuid,
    tailoringEffortId: canonicalUuid,
    processAssuranceCaseId: canonicalUuid,
    workPlanId: canonicalUuid,
    travelerDraftRevisionId: canonicalUuid,
  })
  .strict();
export type BuildInitiationReleaseBindings = z.infer<typeof BuildInitiationReleaseBindingsSchema>;

export const BuildInitiationReleaseReceiptSchema = z
  .object({
    contractVersion: z.literal(1),
    buildId: canonicalUuid,
    organizationId: canonicalUuid,
    programId: canonicalUuid,
    projectId: canonicalUuid,
    buildInitiationId: canonicalUuid,
    releasedInitiationVersion: z.number().int().min(2),
    draftDigestSha256: BuildDigestSha256Schema,
    validationDigestSha256: BuildDigestSha256Schema,
    releasedByPersonId: canonicalUuid,
    releasedAt: z.iso.datetime(),
    bindings: BuildInitiationReleaseBindingsSchema,
  })
  .strict();
export type BuildInitiationReleaseReceipt = z.infer<typeof BuildInitiationReleaseReceiptSchema>;

/** @deprecated Prefer the explicit BUILD-02 release receipt name. */
export const ReleasedBuildSchema = BuildInitiationReleaseReceiptSchema;
/** @deprecated Prefer BuildInitiationReleaseReceipt. */
export type ReleasedBuild = BuildInitiationReleaseReceipt;

export const BuildInitiationReleaseRequestSchema = z
  .object({
    contractVersion: z.literal(1),
    expectedVersion: z.number().int().positive(),
    draftDigestSha256: BuildDigestSha256Schema,
    validationDigestSha256: BuildDigestSha256Schema,
    acknowledgedUnknownPaths: BuildAcknowledgedUnknownPathsSchema,
  })
  .strict();
export type BuildInitiationReleaseRequest = z.infer<typeof BuildInitiationReleaseRequestSchema>;

export const BuildInitiationListSchema = z
  .object({ drafts: z.array(BuildInitiationDraftSchema) })
  .strict();
export type BuildInitiationList = z.infer<typeof BuildInitiationListSchema>;

export const BuildMutationIdempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(200)
  .regex(/^[A-Za-z0-9_.:-]+$/);

export interface BuildInitiationReferencedPerson {
  personId: string;
  path: string;
  kind: 'TEAM' | 'RESOLUTION_OWNER';
}

export interface BuildInitiationReadinessReferenceAvailability {
  programAvailable: boolean;
  availablePersonIds: readonly string[];
}

export interface BuildInitiationReadinessInput {
  draft: BuildInitiationDraft;
  validatedByPersonId: string;
  releaseAuthorized: boolean;
  referenceAvailability: BuildInitiationReadinessReferenceAvailability;
  hashCanonicalJson: (value: unknown) => string;
}

/**
 * Evaluates the release gate without I/O or ambient authority. Persistence calls
 * this again while holding its transaction lock; validation calls the same
 * function so the user-visible digest and commit-time decision cannot drift.
 */
export function evaluateBuildInitiationReadiness(
  input: BuildInitiationReadinessInput,
): BuildCompletenessReport {
  const {
    draft,
    validatedByPersonId,
    releaseAuthorized,
    referenceAvailability,
    hashCanonicalJson,
  } = input;
  const issues: BuildCompletenessIssue[] = [];
  const declaredUnknowns = new Set(draft.explicitUnknowns.map(({ path }) => path));
  const completedSteps = BUILD_INITIATION_STEPS.filter((step) =>
    buildInitiationSectionIsPresent(draft, step),
  );
  const referencedPeople = collectBuildInitiationReferencedPeople(draft);
  const availablePersonIds = new Set(referenceAvailability.availablePersonIds);

  if (!referenceAvailability.programAvailable) {
    issues.push({
      code: 'REFERENCE_UNAVAILABLE',
      path: 'scope.programId',
      message: 'The selected program is not active and available in this organization.',
    });
  }

  for (const reference of referencedPeople) {
    if (!availablePersonIds.has(reference.personId)) {
      issues.push({
        code: reference.kind === 'TEAM' ? 'TEAM_ASSIGNMENT_UNAVAILABLE' : 'REFERENCE_UNAVAILABLE',
        path: reference.path,
        message:
          reference.kind === 'TEAM'
            ? 'The assigned person is not active and available in this organization.'
            : 'The resolution owner is not active and available in this organization.',
      });
    }
  }

  if (!releaseAuthorized) {
    issues.push({
      code: 'AUTHORITY_REQUIRED',
      path: 'reviewRelease.authority',
      message: 'Program or project manager authority is required to release this build.',
    });
  }

  if (draft.sections.scope.projectName === null) {
    issues.push({
      code: 'MISSING_REQUIRED_VALUE',
      path: 'scope.projectName',
      message: 'A project name is required to create the controlled project identity.',
    });
  }
  if (draft.sections.scope.projectDescription === null) {
    issues.push({
      code: 'MISSING_REQUIRED_VALUE',
      path: 'scope.projectDescription',
      message: 'A project description is required to create the controlled project identity.',
    });
  }

  const missingSection = (step: Exclude<BuildInitiationStep, 'SCOPE'>, path: string): void => {
    if (!buildInitiationSectionIsPresent(draft, step)) {
      issues.push({
        code: 'MISSING_SECTION',
        path,
        message: `Complete the ${path} section.`,
      });
    }
  };
  missingSection('PRODUCT', 'product');
  missingSection('CONTROLS', 'controls');
  missingSection('TEAM', 'team');
  missingSection('SOURCES', 'sources');
  missingSection('PROCESS', 'process');
  missingSection('QUALITY', 'quality');
  missingSection('REVIEW_RELEASE', 'reviewRelease');

  requireBuildInitiationReleaseValue(
    issues,
    declaredUnknowns,
    'scope.customerReference',
    draft.sections.scope.customerReference === null,
  );
  requireBuildInitiationReleaseValue(
    issues,
    declaredUnknowns,
    'scope.contractReference',
    draft.sections.scope.contractReference === null,
  );
  requireBuildInitiationReleaseValue(
    issues,
    declaredUnknowns,
    'scope.intendedUse',
    draft.sections.scope.intendedUse === null,
  );
  requireBuildInitiationReleaseValue(
    issues,
    declaredUnknowns,
    'scope.criticality',
    draft.sections.scope.criticality === null,
  );

  const product = draft.sections.product;
  if (product) {
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'product.partNumber',
      product.partNumber === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'product.revision',
      product.revision === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'product.quantity',
      product.quantity === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'product.serialLotStrategy',
      product.serialLotStrategy === null || product.serialLotStrategy === 'UNKNOWN',
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'product.material',
      product.material === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'product.drawingReferences',
      product.drawingReferences.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'product.specificationReferences',
      product.specificationReferences.length === 0,
    );
  }

  const controls = draft.sections.controls;
  if (controls) {
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'controls.governanceClassification',
      controls.governanceClassification === 'UNKNOWN',
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'controls.exportControlStatus',
      controls.exportControlStatus === 'UNKNOWN' ||
        controls.exportControlStatus === 'NOT_EVALUATED',
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'controls.itarStatus',
      controls.itarStatus === 'UNKNOWN' || controls.itarStatus === 'NOT_EVALUATED',
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'controls.qualityRegimes',
      controls.qualityRegimes.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'controls.retentionPolicy',
      controls.retentionPolicy === null,
    );
  }

  const team = draft.sections.team;
  if (team) {
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'team.responsibleEngineerPersonId',
      team.responsibleEngineerPersonId === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'team.qualityEngineerPersonId',
      team.qualityEngineerPersonId === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'team.manufacturingEngineerPersonId',
      team.manufacturingEngineerPersonId === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'team.materialsEngineerPersonId',
      team.materialsEngineerPersonId === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'team.approverPersonIds',
      team.approverPersonIds.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'team.deputyPersonIds',
      team.deputyPersonIds.length === 0,
    );
  }

  const sources = draft.sections.sources;
  if (sources) {
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'sources.plannedSources',
      sources.plannedSources.length === 0,
    );
  }

  const process = draft.sections.process;
  if (process) {
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'process.routeSummary',
      process.routeSummary === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'process.coldSprayApplicability',
      process.coldSprayApplicability === 'UNKNOWN',
    );
    if (process.coldSprayApplicability === 'APPLICABLE') {
      requireBuildInitiationReleaseValue(
        issues,
        declaredUnknowns,
        'process.equipmentFamilies',
        process.equipmentFamilies.length === 0,
      );
    }
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'process.outsourcedOperations',
      process.outsourcedOperations.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'process.integrations',
      process.integrations.length === 0,
    );
  }

  const quality = draft.sections.quality;
  if (quality) {
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'quality.acceptanceBasis',
      quality.acceptanceBasis === null,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'quality.evidenceRequirements',
      quality.evidenceRequirements.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'quality.specialProcesses',
      quality.specialProcesses.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'quality.inspectionRequirements',
      quality.inspectionRequirements.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'quality.ndtRequirements',
      quality.ndtRequirements.length === 0,
    );
    requireBuildInitiationReleaseValue(
      issues,
      declaredUnknowns,
      'quality.metrologyRequirements',
      quality.metrologyRequirements.length === 0,
    );
  }

  const acknowledgedUnknownPaths = [
    ...(draft.sections.reviewRelease?.acknowledgedUnknownPaths ?? []),
  ];
  const acknowledged = new Set(acknowledgedUnknownPaths);
  for (const path of declaredUnknowns) {
    if (!acknowledged.has(path)) {
      issues.push({
        code: 'UNKNOWN_NOT_ACKNOWLEDGED',
        path,
        message: 'A declared unknown must be acknowledged before release.',
      });
    }
  }
  if (
    acknowledgedUnknownPaths.length !== declaredUnknowns.size ||
    acknowledgedUnknownPaths.some((path, index) => path !== draft.explicitUnknowns[index]?.path)
  ) {
    issues.push({
      code: 'UNKNOWN_ACKNOWLEDGEMENT_MISMATCH',
      path: 'reviewRelease.acknowledgedUnknownPaths',
      message: 'Acknowledged unknowns must exactly match declaration order before release.',
    });
  }

  const draftDigestSha256 = hashCanonicalJson({
    contractVersion: draft.contractVersion,
    organizationId: draft.organizationId,
    programId: draft.programId,
    buildInitiationId: draft.id,
    state: draft.state,
    currentStep: draft.currentStep,
    version: draft.version,
    sections: draft.sections,
    explicitUnknowns: draft.explicitUnknowns,
    createdByPersonId: draft.createdByPersonId,
    updatedByPersonId: draft.updatedByPersonId,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    releasedAt: draft.releasedAt,
  });
  const reportWithoutValidationDigest = {
    contractVersion: 1 as const,
    organizationId: draft.organizationId,
    programId: draft.programId,
    buildInitiationId: draft.id,
    validatedVersion: draft.version,
    validatedByPersonId,
    readyForRelease: issues.length === 0,
    releaseAuthorized,
    completedSteps,
    explicitUnknownCount: draft.explicitUnknowns.length,
    acknowledgedUnknownPaths,
    issues,
    draftDigestSha256,
  };
  const referencedAvailablePersonIds = [
    ...new Set(
      referencedPeople
        .map(({ personId }) => personId)
        .filter((personId) => availablePersonIds.has(personId)),
    ),
  ].sort();

  return BuildCompletenessReportSchema.parse({
    ...reportWithoutValidationDigest,
    validationDigestSha256: hashCanonicalJson({
      ...reportWithoutValidationDigest,
      referenceAvailability: {
        programAvailable: referenceAvailability.programAvailable,
        availablePersonIds: referencedAvailablePersonIds,
      },
    }),
  });
}

export function collectBuildInitiationReferencedPeople(
  draft: BuildInitiationDraft,
): BuildInitiationReferencedPerson[] {
  const references: BuildInitiationReferencedPerson[] = [];
  const team = draft.sections.team;
  if (team) {
    for (const [path, personId] of [
      ['team.responsibleEngineerPersonId', team.responsibleEngineerPersonId],
      ['team.qualityEngineerPersonId', team.qualityEngineerPersonId],
      ['team.manufacturingEngineerPersonId', team.manufacturingEngineerPersonId],
      ['team.materialsEngineerPersonId', team.materialsEngineerPersonId],
    ] as const) {
      if (personId !== null) references.push({ personId, path, kind: 'TEAM' });
    }
    for (const [path, personIds] of [
      ['team.approverPersonIds', team.approverPersonIds],
      ['team.deputyPersonIds', team.deputyPersonIds],
    ] as const) {
      for (const personId of personIds) references.push({ personId, path, kind: 'TEAM' });
    }
  }

  for (const [index, unknown] of draft.explicitUnknowns.entries()) {
    if (unknown.resolutionOwnerPersonId !== null) {
      references.push({
        personId: unknown.resolutionOwnerPersonId,
        path: `explicitUnknowns.${String(index)}.resolutionOwnerPersonId`,
        kind: 'RESOLUTION_OWNER',
      });
    }
  }

  return references;
}

function requireBuildInitiationReleaseValue(
  issues: BuildCompletenessIssue[],
  declaredUnknowns: ReadonlySet<string>,
  path: string,
  unavailable: boolean,
): void {
  if (unavailable && !declaredUnknowns.has(path)) {
    issues.push({
      code: 'UNKNOWN_NOT_DECLARED',
      path,
      message: 'Provide this release value or declare it as an explicit unknown.',
    });
  }
}

function buildInitiationSectionIsPresent(
  draft: BuildInitiationDraft,
  step: BuildInitiationStep,
): boolean {
  switch (step) {
    case 'SCOPE':
      return true;
    case 'PRODUCT':
      return draft.sections.product !== null;
    case 'CONTROLS':
      return draft.sections.controls !== null;
    case 'TEAM':
      return draft.sections.team !== null;
    case 'SOURCES':
      return draft.sections.sources !== null;
    case 'PROCESS':
      return draft.sections.process !== null;
    case 'QUALITY':
      return draft.sections.quality !== null;
    case 'REVIEW_RELEASE':
      return draft.sections.reviewRelease !== null;
  }
}
