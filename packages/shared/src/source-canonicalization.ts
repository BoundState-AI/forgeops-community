// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { ExtractionRulePackSchema, OcrDispositionSchema } from './extraction';

const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);
const PinnedIdentitySchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:+@-]*$/u);
const ControlledTextSchema = (maximum: number) => z.string().trim().min(1).max(maximum);

export const SOURCE_CANONICALIZATION_PAGE_LIMIT = 100;

export const SourceCanonicalizationListQuerySchema = z.strictObject({
  sourceIntakeIds: z
    .string()
    .max(SOURCE_CANONICALIZATION_PAGE_LIMIT * 37 - 1)
    .transform((value) => value.split(','))
    .pipe(
      z
        .array(z.uuid().transform((value) => value.toLowerCase()))
        .min(1)
        .max(SOURCE_CANONICALIZATION_PAGE_LIMIT)
        .refine((values) => new Set(values).size === values.length),
    )
    .optional(),
});
export const SOURCE_CANONICALIZATION_MAX_OUTPUT_BYTES = 100 * 1024 * 1024;
export const SOURCE_CANONICALIZATION_PROFILE_ID = 'forgeops.tail02.canonicalization' as const;
export const SOURCE_CANONICALIZATION_PROFILE_VERSION = '1.0.0' as const;
export const SOURCE_CANONICALIZATION_FORMAT_VERSION = 'forge-canonical-text/v1' as const;
export const SOURCE_CANONICALIZATION_PROFILE_MATERIAL =
  `${SOURCE_CANONICALIZATION_PROFILE_ID}@${SOURCE_CANONICALIZATION_PROFILE_VERSION}` +
  `|${SOURCE_CANONICALIZATION_FORMAT_VERSION}|UTF-8|NFC|LF`;
export const SOURCE_CANONICALIZATION_PROFILE_DIGEST =
  '6f46b900c599a5cb670973cd3a777c0e5d64dd2d6a2986da1570cef9d0c3f339' as const;

export const SourceCanonicalizationIdempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);

export const CreateCanonicalDocumentRevisionSchema = z.strictObject({
  documentNumber: ControlledTextSchema(120),
  title: ControlledTextSchema(300),
  revisionLabel: ControlledTextSchema(60),
});
export type CreateCanonicalDocumentRevision = z.infer<typeof CreateCanonicalDocumentRevisionSchema>;

export const CanonicalizeSourceIntakeRequestSchema = z.union([
  z.strictObject({
    sourceIntakeId: z.uuid(),
    documentRevisionId: z.uuid(),
  }),
  z.strictObject({
    sourceIntakeId: z.uuid(),
    document: CreateCanonicalDocumentRevisionSchema,
  }),
]);
export type CanonicalizeSourceIntakeRequest = z.infer<typeof CanonicalizeSourceIntakeRequestSchema>;

export const ReleaseCanonicalSourceRequestSchema = z.strictObject({
  canonicalSourceArtifactId: z.uuid(),
  expectedDocumentVersion: z.number().int().positive(),
});
export type ReleaseCanonicalSourceRequest = z.infer<typeof ReleaseCanonicalSourceRequestSchema>;

export const CanonicalSourceWorkflowRequestSchema = z.discriminatedUnion('action', [
  ReleaseCanonicalSourceRequestSchema.extend({ action: z.literal('REVIEW') }),
  ReleaseCanonicalSourceRequestSchema.extend({ action: z.literal('RELEASE') }),
  ReleaseCanonicalSourceRequestSchema.extend({
    action: z.literal('EXTRACT'),
    rulePack: ExtractionRulePackSchema,
  }),
]);
export type CanonicalSourceWorkflowRequest = z.infer<typeof CanonicalSourceWorkflowRequestSchema>;

