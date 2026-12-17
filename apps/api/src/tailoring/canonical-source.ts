// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import {
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_JOB_TYPE,
  FORGE_CANONICAL_TEXT_ENCODING,
  FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
  FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
  FORGE_CANONICAL_TEXT_FORMAT,
  FORGE_CANONICAL_TEXT_LINE_ENDING,
  FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
  type ExtractionJobFingerprintInput,
  type OcrDisposition,
  type ProposedRequirementCandidate,
  type SpanVerificationResult,
} from '@forgeops/shared';

/**
 * Pinned FORGE canonicalization for span proof ([D-0047]).
 *
 * These rules define the character stream that candidate byte offsets address.
 * They do not redefine the original source file: the original-file SHA-256 and
 * the canonical-text SHA-256 remain separate identities.
 */
export interface CanonicalizationResult {
  formatVersion: typeof FORGE_CANONICAL_TEXT_FORMAT;
  extractorId: typeof FORGE_CANONICAL_TEXT_EXTRACTOR_ID;
  extractorVersion: typeof FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION;
  encoding: typeof FORGE_CANONICAL_TEXT_ENCODING;
  unicodeNormalization: typeof FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION;
  lineEndingRule: typeof FORGE_CANONICAL_TEXT_LINE_ENDING;
  content: Uint8Array;
  contentSha256: string;
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Apply the pinned forge-canonical-text/v1 rules and hash the exact bytes that
 * will be stored. Callers must also record the original source-file SHA-256
 * separately; this function never confuses the two.
 */
export function canonicalizeSourceText(sourceText: string): CanonicalizationResult {
  const normalized = sourceText.normalize(FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION);
  const withLf = normalized.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const content = new TextEncoder().encode(withLf);

  return {
    formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
    extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
    extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
    encoding: FORGE_CANONICAL_TEXT_ENCODING,
    unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
    lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
    content,
    contentSha256: sha256Hex(content),
  };
}

export function rederiveSpan(
  canonicalBytes: Uint8Array,
  byteStart: number,
  byteEnd: number,
): string | null {
  if (
    !Number.isSafeInteger(byteStart) ||
    !Number.isSafeInteger(byteEnd) ||
    byteStart < 0 ||
    byteEnd <= byteStart ||
    byteEnd > canonicalBytes.byteLength
  ) {
    return null;
  }

  return new TextDecoder('utf-8', { fatal: true }).decode(
    canonicalBytes.subarray(byteStart, byteEnd),
  );
}

/**
 * The load-bearing admission check: claimed wording must equal the exact
 * re-derived UTF-8 span. A one-word alteration, omitted threshold, or
 * model-expanded wording fails closed as SOURCE_TEXT_MISMATCH.
 */
export function verifyClaimedSpan(input: {
  canonicalBytes: Uint8Array;
  byteStart: number;
  byteEnd: number;
  claimedVerbatimText: string;
}): SpanVerificationResult {
  let rederived: string | null;
  try {
    rederived = rederiveSpan(input.canonicalBytes, input.byteStart, input.byteEnd);
  } catch {
    return {
      kind: 'SOURCE_TEXT_MISMATCH',
      byteStart: input.byteStart,
      byteEnd: input.byteEnd,
      claimedVerbatimText: input.claimedVerbatimText,
      rederivedVerbatimText: null,
      detail: 'The claimed offsets do not form a valid UTF-8 span in the canonical artifact.',
    };
  }

  if (rederived === null) {
    return {
      kind: 'SOURCE_TEXT_MISMATCH',
      byteStart: input.byteStart,
      byteEnd: input.byteEnd,
      claimedVerbatimText: input.claimedVerbatimText,
      rederivedVerbatimText: null,
      detail: 'The claimed offsets fall outside the canonical artifact.',
    };
  }

  if (rederived !== input.claimedVerbatimText) {
    return {
      kind: 'SOURCE_TEXT_MISMATCH',
      byteStart: input.byteStart,
      byteEnd: input.byteEnd,
      claimedVerbatimText: input.claimedVerbatimText,
      rederivedVerbatimText: rederived,
      detail:
        'The claimed verbatim text is not a byte-for-byte match of the re-derived canonical span.',
    };
  }

  return {
    kind: 'MATCH',
    verbatimText: rederived,
    byteStart: input.byteStart,
    byteEnd: input.byteEnd,
  };
}

export function fingerprintExtractionJob(input: ExtractionJobFingerprintInput): string {
  // Stable JSON: sorted analysis option keys, no whitespace, no transport fields.
  const options = Object.fromEntries(
    Object.entries(input.analysisOptions).sort(([left], [right]) => left.localeCompare(right)),
  );
  const payload = JSON.stringify({
    contractVersion: input.contractVersion,
    organizationId: input.organizationId,
    jobType: input.jobType,
    documentRevisionId: input.documentRevisionId,
    originalSourceFileSha256: input.originalSourceFileSha256,
    canonicalContentSha256: input.canonicalContentSha256,
    rulePack: input.rulePack,
    analysisOptions: options,
  });
  return sha256Hex(payload);
}

export function digestProposedCandidate(candidate: ProposedRequirementCandidate): string {
  const payload = JSON.stringify({
    claimedSourceTag: candidate.claimedSourceTag,
    claimedVerbatimText: candidate.claimedVerbatimText,
    byteStart: candidate.byteStart,
    byteEnd: candidate.byteEnd,
    sourceModality: candidate.sourceModality,
    parentSourceTag: candidate.parentSourceTag,
    locator: {
      page: candidate.locator.page,
      section: candidate.locator.section,
      additional: Object.fromEntries(
        Object.entries(candidate.locator.additional).sort(([left], [right]) =>
          left.localeCompare(right),
        ),
      ),
    },
    // Confidence is deliberately omitted from the durable candidate digest so
    // that display-only score drift cannot renumber or rewrite set identity.
  });
  return sha256Hex(payload);
}

export function digestCandidateSet(
  candidates: readonly { candidateDigest: string; ordinal: number }[],
): string {
  const ordered = [...candidates].sort((left, right) => {
    if (left.ordinal !== right.ordinal) {
      return left.ordinal - right.ordinal;
    }
    return left.candidateDigest.localeCompare(right.candidateDigest);
  });
  return sha256Hex(JSON.stringify(ordered.map((item) => item.candidateDigest)));
}

/**
 * Admit only candidates whose claimed text re-derives from the canonical
 * artifact. Returns either the full ordered admitted list or the first
 * mismatch — never a partial admitted set for persistence.
 */
export function admitProposedCandidates(
  canonicalBytes: Uint8Array,
  proposals: readonly ProposedRequirementCandidate[],
):
  | { kind: 'ADMITTED'; candidates: readonly ProposedRequirementCandidate[] }
  | {
      kind: 'SOURCE_TEXT_MISMATCH';
      mismatch: SpanVerificationResult & { kind: 'SOURCE_TEXT_MISMATCH' };
      ordinal: number;
    } {
  const admitted: ProposedRequirementCandidate[] = [];

  for (const [ordinal, proposal] of proposals.entries()) {
    const verification = verifyClaimedSpan({
      canonicalBytes,
      byteStart: proposal.byteStart,
      byteEnd: proposal.byteEnd,
      claimedVerbatimText: proposal.claimedVerbatimText,
    });
    if (verification.kind === 'SOURCE_TEXT_MISMATCH') {
      return { kind: 'SOURCE_TEXT_MISMATCH', mismatch: verification, ordinal };
    }
    admitted.push(proposal);
  }

  return { kind: 'ADMITTED', candidates: admitted };
}

export function defaultCanonicalPin(): {
  formatVersion: typeof FORGE_CANONICAL_TEXT_FORMAT;
  extractorId: typeof FORGE_CANONICAL_TEXT_EXTRACTOR_ID;
  extractorVersion: typeof FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION;
  encoding: typeof FORGE_CANONICAL_TEXT_ENCODING;
  unicodeNormalization: typeof FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION;
  lineEndingRule: typeof FORGE_CANONICAL_TEXT_LINE_ENDING;
} {
  return {
    formatVersion: FORGE_CANONICAL_TEXT_FORMAT,
    extractorId: FORGE_CANONICAL_TEXT_EXTRACTOR_ID,
    extractorVersion: FORGE_CANONICAL_TEXT_EXTRACTOR_VERSION,
    encoding: FORGE_CANONICAL_TEXT_ENCODING,
    unicodeNormalization: FORGE_CANONICAL_TEXT_UNICODE_NORMALIZATION,
    lineEndingRule: FORGE_CANONICAL_TEXT_LINE_ENDING,
  };
}

export function assertOcrProvenance(
  ocrDisposition: OcrDisposition,
  ocrProvenance: string | null,
): void {
  if (ocrDisposition === 'OCR_APPLIED' && (ocrProvenance === null || ocrProvenance.trim() === '')) {
    throw new Error('OCR_APPLIED requires ocrProvenance naming the OCR path.');
  }
  if (ocrDisposition !== 'OCR_APPLIED' && ocrProvenance !== null) {
    throw new Error('ocrProvenance is only set when OCR was applied.');
  }
}

export function extractionFingerprintContractConstants(): {
  contractVersion: typeof EXTRACTION_CONTRACT_VERSION;
  jobType: typeof EXTRACTION_JOB_TYPE;
} {
  return {
    contractVersion: EXTRACTION_CONTRACT_VERSION,
    jobType: EXTRACTION_JOB_TYPE,
  };
}
