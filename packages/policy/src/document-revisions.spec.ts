// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { DocumentRevisionStateSchema, isLegalRevisionTransition } from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import {
  evaluateRevisionTransitionAuthorization,
  revisionTransitionExcludesAuthor,
} from './document-revisions';

const states = DocumentRevisionStateSchema.options;

/**
 * `actorIsAuthor: false` is stated rather than defaulted, because the schema
 * default is `true` — a caller who forgets it must be denied on any edge that
 * excludes the author, not admitted.
 */
function authorize(from: string, to: string, actorRoleKeys: string[], actorIsAuthor = false) {
  return evaluateRevisionTransitionAuthorization({ from, to, actorRoleKeys, actorIsAuthor });
}

describe('M2.1: every legal revision transition has an actor rule', () => {
  it('leaves no legal edge without one', () => {
    for (const from of states) {
      for (const to of states) {
        if (!isLegalRevisionTransition(from, to)) {
          continue;
        }

        // An edge with no rule denies everyone, so a missing rule is a refusal
        // rather than an opening — but it is still a bug, and this is what
        // catches it.
        expect(
          authorize(from, to, ['DOCUMENT_CONTROLLER_ADMIN', 'QUALITY_ENGINEER']),
          `${from} -> ${to}`,
        ).not.toEqual({ effect: 'DENY', reason: 'revision-transition-not-allowed' });
      }
    }
  });

  it('refuses an illegal edge before asking who is requesting it', () => {
    // Legality first: otherwise a document controller could take a move the
    // lifecycle forbids purely by holding the right role.
    expect(authorize('RELEASED', 'DRAFT', ['DOCUMENT_CONTROLLER_ADMIN'])).toEqual({
      effect: 'DENY',
      reason: 'revision-transition-not-allowed',
    });
    expect(authorize('ARCHIVED', 'RELEASED', ['DOCUMENT_CONTROLLER_ADMIN'])).toEqual({
      effect: 'DENY',
      reason: 'revision-transition-not-allowed',
    });
  });

  it('denies malformed input and never throws', () => {
    expect(evaluateRevisionTransitionAuthorization(undefined)).toEqual({
      effect: 'DENY',
      reason: 'revision-transition-input-invalid',
    });
    expect(evaluateRevisionTransitionAuthorization({ from: 'NOPE', to: 'DRAFT' })).toEqual({
      effect: 'DENY',
      reason: 'revision-transition-input-invalid',
    });
  });

  it('denies with a fault reason when reading the input itself throws', () => {
    const trapped = {
      get from(): never {
        throw new Error('adversarial getter');
      },
      to: 'DRAFT',
      actorRoleKeys: [],
    };

    expect(evaluateRevisionTransitionAuthorization(trapped)).toEqual({
      effect: 'DENY',
      reason: 'revision-transition-fault',
    });
  });
});

describe('M2.1: the author of a revision may not approve or release it', () => {
  it('refuses release by the author, whatever role they hold', () => {
    // Release is the act that makes a document govern real work, so a revision
    // released by its own author has been checked by nobody. D-0023 and D-0031
    // in their third place.
    expect(authorize('APPROVED', 'RELEASED', ['DOCUMENT_CONTROLLER_ADMIN'], true)).toEqual({
      effect: 'DENY',
      reason: 'revision-separation-of-duties',
    });
  });

  it('refuses approval by the author too, since approval judges their work', () => {
    expect(authorize('UNDER_REVIEW', 'APPROVED', ['QUALITY_ENGINEER'], true)).toEqual({
      effect: 'DENY',
      reason: 'revision-separation-of-duties',
    });
  });

  it('denies when the caller omits authorship entirely', () => {
    // Fail-closed on the inputs of a decision, not only its outcome.
    expect(
      evaluateRevisionTransitionAuthorization({
        from: 'APPROVED',
        to: 'RELEASED',
        actorRoleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      }),
    ).toEqual({ effect: 'DENY', reason: 'revision-separation-of-duties' });
  });

  it('allows a controller who did not write it', () => {
    expect(authorize('APPROVED', 'RELEASED', ['DOCUMENT_CONTROLLER_ADMIN'])).toEqual({
      effect: 'ALLOW',
    });
  });

  it('does not exclude the author from withdrawal, which confers nothing', () => {
    // Making a revision obsolete removes its authority rather than granting
    // any, so there is nothing for separation of duties to protect against —
    // and excluding the author would block an ordinary correction.
    expect(authorize('RELEASED', 'OBSOLETE', ['DOCUMENT_CONTROLLER_ADMIN'], true)).toEqual({
      effect: 'ALLOW',
    });
    expect(authorize('OBSOLETE', 'ARCHIVED', ['DOCUMENT_CONTROLLER_ADMIN'], true)).toEqual({
      effect: 'ALLOW',
    });
  });

  it('reports which edges exclude the author, from the same table the rule uses', () => {
    // Derived rather than a second hand-kept list, so the two cannot drift.
    expect(revisionTransitionExcludesAuthor('APPROVED', 'RELEASED')).toBe(true);
    expect(revisionTransitionExcludesAuthor('UNDER_REVIEW', 'APPROVED')).toBe(true);
    expect(revisionTransitionExcludesAuthor('RELEASED', 'OBSOLETE')).toBe(false);
    expect(revisionTransitionExcludesAuthor('DRAFT', 'UNDER_REVIEW')).toBe(false);
  });
});

describe('M2.1: release is a document-control act', () => {
  it('admits only the document controller', () => {
    for (const role of [
      'ENGINEER',
      'QUALITY_ENGINEER',
      'FUNCTIONAL_MANAGER',
      'TECHNICIAN_OPERATOR',
    ]) {
      expect(authorize('APPROVED', 'RELEASED', [role]), role).toEqual({
        effect: 'DENY',
        reason: 'revision-actor-not-authorized',
      });
    }
  });

  it('lets an engineer submit their own draft for review', () => {
    // Authorship is not a disqualification everywhere — only where the step is
    // a check on the author's work.
    expect(authorize('DRAFT', 'UNDER_REVIEW', ['ENGINEER'], true)).toEqual({ effect: 'ALLOW' });
  });

  it('lets an assigned functional manager return a revision for changes', () => {
    expect(authorize('UNDER_REVIEW', 'DRAFT', ['FUNCTIONAL_MANAGER'])).toEqual({
      effect: 'ALLOW',
    });
    expect(authorize('DRAFT', 'UNDER_REVIEW', ['FUNCTIONAL_MANAGER'])).toEqual({
      effect: 'DENY',
      reason: 'revision-actor-not-authorized',
    });
  });

  it('denies an actor holding no relevant role', () => {
    expect(authorize('DRAFT', 'UNDER_REVIEW', ['TECHNICIAN_OPERATOR'])).toEqual({
      effect: 'DENY',
      reason: 'revision-actor-not-authorized',
    });
  });
});
