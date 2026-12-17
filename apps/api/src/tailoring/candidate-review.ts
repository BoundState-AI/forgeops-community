// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  type CandidateDispositionKind,
  type CandidateOrigin,
  type ProposedRequirementCandidate,
  type RequirementCandidate,
  type RequirementCandidateDisposition,
  type RequirementImportRow,
  type RequirementCandidateLocator,
} from '@forgeops/shared';

// Span text is always re-derived; the caller never supplies quoted wording.

export type LatestDispositionMap = ReadonlyMap<string, RequirementCandidateDisposition>;

/**
 * Latest disposition total order: `(disposedAt, id)` — same order service and
 * PostgreSQL hostile-SQL proofs must use (Codex stabilization amendment 2).
 * Unresolved candidates have no entry. Confidence is never consulted.
 */
/** @internal Exported for exhaustive comparator coverage. */
export function compareDispositionOrder(
  left: RequirementCandidateDisposition,
  right: RequirementCandidateDisposition,
): number {
  if (left.disposedAt !== right.disposedAt) {
    return left.disposedAt < right.disposedAt ? -1 : 1;
  }
  return left.id < right.id ? -1 : 1;
}

/** @internal Exported for exhaustive comparator coverage. */
export function compareCandidateOrder(
  left: RequirementCandidate,
  right: RequirementCandidate,
): number {
  if (left.ordinal !== right.ordinal) {
    return left.ordinal - right.ordinal;
  }
  return left.id < right.id ? -1 : 1;
}

export function latestDispositionByCandidate(
  dispositions: readonly RequirementCandidateDisposition[],
): LatestDispositionMap {
  const map = new Map<string, RequirementCandidateDisposition>();
  const ordered = [...dispositions].sort(compareDispositionOrder);
  for (const disposition of ordered) {
    map.set(disposition.requirementCandidateId, disposition);
  }
  return map;
}

export function isCandidateResolved(candidateId: string, latest: LatestDispositionMap): boolean {
  return latest.has(candidateId);
}

export function unresolvedCandidateIds(
  candidates: readonly RequirementCandidate[],
  latest: LatestDispositionMap,
): string[] {
  return candidates
    .filter((candidate) => !isCandidateResolved(candidate.id, latest))
    .map((candidate) => candidate.id);
}

/**
 * Track B: empty-corpus attestation is allowed only when there are zero
 * candidates, or every candidate is resolved and every latest disposition is
 * REJECT. ACCEPT/EDIT latest dispositions and any unresolved candidate block
 * attestation. Confidence is never consulted.
 */
export function isEmptyCorpusReadyForAttestation(
  candidates: readonly RequirementCandidate[],
  latest: LatestDispositionMap,
): boolean {
  if (candidates.length === 0) {
    return true;
  }
  if (unresolvedCandidateIds(candidates, latest).length > 0) {
    return false;
  }
  for (const candidate of candidates) {
    const disposition = latest.get(candidate.id);
    if (disposition === undefined || disposition.kind !== 'REJECT') {
      return false;
    }
  }
  return true;
}

/**
 * True when promotion would import zero SourceRequirements (empty set or
 * all-REJECT after full resolution). Callers must still refuse unresolved sets.
 */
export function isEmptyPromotionProjection(
  candidates: readonly RequirementCandidate[],
  latest: LatestDispositionMap,
): boolean {
  if (unresolvedCandidateIds(candidates, latest).length > 0) {
    return false;
  }
  const projection = projectCandidatesToImportRows(candidates, latest);
  return projection.lineage.length === 0;
}

export interface EffectiveCandidateReview {
  candidate: RequirementCandidate;
  disposition: RequirementCandidateDisposition;
  kind: CandidateDispositionKind;
  /** Quote that will enter the import path; never client-supplied free text. */
  verbatimText: string;
  byteStart: number;
  byteEnd: number;
  sourceTag: string | null;
  sourceModality: string | null;
  parentSourceTag: string | null;
  locator: RequirementCandidateLocator;
  provenance: 'MODEL_EXTRACTED' | 'HUMAN_ENTERED';
}

/**
 * Project the effective accepted/edited view of a candidate after its latest
 * disposition. REJECT is excluded. Quoted text always comes from the candidate
 * claim or FORGE re-derived span text stored on the disposition.
 */
export function effectiveReview(
  candidate: RequirementCandidate,
  disposition: RequirementCandidateDisposition,
): EffectiveCandidateReview | null {
  if (disposition.kind === 'REJECT') {
    return null;
  }

  const spanCorrected =
    disposition.selectedByteStart !== null && disposition.selectedByteEnd !== null;
  const verbatimText = spanCorrected
    ? (disposition.rederivedVerbatimText ?? candidate.claimedVerbatimText)
    : candidate.claimedVerbatimText;
  const byteStart = spanCorrected ? (disposition.selectedByteStart as number) : candidate.byteStart;
  const byteEnd = spanCorrected ? (disposition.selectedByteEnd as number) : candidate.byteEnd;

  return {
    candidate,
    disposition,
    kind: disposition.kind,
    verbatimText,
    byteStart,
    byteEnd,
    sourceTag: disposition.sourceTag ?? candidate.claimedSourceTag,
    sourceModality: disposition.sourceModality ?? candidate.sourceModality,
    parentSourceTag: disposition.parentSourceTag ?? candidate.parentSourceTag,
    locator: disposition.locator ?? candidate.locator,
    provenance: candidate.candidateOrigin === 'HUMAN_ENTERED' ? 'HUMAN_ENTERED' : 'MODEL_EXTRACTED',
  };
}

