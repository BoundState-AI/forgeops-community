// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  AddHumanCandidateRequestSchema,
  AttestEmptyExtractionRunRequestSchema,
  CanonicalSourceArtifactSchema,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_JOB_TYPE,
  ExtractionEmptyAttestationSchema,
  ExtractionJobFingerprintInputSchema,
  ExtractionPromotionResultSchema,
  ExtractionPromotionSchema,
  ExtractionReviewSchema,
  ExtractionRunListQuerySchema,
  ExtractionRunPageSchema,
  ExtractionRunStateSchema,
  FORGE_CANONICAL_TEXT_ENCODING,
  FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
  FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
  FORGE_CANONICAL_TEXT_FORMAT,
  FORGE_CANONICAL_TEXT_LINE_ENDING,
  FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
  FreezeCanonicalSourceArtifactRequestSchema,
  ProposedRequirementCandidateSchema,
  RecordCandidateDispositionRequestSchema,
  RequirementCandidateDispositionSchema,
  RequirementCandidateSchema,
} from './extraction';

const UUID = '0190f000-0000-7000-8000-000000000001';
const SHA = 'a'.repeat(64);

describe('extraction run directory contracts', () => {
  it('defaults and bounds pagination without accepting ambiguous numeric strings', () => {
    expect(ExtractionRunListQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
    expect(ExtractionRunListQuerySchema.parse({ limit: '25', offset: '50' })).toEqual({
      limit: 25,
      offset: 50,
    });
    expect(ExtractionRunListQuerySchema.safeParse({ limit: '1e2' }).success).toBe(false);
    expect(ExtractionRunListQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(ExtractionRunListQuerySchema.safeParse({ offset: 10_001 }).success).toBe(false);
  });

  it('requires bounded list accounting', () => {
    expect(
      ExtractionRunPageSchema.safeParse({
        items: [],
        total: 0,
        limit: 50,
        offset: 0,
        hasMore: false,
      }).success,
    ).toBe(true);
    expect(
      ExtractionRunPageSchema.safeParse({
        items: [],
        total: 1,
        limit: 101,
        offset: 0,
        hasMore: true,
      }).success,
    ).toBe(false);
  });
});

describe('T5a: extraction contracts keep original-file and canonical-text identities separate', () => {
  it('requires both original source-file and canonical-text digests on the artifact', () => {
    const parsed = CanonicalSourceArtifactSchema.safeParse({
      id: UUID,
      organizationId: UUID,
      documentRevisionId: UUID,
      originalSourceFileSha256: 'b'.repeat(64),
      formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
      extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
      extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
      encoding: FORGE_CANONICAL_TEXT_ENCODING,
      unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
      lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
      ocrDisposition: 'NOT_APPLICABLE',
      ocrProvenance: null,
      contentSha256: SHA,
      createdByPersonId: UUID,
      createdAt: '2026-08-04T18:00:00.000Z',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.originalSourceFileSha256).not.toBe(parsed.data.contentSha256);
    }
  });

  it('refuses OCR_APPLIED without provenance and refuses provenance without OCR', () => {
    expect(
      FreezeCanonicalSourceArtifactRequestSchema.safeParse({
        documentRevisionId: UUID,
        originalSourceFileSha256: SHA,
        sourceText: 'shall meet the threshold of 10 kPa',
        ocrDisposition: 'OCR_APPLIED',
        ocrProvenance: null,
      }).success,
    ).toBe(false);

    expect(
      FreezeCanonicalSourceArtifactRequestSchema.safeParse({
        documentRevisionId: UUID,
        originalSourceFileSha256: SHA,
        sourceText: 'shall meet the threshold of 10 kPa',
        ocrDisposition: 'NONE',
        ocrProvenance: 'synthetic-ocr/v1',
      }).success,
    ).toBe(false);

    expect(
      CanonicalSourceArtifactSchema.safeParse({
        id: UUID,
        organizationId: UUID,
        documentRevisionId: UUID,
        originalSourceFileSha256: 'b'.repeat(64),
        formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
        extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
        extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
        encoding: FORGE_CANONICAL_TEXT_ENCODING,
        unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
        lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
        ocrDisposition: 'OCR_APPLIED',
        ocrProvenance: null,
        contentSha256: SHA,
        createdByPersonId: UUID,
        createdAt: '2026-08-04T18:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      CanonicalSourceArtifactSchema.safeParse({
        id: UUID,
        organizationId: UUID,
        documentRevisionId: UUID,
        originalSourceFileSha256: 'b'.repeat(64),
        formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
        extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
        extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
        encoding: FORGE_CANONICAL_TEXT_ENCODING,
        unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
        lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
        ocrDisposition: 'NONE',
        ocrProvenance: 'synthetic-ocr/v1',
        contentSha256: SHA,
        createdByPersonId: UUID,
        createdAt: '2026-08-04T18:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('excludes transport fields from the job fingerprint schema', () => {
    const base = {
      contractVersion: EXTRACTION_CONTRACT_VERSION,
      organizationId: UUID,
      jobType: EXTRACTION_JOB_TYPE,
      documentRevisionId: UUID,
      originalSourceFileSha256: SHA,
      canonicalContentSha256: 'c'.repeat(64),
      rulePack: { name: 'synthetic-rules', version: '1', digest: 'd'.repeat(64) },
      analysisOptions: { includeNotes: false },
    };

    expect(ExtractionJobFingerprintInputSchema.safeParse(base).success).toBe(true);
    expect(
      ExtractionJobFingerprintInputSchema.safeParse({
        ...base,
        downloadUrl: 'https://example.invalid/file',
      }).success,
    ).toBe(false);
    expect(
      ExtractionJobFingerprintInputSchema.safeParse({
        ...base,
        correlationId: 'corr-1',
      }).success,
    ).toBe(false);
  });

  it('keeps confidence as a bounded display field on candidates', () => {
    const base = {
      id: UUID,
      organizationId: UUID,
      extractionRunId: UUID,
      ordinal: 0,
      candidateOrigin: 'MODEL_EXTRACTED' as const,
      claimedSourceTag: '4.1',
      claimedVerbatimText: 'shall meet the threshold of 10 kPa',
      byteStart: 0,
      byteEnd: 34,
      sourceModality: 'shall',
      parentSourceTag: null,
      locator: { page: 1, section: '4', additional: {} },
      confidence: 0.99,
      candidateDigest: SHA,
      createdAt: '2026-08-04T18:00:00.000Z',
    };

    expect(RequirementCandidateSchema.safeParse(base).success).toBe(true);
    expect(
      RequirementCandidateSchema.safeParse({ ...base, candidateOrigin: 'HUMAN_ENTERED' }).success,
    ).toBe(true);
    expect(RequirementCandidateSchema.safeParse({ ...base, confidence: 1.01 }).success).toBe(false);
    expect(
      RequirementCandidateSchema.safeParse({ ...base, byteEnd: 0, byteStart: 1 }).success,
    ).toBe(false);
    expect(
      ProposedRequirementCandidateSchema.safeParse({
        claimedVerbatimText: 'shall meet the threshold of 10 kPa',
        byteStart: 0,
        byteEnd: 34,
      }).success,
    ).toBe(true);
    expect(
      ProposedRequirementCandidateSchema.safeParse({
        claimedVerbatimText: 'shall meet the threshold of 10 kPa',
        byteStart: 10,
        byteEnd: 10,
      }).success,
    ).toBe(false);
  });

  it('validates disposition and human-candidate requests without accepting free rewrite wording', () => {
    expect(RecordCandidateDispositionRequestSchema.safeParse({ kind: 'ACCEPT' }).success).toBe(
      true,
    );
    expect(
      RecordCandidateDispositionRequestSchema.safeParse({ kind: 'REJECT', reason: null }).success,
    ).toBe(false);
    expect(
      RecordCandidateDispositionRequestSchema.safeParse({
        kind: 'REJECT',
        reason: 'Out of scope.',
      }).success,
    ).toBe(true);
    expect(
      RecordCandidateDispositionRequestSchema.safeParse({
        kind: 'EDIT',
        selectedByteStart: 1,
        selectedByteEnd: null,
      }).success,
    ).toBe(false);
    expect(
      RecordCandidateDispositionRequestSchema.safeParse({
        kind: 'EDIT',
        selectedByteStart: 10,
        selectedByteEnd: 5,
      }).success,
    ).toBe(false);
    expect(
      RecordCandidateDispositionRequestSchema.safeParse({
        kind: 'ACCEPT',
        selectedByteStart: 0,
        selectedByteEnd: 4,
      }).success,
    ).toBe(false);
    expect(
      RecordCandidateDispositionRequestSchema.safeParse({
        kind: 'EDIT',
        selectedByteStart: 0,
        selectedByteEnd: 10,
        sourceTag: 'T',
      }).success,
    ).toBe(true);

    expect(AddHumanCandidateRequestSchema.safeParse({ byteStart: 0, byteEnd: 10 }).success).toBe(
      true,
    );
    expect(AddHumanCandidateRequestSchema.safeParse({ byteStart: 10, byteEnd: 10 }).success).toBe(
      false,
    );

    expect(ExtractionRunStateSchema.safeParse('PROMOTED').success).toBe(true);

    const disposition = RequirementCandidateDispositionSchema.safeParse({
      id: UUID,
      organizationId: UUID,
      requirementCandidateId: UUID,
      kind: 'EDIT',
      selectedByteStart: 0,
      selectedByteEnd: 10,
      rederivedVerbatimText: 'rederived',
      sourceTag: null,
      sourceModality: null,
      parentSourceTag: null,
      locator: null,
      reason: null,
      disposedByPersonId: UUID,
      disposedAt: '2026-08-05T12:00:00.000Z',
    });
    expect(disposition.success).toBe(true);

    const promotion = ExtractionPromotionSchema.safeParse({
      id: UUID,
      organizationId: UUID,
      extractionRunId: UUID,
      requirementSetId: UUID,
      promotionFingerprint: SHA,
      emptyAttestationId: null,
      promotedByPersonId: UUID,
      promotedAt: '2026-08-05T13:00:00.000Z',
    });
    expect(promotion.success).toBe(true);

    expect(
      AttestEmptyExtractionRunRequestSchema.safeParse({ rationale: 'empty corpus' }).success,
    ).toBe(true);
    expect(AttestEmptyExtractionRunRequestSchema.safeParse({ rationale: '   ' }).success).toBe(
      false,
    );
    expect(
      ExtractionEmptyAttestationSchema.safeParse({
        id: UUID,
        organizationId: UUID,
        extractionRunId: UUID,
        rationale: 'no requirements present',
        attestedByPersonId: UUID,
        attestedSessionId: null,
        attestedAt: '2026-08-06T12:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(
      ExtractionPromotionResultSchema.safeParse({
        run: {
          id: UUID,
          organizationId: UUID,
          documentRevisionId: UUID,
          canonicalSourceArtifactId: UUID,
          originalSourceFileSha256: SHA,
          canonicalContentSha256: 'b'.repeat(64),
          jobFingerprint: 'c'.repeat(64),
          contractVersion: EXTRACTION_CONTRACT_VERSION,
          jobType: EXTRACTION_JOB_TYPE,
          rulePack: { name: 'r', version: '1', digest: SHA },
          analysisOptions: {},
          providerKind: 'FAKE',
          externalJobId: null,
          state: 'PROMOTED',
          failureCode: null,
          candidateSetDigest: SHA,
          requestedByPersonId: UUID,
          createdAt: '2026-08-05T12:00:00.000Z',
          completedAt: '2026-08-05T12:05:00.000Z',
        },
        promotion: promotion.success ? promotion.data : null,
        requirementSetId: UUID,
        importedCount: 1,
        alreadyPromoted: false,
      }).success,
    ).toBe(true);

    expect(
      ExtractionReviewSchema.safeParse({
        run: {
          id: UUID,
          organizationId: UUID,
          documentRevisionId: UUID,
          canonicalSourceArtifactId: UUID,
          originalSourceFileSha256: SHA,
          canonicalContentSha256: 'b'.repeat(64),
          jobFingerprint: 'c'.repeat(64),
          contractVersion: EXTRACTION_CONTRACT_VERSION,
          jobType: EXTRACTION_JOB_TYPE,
          rulePack: { name: 'r', version: '1', digest: SHA },
          analysisOptions: {},
          providerKind: 'FAKE',
          externalJobId: null,
          state: 'SUCCEEDED',
          failureCode: null,
          candidateSetDigest: SHA,
          requestedByPersonId: UUID,
          createdAt: '2026-08-05T12:00:00.000Z',
          completedAt: '2026-08-05T12:05:00.000Z',
        },
        items: [],
        unresolvedCandidateIds: [],
        promotion: null,
        emptyAttestation: null,
      }).success,
    ).toBe(true);
  });
});
