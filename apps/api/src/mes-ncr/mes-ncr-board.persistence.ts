// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES4B_CONTRACT_VERSION,
  Mes4bBoardProposalRequestSchema,
  Mes4bBoardProposalSchema,
  Mes4bBoardRoleSchema,
  Mes4bBoardVoteRequestSchema,
  canonicalizeJson,
  hashCanonicalJson,
  type Mes4bBoardProposalRequest,
  type Mes4bBoardVoteRequest,
  type Mes4bNcrDetail,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';
import type { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, type PrismaService } from '../infrastructure/database/prisma.service';
import type { MesNcrMutationContext } from './mes-ncr.store';

type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
type Ncr = NonNullable<Awaited<ReturnType<Tx['mesNcr']['findFirst']>>>;
type Proposal = NonNullable<Awaited<ReturnType<Tx['mesNcrBoardProposal']['findFirst']>>>;
type BoardRole = Mes4bBoardProposalRequest['boardMembers'][number]['role'];
const json = (value: unknown) => value as Prisma.InputJsonValue;
function refuse(code: string, message: string): never {
  throw new ForgeOpsError('CONFLICT', message, { code });
}

/** Lock every authority fact so concurrent revocation cannot race a signature. */
export async function lockNcrBoardActor(
  tx: Tx,
  ncr: Ncr,
  actor: Pick<MesNcrMutationContext, 'actorPersonId' | 'actorSessionId'>,
  requiredRole?: BoardRole,
): Promise<void> {
  const rows = await tx.$queryRaw<{ role: string }[]>(Prisma.sql`
    SELECT role."key" AS role FROM "auth_sessions" session
    JOIN "auth_identities" identity ON identity."organization_id" = session."organization_id"
      AND identity."auth_identity_id" = session."auth_identity_id"
      AND identity."person_id" = session."person_id" AND identity."active" = TRUE
    JOIN "people" person ON person."organization_id" = session."organization_id"
      AND person."person_id" = session."person_id" AND person."status" = 'ACTIVE'
    JOIN "projects" project ON project."organization_id" = person."organization_id"
      AND project."project_id" = ${ncr.projectId}::uuid AND project."status" = 'ACTIVE'
    JOIN "project_memberships" membership ON membership."organization_id" = project."organization_id"
      AND membership."project_id" = project."project_id" AND membership."person_id" = person."person_id"
    JOIN "role_assignments" assignment ON assignment."organization_id" = membership."organization_id"
      AND assignment."person_id" = membership."person_id" AND assignment."role_id" = membership."role_id"
    JOIN "roles" role ON role."organization_id" = assignment."organization_id"
      AND role."role_id" = assignment."role_id" AND role."active" = TRUE
    WHERE session."organization_id" = ${ncr.organizationId}::uuid
      AND session."person_id" = ${actor.actorPersonId}::uuid
      AND session."auth_session_id" = ${actor.actorSessionId}::uuid
      AND session."revoked_at" IS NULL AND session."expires_at" > clock_timestamp()
      AND role."key" IN ('QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER', 'ENGINEER')
      ${requiredRole ? Prisma.sql`AND role."key" = ${requiredRole}` : Prisma.empty}
    ORDER BY role."key"
    FOR SHARE OF session, identity, person, project, membership, assignment, role
  `);
  if (!rows.length)
    refuse(
      'AUTHENTICATION_CONTEXT_INVALID',
      'Board review requires the current active session, person, identity, project membership, and directory authority.',
    );
}

async function lockBoardMember(tx: Tx, ncr: Ncr, personId: string, roleKey: BoardRole) {
  const rows = await tx.$queryRaw<{ displayName: string }[]>(Prisma.sql`
    SELECT person."display_name" AS "displayName" FROM "people" person
    JOIN "project_memberships" membership ON membership."organization_id" = person."organization_id"
      AND membership."person_id" = person."person_id" AND membership."project_id" = ${ncr.projectId}::uuid
    JOIN "role_assignments" assignment ON assignment."organization_id" = membership."organization_id"
      AND assignment."person_id" = membership."person_id" AND assignment."role_id" = membership."role_id"
    JOIN "roles" role ON role."organization_id" = assignment."organization_id"
      AND role."role_id" = assignment."role_id" AND role."active" = TRUE AND role."key" = ${roleKey}
    WHERE person."organization_id" = ${ncr.organizationId}::uuid
      AND person."person_id" = ${personId}::uuid AND person."status" = 'ACTIVE'
    FOR SHARE OF person, membership, assignment, role
  `);
  const member = rows[0];
  if (!member)
    refuse(
      'AUTHORITY_INCOMPLETE',
      'Every declared board seat requires current project membership and directory authority.',
    );
  return {
    personId,
    identityLabel: member.displayName,
    role: roleKey,
    authority: roleKey,
    independentIdentity: true,
  };
}

