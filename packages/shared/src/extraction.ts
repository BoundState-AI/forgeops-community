// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * T5 extraction contracts under [D-0047].
 *
 * ORACLE proposes; FORGE verifies quoted spans against a frozen canonical-text
 * artifact and only a human disposition can promote anything into a
 * SourceRequirement. Original source-file identity and canonical-text identity
 * are deliberately separate.
 */

export const FORGE_CANONICAL_TEXT_FORMAT = 'forge-canonical-text/v1' as const;
export const FORGE_CANONICAL_TEXT_EXTRACTOR_ID = 'forgeops.canonical-text' as const;
export const FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION = 'v1' as const;
export const FORGE_CANONICAL_TEXT_ENCODING = 'UTF-8' as const;
export const FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION = 'NFC' as const;
export const FORGE_CANONICAL_TEXT_LINE_ENDING = 'LF' as const;
export const EXTRACTION_CONTRACT_VERSION = 'forgeops.oracle-extraction/v1' as const;
export const EXTRACTION_JOB_TYPE = 'requirement_extraction' as const;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const IsoDateTimeSchema = z.iso.datetime();
const NonEmptyText = (max: number) => z.string().trim().min(1).max(max);

export const OcrDispositionSchema = z.enum(['NOT_APPLICABLE', 'NONE', 'OCR_APPLIED']);
export type OcrDisposition = z.infer<typeof OcrDispositionSchema>;

export const ExtractionRunStateSchema = z.enum([
  'PENDING',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'PROMOTED',
]);
export type ExtractionRunState = z.infer<typeof ExtractionRunStateSchema>;

export const ExtractionProviderKindSchema = z.enum(['ORACLE', 'FAKE']);
export type ExtractionProviderKind = z.infer<typeof ExtractionProviderKindSchema>;

export const CandidateOriginSchema = z.enum(['MODEL_EXTRACTED', 'HUMAN_ENTERED']);
export type CandidateOrigin = z.infer<typeof CandidateOriginSchema>;

export const CandidateDispositionKindSchema = z.enum(['ACCEPT', 'EDIT', 'REJECT']);
export type CandidateDispositionKind = z.infer<typeof CandidateDispositionKindSchema>;

/**
 * Immutable FORGE-owned character stream used for span proof.
 *
 * `originalSourceFileSha256` is the identity of the original file.
 * `contentSha256` is the identity of the stored canonical UTF-8 bytes.
 * They must never be treated as interchangeable, and the canonical bytes are
 * never claimed to be the original PDF (or other) byte stream.
 */
export const CanonicalSourceArtifactSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    documentRevisionId: z.uuid(),
    originalSourceFileSha256: Sha256Schema,
    formatVersion: z.literal(FORGE_CANONICAL_TEXT_FORMAT),
    extractorId: NonEmptyText(80),
    extractorVersion: NonEmptyText(40),
    encoding: z.literal(FORGE_CANONICAL_TEXT_ENCODING),
    unicodeNormalization: z.literal(FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION),
    lineEndingRule: z.literal(FORGE_CANONICAL_TEXT_LINE_ENDING),
    ocrDisposition: OcrDispositionSchema,
    ocrProvenance: NonEmptyText(500).nullable(),
    contentSha256: Sha256Schema,
    createdByPersonId: z.uuid(),
    createdAt: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.ocrDisposition === 'OCR_APPLIED' && value.ocrProvenance === null) {
      context.addIssue({
        code: 'custom',
        message: 'OCR_APPLIED requires ocrProvenance naming the OCR path.',
        path: ['ocrProvenance'],
      });
    }
    if (value.ocrDisposition !== 'OCR_APPLIED' && value.ocrProvenance !== null) {
      context.addIssue({
        code: 'custom',
        message: 'ocrProvenance is only set when OCR was applied.',
        path: ['ocrProvenance'],
      });
    }
  });
export type CanonicalSourceArtifact = z.infer<typeof CanonicalSourceArtifactSchema>;

