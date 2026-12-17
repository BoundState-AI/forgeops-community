// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  fetchMesNcr: vi.fn(),
  recordMesNcrDecision: vi.fn(),
  recordMesNcrVote: vi.fn(),
}));
vi.mock('./mes-api', () => calls);
vi.mock('./session', () => ({
  requireSessionToken: vi.fn().mockResolvedValue('synthetic-session-token'),
}));
vi.mock('./forgeops-api', () => ({
  fetchPrincipal: vi.fn(),
  ForgeOpsApiError: class extends Error {
    readonly code = 'SYNTHETIC_TEST';
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
import { decideMesNcrAction, voteMesNcrAction } from '../app/(cockpit)/travelers/actions';

const travelerId = '0190f0e5-0000-7000-a000-00000000f001';
const ncrId = '0190f0e5-0000-7000-a000-00000000f002';
const qualityId = '0190f0e5-0000-7000-a000-00000000f003';
const technicalId = '0190f0e5-0000-7000-a000-00000000f004';
const proposalId = '0190f0e5-0000-7000-a000-00000000f005';
const digest = 'a'.repeat(64);
const evidence = [
  {
    reference: 'synthetic://snapshot',
    digestSha256: digest,
    observedAt: '2026-09-04T12:00:00.000Z',
  },
];
const idle = { status: 'idle' as const, message: '' };
beforeEach(() => {
  vi.clearAllMocks();
  calls.fetchMesNcr.mockResolvedValue({
    id: ncrId,
    sourceTravelerInstanceId: travelerId,
    boardType: 'MRB',
    version: 7,
    snapshotSha256: digest,
    snapshot: { capturedAt: evidence[0]?.observedAt },
    boardProposals: [{ id: proposalId, contentDigestSha256: digest, request: { evidence } }],
  });
  calls.recordMesNcrDecision.mockResolvedValue({ state: 'INVESTIGATING' });
  calls.recordMesNcrVote.mockResolvedValue({ state: 'INVESTIGATING' });
});

function proposal(role: string) {
  const data = new FormData();
  for (const [name, value] of Object.entries({
    expectedVersion: '7',
    disposition: 'REWORK',
    qualityPersonId: qualityId,
    technicalSeat: `${technicalId}:${role}`,
    rationale: 'Synthetic human proposal.',
    idempotencyKey: 'retained-proposal-key',
  }))
    data.set(name, value);
  return data;
}

describe('NCR browser actions preserve human review intent', () => {
  it.each(['ENGINEER', 'MANUFACTURING_ENGINEER'])(
    'sends the selected %s directory seat without votes',
    async (role) => {
      expect((await decideMesNcrAction(travelerId, ncrId, idle, proposal(role))).status).toBe(
        'success',
      );
      expect(calls.recordMesNcrDecision).toHaveBeenCalledWith(
        'synthetic-session-token',
        ncrId,
        expect.objectContaining({
          expectedVersion: 7,
          boardMembers: [
            { personId: qualityId, role: 'QUALITY_ENGINEER' },
            { personId: technicalId, role },
          ],
        }),
        'retained-proposal-key',
      );
      expect(calls.recordMesNcrDecision.mock.calls[0]?.[2]).not.toHaveProperty('votes');
      expect(calls.recordMesNcrVote).not.toHaveBeenCalled();
    },
  );

  it('fails closed on a missing durable key or unsupported technical seat', async () => {
    const missing = proposal('ENGINEER');
    missing.delete('idempotencyKey');
    expect((await decideMesNcrAction(travelerId, ncrId, idle, missing)).status).toBe('error');
    expect(
      (await decideMesNcrAction(travelerId, ncrId, idle, proposal('QUALITY_ENGINEER'))).status,
    ).toBe('error');
    expect(calls.recordMesNcrDecision).not.toHaveBeenCalled();
  });

  it('preserves the supplied key and explicit reject decision without person/session claims', async () => {
    const data = new FormData();
    data.set('vote', 'REJECT');
    data.set('rationale', 'Synthetic human rejection.');
    data.set('idempotencyKey', 'retained-personal-vote-key');
    expect((await voteMesNcrAction(travelerId, ncrId, proposalId, digest, idle, data)).status).toBe(
      'success',
    );
    expect(calls.recordMesNcrVote).toHaveBeenCalledWith(
      'synthetic-session-token',
      ncrId,
      proposalId,
      {
        contentDigestSha256: digest,
        vote: 'REJECT',
        rationale: 'Synthetic human rejection.',
        evidence,
      },
      'retained-personal-vote-key',
    );
  });
});
