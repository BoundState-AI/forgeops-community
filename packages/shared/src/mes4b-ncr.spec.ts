// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  evaluateMes4bAcceptance,
  evaluateMes4bBoard,
  evaluateMes4bNcrTransition,
  type Mes4bBoardDecisionRequest,
} from './mes4b-ncr';

const personA = '00000000-0000-7000-8000-000000000001';
const personB = '00000000-0000-7000-8000-000000000002';
const sessionA = '00000000-0000-7000-8000-000000000011';
const sessionB = '00000000-0000-7000-8000-000000000012';

function board(overrides: Partial<Mes4bBoardDecisionRequest> = {}): Mes4bBoardDecisionRequest {
  return {
    boardType: 'MRB',
    disposition: 'USE_AS_IS',
    boardMembers: [
      {
        personId: personA,
        identityLabel: 'Quality',
        authority: 'QUALITY_ENGINEER',
        role: 'QUALITY',
        independentIdentity: true,
      },
      {
        personId: personB,
        identityLabel: 'Manufacturing',
        authority: 'MANUFACTURING_ENGINEER',
        role: 'TECHNICAL',
        independentIdentity: true,
      },
    ],
    quorum: 2,
    votingRule: 'unanimous approval',
    rationale: 'Synthetic board proof',
    evidence: [
      {
        reference: 'synthetic://board-evidence',
        digestSha256: 'a'.repeat(64),
        observedAt: '2026-08-28T12:00:00.000Z',
      },
    ],
    votes: [
      {
        personId: personA,
        sessionId: sessionA,
        vote: 'APPROVE',
        authority: 'QUALITY_ENGINEER',
        rationale: 'Independent review',
        evidence: [
          {
            reference: 'synthetic://vote-a',
            digestSha256: 'b'.repeat(64),
            observedAt: '2026-08-28T12:00:00.000Z',
          },
        ],
      },
      {
        personId: personB,
        sessionId: sessionB,
        vote: 'APPROVE',
        authority: 'MANUFACTURING_ENGINEER',
        rationale: 'Independent review',
        evidence: [
          {
            reference: 'synthetic://vote-b',
            digestSha256: 'c'.repeat(64),
            observedAt: '2026-08-28T12:00:00.000Z',
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('MES4B NCR shared gates', () => {
  it('allows only the controlled lifecycle edges', () => {
    expect(evaluateMes4bNcrTransition('OPEN', 'CONTAINED')).toEqual({ ok: true });
    expect(evaluateMes4bNcrTransition('CLOSED', 'REOPENED')).toEqual({ ok: true });
    expect(evaluateMes4bNcrTransition('OPEN', 'INVESTIGATING')).toMatchObject({
      ok: false,
      code: 'NCR_TRANSITION_NOT_ALLOWED',
    });
    expect(evaluateMes4bNcrTransition('VOIDED', 'OPEN')).toMatchObject({
      ok: false,
      code: 'NCR_TRANSITION_NOT_ALLOWED',
    });
  });

  it('fails board validation closed for insufficient quorum and identity reuse', () => {
    const members = board().boardMembers;
    const firstMember = members[0];
    if (!firstMember) throw new Error('The MES4B board fixture requires a member.');
    expect(evaluateMes4bBoard(board({ quorum: 3 }))).toMatchObject({
      ok: false,
      code: 'INCOMPLETE_QUORUM',
    });
    expect(
      evaluateMes4bBoard(
        board({
          boardMembers: [firstMember, { ...firstMember }],
        }),
      ),
    ).toMatchObject({ ok: false, code: 'INDEPENDENCE_VIOLATION' });
    expect(
      evaluateMes4bBoard(
        board({
          boardMembers: board().boardMembers.map((member) => ({
            ...member,
            independentIdentity: false,
          })),
        }),
      ),
    ).toMatchObject({ ok: false, code: 'INDEPENDENCE_VIOLATION' });
  });

  it('fails acceptance closed for every unresolved gate and opens only when all are satisfied', () => {
    const complete = {
      state: 'CLOSED' as const,
      acceptanceBlocked: false,
      markingKnown: true,
      recordHoldState: 'RELEASED' as const,
      physicalQuarantineState: 'RELEASED' as const,
      disposition: 'USE_AS_IS' as const,
      correctiveActionComplete: true,
      waiverPresent: false,
    };
    expect(evaluateMes4bAcceptance(complete)).toEqual({ ok: true });
    expect(evaluateMes4bAcceptance({ ...complete, markingKnown: false })).toMatchObject({
      ok: false,
      code: 'UNKNOWN_MARKING',
    });
    expect(evaluateMes4bAcceptance({ ...complete, physicalQuarantineState: 'OPEN' })).toMatchObject(
      {
        ok: false,
        code: 'CONTAINMENT_OPEN',
      },
    );
    expect(evaluateMes4bAcceptance({ ...complete, disposition: null })).toMatchObject({
      ok: false,
      code: 'DISPOSITION_UNRESOLVED',
    });
    expect(evaluateMes4bAcceptance({ ...complete, acceptanceBlocked: true })).toMatchObject({
      ok: false,
      code: 'GATE_OPEN_ITEM',
    });
    expect(evaluateMes4bAcceptance({ ...complete, correctiveActionComplete: false })).toMatchObject(
      { ok: false, code: 'CORRECTIVE_ACTION_INCOMPLETE' },
    );
  });
});
