// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ContentHashSchema,
  DOCUMENT_REVISION_TRANSITIONS,
  DocumentRevisionStateSchema,
  GoverningRevisionSchema,
  isContentFrozen,
  isLegalRevisionTransition,
  projectionStatus,
  ProjectionFreshnessSchema,
  STALENESS_BLOCKED_WORK_STATES,
  StalenessOverrideRequestSchema,
  stalenessBlocksTransition,
  type ProjectionFreshness,
} from './documents';

const SYNCED_AT = '2026-07-31T12:00:00.000Z';

function freshness(overrides: Partial<ProjectionFreshness> = {}): ProjectionFreshness {
  return ProjectionFreshnessSchema.parse({
    sourceSystem: 'Synthetic document system',
    serviceLevel: 'synthetic-hourly',
    maximumStalenessSeconds: 3600,
    lastSynchronizedAt: SYNCED_AT,
    ...overrides,
  });
}

describe('M2.1: the §13 revision lifecycle', () => {
  it('distinguishes the six states the specification names', () => {
    expect([...DocumentRevisionStateSchema.options].sort()).toEqual([
      'APPROVED',
      'ARCHIVED',
      'DRAFT',
      'OBSOLETE',
      'RELEASED',
      'UNDER_REVIEW',
    ]);
  });

  it('freezes content from release onward, and not before', () => {
    expect(isContentFrozen('DRAFT')).toBe(false);
    expect(isContentFrozen('UNDER_REVIEW')).toBe(false);
    expect(isContentFrozen('APPROVED')).toBe(false);
    expect(isContentFrozen('RELEASED')).toBe(true);
    expect(isContentFrozen('OBSOLETE')).toBe(true);
    expect(isContentFrozen('ARCHIVED')).toBe(true);
  });

  it('keeps the record moving after release, because only content is frozen', () => {
    // Superseding is a new revision plus a state change on the old one. If
    // release ended the lifecycle, superseding would have to be an edit — which
    // is the thing immutability forbids.
    expect(isLegalRevisionTransition('RELEASED', 'OBSOLETE')).toBe(true);
    expect(isLegalRevisionTransition('RELEASED', 'ARCHIVED')).toBe(true);
    expect(isLegalRevisionTransition('OBSOLETE', 'ARCHIVED')).toBe(true);
  });

  it('never returns a released revision to an editable state', () => {
    for (const to of ['DRAFT', 'UNDER_REVIEW', 'APPROVED'] as const) {
      expect(isLegalRevisionTransition('RELEASED', to), `RELEASED -> ${to}`).toBe(false);
      expect(isLegalRevisionTransition('OBSOLETE', to), `OBSOLETE -> ${to}`).toBe(false);
      expect(isLegalRevisionTransition('ARCHIVED', to), `ARCHIVED -> ${to}`).toBe(false);
    }
  });

  it('lets review and approval send a revision back, since neither froze it', () => {
    expect(isLegalRevisionTransition('UNDER_REVIEW', 'DRAFT')).toBe(true);
    expect(isLegalRevisionTransition('APPROVED', 'DRAFT')).toBe(true);
  });

  it('declares a transition list for every state, so none can default to allow', () => {
    for (const state of DocumentRevisionStateSchema.options) {
      expect(DOCUMENT_REVISION_TRANSITIONS[state], state).toBeDefined();
    }

    expect(DOCUMENT_REVISION_TRANSITIONS.ARCHIVED).toEqual([]);
  });
});