export async function createNcrBoardProposal(
  tx: Tx,
  audit: AuditService,
  ncr: Ncr,
  params: MesNcrMutationContext & { decisionId: string; request: Mes4bBoardProposalRequest },
): Promise<void> {
  const request = Mes4bBoardProposalRequestSchema.parse(params.request);
  if (ncr.state !== 'INVESTIGATING')
    refuse('NCR_STATE_INVALID', 'Board proposals require an investigating NCR.');
  if (request.expectedVersion !== ncr.version)
    refuse('STALE_EVIDENCE', 'The NCR changed after the proposal was prepared.');
  if (request.boardType !== ncr.boardType)
    refuse('BOARD_TYPE_MISMATCH', 'Board type is derived from the NCR trigger class.');
  if (new Set(request.boardMembers.map((m) => m.personId)).size !== request.boardMembers.length)
    refuse('INDEPENDENCE_VIOLATION', 'A person may hold only one board seat.');
  if (
    request.quorum > request.boardMembers.length ||
    (request.votingRule === 'UNANIMOUS' && request.quorum !== request.boardMembers.length)
  )
    refuse('INCOMPLETE_QUORUM', 'The quorum must match the declared voting rule and board size.');
  if (
    !request.boardMembers.some((m) => m.role === 'QUALITY_ENGINEER') ||
    !request.boardMembers.some((m) => m.role === 'MANUFACTURING_ENGINEER' || m.role === 'ENGINEER')
  )
    refuse(
      'AUTHORITY_INCOMPLETE',
      'Quality and engineering/manufacturing seats are both required.',
    );
  const members = [];
  for (const member of [...request.boardMembers].sort((a, b) =>
    a.personId.localeCompare(b.personId),
  ))
    members.push(await lockBoardMember(tx, ncr, member.personId, member.role));
  const [priorProposal, priorDecision] = await Promise.all([
    tx.mesNcrBoardProposal.findFirst({
      where: { organizationId: ncr.organizationId, ncrId: ncr.id },
      orderBy: { revision: 'desc' },
    }),
    tx.mesNcrBoardDecision.findFirst({
      where: { organizationId: ncr.organizationId, ncrId: ncr.id },
      orderBy: { revision: 'desc' },
    }),
  ]);
  const revision = Math.max(priorProposal?.revision ?? 0, priorDecision?.revision ?? 0) + 1;
  const content = {
    contractVersion: MES4B_CONTRACT_VERSION,
    proposalId: params.decisionId,
    organizationId: ncr.organizationId,
    projectId: ncr.projectId,
    ncrId: ncr.id,
    revision,
    expectedNcrVersion: ncr.version,
    snapshotSha256: ncr.snapshotSha256,
    request,
    boardMembers: members,
  };
  const contentDigestSha256 = hashCanonicalJson(content);
  await audit.record(tx, {
    organizationId: ncr.organizationId,
    actorPersonId: params.actorPersonId,
    actorSessionId: params.actorSessionId,
    action: 'mes.ncr.decision',
    objectType: 'MesNcrBoardProposal',
    objectId: params.decisionId,
    summary: `Proposed ${request.boardType} disposition for ${ncr.displayId}; independent human votes are pending.`,
    details: { ncrId: ncr.id, revision, expectedNcrVersion: ncr.version, contentDigestSha256 },
  });
  await tx.mesNcrBoardProposal.create({
    data: {
      id: params.decisionId,
      organizationId: ncr.organizationId,
      projectId: ncr.projectId,
      ncrId: ncr.id,
      revision,
      expectedNcrVersion: ncr.version,
      request: json(request),
      boardMembers: json(members),
      canonicalContent: canonicalizeJson(content),
      contentDigestSha256,
      actorPersonId: params.actorPersonId,
      actorSessionId: params.actorSessionId,
    },
  });
}

export async function loadNcrBoardProposal(
  tx: Tx,
  ncr: Ncr,
  proposalId: string,
): Promise<Proposal> {
  const proposal = await tx.mesNcrBoardProposal.findFirst({
    where: {
      organizationId: ncr.organizationId,
      projectId: ncr.projectId,
      ncrId: ncr.id,
      id: proposalId,
    },
  });
  if (!proposal) throw new ForgeOpsError('NOT_FOUND', 'The NCR board proposal was not found.');
  return proposal;
}