export const FreezeCanonicalSourceArtifactRequestSchema = z
  .object({
    documentRevisionId: z.uuid(),
    originalSourceFileSha256: Sha256Schema,
    /** Raw source text before pinned canonicalization rules are applied. */
    sourceText: z.string().min(1),
    ocrDisposition: OcrDispositionSchema.default('NOT_APPLICABLE'),
    ocrProvenance: NonEmptyText(500).nullable().default(null),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.ocrDisposition === 'OCR_APPLIED' && value.ocrProvenance === null) {
      context.addIssue({
        code: 'custom',
        message: 'OCR_APPLIED requires ocrProvenance naming the OCR path.',
        path: ['ocrProvenance'],
      });
    }
    if (value.ocrDisposition !== 'OCR_APPLIED' && value.ocrProvenance !== null) {
      context.addIssue({
        code: 'custom',
        message: 'ocrProvenance is only set when OCR was applied.',
        path: ['ocrProvenance'],
      });
    }
  });
export type FreezeCanonicalSourceArtifactRequest = z.infer<
  typeof FreezeCanonicalSourceArtifactRequestSchema
>;

export const ExtractionRulePackSchema = z
  .object({
    name: NonEmptyText(120),
    version: NonEmptyText(40),
    digest: Sha256Schema,
  })
  .strict();
export type ExtractionRulePack = z.infer<typeof ExtractionRulePackSchema>;

/**
 * Semantic fingerprint inputs only. Transport fields (URLs, correlation ids,
 * callbacks, display names, credentials) must never enter this object.
 */
export const ExtractionJobFingerprintInputSchema = z
  .object({
    contractVersion: z.literal(EXTRACTION_CONTRACT_VERSION),
    organizationId: z.uuid(),
    jobType: z.literal(EXTRACTION_JOB_TYPE),
    documentRevisionId: z.uuid(),
    originalSourceFileSha256: Sha256Schema,
    canonicalContentSha256: Sha256Schema,
    rulePack: ExtractionRulePackSchema,
    analysisOptions: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  })
  .strict();
export type ExtractionJobFingerprintInput = z.infer<typeof ExtractionJobFingerprintInputSchema>;

export const RequirementCandidateLocatorSchema = z
  .object({
    page: z.number().int().positive().max(2_147_483_647).nullable(),
    section: NonEmptyText(120).nullable(),
    additional: z.record(z.string(), z.string()),
  })
  .strict();
export type RequirementCandidateLocator = z.infer<typeof RequirementCandidateLocatorSchema>;

/**
 * A proposal only. `claimedVerbatimText` must equal the re-derived span at
 * [byteStart, byteEnd) over the run's canonical artifact before persistence.
 * `confidence` is display-only and must never authorize anything.
 */
export const RequirementCandidateSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    extractionRunId: z.uuid(),
    ordinal: z.number().int().nonnegative(),
    candidateOrigin: CandidateOriginSchema,
    claimedSourceTag: NonEmptyText(200).nullable(),
    claimedVerbatimText: z.string().min(1),
    byteStart: z.number().int().nonnegative(),
    byteEnd: z.number().int().positive(),
    sourceModality: NonEmptyText(40).nullable(),
    parentSourceTag: NonEmptyText(200).nullable(),
    locator: RequirementCandidateLocatorSchema,
    confidence: z.number().min(0).max(1),
    candidateDigest: Sha256Schema,
    createdAt: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.byteEnd <= value.byteStart) {
      context.addIssue({
        code: 'custom',
        message: 'byteEnd must be greater than byteStart.',
        path: ['byteEnd'],
      });
    }
  });
export type RequirementCandidate = z.infer<typeof RequirementCandidateSchema>;

/**
 * Provider-shaped candidate before FORGE assigns ids or digests. Used at the
 * admission boundary so tests can feed hostile ORACLE-like payloads.
 */
