// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  ApplicabilitySchema,
  GapStateSchema,
  GapWorkItemLinkTypeSchema,
  SourceRequirementStructuralKindSchema,
} from './tailoring';
import { PriorityClassSchema, WorkItemDisplayIdSchema, WorkItemTypeSchema } from './work';
import { WorkItemStateSchema } from './work-lifecycle';

/**
 * The immutable, versioned report shape that a frozen tailoring matrix uses.
 *
 * It describes what was true at capture time. In particular, an undecided
 * requirement, an OPEN gap, or an unfinished closure action is a normal and
 * visible part of the report; the shape contains no "complete" assertion.
 */
export const MATRIX_REVISION_SNAPSHOT_FORMAT = 'forgeops.matrix-revision/v1' as const;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const IsoDateTimeSchema = z.iso.datetime();
/**
 * The database hashes the raw snapshot JSON before this schema sees it. These
 * validators therefore constrain shape and size only: they must not trim,
 * default, or otherwise rewrite a value that an export later presents.
 */
const FrozenText = (max: number) => z.string().min(1).max(max);
const FrozenNullableText = (max: number) => FrozenText(max).nullable();

const MatrixRevisionFrozenLocatorSchema = z
  .object({
    page: z.number().int().positive().max(2_147_483_647).nullable(),
    section: FrozenNullableText(120),
    structuralKind: SourceRequirementStructuralKindSchema.optional(),
    offsetStart: z.number().int().nonnegative().max(2_147_483_647).nullable().optional(),
    offsetEnd: z.number().int().nonnegative().max(2_147_483_647).nullable().optional(),
    lineStart: z.number().int().positive().max(2_147_483_647).nullable().optional(),
    lineEnd: z.number().int().positive().max(2_147_483_647).nullable().optional(),
    additional: z.record(z.string(), z.string()),
  })
  .strict();

const MatrixRevisionFrozenCodeDefinitionSchema = z
  .object({
    id: FrozenText(60),
    label: FrozenText(160),
    definition: FrozenText(8_000),
    requiresRationale: z.boolean(),
    requiresEvidence: z.boolean(),
    countsAsGap: z.boolean(),
    requiresExternalAcceptance: z.boolean(),
    isTerminal: z.boolean(),
  })
  .strict();

export const MatrixRevisionFrozenDocumentSchema = z
  .object({
    id: z.uuid(),
    document: z
      .object({
        id: z.uuid(),
        documentNumber: FrozenText(120),
        title: FrozenText(300),
      })
      .strict(),
    revisionLabel: FrozenText(60),
    state: FrozenText(60),
    releasedAt: IsoDateTimeSchema.nullable(),
    contentHashAlgorithm: FrozenText(20),
    contentHashDigest: Sha256Schema,
  })
  .strict();
export type MatrixRevisionFrozenDocument = z.infer<typeof MatrixRevisionFrozenDocumentSchema>;

