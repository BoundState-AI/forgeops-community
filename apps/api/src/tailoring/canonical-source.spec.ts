// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_JOB_TYPE,
  type ExtractionJobFingerprintInput,
  type ProposedRequirementCandidate,
} from '@forgeops/shared';

import {
  admitProposedCandidates,
  assertOcrProvenance,
  canonicalizeSourceText,
  digestCandidateSet,
  digestProposedCandidate,
  extractionFingerprintContractConstants,
  fingerprintExtractionJob,
  rederiveSpan,
  sha256Hex,
  verifyClaimedSpan,
} from './canonical-source';

const ORG = '0190f000-0000-7000-8000-000000000001';
const REVISION = '0190f000-0000-7000-8000-000000000002';
const ORIGINAL_SHA = 'b'.repeat(64);

const SOURCE = [
  '4.1 Materials shall meet the threshold of 10 kPa before acceptance.',
  '4.2 Records shall retain the original certificate.',
].join('\n');

function proposal(
  overrides: Partial<ProposedRequirementCandidate> = {},
): ProposedRequirementCandidate {
  const verbatim = 'shall meet the threshold of 10 kPa';
  const encoded = new TextEncoder().encode(SOURCE.normalize('NFC').replace(/\r\n/g, '\n'));
  const byteStart = Buffer.from(encoded).indexOf(Buffer.from(verbatim, 'utf8'));
  return {
    claimedSourceTag: '4.1',
    claimedVerbatimText: verbatim,
    byteStart,
    byteEnd: byteStart + Buffer.byteLength(verbatim, 'utf8'),
    sourceModality: 'shall',
    parentSourceTag: null,
    locator: { page: 1, section: '4.1', additional: {} },
    confidence: 0.42,
    ...overrides,
  };
}

function fingerprintInput(
  overrides: Partial<ExtractionJobFingerprintInput> = {},
): ExtractionJobFingerprintInput {
  const canonical = canonicalizeSourceText(SOURCE);
  return {
    contractVersion: EXTRACTION_CONTRACT_VERSION,
    organizationId: ORG,
    jobType: EXTRACTION_JOB_TYPE,
    documentRevisionId: REVISION,
    originalSourceFileSha256: ORIGINAL_SHA,
    canonicalContentSha256: canonical.contentSha256,
    rulePack: { name: 'synthetic-rules', version: '1', digest: 'd'.repeat(64) },
    analysisOptions: { includeNotes: false },
    ...overrides,
  };
}

