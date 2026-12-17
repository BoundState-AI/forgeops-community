// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * §6.9–6.10 and §13 document control.
 *
 * The contract only. Storage, hashing and persistence live in the API: this
 * package is imported by browser code, so `node:crypto` is unavailable here —
 * the constraint that shaped D-0034 and that this module respects by naming the
 * algorithm rather than implementing it.
 */

/**
 * §13: "The system must clearly distinguish: draft, under review, approved,
 * released, obsolete, archived."
 */
export const DocumentRevisionStateSchema = z.enum([
  'DRAFT',
  'UNDER_REVIEW',
  'APPROVED',
  'RELEASED',
  'OBSOLETE',
  'ARCHIVED',
]);
export type DocumentRevisionState = z.infer<typeof DocumentRevisionStateSchema>;

/**
 * The legal moves. Release freezes *content*, not the record — a released
 * revision still becomes obsolete when superseded and is eventually archived, so
 * those edges remain open afterwards. Superseding is therefore a new revision
 * plus a state change on the old one, never an edit to it.
 *
 * Review can send a revision back to draft; approval and release cannot. Once a
 * revision is released, the way to change what it says is to issue another one.
 */
export const DOCUMENT_REVISION_TRANSITIONS: Readonly<
  Record<DocumentRevisionState, readonly DocumentRevisionState[]>
> = Object.freeze({
  DRAFT: Object.freeze(['UNDER_REVIEW', 'ARCHIVED'] as const),
  UNDER_REVIEW: Object.freeze(['APPROVED', 'DRAFT', 'ARCHIVED'] as const),
  APPROVED: Object.freeze(['RELEASED', 'DRAFT', 'ARCHIVED'] as const),
  RELEASED: Object.freeze(['OBSOLETE', 'ARCHIVED'] as const),
  OBSOLETE: Object.freeze(['ARCHIVED'] as const),
  ARCHIVED: Object.freeze([] as const),
});

export function isLegalRevisionTransition(
  from: DocumentRevisionState,
  to: DocumentRevisionState,
): boolean {
  return DOCUMENT_REVISION_TRANSITIONS[from].includes(to);
}

/** Content is immutable from release onward. */
export const CONTENT_FROZEN_STATES: readonly DocumentRevisionState[] = Object.freeze([
  'RELEASED',
  'OBSOLETE',
  'ARCHIVED',
]);

export function isContentFrozen(state: DocumentRevisionState): boolean {
  return CONTENT_FROZEN_STATES.includes(state);
}

/**
 * §13 content hashing. The algorithm is named in the contract so a stored hash
 * is self-describing: a bare digest whose algorithm is assumed becomes
 * unverifiable the moment the assumption changes.
 */
export const ContentHashAlgorithmSchema = z.literal('SHA-256');
export const ContentHashSchema = z.object({
  algorithm: ContentHashAlgorithmSchema,
  /** Lowercase hex. Case is fixed by the contract so comparison never normalizes. */
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});
export type ContentHash = z.infer<typeof ContentHashSchema>;

/**
 * §13 / §24.0 projection freshness.
 *
 * Present only where a document is mastered elsewhere and projected in. A
 * document authored in ForgeOps has no freshness contract and can never be
 * stale, which is why this is optional rather than defaulted — a default would
 * make every local document carry a TTL it cannot meaningfully satisfy.
 */
export const ProjectionFreshnessSchema = z.object({
  /** Opaque identifier of the mastering system, per its §24.0 integration contract. */
  sourceSystem: z.string().trim().min(1).max(200),
  /** The freshness service level, as the integration contract states it. */
  serviceLevel: z.string().trim().min(1).max(200),
  /** Maximum staleness. Beyond this the projection is not to be trusted. */
  maximumStalenessSeconds: z.number().int().positive().max(31_536_000),
  /** When the projection last synchronized successfully. */
  lastSynchronizedAt: z.iso.datetime(),
});
export type ProjectionFreshness = z.infer<typeof ProjectionFreshnessSchema>;

/**
 * Why a projection is not to be trusted, or that it is.
 *
 * `VERIFICATION_REQUIRED` is §13's own term, kept verbatim rather than renamed
 * to something tidier, because the specification's word is what a reader will
 * search for.
 */
export const ProjectionStatusSchema = z.enum(['CURRENT', 'VERIFICATION_REQUIRED']);
export type ProjectionStatus = z.infer<typeof ProjectionStatusSchema>;

/**
 * How far a source system's clock may run ahead of ours before we stop believing
 * it. Small skew between hosts is ordinary; a synchronization stamped further
 * into the future than this is not a clock difference, it is a broken clock or a
 * fabricated timestamp, and either way the freshness arithmetic built on it is
 * meaningless.
 */
export const CLOCK_SKEW_TOLERANCE_SECONDS = 60;

/**
 * Whether a projection has exceeded its TTL, evaluated against a supplied clock.
 *
 * Derived on every read, never stored. A stored flag is a fact about the moment
 * it was written, and this fact goes stale by the passage of time alone — so
 * storing it would guarantee that the one thing §13 forbids ("users are never
 * silently shown a stale effective revision") happens whenever the writer
 * stopped running.
 *
 * A document with no freshness contract is not projected, so it is `CURRENT` by
 * construction rather than by assumption. Every other answer fails closed.
 */
