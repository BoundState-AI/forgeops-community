// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import type { RequirementCandidate, RequirementCandidateDisposition } from '@forgeops/shared';

import { canonicalizeSourceText } from './canonical-source';
import {
  compareCandidateOrder,
  compareDispositionOrder,
  effectiveReview,
  isEmptyCorpusReadyForAttestation,
  isEmptyPromotionProjection,
  latestDispositionByCandidate,
  prepareHumanCandidateClaim,
  projectCandidatesToImportRows,
  rederiveCorrectedSpan,
  unresolvedCandidateIds,
} from './candidate-review';

const ORG = '0190f000-0000-7000-8000-000000000001';
const RUN = '0190f000-0000-7000-8000-0000000000f1';
const C1 = '0190f000-0000-7000-8000-0000000000c1';
const C2 = '0190f000-0000-7000-8000-0000000000c2';
const D1 = '0190f000-0000-7000-8000-0000000000d1';
const D2 = '0190f000-0000-7000-8000-0000000000d2';
const PERSON = '0190f000-0000-7000-8000-000000000021';

function candidate(
  overrides: Partial<RequirementCandidate> & Pick<RequirementCandidate, 'id' | 'ordinal'>,
): RequirementCandidate {
  return {
    organizationId: ORG,
    extractionRunId: RUN,
    candidateOrigin: 'MODEL_EXTRACTED',
    claimedSourceTag: `T-${overrides.ordinal}`,
    claimedVerbatimText: 'shall meet the threshold of 10 kPa',
    byteStart: 10,
    byteEnd: 44,
    sourceModality: 'shall',
    parentSourceTag: null,
    locator: { page: 1, section: '4', additional: {} },
    confidence: 0.9,
    candidateDigest: 'a'.repeat(64),
    createdAt: '2026-08-05T12:00:00.000Z',
    ...overrides,
  };
}

function disposition(
  overrides: Partial<RequirementCandidateDisposition> &
    Pick<RequirementCandidateDisposition, 'id' | 'requirementCandidateId' | 'kind'>,
): RequirementCandidateDisposition {
  return {
    organizationId: ORG,
    selectedByteStart: null,
    selectedByteEnd: null,
    rederivedVerbatimText: null,
    sourceTag: null,
    sourceModality: null,
    parentSourceTag: null,
    locator: null,
    reason: overrides.kind === 'REJECT' ? 'Not applicable to this project.' : null,
    disposedByPersonId: PERSON,
    disposedAt: '2026-08-05T12:01:00.000Z',
    ...overrides,
  };
}