describe('T5a: FORGE re-derives verbatim spans from the canonical artifact', () => {
  it('freezes pinned UTF-8 canonical bytes distinct from the original-file digest', () => {
    const canonical = canonicalizeSourceText('line one\r\nline two\rline three');
    expect(canonical.encoding).toBe('UTF-8');
    expect(canonical.unicodeNormalization).toBe('NFC');
    expect(canonical.lineEndingRule).toBe('LF');
    expect(new TextDecoder().decode(canonical.content)).toBe('line one\nline two\nline three');
    expect(canonical.contentSha256).toBe(sha256Hex(canonical.content));
    expect(canonical.contentSha256).not.toBe(ORIGINAL_SHA);
  });

  it('accepts an exact ORACLE-shaped span', () => {
    const canonical = canonicalizeSourceText(SOURCE);
    const exact = proposal();
    const verification = verifyClaimedSpan({
      canonicalBytes: canonical.content,
      byteStart: exact.byteStart,
      byteEnd: exact.byteEnd,
      claimedVerbatimText: exact.claimedVerbatimText,
    });
    expect(verification).toEqual({
      kind: 'MATCH',
      verbatimText: exact.claimedVerbatimText,
      byteStart: exact.byteStart,
      byteEnd: exact.byteEnd,
    });
    expect(rederiveSpan(canonical.content, exact.byteStart, exact.byteEnd)).toBe(
      exact.claimedVerbatimText,
    );
  });

  it('rejects a plausible candidate with one altered word before admission', () => {
    const canonical = canonicalizeSourceText(SOURCE);
    const exact = proposal();
    const hostile = proposal({
      claimedVerbatimText: 'shall meet the threshold of 12 kPa',
    });

    const verification = verifyClaimedSpan({
      canonicalBytes: canonical.content,
      byteStart: hostile.byteStart,
      byteEnd: hostile.byteEnd,
      claimedVerbatimText: hostile.claimedVerbatimText,
    });
    expect(verification.kind).toBe('SOURCE_TEXT_MISMATCH');
    if (verification.kind === 'SOURCE_TEXT_MISMATCH') {
      expect(verification.rederivedVerbatimText).toBe(exact.claimedVerbatimText);
    }

    const admission = admitProposedCandidates(canonical.content, [hostile]);
    expect(admission.kind).toBe('SOURCE_TEXT_MISMATCH');
  });

  it('rejects an omitted threshold and model-expanded wording', () => {
    const canonical = canonicalizeSourceText(SOURCE);
    const exact = proposal();

    // Offsets still address the full requirement span, but the claimed text
    // silently drops the threshold — the re-derived span does not match.
    expect(
      verifyClaimedSpan({
        canonicalBytes: canonical.content,
        byteStart: exact.byteStart,
        byteEnd: exact.byteEnd,
        claimedVerbatimText: 'shall meet the threshold',
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');

    // Same offsets, but ORACLE expanded the wording beyond the source stream.
    expect(
      verifyClaimedSpan({
        canonicalBytes: canonical.content,
        byteStart: exact.byteStart,
        byteEnd: exact.byteEnd,
        claimedVerbatimText: `${exact.claimedVerbatimText} as interpreted by the model`,
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');
  });

  it('refuses a partial admission set when any candidate mismatches', () => {
    const canonical = canonicalizeSourceText(SOURCE);
    const good = proposal();
    const bad = proposal({
      claimedSourceTag: '4.2',
      claimedVerbatimText: 'shall retain the fabricated certificate',
      byteStart: proposal({ claimedVerbatimText: 'shall retain the original certificate' })
        .byteStart,
      byteEnd: proposal({ claimedVerbatimText: 'shall retain the original certificate' }).byteEnd,
    });

    // Build offsets for the second sentence correctly, then corrupt the text.
    const second = 'shall retain the original certificate';
    const secondStart = Buffer.from(canonical.content).indexOf(Buffer.from(second, 'utf8'));
    const hostileSecond: ProposedRequirementCandidate = {
      ...bad,
      byteStart: secondStart,
      byteEnd: secondStart + Buffer.byteLength(second, 'utf8'),
      claimedVerbatimText: 'shall retain the fabricated certificate',
    };

    const admission = admitProposedCandidates(canonical.content, [good, hostileSecond]);
    expect(admission).toMatchObject({ kind: 'SOURCE_TEXT_MISMATCH', ordinal: 1 });
  });
});

describe('T5a: OCR provenance and invalid spans fail closed', () => {
  it('enforces OCR provenance pairing and surfaces invalid UTF-8 spans', () => {
    expect(() => assertOcrProvenance('OCR_APPLIED', null)).toThrow(/ocrProvenance/i);
    expect(() => assertOcrProvenance('OCR_APPLIED', '   ')).toThrow(/ocrProvenance/i);
    expect(() => assertOcrProvenance('NONE', 'synthetic-ocr/v1')).toThrow(/only set when OCR/i);
    expect(() => assertOcrProvenance('OCR_APPLIED', 'synthetic-ocr/v1')).not.toThrow();

    const constants = extractionFingerprintContractConstants();
    expect(constants.contractVersion).toBe(EXTRACTION_CONTRACT_VERSION);
    expect(constants.jobType).toBe(EXTRACTION_JOB_TYPE);

    const broken = new Uint8Array([0xff, 0xfe, 0xfd]);
    expect(
      verifyClaimedSpan({
        canonicalBytes: broken,
        byteStart: 0,
        byteEnd: 3,
        claimedVerbatimText: 'x',
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');

    expect(
      verifyClaimedSpan({
        canonicalBytes: new TextEncoder().encode('abc'),
        byteStart: 0,
        byteEnd: 99,
        claimedVerbatimText: 'abc',
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');

    expect(rederiveSpan(new TextEncoder().encode('abc'), -1, 1)).toBeNull();
    expect(
      digestCandidateSet([
        { ordinal: 1, candidateDigest: 'b'.repeat(64) },
        { ordinal: 0, candidateDigest: 'a'.repeat(64) },
      ]),
    ).toMatch(/^[0-9a-f]{64}$/);
    expect(
      digestCandidateSet([
        { ordinal: 0, candidateDigest: 'b'.repeat(64) },
        { ordinal: 0, candidateDigest: 'a'.repeat(64) },
      ]),
    ).toBe(
      digestCandidateSet([
        { ordinal: 0, candidateDigest: 'a'.repeat(64) },
        { ordinal: 0, candidateDigest: 'b'.repeat(64) },
      ]),
    );
    expect(
      digestProposedCandidate({
        claimedSourceTag: '4.1',
        claimedVerbatimText: 'text',
        byteStart: 0,
        byteEnd: 4,
        sourceModality: null,
        parentSourceTag: null,
        locator: { page: null, section: null, additional: { zeta: 'last', alpha: 'first' } },
        confidence: 0.1,
      }),
    ).toBe(
      digestProposedCandidate({
        claimedSourceTag: '4.1',
        claimedVerbatimText: 'text',
        byteStart: 0,
        byteEnd: 4,
        sourceModality: null,
        parentSourceTag: null,
        locator: { page: null, section: null, additional: { alpha: 'first', zeta: 'last' } },
        confidence: 0.9,
      }),
    );
  });
});

describe('T5a: semantic idempotency fingerprints source and analysis, not transport', () => {
  it('produces the same fingerprint for the same semantic inputs regardless of option order', () => {
    const left = fingerprintExtractionJob(
      fingerprintInput({ analysisOptions: { includeNotes: false, depth: 1 } }),
    );
    const right = fingerprintExtractionJob(
      fingerprintInput({ analysisOptions: { depth: 1, includeNotes: false } }),
    );
    expect(left).toBe(right);
    expect(left).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes fingerprint when the original-file or canonical-text digest changes', () => {
    const base = fingerprintExtractionJob(fingerprintInput());
    const otherOriginal = fingerprintExtractionJob(
      fingerprintInput({ originalSourceFileSha256: 'e'.repeat(64) }),
    );
    const otherCanonical = fingerprintExtractionJob(
      fingerprintInput({ canonicalContentSha256: 'f'.repeat(64) }),
    );
    expect(otherOriginal).not.toBe(base);
    expect(otherCanonical).not.toBe(base);
  });

  it('builds a stable candidate-set digest that ignores confidence', () => {
    const low = proposal({ confidence: 0 });
    const high = proposal({ confidence: 1 });
    expect(digestProposedCandidate(low)).toBe(digestProposedCandidate(high));

    const digests = [
      { ordinal: 0, candidateDigest: digestProposedCandidate(low) },
      {
        ordinal: 1,
        candidateDigest: digestProposedCandidate(proposal({ claimedSourceTag: '4.2' })),
      },
    ];
    expect(digestCandidateSet(digests)).toBe(digestCandidateSet([...digests].reverse()));
  });
});