export const MatrixRevisionFrozenWorkItemSchema = z
  .object({
    id: z.uuid(),
    displayId: WorkItemDisplayIdSchema,
    title: FrozenText(200),
    type: WorkItemTypeSchema,
    state: WorkItemStateSchema,
    priority: PriorityClassSchema.nullable(),
    targetDate: IsoDateTimeSchema.nullable(),
    actualFinish: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type MatrixRevisionFrozenWorkItem = z.infer<typeof MatrixRevisionFrozenWorkItemSchema>;

export const MatrixRevisionFrozenClosureActionSchema = z
  .object({
    id: z.uuid(),
    linkType: GapWorkItemLinkTypeSchema,
    createdAt: IsoDateTimeSchema,
    workItem: MatrixRevisionFrozenWorkItemSchema,
  })
  .strict();
export type MatrixRevisionFrozenClosureAction = z.infer<
  typeof MatrixRevisionFrozenClosureActionSchema
>;

export const MatrixRevisionFrozenGapSchema = z
  .object({
    id: z.uuid(),
    condition: FrozenText(12_000),
    requiresExternalAcceptance: z.boolean(),
    state: GapStateSchema,
    supersedesGapId: z.uuid().nullable(),
    supersededAt: IsoDateTimeSchema.nullable(),
    closedAt: IsoDateTimeSchema.nullable(),
    closedByPersonId: z.uuid().nullable(),
    closureRationale: FrozenNullableText(12_000),
    externalAcceptanceReference: FrozenNullableText(500),
    externalAcceptedAt: IsoDateTimeSchema.nullable(),
    createdAt: IsoDateTimeSchema,
    closureActions: z.array(MatrixRevisionFrozenClosureActionSchema),
  })
  .strict();
export type MatrixRevisionFrozenGap = z.infer<typeof MatrixRevisionFrozenGapSchema>;

export const MatrixRevisionFrozenEvidenceSchema = z
  .object({
    id: z.uuid(),
    summary: FrozenText(8_000),
    sourceLabel: FrozenNullableText(300),
    createdAt: IsoDateTimeSchema,
    artifact: MatrixRevisionFrozenDocumentSchema,
  })
  .strict();
export type MatrixRevisionFrozenEvidence = z.infer<typeof MatrixRevisionFrozenEvidenceSchema>;

export const MatrixRevisionFrozenSchemeSchema = z
  .object({
    id: z.uuid(),
    name: FrozenText(160),
    description: FrozenNullableText(2_000),
  })
  .strict();
export type MatrixRevisionFrozenScheme = z.infer<typeof MatrixRevisionFrozenSchemeSchema>;

export const MatrixRevisionFrozenAssessmentSchema = z
  .object({
    id: z.uuid(),
    applicability: ApplicabilitySchema,
    tailoringScheme: MatrixRevisionFrozenSchemeSchema.nullable(),
    /** Retained even for a pre-T2 legacy assessment without a governed definition. */
    code: FrozenNullableText(60),
    codeDefinition: MatrixRevisionFrozenCodeDefinitionSchema.nullable(),
    rationale: FrozenNullableText(12_000),
    adjudicatedByPersonId: z.uuid(),
    adjudicatedAt: IsoDateTimeSchema,
    /** Attribution only. The model proposal itself is never authoritative snapshot input. */
    assistantRunId: z.uuid().nullable(),
    assistantProposalId: z.uuid().nullable(),
    applicabilityRequestId: z.uuid().nullable().optional(),
    evidence: z.array(MatrixRevisionFrozenEvidenceSchema),
    gap: MatrixRevisionFrozenGapSchema.nullable(),
  })
  .strict();
export type MatrixRevisionFrozenAssessment = z.infer<typeof MatrixRevisionFrozenAssessmentSchema>;

export const MatrixRevisionFrozenRequirementSchema = z
  .object({
    id: z.uuid(),
    sourceTag: FrozenText(200),
    verbatimText: z.string().min(1),
    sourceModality: FrozenNullableText(40),
    locator: MatrixRevisionFrozenLocatorSchema,
    parentId: z.uuid().nullable(),
    ordinal: z.number().int().nonnegative(),
    provenance: z.enum(['HUMAN_ENTERED', 'STRUCTURED_IMPORT', 'MODEL_EXTRACTED']),
    createdAt: IsoDateTimeSchema,
    assessment: MatrixRevisionFrozenAssessmentSchema.nullable(),
  })
  .strict();
export type MatrixRevisionFrozenRequirement = z.infer<typeof MatrixRevisionFrozenRequirementSchema>;

export const MatrixRevisionSnapshotSchema = z
  .object({
    format: z.literal(MATRIX_REVISION_SNAPSHOT_FORMAT),
    context: z
      .object({
        organizationId: z.uuid(),
        program: z
          .object({
            id: z.uuid(),
            name: FrozenText(160),
          })
          .strict(),
        project: z
          .object({
            id: z.uuid(),
            name: FrozenText(160),
          })
          .strict(),
        requirementSet: z
          .object({
            id: z.uuid(),
            sourceFileSha256: Sha256Schema,
            sourceFileName: FrozenText(300),
            requirementCount: z.number().int().nonnegative(),
            importedAt: IsoDateTimeSchema,
          })
          .strict(),
        sourceDocumentRevision: MatrixRevisionFrozenDocumentSchema,
      })
      .strict(),
    requirements: z.array(MatrixRevisionFrozenRequirementSchema),
  })
  .strict();
export type MatrixRevisionSnapshot = z.infer<typeof MatrixRevisionSnapshotSchema>;

/** Formats emitted from the immutable matrix snapshot, never from live rows. */
export const MatrixRevisionArtifactFormatSchema = z.enum(['CSV', 'XLSX', 'DOCX']);
export type MatrixRevisionArtifactFormat = z.infer<typeof MatrixRevisionArtifactFormatSchema>;

/** Metadata is public; the exact artifact bytes travel only through an authenticated download. */
export const MatrixRevisionArtifactSchema = z
  .object({
    id: z.uuid(),
    matrixRevisionId: z.uuid(),
    format: MatrixRevisionArtifactFormatSchema,
    contentSha256: Sha256Schema,
    rendererVersion: z.string().trim().min(1).max(80),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type MatrixRevisionArtifact = z.infer<typeof MatrixRevisionArtifactSchema>;

export const MatrixRevisionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
    sourceDocumentRevisionId: z.uuid(),
    snapshotFormatVersion: z.literal(MATRIX_REVISION_SNAPSHOT_FORMAT),
    snapshot: MatrixRevisionSnapshotSchema,
    snapshotSha256: Sha256Schema,
    capturedByPersonId: z.uuid(),
    capturedAt: IsoDateTimeSchema,
    artifacts: z.array(MatrixRevisionArtifactSchema).default([]),
  })
  .strict();
export type MatrixRevision = z.infer<typeof MatrixRevisionSchema>;

/** The selected matrix is always explicit; there is no project's "latest" corpus. */
export const MatrixRevisionFreezeRequestSchema = z
  .object({
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
  })
  .strict();
export type MatrixRevisionFreezeRequest = z.infer<typeof MatrixRevisionFreezeRequestSchema>;

export const MatrixRevisionListQuerySchema = z
  .object({
    projectId: z.uuid(),
    requirementSetId: z.uuid(),
  })
  .strict();
export type MatrixRevisionListQuery = z.infer<typeof MatrixRevisionListQuerySchema>;

export const MatrixRevisionPathSchema = z.object({ matrixRevisionId: z.uuid() }).strict();
export type MatrixRevisionPath = z.infer<typeof MatrixRevisionPathSchema>;

export const MatrixRevisionArtifactPathSchema = z
  .object({
    matrixRevisionId: z.uuid(),
    format: MatrixRevisionArtifactFormatSchema,
  })
  .strict();
export type MatrixRevisionArtifactPath = z.infer<typeof MatrixRevisionArtifactPathSchema>;