/**
 * Pure candidate → import row projection for promotion. Rejected candidates are
 * omitted. Order follows candidate ordinal, then id. Confidence is ignored.
 */
export function projectCandidatesToImportRows(
  candidates: readonly RequirementCandidate[],
  latest: LatestDispositionMap,
): {
  rows: RequirementImportRow[];
  lineage: Array<{
    candidateId: string;
    dispositionId: string;
    provenance: CandidateOrigin;
  }>;
  unresolvedIds: string[];
} {
  const unresolvedIds = unresolvedCandidateIds(candidates, latest);
  if (unresolvedIds.length > 0) {
    return { rows: [], lineage: [], unresolvedIds };
  }

  const ordered = [...candidates].sort(compareCandidateOrder);

  const rows: RequirementImportRow[] = [];
  const lineage: Array<{
    candidateId: string;
    dispositionId: string;
    provenance: CandidateOrigin;
  }> = [];

  for (const candidate of ordered) {
    // Unresolved candidates already returned above; every id is present.
    const disposition = latest.get(candidate.id) as RequirementCandidateDisposition;
    const effective = effectiveReview(candidate, disposition);
    if (effective === null) {
      continue;
    }
    const sourceTag =
      effective.sourceTag ?? `CAND-${candidate.ordinal.toString().padStart(4, '0')}`;
    rows.push({
      sourceTag,
      verbatimText: effective.verbatimText,
      sourceModality: effective.sourceModality,
      page: effective.locator.page,
      section: effective.locator.section,
      structuralKind: 'CLAUSE',
      offsetStart: null,
      offsetEnd: null,
      lineStart: null,
      lineEnd: null,
      parentSourceTag: effective.parentSourceTag,
      additional: effective.locator.additional,
    });
    lineage.push({
      candidateId: candidate.id,
      dispositionId: disposition.id,
      provenance: effective.provenance,
    });
  }

  return { rows, lineage, unresolvedIds };
}

export function prepareHumanCandidateClaim(input: {
  claimedSourceTag: string | null;
  byteStart: number;
  byteEnd: number;
  sourceModality: string | null;
  parentSourceTag: string | null;
  locator: RequirementCandidateLocator;
  canonicalBytes: Uint8Array;
}):
  | { kind: 'OK'; proposal: ProposedRequirementCandidate; claimedVerbatimText: string }
  | { kind: 'SOURCE_TEXT_MISMATCH'; detail: string } {
  // Caller never supplies replacement wording — FORGE re-derives from the span.
  const rederived = rederiveCorrectedSpan({
    canonicalBytes: input.canonicalBytes,
    selectedByteStart: input.byteStart,
    selectedByteEnd: input.byteEnd,
  });
  if (rederived.kind === 'SOURCE_TEXT_MISMATCH') {
    return rederived;
  }

  const proposal: ProposedRequirementCandidate = {
    claimedSourceTag: input.claimedSourceTag,
    claimedVerbatimText: rederived.rederivedVerbatimText,
    byteStart: input.byteStart,
    byteEnd: input.byteEnd,
    sourceModality: input.sourceModality,
    parentSourceTag: input.parentSourceTag,
    locator: input.locator,
    confidence: 0,
  };

  return { kind: 'OK', proposal, claimedVerbatimText: rederived.rederivedVerbatimText };
}

export function rederiveCorrectedSpan(input: {
  canonicalBytes: Uint8Array;
  selectedByteStart: number;
  selectedByteEnd: number;
}):
  { kind: 'OK'; rederivedVerbatimText: string } | { kind: 'SOURCE_TEXT_MISMATCH'; detail: string } {
  let text: string;
  try {
    if (
      input.selectedByteStart < 0 ||
      input.selectedByteEnd <= input.selectedByteStart ||
      input.selectedByteEnd > input.canonicalBytes.byteLength
    ) {
      return {
        kind: 'SOURCE_TEXT_MISMATCH',
        detail: 'The corrected span falls outside the canonical artifact.',
      };
    }
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      input.canonicalBytes.subarray(input.selectedByteStart, input.selectedByteEnd),
    );
  } catch {
    return {
      kind: 'SOURCE_TEXT_MISMATCH',
      detail: 'The corrected span is not valid UTF-8 in the canonical artifact.',
    };
  }
  if (text.trim().length === 0) {
    return {
      kind: 'SOURCE_TEXT_MISMATCH',
      detail: 'The corrected span re-derives empty wording.',
    };
  }
  return { kind: 'OK', rederivedVerbatimText: text };
}