export const CanonicalSourceWorkflowResponseSchema = z.strictObject({
  nextPath: z
    .string()
    .regex(/^\/(?:document-reviews#review-[a-f0-9-]{36}|extraction-runs\/[a-f0-9-]{36})$/u)
    .nullable(),
});

export const SourceCanonicalizationFailureCodeSchema = z.enum([
  'SOURCE_DIGEST_MISMATCH',
  'SOURCE_SIZE_MISMATCH',
  'SOURCE_OBJECT_MISMATCH',
  'SOURCE_OBJECT_UNAVAILABLE',
  'CANONICALIZATION_UNAVAILABLE',
  'UNSUPPORTED_MEDIA',
  'INVALID_UTF8',
  'CORRUPT_SOURCE',
  'ENCRYPTED_SOURCE',
  'AMBIGUOUS_SOURCE',
  'LIMIT_EXCEEDED',
  'OCR_REQUIRED',
  'OCR_UNAVAILABLE',
  'OCR_UNCERTAIN',
  'INCOMPLETE_ACCOUNTING',
  'EMPTY_SOURCE',
  'ENGINE_FAILURE',
]);
export type SourceCanonicalizationFailureCode = z.infer<
  typeof SourceCanonicalizationFailureCodeSchema
>;

export const SourceCanonicalizationStateSchema = z.enum([
  'PENDING',
  'SUCCEEDED',
  'QUARANTINED',
  'RETRYABLE',
  'FAILED',
]);
export type SourceCanonicalizationState = z.infer<typeof SourceCanonicalizationStateSchema>;

export const SourceAccountingKindSchema = z.enum(['LINE', 'ROW', 'VALUE', 'BLOCK', 'PAGE']);
export type SourceAccountingKind = z.infer<typeof SourceAccountingKindSchema>;

export const ControlledDocumentRevisionStateSchema = z.enum([
  'DRAFT',
  'UNDER_REVIEW',
  'APPROVED',
  'RELEASED',
  'OBSOLETE',
  'ARCHIVED',
]);

export const ControlledDocumentRevisionSummarySchema = z.strictObject({
  id: z.uuid(),
  documentId: z.uuid(),
  documentNumber: ControlledTextSchema(120),
  title: ControlledTextSchema(300),
  revisionLabel: ControlledTextSchema(60),
  state: ControlledDocumentRevisionStateSchema,
  version: z.number().int().positive(),
});
export type ControlledDocumentRevisionSummary = z.infer<
  typeof ControlledDocumentRevisionSummarySchema
>;

export const CanonicalSourceArtifactSummarySchema = z
  .strictObject({
    id: z.uuid(),
    projectId: z.uuid(),
    sourceIntakeId: z.uuid(),
    documentRevision: ControlledDocumentRevisionSummarySchema,
    originalSourceFileSha256: Sha256Schema,
    canonicalContentSha256: Sha256Schema,
    parserId: PinnedIdentitySchema,
    parserVersion: PinnedIdentitySchema,
    formatVersion: z.literal(SOURCE_CANONICALIZATION_FORMAT_VERSION),
    encoding: z.literal('UTF-8'),
    unicodeNormalization: z.literal('NFC'),
    lineEndingRule: z.literal('LF'),
    ocrDisposition: OcrDispositionSchema,
    ocrProvenance: z.string().trim().min(1).max(500).nullable(),
    accountingKind: SourceAccountingKindSchema,
    accountingUnitCount: z.number().int().positive().max(1_000_000),
    sourceMapSpanCount: z.number().int().positive().max(2_000_000),
    createdByPersonId: z.uuid(),
    createdAt: z.iso.datetime({ offset: true }),
  })
  .superRefine((value, context) => {
    if (value.ocrDisposition === 'OCR_APPLIED' && value.ocrProvenance === null) {
      context.addIssue({
        code: 'custom',
        message: 'OCR_APPLIED requires pinned OCR provenance.',
        path: ['ocrProvenance'],
      });
    }
    if (value.ocrDisposition !== 'OCR_APPLIED' && value.ocrProvenance !== null) {
      context.addIssue({
        code: 'custom',
        message: 'OCR provenance is only retained when OCR was applied.',
        path: ['ocrProvenance'],
      });
    }
  });
export type CanonicalSourceArtifactSummary = z.infer<typeof CanonicalSourceArtifactSummarySchema>;

export const SourceCanonicalizationAttemptSummarySchema = z
  .strictObject({
    id: z.uuid(),
    projectId: z.uuid(),
    sourceIntakeId: z.uuid(),
    state: SourceCanonicalizationStateSchema,
    originalSourceFileSha256: Sha256Schema,
    parserId: PinnedIdentitySchema.nullable(),
    parserVersion: PinnedIdentitySchema.nullable(),
    failureCode: SourceCanonicalizationFailureCodeSchema.nullable(),
    artifact: CanonicalSourceArtifactSummarySchema.nullable(),
    createdByPersonId: z.uuid(),
    createdAt: z.iso.datetime({ offset: true }),
  })
  .superRefine((value, context) => {
    const succeeded = value.state === 'SUCCEEDED';
    if (
      succeeded !== (value.artifact !== null) ||
      (value.state === 'PENDING'
        ? value.failureCode !== null
        : succeeded === (value.failureCode !== null)) ||
      (value.parserId === null) !== (value.parserVersion === null) ||
      (succeeded && value.parserId === null)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Canonicalization success and quarantine fields are inconsistent.',
      });
    }
    if (
      value.artifact !== null &&
      (value.artifact.projectId !== value.projectId ||
        value.artifact.sourceIntakeId !== value.sourceIntakeId ||
        value.artifact.originalSourceFileSha256 !== value.originalSourceFileSha256 ||
        value.artifact.parserId !== value.parserId ||
        value.artifact.parserVersion !== value.parserVersion)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Canonical artifact lineage does not match its attempt.',
        path: ['artifact'],
      });
    }
  });
export type SourceCanonicalizationAttemptSummary = z.infer<
  typeof SourceCanonicalizationAttemptSummarySchema
>;

export const SourceCanonicalizationResultSchema = z
  .strictObject({
    outcome: z.enum(['PENDING', 'SUCCEEDED', 'QUARANTINED', 'RETRYABLE', 'FAILED', 'REPLAYED']),
    attempt: SourceCanonicalizationAttemptSummarySchema,
  })
  .superRefine((value, context) => {
    if (value.outcome !== 'REPLAYED' && value.outcome !== value.attempt.state) {
      context.addIssue({
        code: 'custom',
        message: 'A non-replayed result outcome must match its terminal attempt state.',
        path: ['outcome'],
      });
    }
  });
export type SourceCanonicalizationResult = z.infer<typeof SourceCanonicalizationResultSchema>;

export const SourceCanonicalizationCollectionSchema = z
  .strictObject({
    items: z
      .array(SourceCanonicalizationAttemptSummarySchema)
      .max(SOURCE_CANONICALIZATION_PAGE_LIMIT),
    complete: z.boolean(),
  })
  .superRefine((value, context) => {
    const sourceIntakeIds = new Set<string>();
    value.items.forEach((attempt, index) => {
      if (sourceIntakeIds.has(attempt.sourceIntakeId)) {
        context.addIssue({
          code: 'custom',
          message: 'A canonicalization collection may expose only the latest attempt per source.',
          path: ['items', index, 'sourceIntakeId'],
        });
      }
      sourceIntakeIds.add(attempt.sourceIntakeId);
    });
  });
export type SourceCanonicalizationCollection = z.infer<
  typeof SourceCanonicalizationCollectionSchema
>;