export const ProposedRequirementCandidateSchema = z
  .object({
    claimedSourceTag: NonEmptyText(200).nullable().default(null),
    claimedVerbatimText: z.string().min(1),
    byteStart: z.number().int().nonnegative(),
    byteEnd: z.number().int().positive(),
    sourceModality: NonEmptyText(40).nullable().default(null),
    parentSourceTag: NonEmptyText(200).nullable().default(null),
    locator: RequirementCandidateLocatorSchema.default({
      page: null,
      section: null,
      additional: {},
    }),
    confidence: z.number().min(0).max(1).default(0),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.byteEnd <= value.byteStart) {
      context.addIssue({
        code: 'custom',
        message: 'byteEnd must be greater than byteStart.',
        path: ['byteEnd'],
      });
    }
  });
export type ProposedRequirementCandidate = z.infer<typeof ProposedRequirementCandidateSchema>;

export const ExtractionRunSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    documentRevisionId: z.uuid(),
    canonicalSourceArtifactId: z.uuid(),
    originalSourceFileSha256: Sha256Schema,
    canonicalContentSha256: Sha256Schema,
    jobFingerprint: Sha256Schema,
    contractVersion: z.literal(EXTRACTION_CONTRACT_VERSION),
    jobType: z.literal(EXTRACTION_JOB_TYPE),
    rulePack: ExtractionRulePackSchema,
    analysisOptions: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
    providerKind: ExtractionProviderKindSchema,
    externalJobId: NonEmptyText(200).nullable(),
    state: ExtractionRunStateSchema,
    failureCode: NonEmptyText(80).nullable(),
    candidateSetDigest: Sha256Schema.nullable(),
    requestedByPersonId: z.uuid(),
    createdAt: IsoDateTimeSchema,
    completedAt: IsoDateTimeSchema.nullable(),
  })
  .strict();
export type ExtractionRun = z.infer<typeof ExtractionRunSchema>;

export const EXTRACTION_RUN_PAGE_LIMIT = 50;
export const EXTRACTION_RUN_MAX_QUERY_OFFSET = 10_000;

const ExtractionRunQueryInteger = z
  .union([z.number().int(), z.string().regex(/^\d{1,6}$/)])
  .transform((value) => (typeof value === 'number' ? value : Number(value)));

/** Bounded organization-scoped extraction history; query strings remain narrow decimal integers. */
export const ExtractionRunListQuerySchema = z
  .object({
    limit: ExtractionRunQueryInteger.pipe(z.number().int().min(1).max(100)).default(
      EXTRACTION_RUN_PAGE_LIMIT,
    ),
    offset: ExtractionRunQueryInteger.pipe(
      z.number().int().min(0).max(EXTRACTION_RUN_MAX_QUERY_OFFSET),
    ).default(0),
  })
  .strict();
export type ExtractionRunListQuery = z.infer<typeof ExtractionRunListQuerySchema>;

export const ExtractionRunPageSchema = z
  .object({
    items: z.array(ExtractionRunSchema).max(100),
    total: z.number().int().nonnegative(),
    limit: z.number().int().min(1).max(100),
    offset: z.number().int().min(0).max(EXTRACTION_RUN_MAX_QUERY_OFFSET),
    hasMore: z.boolean(),
  })
  .strict();
export type ExtractionRunPage = z.infer<typeof ExtractionRunPageSchema>;

export const RequirementCandidateDispositionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    requirementCandidateId: z.uuid(),
    kind: CandidateDispositionKindSchema,
    /**
     * Corrected span for EDIT when the human re-selects offsets. Verbatim is
     * re-derived from the canonical artifact; free rewrite of quoted wording
     * is not permitted while retaining model-extracted provenance.
     */
    selectedByteStart: z.number().int().nonnegative().nullable(),
    selectedByteEnd: z.number().int().positive().nullable(),
    rederivedVerbatimText: z.string().min(1).nullable(),
    sourceTag: NonEmptyText(200).nullable(),
    sourceModality: NonEmptyText(40).nullable(),
    parentSourceTag: NonEmptyText(200).nullable(),
    locator: RequirementCandidateLocatorSchema.nullable(),
    reason: NonEmptyText(4_000).nullable(),
    disposedByPersonId: z.uuid(),
    disposedAt: IsoDateTimeSchema,
  })
  .strict();