describe('T5c: candidate review projection', () => {
  it('treats a candidate without a disposition as unresolved regardless of confidence', () => {
    const candidates = [candidate({ id: C1, ordinal: 0, confidence: 1 })];
    const latest = latestDispositionByCandidate([]);
    expect(unresolvedCandidateIds(candidates, latest)).toEqual([C1]);
    expect(projectCandidatesToImportRows(candidates, latest).unresolvedIds).toEqual([C1]);
  });

  it('uses the latest disposition and omits rejects from import rows', () => {
    const candidates = [
      candidate({ id: C1, ordinal: 0 }),
      candidate({
        id: C2,
        ordinal: 1,
        claimedSourceTag: 'T-1',
        candidateDigest: 'b'.repeat(64),
      }),
    ];
    const dispositions = [
      disposition({
        id: D1,
        requirementCandidateId: C1,
        kind: 'ACCEPT',
        disposedAt: '2026-08-05T12:01:00.000Z',
      }),
      disposition({
        id: D2,
        requirementCandidateId: C2,
        kind: 'REJECT',
        reason: 'Duplicate of prior corpus.',
        disposedAt: '2026-08-05T12:02:00.000Z',
      }),
    ];
    const latest = latestDispositionByCandidate(dispositions);
    const projection = projectCandidatesToImportRows(candidates, latest);
    expect(projection.unresolvedIds).toEqual([]);
    expect(projection.rows).toHaveLength(1);
    expect(projection.rows[0]?.sourceTag).toBe('T-0');
    expect(projection.lineage).toEqual([
      {
        candidateId: C1,
        dispositionId: D1,
        provenance: 'MODEL_EXTRACTED',
      },
    ]);
  });

  it('applies metadata edits and corrected spans without accepting client wording', () => {
    const base = candidate({ id: C1, ordinal: 0 });
    const corrected = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'EDIT',
      selectedByteStart: 10,
      selectedByteEnd: 30,
      rederivedVerbatimText: 'shall meet the threshold',
      sourceTag: 'T-0-fixed',
      disposedAt: '2026-08-05T12:03:00.000Z',
    });
    const effective = effectiveReview(base, corrected);
    expect(effective).toMatchObject({
      sourceTag: 'T-0-fixed',
      verbatimText: 'shall meet the threshold',
      byteStart: 10,
      byteEnd: 30,
    });
  });

  it('re-derives corrected spans from canonical bytes only', () => {
    const source = 'Materials shall meet the threshold of 10 kPa before acceptance.';
    const canonical = canonicalizeSourceText(source);
    const needle = 'shall meet the threshold of 10 kPa';
    const start = Buffer.from(canonical.content).indexOf(Buffer.from(needle, 'utf8'));
    const ok = rederiveCorrectedSpan({
      canonicalBytes: canonical.content,
      selectedByteStart: start,
      selectedByteEnd: start + Buffer.byteLength(needle, 'utf8'),
    });
    expect(ok).toEqual({ kind: 'OK', rederivedVerbatimText: needle });

    expect(
      rederiveCorrectedSpan({
        canonicalBytes: canonical.content,
        selectedByteStart: 0,
        selectedByteEnd: 9999,
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');
  });

  it('projects human-entered origin as HUMAN_ENTERED provenance', () => {
    const human = candidate({
      id: C1,
      ordinal: 0,
      candidateOrigin: 'HUMAN_ENTERED',
      confidence: 0,
    });
    const accept = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'ACCEPT',
    });
    const projection = projectCandidatesToImportRows(
      [human],
      latestDispositionByCandidate([accept]),
    );
    expect(projection.lineage[0]?.provenance).toBe('HUMAN_ENTERED');
  });

  it('omits REJECT from promotion rows and reports unresolved candidates', () => {
    const c1 = candidate({ id: C1, ordinal: 0 });
    const c2 = candidate({ id: C2, ordinal: 1, claimedSourceTag: 'T-1' });
    const reject = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'REJECT',
      reason: 'Out of scope',
    });
    const latest = latestDispositionByCandidate([reject]);
    expect(effectiveReview(c1, reject)).toBeNull();
    const partial = projectCandidatesToImportRows([c1, c2], latest);
    expect(partial.unresolvedIds).toEqual([C2]);
    expect(partial.rows).toEqual([]);

    const acceptSecond = disposition({
      id: D2,
      requirementCandidateId: C2,
      kind: 'ACCEPT',
    });
    const full = projectCandidatesToImportRows(
      [c1, c2],
      latestDispositionByCandidate([reject, acceptSecond]),
    );
    expect(full.unresolvedIds).toEqual([]);
    expect(full.rows).toHaveLength(1);
    expect(full.rows[0]?.sourceTag).toBe('T-1');
  });

  it('prepares human-entered claims by re-deriving span text only', () => {
    const source = 'Materials shall meet the threshold of 10 kPa before acceptance.';
    const canonical = canonicalizeSourceText(source);
    const needle = 'shall meet the threshold of 10 kPa';
    const start = Buffer.from(canonical.content).indexOf(Buffer.from(needle, 'utf8'));
    const prepared = prepareHumanCandidateClaim({
      claimedSourceTag: 'H-1',
      byteStart: start,
      byteEnd: start + Buffer.byteLength(needle, 'utf8'),
      sourceModality: 'shall',
      parentSourceTag: null,
      locator: { page: null, section: null, additional: {} },
      canonicalBytes: canonical.content,
    });
    expect(prepared.kind).toBe('OK');
    if (prepared.kind === 'OK') {
      expect(prepared.claimedVerbatimText).toBe(needle);
      expect(prepared.proposal.confidence).toBe(0);
    }

    expect(
      prepareHumanCandidateClaim({
        claimedSourceTag: null,
        byteStart: 0,
        byteEnd: 9999,
        sourceModality: null,
        parentSourceTag: null,
        locator: { page: null, section: null, additional: {} },
        canonicalBytes: canonical.content,
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');

    expect(
      rederiveCorrectedSpan({
        canonicalBytes: canonical.content,
        selectedByteStart: start,
        selectedByteEnd: start,
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');

    // Whitespace-only re-derived span is refused.
    const padded = canonicalizeSourceText('   \n');
    expect(
      rederiveCorrectedSpan({
        canonicalBytes: padded.content,
        selectedByteStart: 0,
        selectedByteEnd: padded.content.byteLength,
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');

    // Invalid UTF-8 mid-span fails closed.
    const invalid = new Uint8Array([0x61, 0xff, 0x62]);
    expect(
      rederiveCorrectedSpan({
        canonicalBytes: invalid,
        selectedByteStart: 0,
        selectedByteEnd: 3,
      }).kind,
    ).toBe('SOURCE_TEXT_MISMATCH');
  });

  it('falls back to synthetic source tags when neither disposition nor claim has one', () => {
    const bare = candidate({
      id: C1,
      ordinal: 7,
      claimedSourceTag: null,
    });
    const accept = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'ACCEPT',
      sourceTag: null,
    });
    const projection = projectCandidatesToImportRows(
      [bare],
      latestDispositionByCandidate([accept]),
    );
    expect(projection.rows[0]?.sourceTag).toBe('CAND-0007');
    expect(unresolvedCandidateIds([bare], latestDispositionByCandidate([]))).toEqual([C1]);
  });

  it('orders equal-ordinal candidates by id for stable promotion projection', () => {
    const laterId = '0190f000-0000-7000-8000-0000000000c9';
    const earlierId = '0190f000-0000-7000-8000-0000000000c0';
    const a = candidate({ id: laterId, ordinal: 0, claimedSourceTag: 'B' });
    const b = candidate({ id: earlierId, ordinal: 0, claimedSourceTag: 'A' });
    const dA = disposition({
      id: D1,
      requirementCandidateId: laterId,
      kind: 'ACCEPT',
    });
    const dB = disposition({
      id: D2,
      requirementCandidateId: earlierId,
      kind: 'ACCEPT',
    });
    const projection = projectCandidatesToImportRows(
      [a, b],
      latestDispositionByCandidate([dA, dB]),
    );
    expect(projection.rows.map((row) => row.sourceTag)).toEqual(['A', 'B']);

    // Same disposedAt ties break on disposition id for latest-wins.
    const older = disposition({
      id: '0190f000-0000-7000-8000-0000000000d0',
      requirementCandidateId: earlierId,
      kind: 'ACCEPT',
      sourceTag: 'OLD',
      disposedAt: '2026-08-05T12:00:00.000Z',
    });
    const newer = disposition({
      id: '0190f000-0000-7000-8000-0000000000d9',
      requirementCandidateId: earlierId,
      kind: 'EDIT',
      sourceTag: 'NEW',
      disposedAt: '2026-08-05T12:00:00.000Z',
    });
    const latest = latestDispositionByCandidate([newer, older]);
    expect(latest.get(earlierId)?.sourceTag).toBe('NEW');

    // Identical disposedAt + id is a no-op sort tie (stable map overwrite).
    const twin = disposition({
      id: newer.id,
      requirementCandidateId: earlierId,
      kind: 'ACCEPT',
      sourceTag: 'TWIN',
      disposedAt: newer.disposedAt,
    });
    expect(latestDispositionByCandidate([newer, twin]).get(earlierId)?.sourceTag).toBe('TWIN');
  });

  it('falls back to candidate claim when corrected span omits rederived text', () => {
    const base = candidate({ id: C1, ordinal: 0 });
    const partial = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'EDIT',
      selectedByteStart: 1,
      selectedByteEnd: 5,
      rederivedVerbatimText: null,
    });
    const effective = effectiveReview(base, partial);
    expect(effective?.verbatimText).toBe(base.claimedVerbatimText);
    expect(effective?.byteStart).toBe(1);
  });

  it('exercises both sides of disposition and candidate order comparators', () => {
    const older = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'ACCEPT',
      disposedAt: '2026-08-05T12:00:00.000Z',
    });
    const newer = disposition({
      id: D2,
      requirementCandidateId: C1,
      kind: 'EDIT',
      disposedAt: '2026-08-05T13:00:00.000Z',
    });
    expect(compareDispositionOrder(older, newer)).toBeLessThan(0);
    expect(compareDispositionOrder(newer, older)).toBeGreaterThan(0);
    expect(compareDispositionOrder(older, { ...older, id: D2 })).toBeLessThan(0);
    expect(compareDispositionOrder({ ...older, id: D2 }, older)).toBeGreaterThan(0);

    const low = candidate({ id: C1, ordinal: 0 });
    const high = candidate({ id: C2, ordinal: 1 });
    expect(compareCandidateOrder(low, high)).toBeLessThan(0);
    expect(compareCandidateOrder(high, low)).toBeGreaterThan(0);
    expect(compareCandidateOrder(low, candidate({ id: C2, ordinal: 0 }))).toBeLessThan(0);
    expect(compareCandidateOrder(candidate({ id: C2, ordinal: 0 }), low)).toBeGreaterThan(0);
  });

  it('Track B: empty-corpus attestation readiness and empty promotion projection', () => {
    expect(isEmptyCorpusReadyForAttestation([], latestDispositionByCandidate([]))).toBe(true);
    expect(isEmptyPromotionProjection([], latestDispositionByCandidate([]))).toBe(true);

    const c1 = candidate({ id: C1, ordinal: 0 });
    const c2 = candidate({ id: C2, ordinal: 1 });
    const reject1 = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'REJECT',
      reason: 'noise',
    });
    const reject2 = disposition({
      id: D2,
      requirementCandidateId: C2,
      kind: 'REJECT',
      reason: 'noise',
    });
    const allReject = latestDispositionByCandidate([reject1, reject2]);
    expect(isEmptyCorpusReadyForAttestation([c1, c2], allReject)).toBe(true);
    expect(isEmptyPromotionProjection([c1, c2], allReject)).toBe(true);

    const accept = disposition({ id: D1, requirementCandidateId: C1, kind: 'ACCEPT' });
    expect(isEmptyCorpusReadyForAttestation([c1], latestDispositionByCandidate([accept]))).toBe(
      false,
    );
    expect(isEmptyPromotionProjection([c1], latestDispositionByCandidate([accept]))).toBe(false);

    const edit = disposition({
      id: D1,
      requirementCandidateId: C1,
      kind: 'EDIT',
      selectedByteStart: 10,
      selectedByteEnd: 20,
      rederivedVerbatimText: 'shall',
    });
    expect(isEmptyCorpusReadyForAttestation([c1], latestDispositionByCandidate([edit]))).toBe(
      false,
    );

    // Unresolved blocks attestation and is not an empty-promotion projection.
    expect(isEmptyCorpusReadyForAttestation([c1], latestDispositionByCandidate([]))).toBe(false);
    expect(isEmptyPromotionProjection([c1], latestDispositionByCandidate([]))).toBe(false);

    // Mixed ACCEPT + REJECT is not empty corpus.
    expect(
      isEmptyCorpusReadyForAttestation([c1, c2], latestDispositionByCandidate([accept, reject2])),
    ).toBe(false);
  });
});