describe('M2.1: content hashes are self-describing', () => {
  it('carries its algorithm, so a stored digest stays verifiable', () => {
    const hash = { algorithm: 'SHA-256' as const, digest: 'a'.repeat(64) };

    expect(ContentHashSchema.parse(hash)).toEqual(hash);
  });

  it('refuses a digest that is the wrong length, case or alphabet', () => {
    for (const digest of ['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'z'.repeat(64), '']) {
      expect(
        ContentHashSchema.safeParse({ algorithm: 'SHA-256', digest }).success,
        JSON.stringify(digest.slice(0, 8)),
      ).toBe(false);
    }
  });
});

describe('M2.1: §13 projection freshness is derived, never stored', () => {
  it('is current while inside the staleness window', () => {
    const now = new Date('2026-07-31T12:59:59.000Z');

    expect(projectionStatus(freshness(), now)).toBe('CURRENT');
  });

  it('requires verification once the window is exceeded', () => {
    const now = new Date('2026-07-31T13:00:01.000Z');

    expect(projectionStatus(freshness(), now)).toBe('VERIFICATION_REQUIRED');
  });

  it('treats the boundary itself as still current', () => {
    // Exactly at the TTL is within the contract, not past it. Stated because an
    // off-by-one here either blocks work a second early or lets it through a
    // second late, and only one of those is visible.
    const now = new Date('2026-07-31T13:00:00.000Z');

    expect(projectionStatus(freshness(), now)).toBe('CURRENT');
  });

  it('goes stale by the passage of time alone, with no write', () => {
    // The reason this is derived rather than stored: nothing happens to the
    // record between these two calls, and the answer still changes. A stored
    // flag would say CURRENT for as long as no writer ran.
    const contract = freshness();

    expect(projectionStatus(contract, new Date('2026-07-31T12:30:00.000Z'))).toBe('CURRENT');
    expect(projectionStatus(contract, new Date('2026-08-01T12:30:00.000Z'))).toBe(
      'VERIFICATION_REQUIRED',
    );
  });

  it('treats a document with no freshness contract as current by construction', () => {
    // A document authored here is not projected and cannot be stale. Returning
    // VERIFICATION_REQUIRED for it would block all local work forever.
    expect(projectionStatus(null, new Date('2030-01-01T00:00:00.000Z'))).toBe('CURRENT');
  });
});

describe('M2.1: §13 freshness fails CLOSED, because "I cannot tell" is not "carry on"', () => {
  // The original returned CURRENT for every input that was not an ordinary
  // number, because it computed `elapsed > ttl` and let everything else fall
  // through: `NaN > 3600` is false, and so is `-86400 > 3600`. The one function
  // whose job is to stop work on stale governing content was the one function
  // in the codebase that failed open. Each case below returned CURRENT before
  // the fix — that is what makes them worth asserting rather than assuming.
  const now = new Date('2026-08-01T12:00:00.000Z');

  it('requires verification when the synchronization timestamp is unusable', () => {
    for (const lastSynchronizedAt of ['not-a-date', '', 'infinity']) {
      expect(
        projectionStatus({ ...freshness(), lastSynchronizedAt } as ProjectionFreshness, now),
        JSON.stringify(lastSynchronizedAt),
      ).toBe('VERIFICATION_REQUIRED');
    }
  });

  it('requires verification when the TTL is not a usable number', () => {
    for (const maximumStalenessSeconds of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
      expect(
        projectionStatus({ ...freshness(), maximumStalenessSeconds } as ProjectionFreshness, now),
        String(maximumStalenessSeconds),
      ).toBe('VERIFICATION_REQUIRED');
    }
  });

  it('requires verification when our own clock is unusable', () => {
    expect(projectionStatus(freshness(), new Date('nonsense'))).toBe('VERIFICATION_REQUIRED');
  });

  it('requires verification when the source clock runs ahead of ours', () => {
    // A synchronization stamped in our future means the two clocks disagree, so
    // the age of the projection is unknown — not zero. Left as CURRENT, a source
    // whose clock ran fast would report its stale documents as fresh for the skew
    // plus the entire TTL.
    for (const lastSynchronizedAt of [
      '2026-08-01T12:05:00.000Z',
      '2026-08-02T12:00:00.000Z',
      '2036-08-01T12:00:00.000Z',
    ]) {
      expect(projectionStatus(freshness({ lastSynchronizedAt }), now), lastSynchronizedAt).toBe(
        'VERIFICATION_REQUIRED',
      );
    }
  });

  it('tolerates ordinary skew between hosts, which is not a broken clock', () => {
    // Without a tolerance every host whose clock is a second fast would block all
    // dependent work, and a fail-safe that fires constantly gets switched off.
    expect(
      projectionStatus(freshness({ lastSynchronizedAt: '2026-08-01T12:00:30.000Z' }), now),
    ).toBe('CURRENT');
  });
});

describe('M2.1: §13 blocks dependent work while a projection is stale', () => {
  it('blocks exactly the states the specification names', () => {
    expect([...STALENESS_BLOCKED_WORK_STATES]).toEqual(['IN_PROGRESS', 'IN_REVIEW', 'VERIFIED']);

    for (const state of STALENESS_BLOCKED_WORK_STATES) {
      expect(stalenessBlocksTransition('VERIFICATION_REQUIRED', state, false), state).toBe(true);
    }
  });

  it('leaves other transitions alone, including cancelling and blocking', () => {
    // Stale governing content is a reason to stop work, not a reason to trap it.
    for (const state of ['DRAFT', 'SUBMITTED', 'TRIAGED', 'BLOCKED', 'CANCELLED', 'CLOSED']) {
      expect(stalenessBlocksTransition('VERIFICATION_REQUIRED', state, false), state).toBe(false);
    }
  });

  it('blocks nothing while the projection is current', () => {
    for (const state of STALENESS_BLOCKED_WORK_STATES) {
      expect(stalenessBlocksTransition('CURRENT', state, false), state).toBe(false);
    }
  });

  it('yields to a recorded Quality override', () => {
    for (const state of STALENESS_BLOCKED_WORK_STATES) {
      expect(stalenessBlocksTransition('VERIFICATION_REQUIRED', state, true), state).toBe(false);
    }
  });

  it('requires an override to say why, at length', () => {
    // "The override is recorded" is satisfied by a boolean. What makes it worth
    // recording is the reasoning, so a rationale is mandatory and cannot be a
    // word.
    expect(
      StalenessOverrideRequestSchema.safeParse({
        revisionId: '0190f000-0000-7000-8000-0000000000d1',
        rationale: 'ok',
      }).success,
    ).toBe(false);
    expect(
      StalenessOverrideRequestSchema.safeParse({
        revisionId: '0190f000-0000-7000-8000-0000000000d1',
        rationale:
          'The synthetic source is offline and the last-known revision was verified by hand.',
      }).success,
    ).toBe(true);
  });
});

describe('M2.1: the governing-revision result never guesses', () => {
  it('represents "nothing governs" explicitly rather than by omission', () => {
    const unresolved = GoverningRevisionSchema.parse({
      documentId: '0190f000-0000-7000-8000-0000000000d0',
      linkKind: 'TRACKING',
      revisionId: null,
      warnings: ['NO_RELEASED_REVISION'],
      projectionStatus: 'CURRENT',
    });

    expect(unresolved.revisionId).toBeNull();
    expect(unresolved.warnings).toContain('NO_RELEASED_REVISION');
  });

  it('carries several warnings at once, because they compose', () => {
    // A pinned revision can be superseded *and* served by a stale projection.
    // Reporting only the first would hide the one that blocks work.
    const both = GoverningRevisionSchema.parse({
      documentId: '0190f000-0000-7000-8000-0000000000d0',
      linkKind: 'PINNED',
      revisionId: '0190f000-0000-7000-8000-0000000000d1',
      warnings: ['PINNED_REVISION_SUPERSEDED', 'PROJECTION_VERIFICATION_REQUIRED'],
      projectionStatus: 'VERIFICATION_REQUIRED',
    });

    expect(both.warnings).toHaveLength(2);
  });
});
