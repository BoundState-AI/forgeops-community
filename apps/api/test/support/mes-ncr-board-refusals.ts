// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';
import {
  canonicalizeJson,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type Mes4bNcrDetail,
} from '@forgeops/shared';
import { expect, vi } from 'vitest';
import type { AuditService } from '../../src/audit/audit.service';
import { Prisma, type PrismaService } from '../../src/infrastructure/database/prisma.service';

type Actor = { cookie: string; principal: AuthenticatedPrincipal };
type Proposal = Mes4bNcrDetail['boardProposals'][number];
type Harness = {
  prisma: PrismaService;
  audit: AuditService;
  ncrId: string;
  operator: Actor;
  quality: Actor;
  manufacturing: Actor;
  command(
    actor: Actor,
    path: string,
    method: 'GET' | 'POST',
    body?: unknown,
    key?: string,
  ): Promise<Response>;
  loginQuality(): Promise<Actor>;
  propose(): Promise<Proposal>;
};

export async function proveNcrBoardRefusals(h: Harness): Promise<void> {
  const { prisma, ncrId, quality, manufacturing } = h;
  const path = `/mes/ncrs/${ncrId}`;
  const load = async () => (await (await h.command(quality, path, 'GET')).json()) as Mes4bNcrDetail;
  const approvals = () =>
    prisma.approvalEvent.count({
      where: { targetId: ncrId, organizationId: quality.principal.organizationId },
    });
  const body = (p: Proposal) => ({
    contentDigestSha256: p.contentDigestSha256,
    vote: 'APPROVE',
    rationale: 'Synthetic independently authenticated reviewer decision.',
    evidence: p.request.evidence,
  });
  const submit = (actor: Actor, p: Proposal, request: unknown = body(p), key = randomUUID()) =>
    h.command(actor, `${path}/board-proposals/${p.id}/votes`, 'POST', request, key);
  const refusal = async (response: Response, code: string, status = 409) => {
    const text = await response.text();
    expect(response.status, text).toBe(status);
    expect(text).toContain(code);
  };

  const first = await h.propose();
  const initialCount = await approvals();
  await refusal(
    await submit(quality, first, { ...body(first), contentDigestSha256: '0'.repeat(64) }),
    'STALE_EVIDENCE',
  );
  const impersonation = await submit(manufacturing, first, {
    ...body(first),
    personId: quality.principal.personId,
    sessionId: quality.principal.sessionId,
  });
  expect(impersonation.status).toBe(422);
  expect((await submit(h.operator, first)).status).toBe(403);
  const wrongRoster = {
    ...first.request,
    boardMembers: first.request.boardMembers.map((m) => ({
      ...m,
      role: m.role === 'QUALITY_ENGINEER' ? 'MANUFACTURING_ENGINEER' : 'QUALITY_ENGINEER',
    })),
  };
  await refusal(
    await h.command(manufacturing, `${path}/decision`, 'POST', wrongRoster, randomUUID()),
    'AUTHORITY_INCOMPLETE',
  );
  expect(await approvals()).toBe(initialCount);

  // Exact retries are safe, but the same key never authenticates a different actor.
  const key = randomUUID();
  expect((await submit(quality, first, body(first), key)).status).toBe(201);
  expect((await submit(quality, first, body(first), key)).status).toBe(201);
  await refusal(await submit(manufacturing, first, body(first), key), 'IDEMPOTENCY_KEY_REUSED');
  await refusal(
    await submit(quality, first, { ...body(first), rationale: 'Changed reviewed rationale.' }, key),
    'IDEMPOTENCY_KEY_REUSED',
  );
  await refusal(await submit(quality, first), 'INDEPENDENCE_VIOLATION');
  expect(await approvals()).toBe(initialCount + 1);
  expect((await load()).state).toBe('INVESTIGATING');

  const second = await h.propose();
  await refusal(await submit(manufacturing, first), 'STALE_PROPOSAL');
  expect((await load()).boardProposals.find((p) => p.id === first.id)?.status).toBe('SUPERSEDED');
  await proveBoardSqlGuards(h, first, second);

  // A rejection is an immutable human decision, never an approval toward quorum.
  const rejected = await submit(quality, second, { ...body(second), vote: 'REJECT' });
  expect(rejected.status, await rejected.clone().text()).toBe(201);
  const rejectedNcr = await load();
  expect(rejectedNcr.state).toBe('INVESTIGATING');
  expect(rejectedNcr.boardProposals[0]?.status).toBe('REJECTED');
  await refusal(await submit(manufacturing, second), 'BOARD_REVIEW_COMPLETE');

  // An earlier signer must still have active authority when quorum is committed.
  const revocable = await h.loginQuality();
  const third = await h.propose();
  expect((await submit(revocable, third)).status).toBe(201);
  await prisma.authSession.update({
    where: { id: revocable.principal.sessionId },
    data: { revokedAt: new Date() },
  });
  await refusal(await submit(manufacturing, third), 'AUTHENTICATION_CONTEXT_INVALID');
  expect((await submit(revocable, third)).status).toBe(401);
  expect((await load()).boardProposals[0]?.votes).toHaveLength(1);

  const directoryProposal = await h.propose();
  expect((await submit(quality, directoryProposal)).status).toBe(201);
  const role = await prisma.role.findFirstOrThrow({
    where: { organizationId: quality.principal.organizationId, key: 'QUALITY_ENGINEER' },
  });
  const membership = await prisma.projectMembership.findFirstOrThrow({
    where: {
      organizationId: quality.principal.organizationId,
      projectId: (await load()).projectId,
      personId: quality.principal.personId,
      roleId: role.id,
    },
  });
  const assignment = await prisma.roleAssignment.findFirstOrThrow({
    where: {
      organizationId: quality.principal.organizationId,
      personId: quality.principal.personId,
      roleId: role.id,
    },
  });
  // Membership is append-only and its role assignment is FK-bound. Revocation
  // uses active directory facts; do not disable these guards to fake deletion.
  await expect(prisma.projectMembership.delete({ where: { id: membership.id } })).rejects.toThrow();
  await expect(prisma.roleAssignment.delete({ where: { id: assignment.id } })).rejects.toThrow();
  await prisma.role.update({ where: { id: role.id }, data: { active: false } });
  try {
    await refusal(await submit(manufacturing, directoryProposal), 'AUTHENTICATION_CONTEXT_INVALID');
  } finally {
    await prisma.role.update({ where: { id: role.id }, data: { active: role.active } });
  }
  expect((await load()).boardProposals[0]?.votes).toHaveLength(1);

  const stale = await h.propose();
  const updated = await h.command(
    quality,
    `${path}/containment`,
    'POST',
    {
      kind: 'RECORD_HOLD',
      action: 'PLACE',
      location: 'SYNTHETIC_AUTHORITY_REVIEW',
      rationale: 'Synthetic containment evidence changed after proposal preparation.',
      observedAt: new Date().toISOString(),
    },
    randomUUID(),
  );
  expect(updated.status, await updated.clone().text()).toBe(201);
  expect((await load()).version).toBeGreaterThan(stale.request.expectedVersion);
  await refusal(await submit(quality, stale), 'STALE_EVIDENCE');
  await refusal(
    await h.command(manufacturing, `${path}/decision`, 'POST', stale.request, randomUUID()),
    'STALE_EVIDENCE',
  );

  // Block after HTTP authentication, revoke, then let the command obtain its NCR lock.
  const racing = await h.loginQuality();
  const raceProposal = await h.propose();
  let releaseLock!: () => void;
  let lockReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    lockReady = resolve;
  });
  const release = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const blocker = prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT 1 FROM mes_ncrs WHERE mes_ncr_id = ${ncrId}::uuid FOR UPDATE`,
      );
      lockReady();
      await release;
    },
    { timeout: 20_000 },
  );
  await ready;
  const racingResponse = submit(racing, raceProposal);
  try {
    await expect
      .poll(
        async () => {
          const rows = await prisma.$queryRaw<{ count: bigint }[]>(Prisma.sql`
        SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
          AND wait_event_type = 'Lock' AND query LIKE '%mes_ncrs%' AND pid <> pg_backend_pid()
      `);
          return Number(rows[0]?.count ?? 0);
        },
        { timeout: 5_000, interval: 25 },
      )
      .toBeGreaterThan(0);
    await prisma.authSession.update({
      where: { id: racing.principal.sessionId },
      data: { revokedAt: new Date() },
    });
  } finally {
    releaseLock();
    await blocker;
  }
  await refusal(await racingResponse, 'AUTHENTICATION_CONTEXT_INVALID');
  expect((await load()).boardProposals[0]?.votes).toHaveLength(0);

  // Audit failure must roll back the ApprovalEvent, vote, and idempotency record.
  const final = await h.propose();
  const beforeFailure = await approvals();
  const failureKey = randomUUID();
  const originalRecord = h.audit.record.bind(h.audit);
  const auditFailure = vi.spyOn(h.audit, 'record').mockImplementation(async (tx, event) => {
    if (event.objectType === 'ApprovalEvent')
      throw new Error('Synthetic NCR approval audit failure');
    return originalRecord(tx, event);
  });
  try {
    expect((await submit(quality, final, body(final), failureKey)).status).toBe(500);
  } finally {
    auditFailure.mockRestore();
  }
  expect(await approvals()).toBe(beforeFailure);
  expect(await prisma.mesNcrBoardVote.count({ where: { proposalId: final.id } })).toBe(0);
  expect(
    await prisma.idempotencyRecord.count({
      where: {
        organizationId: quality.principal.organizationId,
        scope: 'mes.ncr.vote',
        key: failureKey,
      },
    }),
  ).toBe(0);
  expect((await submit(quality, final, body(final), failureKey)).status).toBe(201);
  const complete = await submit(manufacturing, final);
  expect(complete.status, await complete.clone().text()).toBe(201);
  expect((await load()).state).toBe('DISPOSITIONED');
  await proveNcrDispositionProjectionBinding(prisma, h.audit, await load(), quality);
}

export async function proveNcrDispositionProjectionBinding(
  prisma: PrismaService,
  audit: AuditService,
  ncr: Mes4bNcrDetail,
  actor: Actor,
): Promise<void> {
  const changed = ncr.disposition === 'USE_AS_IS' ? 'REWORK' : 'USE_AS_IS';
  for (const disposition of [changed, null]) {
    await expect(
      prisma.$transaction(async (tx) => {
        await audit.record(tx, {
          organizationId: ncr.organizationId,
          actorPersonId: actor.principal.personId,
          actorSessionId: actor.principal.sessionId,
          action: 'mes.ncr.transition',
          objectType: 'MesNcr',
          objectId: ncr.id,
          summary:
            'Synthetic raw SQL negative: ordinary audit must not authorize a different disposition.',
          details: { state: ncr.state, projectionOnly: true },
        });
        await tx.$executeRaw(Prisma.sql`
        UPDATE mes_ncrs SET disposition = ${disposition}::mes4b_ncr_disposition
        WHERE organization_id = ${ncr.organizationId}::uuid AND mes_ncr_id = ${ncr.id}::uuid
      `);
      }),
    ).rejects.toThrow(/disposition is immutable/);
  }
  const retained = await prisma.mesNcr.findUniqueOrThrow({ where: { id: ncr.id } });
  expect(retained).toMatchObject({
    state: ncr.state,
    disposition: ncr.disposition,
    version: ncr.version,
  });
}

async function proveBoardSqlGuards(h: Harness, stale: Proposal, current: Proposal): Promise<void> {
  const row = await h.prisma.mesNcrBoardProposal.findUniqueOrThrow({ where: { id: current.id } });
  const canonical = JSON.parse(row.canonicalContent) as Record<string, unknown>;
  const validEvidence = current.request.evidence[0];
  const invalidPayloads = [
    { evidence: [null] },
    { evidence: [] },
    { evidence: [{}] },
    { evidence: [{ ...validEvidence, reference: '\u00a0' }] },
    { evidence: [{ ...validEvidence, digestSha256: 'invalid' }] },
    { evidence: [{ ...validEvidence, observedAt: '2026-02-31T12:00:00Z' }] },
    { evidence: [{ ...validEvidence, observedAt: '2026-09-04T12:00:00+01:00' }] },
    { evidence: [{ ...validEvidence, observedAt: null }] },
    { rationale: '\t \n\u00a0' },
  ];
  const malformedRequests = [
    { change: { unexpected: 'synthetic unrecognized field' }, error: /unsupported fields/ },
    {
      change: {
        boardMembers: current.request.boardMembers.map((member) => ({
          ...member,
          unexpected: 'synthetic unrecognized member field',
        })),
      },
      error: /unsupported fields/,
    },
    ...['quorum', 'votingRule', 'boardMembers'].map((field) => ({
      change: { [field]: null },
      error: /complete typed request/,
    })),
    ...invalidPayloads.map((change) => ({
      change,
      error: /typed review evidence and nonempty rationale/,
    })),
  ];
  for (const malformed of malformedRequests) {
    const id = randomUUID();
    const request = { ...current.request, ...malformed.change };
    const content = { ...canonical, proposalId: id, revision: row.revision + 1, request };
    await expect(
      h.prisma.$executeRaw(Prisma.sql`
      INSERT INTO mes_ncr_board_proposals (mes_ncr_board_proposal_id, organization_id, project_id, ncr_id,
        revision, expected_ncr_version, request, board_members, canonical_content, content_digest_sha256, actor_person_id, actor_session_id)
      VALUES (${id}::uuid, ${row.organizationId}::uuid, ${row.projectId}::uuid, ${row.ncrId}::uuid,
        ${row.revision + 1}, ${row.expectedNcrVersion}, ${JSON.stringify(request)}::jsonb, ${JSON.stringify(row.boardMembers)}::jsonb,
        ${canonicalizeJson(content)}, ${hashCanonicalJson(content)}, ${row.actorPersonId}::uuid, ${row.actorSessionId}::uuid)
    `),
    ).rejects.toThrow(malformed.error);
  }
  for (const malformed of invalidPayloads) {
    const vote = {
      rationale: 'Synthetic independent review.',
      evidence: current.request.evidence,
      ...malformed,
    };
    await expect(
      h.prisma.$executeRaw(Prisma.sql`
      INSERT INTO mes_ncr_board_votes (mes_ncr_board_vote_id, organization_id, project_id, ncr_id, proposal_id,
        person_id, session_id, vote, authority, rationale, evidence, approval_event_id)
      VALUES (${randomUUID()}::uuid, ${row.organizationId}::uuid, ${row.projectId}::uuid, ${row.ncrId}::uuid,
        ${row.id}::uuid, ${h.quality.principal.personId}::uuid, ${h.quality.principal.sessionId}::uuid,
        'APPROVE', 'QUALITY_ENGINEER', ${vote.rationale}, ${JSON.stringify(vote.evidence)}::jsonb, ${randomUUID()}::uuid)
    `),
    ).rejects.toThrow(/typed review evidence and nonempty rationale/);
  }
  const decision = (proposal: Proposal, authority: unknown) =>
    h.prisma.$executeRaw(Prisma.sql`
    INSERT INTO mes_ncr_board_decisions (mes_ncr_board_decision_id, organization_id, project_id, ncr_id, proposal_id,
      revision, board_type, disposition, board_members, authority, quorum, voting_rule, rationale, evidence,
      content_digest_sha256, approved, actor_person_id, actor_session_id)
    SELECT ${randomUUID()}::uuid, organization_id, project_id, ncr_id, mes_ncr_board_proposal_id,
      revision, (request->>'boardType')::mes4b_ncr_board_type, (request->>'disposition')::mes4b_ncr_disposition,
      board_members, ${JSON.stringify(authority)}::jsonb, (request->>'quorum')::integer, request->>'votingRule',
      request->>'rationale', request->'evidence', content_digest_sha256, FALSE,
      ${h.quality.principal.personId}::uuid, ${h.quality.principal.sessionId}::uuid
    FROM mes_ncr_board_proposals WHERE mes_ncr_board_proposal_id = ${proposal.id}::uuid
  `);
  const authority = {
    proposalId: current.id,
    contentDigestSha256: current.contentDigestSha256,
    quorum: current.request.quorum,
    votingRule: current.request.votingRule,
  };
  await expect(decision(current, authority)).rejects.toThrow(
    /exact proposal and immutable vote set/,
  );
  await expect(decision(current, { ...authority, approvalEventIds: null })).rejects.toThrow(
    /exact proposal and immutable vote set/,
  );
  await expect(
    decision(stale, {
      ...authority,
      proposalId: stale.id,
      contentDigestSha256: stale.contentDigestSha256,
      approvalEventIds: [],
    }),
  ).rejects.toThrow(/latest proposal/);
  await expect(
    h.prisma.$executeRaw(
      Prisma.sql`UPDATE mes_ncr_board_proposals SET canonical_content = '{}' WHERE mes_ncr_board_proposal_id = ${current.id}::uuid`,
    ),
  ).rejects.toThrow();
  await expect(
    h.prisma.$executeRaw(
      Prisma.sql`DELETE FROM mes_ncr_board_proposals WHERE mes_ncr_board_proposal_id = ${current.id}::uuid`,
    ),
  ).rejects.toThrow();
}