export function projectionStatus(
  freshness: ProjectionFreshness | null,
  now: Date,
): ProjectionStatus {
  // A document authored here is not projected and cannot be stale. This is the
  // one CURRENT that is a fact rather than a judgement.
  if (freshness === null) {
    return 'CURRENT';
  }

  // Everything below fails CLOSED.
  //
  // The original computed `elapsed > ttl` and returned CURRENT otherwise, which
  // read as correct and inverted the function's purpose for every input that was
  // not an ordinary number: `NaN > 3600` is false, and so is `-86400 > 3600`, so
  // an unparseable timestamp, an infinite one, a NaN TTL and a source clock
  // running fast all reported CURRENT — the answer that lets work proceed. In a
  // fail-closed system the one function whose job is to stop work on stale
  // governing content must not have "I could not tell" mean "carry on".
  const synchronizedAtMs = new Date(freshness.lastSynchronizedAt).getTime();
  const nowMs = now.getTime();

  if (!Number.isFinite(synchronizedAtMs) || !Number.isFinite(nowMs)) {
    return 'VERIFICATION_REQUIRED';
  }

  if (
    !Number.isFinite(freshness.maximumStalenessSeconds) ||
    freshness.maximumStalenessSeconds <= 0
  ) {
    return 'VERIFICATION_REQUIRED';
  }

  const elapsedSeconds = (nowMs - synchronizedAtMs) / 1000;

  // A synchronization in our future means the two clocks disagree, so the age of
  // this projection is unknown — not zero.
  if (elapsedSeconds < -CLOCK_SKEW_TOLERANCE_SECONDS) {
    return 'VERIFICATION_REQUIRED';
  }

  return elapsedSeconds > freshness.maximumStalenessSeconds ? 'VERIFICATION_REQUIRED' : 'CURRENT';
}

/**
 * How a work item points at a document.
 *
 * `TRACKING` means "whatever governs now" and follows each release. `PINNED`
 * means "this exact issue" and does not. They warn for opposite reasons, which
 * is why one link kind could not serve both: for a tracking link, being
 * superseded is the ordinary case that resolves cleanly.
 */
export const DocumentLinkKindSchema = z.enum(['TRACKING', 'PINNED']);
export type DocumentLinkKind = z.infer<typeof DocumentLinkKindSchema>;

/**
 * Why the governing revision could not be established, or why it should not be
 * relied on. Each is a distinct thing to tell a person, so each is its own code
 * rather than one boolean.
 */
export const GoverningRevisionWarningSchema = z.enum([
  /** A tracking link on a document with nothing released. Nothing governs yet. */
  'NO_RELEASED_REVISION',
  /** A pinned link whose revision has been superseded by a later release. */
  'PINNED_REVISION_SUPERSEDED',
  /** A pinned link whose revision has been withdrawn outright. */
  'PINNED_REVISION_OBSOLETE',
  /** §13: the projection is past its TTL and must be verified before it is used. */
  'PROJECTION_VERIFICATION_REQUIRED',
]);
export type GoverningRevisionWarning = z.infer<typeof GoverningRevisionWarningSchema>;

/**
 * The result of resolving what governs a work item.
 *
 * `warnings` is a list because they compose: a pinned revision can be both
 * superseded *and* served by a stale projection, and reporting only the first
 * would hide the one that blocks work.
 */
export const GoverningRevisionSchema = z.object({
  documentId: z.uuid(),
  linkKind: DocumentLinkKindSchema,
  /** Null when nothing governs — never a guess, per the §13 fail-safe. */
  revisionId: z.uuid().nullable(),
  warnings: z.array(GoverningRevisionWarningSchema),
  projectionStatus: ProjectionStatusSchema,
});
export type GoverningRevision = z.infer<typeof GoverningRevisionSchema>;

/**
 * §13 blocks dependent active work from progressing while its governing document
 * is past its TTL: "dependent active work items are blocked from entering 'In
 * progress', 'In review', 'Verified', or release transitions".
 *
 * Named here, with the specification's own list, so the transition guard and the
 * interface read the same source rather than two copies that can drift.
 */
export const STALENESS_BLOCKED_WORK_STATES = Object.freeze([
  'IN_PROGRESS',
  'IN_REVIEW',
  'VERIFIED',
] as const);

/**
 * Whether §13 blocks this move.
 *
 * The banner informs and this refuses, and only one of them is load-bearing: a
 * banner without a guard is precisely the failure §13 exists to prevent, since
 * it leaves the decision to whoever is in a hurry.
 */
export function stalenessBlocksTransition(
  status: ProjectionStatus,
  to: string,
  hasQualityOverride: boolean,
): boolean {
  if (status === 'CURRENT' || hasQualityOverride) {
    return false;
  }

  return (STALENESS_BLOCKED_WORK_STATES as readonly string[]).includes(to);
}

/**
 * §13's escape hatch: "a Quality authority explicitly overrides against the
 * last-known revision and records the override".
 *
 * A recorded act with a rationale and a named revision, not a flag. Overriding
 * against a revision that later changes is a different decision, so the override
 * names the revision it was made against and does not survive it.
 */
export const StalenessOverrideRequestSchema = z.object({
  revisionId: z.uuid(),
  rationale: z.string().trim().min(20).max(2000),
});
export type StalenessOverrideRequest = z.infer<typeof StalenessOverrideRequestSchema>;