export type RequirementCandidateDisposition = z.infer<typeof RequirementCandidateDispositionSchema>;

/**
 * Client disposition command. Quoted wording is never accepted from the caller:
 * a corrected span supplies offsets only; FORGE re-derives text server-side.
 */
export const RecordCandidateDispositionRequestSchema = z
  .object({
    kind: CandidateDispositionKindSchema,
    selectedByteStart: z.number().int().nonnegative().nullable().default(null),
    selectedByteEnd: z.number().int().positive().nullable().default(null),
    sourceTag: NonEmptyText(200).nullable().default(null),
    sourceModality: NonEmptyText(40).nullable().default(null),
    parentSourceTag: NonEmptyText(200).nullable().default(null),
    locator: RequirementCandidateLocatorSchema.nullable().default(null),
    reason: NonEmptyText(4_000).nullable().default(null),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.kind === 'REJECT' && (value.reason === null || value.reason.trim() === '')) {
      context.addIssue({
        code: 'custom',
        message: 'Rejection requires a non-blank reason.',
        path: ['reason'],
      });
    }
    const hasStart = value.selectedByteStart !== null;
    const hasEnd = value.selectedByteEnd !== null;
    if (hasStart !== hasEnd) {
      context.addIssue({
        code: 'custom',
        message: 'Corrected span requires both selectedByteStart and selectedByteEnd.',
        path: ['selectedByteEnd'],
      });
    }
    if (
      hasStart &&
      hasEnd &&
      value.selectedByteEnd !== null &&
      value.selectedByteStart !== null &&
      value.selectedByteEnd <= value.selectedByteStart
    ) {
      context.addIssue({
        code: 'custom',
        message: 'selectedByteEnd must be greater than selectedByteStart.',
        path: ['selectedByteEnd'],
      });
    }
    if (value.kind === 'ACCEPT' && hasStart) {
      context.addIssue({
        code: 'custom',
        message: 'ACCEPT cannot change the span; use EDIT with corrected offsets.',
        path: ['selectedByteStart'],
      });
    }
  });
export type RecordCandidateDispositionRequest = z.infer<
  typeof RecordCandidateDispositionRequestSchema
>;

export const AddHumanCandidateRequestSchema = z
  .object({
    claimedSourceTag: NonEmptyText(200).nullable().default(null),
    byteStart: z.number().int().nonnegative(),
    byteEnd: z.number().int().positive(),
    sourceModality: NonEmptyText(40).nullable().default(null),
    parentSourceTag: NonEmptyText(200).nullable().default(null),
    locator: RequirementCandidateLocatorSchema.default({
      page: null,
      section: null,
      additional: {},
    }),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.byteEnd <= value.byteStart) {
      context.addIssue({
        code: 'custom',
        message: 'byteEnd must be greater than byteStart.',
        path: ['byteEnd'],
      });
    }
  });
export type AddHumanCandidateRequest = z.infer<typeof AddHumanCandidateRequestSchema>;

export const RequirementCandidatePathSchema = z
  .object({
    requirementCandidateId: z.uuid(),
  })
  .strict();

/**
 * Terminal human attestation that an extraction run's corpus is empty
 * (zero candidates, or every latest disposition is REJECT). Required before
 * empty promotion. Immutable; one per extraction run.
 */
export const ExtractionEmptyAttestationSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    extractionRunId: z.uuid(),
    rationale: NonEmptyText(4_000),
    attestedByPersonId: z.uuid(),
    attestedSessionId: z.uuid().nullable(),
    attestedAt: IsoDateTimeSchema,
  })
  .strict();
export type ExtractionEmptyAttestation = z.infer<typeof ExtractionEmptyAttestationSchema>;

