// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { Mes4bBoardProposalRequestSchema, Mes4bBoardVoteRequestSchema } from './mes4b-ncr';

const evidence = [
  {
    reference: 'synthetic://ncr/exact-snapshot',
    digestSha256: 'a'.repeat(64),
    observedAt: '2026-09-04T12:00:00.000Z',
  },
];
const proposal = {
  expectedVersion: 3,
  boardType: 'MRB',
  disposition: 'REWORK',
  boardMembers: [
    { personId: '0190f0e5-0000-7000-a000-00000000f001', role: 'QUALITY_ENGINEER' },
    { personId: '0190f0e5-0000-7000-a000-00000000f002', role: 'MANUFACTURING_ENGINEER' },
  ],
  quorum: 2,
  votingRule: 'UNANIMOUS',
  rationale: 'Synthetic independently reviewed rework proposal.',
  evidence,
};
const vote = {
  contentDigestSha256: 'b'.repeat(64),
  vote: 'APPROVE',
  rationale: 'I reviewed this exact proposal.',
  evidence,
};

describe('independent MES4B board command contracts', () => {
  it('accepts a versioned proposal without fabricating any votes', () => {
    expect(Mes4bBoardProposalRequestSchema.parse(proposal)).toEqual(proposal);
    expect(Mes4bBoardProposalRequestSchema.safeParse({ ...proposal, votes: [] }).success).toBe(
      false,
    );
  });

  it.each([
    'personId',
    'sessionId',
    'actorPersonId',
    'actorSessionId',
    'authenticated',
    'authenticationContext',
    'authority',
  ])('refuses caller authentication claim %s on a personal vote', (claim) => {
    expect(
      Mes4bBoardVoteRequestSchema.safeParse({ ...vote, [claim]: 'caller-supplied' }).success,
    ).toBe(false);
  });

  it('requires the exact proposal digest, human rationale, and evidence on either personal decision', () => {
    expect(Mes4bBoardVoteRequestSchema.parse(vote)).toEqual(vote);
    expect(Mes4bBoardVoteRequestSchema.parse({ ...vote, vote: 'REJECT' }).vote).toBe('REJECT');
    expect(
      Mes4bBoardVoteRequestSchema.safeParse({ ...vote, contentDigestSha256: '' }).success,
    ).toBe(false);
    expect(Mes4bBoardVoteRequestSchema.safeParse({ ...vote, rationale: '' }).success).toBe(false);
    expect(Mes4bBoardVoteRequestSchema.safeParse({ ...vote, evidence: [] }).success).toBe(false);
  });

  it('does not accept board-role labels or authority attestations outside the directory contract', () => {
    expect(
      Mes4bBoardProposalRequestSchema.safeParse({
        ...proposal,
        boardMembers: [{ ...proposal.boardMembers[0], role: 'QUALITY' }, proposal.boardMembers[1]],
      }).success,
    ).toBe(false);
    expect(
      Mes4bBoardProposalRequestSchema.safeParse({
        ...proposal,
        boardMembers: [
          { ...proposal.boardMembers[0], independentIdentity: true },
          proposal.boardMembers[1],
        ],
      }).success,
    ).toBe(false);
  });
});