export async function recordNcrBoardVote(
  tx: Tx,
  audit: AuditService,
  ncr: Ncr,
  proposal: Proposal,
  params: MesNcrMutationContext & { request: Mes4bBoardVoteRequest },
) {
  const request = Mes4bBoardVoteRequestSchema.parse(params.request);
  const proposalRequest = Mes4bBoardProposalRequestSchema.parse(proposal.request);
  const latest = await tx.mesNcrBoardProposal.findFirst({
    where: { organizationId: ncr.organizationId, ncrId: ncr.id },
    orderBy: { revision: 'desc' },
  });
  if (latest?.id !== proposal.id)
    refuse('STALE_PROPOSAL', 'A newer board proposal superseded this review.');
  if (ncr.state !== 'INVESTIGATING' || ncr.version !== proposal.expectedNcrVersion)
    refuse('STALE_EVIDENCE', 'The NCR version or lifecycle changed after this proposal.');
  if (request.contentDigestSha256 !== proposal.contentDigestSha256)
    refuse(
      'STALE_EVIDENCE',
      'The submitted vote does not match the exact reviewed proposal digest.',
    );
  if (
    await tx.mesNcrBoardDecision.findFirst({
      where: { organizationId: ncr.organizationId, proposalId: proposal.id },
    })
  )
    refuse('BOARD_REVIEW_COMPLETE', 'This board proposal already has a final decision.');
  const member = proposalRequest.boardMembers.find((m) => m.personId === params.actorPersonId);
  if (!member)
    refuse('BOARD_ACTOR_NOT_MEMBER', 'Only a declared board member can submit their own decision.');
  const existingVotes = await tx.mesNcrBoardVote.findMany({
    where: { organizationId: ncr.organizationId, proposalId: proposal.id },
    orderBy: { personId: 'asc' },
  });
  if (
    existingVotes.some(
      (v) => v.personId === params.actorPersonId || v.sessionId === params.actorSessionId,
    )
  )
    refuse('INDEPENDENCE_VIOLATION', 'This person or session has already voted on the proposal.');
  // Revalidation includes earlier signers. A revoked reviewer requires a new proposal.
  for (const vote of existingVotes) {
    const role = Mes4bBoardRoleSchema.parse(vote.authority);
    if (!vote.sessionId)
      refuse('AUTHENTICATION_CONTEXT_INVALID', 'An earlier vote has no authenticated session.');
    await lockNcrBoardActor(
      tx,
      ncr,
      { actorPersonId: vote.personId, actorSessionId: vote.sessionId },
      role,
    );
  }
  await lockNcrBoardActor(tx, ncr, params, member.role);
  const approvalEventId = uuidv7();
  const voteId = uuidv7();
  await tx.approvalEvent.create({
    data: {
      id: approvalEventId,
      organizationId: ncr.organizationId,
      actorPersonId: params.actorPersonId,
      actorSessionId: params.actorSessionId,
      seat: member.role === 'QUALITY_ENGINEER' ? 'QUALITY' : 'TECHNICAL',
      roleContext: member.role,
      authenticationContext: json({
        authenticated: true,
        source: 'SESSION_BOUND_COMMAND',
        proposalId: proposal.id,
        ncrId: ncr.id,
        contentDigestSha256: proposal.contentDigestSha256,
        requestFingerprint: params.requestFingerprint,
        roleKey: member.role,
        rationale: request.rationale,
        evidence: request.evidence,
      }),
      targetType: 'MES4B_NCR_DISPOSITION',
      targetId: ncr.id,
      targetRevision: proposal.revision,
      decision: request.vote,
    },
  });
  for (const [objectType, objectId] of [
    ['ApprovalEvent', approvalEventId],
    ['MesNcrBoardVote', voteId],
  ] as const) {
    await audit.record(tx, {
      organizationId: ncr.organizationId,
      actorPersonId: params.actorPersonId,
      actorSessionId: params.actorSessionId,
      action: 'mes.ncr.decision',
      objectType,
      objectId,
      summary: `The authenticated reviewer submitted ${request.vote} for ${ncr.displayId}.`,
      details: {
        ncrId: ncr.id,
        proposalId: proposal.id,
        approvalEventId,
        contentDigestSha256: proposal.contentDigestSha256,
      },
    });
  }
  const vote = await tx.mesNcrBoardVote.create({
    data: {
      id: voteId,
      organizationId: ncr.organizationId,
      projectId: ncr.projectId,
      ncrId: ncr.id,
      proposalId: proposal.id,
      decisionId: null,
      personId: params.actorPersonId,
      sessionId: params.actorSessionId,
      vote: request.vote,
      authority: member.role,
      rationale: request.rationale,
      evidence: json(request.evidence),
      approvalEventId,
    },
  });
  const votes = [...existingVotes, vote];
  const rejected = votes.some((v) => v.vote === 'REJECT');
  const approved =
    !rejected &&
    votes.length >= proposalRequest.quorum &&
    votes.some((v) => v.authority === 'QUALITY_ENGINEER') &&
    votes.some((v) => v.authority === 'MANUFACTURING_ENGINEER' || v.authority === 'ENGINEER');
  if (!approved && !rejected) return null;
  const decisionId = proposal.id;
  const authority = {
    proposalId: proposal.id,
    contentDigestSha256: proposal.contentDigestSha256,
    approvalEventIds: votes.map((v) => v.approvalEventId),
    quorum: proposalRequest.quorum,
    votingRule: proposalRequest.votingRule,
  };
  await audit.record(tx, {
    organizationId: ncr.organizationId,
    actorPersonId: params.actorPersonId,
    actorSessionId: params.actorSessionId,
    action: 'mes.ncr.decision',
    objectType: 'MesNcrBoardDecision',
    objectId: decisionId,
    summary: `Finalized ${approved ? 'approved' : 'rejected'} ${proposalRequest.boardType} review from independently submitted decisions.`,
    details: { ncrId: ncr.id, proposalId: proposal.id, revision: proposal.revision, approved },
  });
  await tx.mesNcrBoardDecision.create({
    data: {
      id: decisionId,
      organizationId: ncr.organizationId,
      projectId: ncr.projectId,
      ncrId: ncr.id,
      proposalId: proposal.id,
      revision: proposal.revision,
      boardType: proposalRequest.boardType,
      disposition: proposalRequest.disposition,
      boardMembers: json(proposal.boardMembers),
      authority: json(authority),
      quorum: proposalRequest.quorum,
      votingRule: proposalRequest.votingRule,
      rationale: proposalRequest.rationale,
      evidence: json(proposalRequest.evidence),
      contentDigestSha256: proposal.contentDigestSha256,
      approved,
      actorPersonId: params.actorPersonId,
      actorSessionId: params.actorSessionId,
    },
  });
  return approved ? { request: proposalRequest, revision: proposal.revision } : null;
}