export const AttestEmptyExtractionRunRequestSchema = z
  .object({
    rationale: NonEmptyText(4_000),
  })
  .strict();
export type AttestEmptyExtractionRunRequest = z.infer<typeof AttestEmptyExtractionRunRequestSchema>;

export const ExtractionPromotionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    extractionRunId: z.uuid(),
    requirementSetId: z.uuid(),
    promotionFingerprint: Sha256Schema,
    /** Set when the promotion imported zero requirements (empty corpus path). */
    emptyAttestationId: z.uuid().nullable(),
    promotedByPersonId: z.uuid(),
    promotedAt: IsoDateTimeSchema,
  })
  .strict();
export type ExtractionPromotion = z.infer<typeof ExtractionPromotionSchema>;

export const SpanVerificationResultSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('MATCH'),
      verbatimText: z.string().min(1),
      byteStart: z.number().int().nonnegative(),
      byteEnd: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('SOURCE_TEXT_MISMATCH'),
      byteStart: z.number().int().nonnegative(),
      byteEnd: z.number().int().positive(),
      claimedVerbatimText: z.string(),
      rederivedVerbatimText: z.string().nullable(),
      detail: NonEmptyText(500),
    })
    .strict(),
]);
export type SpanVerificationResult = z.infer<typeof SpanVerificationResultSchema>;

/**
 * Request a FORGE-owned extraction run against a frozen canonical artifact.
 *
 * `deliberateRerunKey`, when supplied, is mixed into the semantic fingerprint so
 * a human can force a new run identity without smuggling transport fields.
 * Omitting it reuses an existing run for the same source and analysis semantics.
 */
export const RequestExtractionRunSchema = z
  .object({
    documentRevisionId: z.uuid(),
    canonicalSourceArtifactId: z.uuid(),
    rulePack: ExtractionRulePackSchema,
    analysisOptions: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
      .default({}),
    deliberateRerunKey: NonEmptyText(120).nullable().default(null),
  })
  .strict();
export type RequestExtractionRunRequest = z.infer<typeof RequestExtractionRunSchema>;

export const ExtractionRunPathSchema = z
  .object({
    extractionRunId: z.uuid(),
  })
  .strict();
export type ExtractionRunPath = z.infer<typeof ExtractionRunPathSchema>;

export const ExtractionRunWithCandidatesSchema = ExtractionRunSchema.extend({
  candidates: z.array(RequirementCandidateSchema),
});
export type ExtractionRunWithCandidates = z.infer<typeof ExtractionRunWithCandidatesSchema>;

/**
 * Full review surface for one extraction run. Latest disposition is the
 * authority for promotion readiness; confidence is never consulted here.
 */
export const ExtractionReviewItemSchema = z
  .object({
    candidate: RequirementCandidateSchema,
    latestDisposition: RequirementCandidateDispositionSchema.nullable(),
    resolved: z.boolean(),
  })
  .strict();
export type ExtractionReviewItem = z.infer<typeof ExtractionReviewItemSchema>;

export const ExtractionReviewSchema = z
  .object({
    run: ExtractionRunSchema,
    items: z.array(ExtractionReviewItemSchema),
    unresolvedCandidateIds: z.array(z.uuid()),
    promotion: ExtractionPromotionSchema.nullable(),
    /** Present after a terminal empty-corpus attestation (Track B). */
    emptyAttestation: ExtractionEmptyAttestationSchema.nullable(),
  })
  .strict();
export type ExtractionReview = z.infer<typeof ExtractionReviewSchema>;

export const ExtractionPromotionResultSchema = z
  .object({
    run: ExtractionRunSchema,
    promotion: ExtractionPromotionSchema,
    requirementSetId: z.uuid(),
    importedCount: z.number().int().nonnegative(),
    alreadyPromoted: z.boolean(),
  })
  .strict();
export type ExtractionPromotionResult = z.infer<typeof ExtractionPromotionResultSchema>;