export async function loadNcrBoardReviewers(
  database: PrismaService,
  ncr: Ncr,
): Promise<Mes4bNcrDetail['boardReviewers']> {
  return database.$queryRaw<Mes4bNcrDetail['boardReviewers']>(Prisma.sql`
    SELECT DISTINCT person."person_id" AS "personId", person."display_name" AS "displayName", role."key" AS role
    FROM "people" person
    JOIN "project_memberships" membership ON membership."organization_id" = person."organization_id"
      AND membership."person_id" = person."person_id" AND membership."project_id" = ${ncr.projectId}::uuid
    JOIN "projects" project ON project."organization_id" = membership."organization_id"
      AND project."project_id" = membership."project_id" AND project."status" = 'ACTIVE'
    JOIN "role_assignments" assignment ON assignment."organization_id" = membership."organization_id"
      AND assignment."person_id" = membership."person_id" AND assignment."role_id" = membership."role_id"
    JOIN "roles" role ON role."organization_id" = assignment."organization_id"
      AND role."role_id" = assignment."role_id" AND role."active" = TRUE
    WHERE person."organization_id" = ${ncr.organizationId}::uuid AND person."status" = 'ACTIVE'
      AND role."key" IN ('QUALITY_ENGINEER', 'MANUFACTURING_ENGINEER', 'ENGINEER')
    ORDER BY "displayName", "personId", role
  `);
}

export async function loadNcrBoardProposals(database: PrismaService, ncr: Ncr) {
  const [proposals, decisions, votes] = await Promise.all([
    database.mesNcrBoardProposal.findMany({
      where: { organizationId: ncr.organizationId, ncrId: ncr.id },
      orderBy: { revision: 'desc' },
    }),
    database.mesNcrBoardDecision.findMany({
      where: { organizationId: ncr.organizationId, ncrId: ncr.id },
    }),
    database.mesNcrBoardVote.findMany({
      where: { organizationId: ncr.organizationId, ncrId: ncr.id, proposalId: { not: null } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);
  return proposals.map((proposal) => {
    const final = decisions.find((d) => d.proposalId === proposal.id);
    return Mes4bBoardProposalSchema.parse({
      id: proposal.id,
      revision: proposal.revision,
      contentDigestSha256: proposal.contentDigestSha256,
      request: proposal.request,
      boardMembers: proposal.boardMembers,
      status: final
        ? final.approved
          ? 'APPROVED'
          : 'REJECTED'
        : proposals[0]?.id !== proposal.id
          ? 'SUPERSEDED'
          : proposal.expectedNcrVersion !== ncr.version || ncr.state !== 'INVESTIGATING'
            ? 'STALE'
            : 'PENDING',
      votes: votes
        .filter((v) => v.proposalId === proposal.id)
        .map((v) => ({
          approvalEventId: v.approvalEventId,
          personId: v.personId,
          sessionId: v.sessionId,
          role: v.authority,
          vote: v.vote,
          rationale: v.rationale,
          evidence: v.evidence,
          createdAt: v.createdAt.toISOString(),
        })),
    });
  });
}
