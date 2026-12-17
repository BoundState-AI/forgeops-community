// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES4B NCR disposition contract
 * Purpose: Shared, fail-closed contracts for NCR lifecycle, containment,
 * genealogy, board disposition, corrective action, and acceptance gates.
 *
 * All snapshots and decisions are immutable observations. A caller may
 * propose facts, but the server owns the authoritative snapshot and lifecycle
 * transition.
 */

import { z } from 'zod';

import { Mes0OperationStateSchema } from './mes0';

export const MES4B_CONTRACT_VERSION = 'forgeops-mes4b-ncr-disposition/1.0.0' as const;

const Uuid = z.uuid();
const Digest = z.string().regex(/^[0-9a-f]{64}$/);
const ShortText = (max: number) => z.string().trim().min(1).max(max);

export const Mes4bNcrStateSchema = z.enum([
  'OPEN',
  'CONTAINED',
  'INVESTIGATING',
  'DISPOSITIONED',
  'VERIFIED',
  'CLOSED',
  'REOPENED',
  'VOIDED',
]);
export type Mes4bNcrState = z.infer<typeof Mes4bNcrStateSchema>;

export const Mes4bNcrDispositionSchema = z.enum([
  'USE_AS_IS',
  'REWORK',
  'REPAIR',
  'SCRAP',
  'RETURN',
]);
export type Mes4bNcrDisposition = z.infer<typeof Mes4bNcrDispositionSchema>;

export const Mes4bNcrTriggerKindSchema = z.enum([
  'OUT_OF_WINDOW',
  'DISAGREEMENT',
  'WORKHOLDING_FAILURE',
  'OTHER',
]);
export type Mes4bNcrTriggerKind = z.infer<typeof Mes4bNcrTriggerKindSchema>;

export const Mes4bNcrBoardTypeSchema = z.enum(['MRB', 'FRB']);
export type Mes4bNcrBoardType = z.infer<typeof Mes4bNcrBoardTypeSchema>;

export const Mes4bNcrBoardClassSchema = z.enum([
  'INTERNAL',
  'DELIVERED',
  'FLIGHT',
  'BOARD_DEFINED',
]);
export type Mes4bNcrBoardClass = z.infer<typeof Mes4bNcrBoardClassSchema>;

export const Mes4bNcrContainmentKindSchema = z.enum(['RECORD_HOLD', 'PHYSICAL_QUARANTINE']);
export type Mes4bNcrContainmentKind = z.infer<typeof Mes4bNcrContainmentKindSchema>;

export const Mes4bNcrContainmentActionSchema = z.enum(['PLACE', 'RELEASE']);
export type Mes4bNcrContainmentAction = z.infer<typeof Mes4bNcrContainmentActionSchema>;

export const Mes4bNcrScopeDecisionSchema = z.enum(['CONFIRM', 'EDIT', 'REJECT']);
export type Mes4bNcrScopeDecision = z.infer<typeof Mes4bNcrScopeDecisionSchema>;

export const Mes4bNcrVoteSchema = z.enum(['APPROVE', 'REJECT']);
export type Mes4bNcrVote = z.infer<typeof Mes4bNcrVoteSchema>;

export const Mes4bNcrAffectedItemSchema = z.object({
  identityId: Uuid,
  identityDisplayId: ShortText(120),
  unitRevision: z.number().int().positive().nullable(),
  source: z.enum(['GENEALOGY_PROPOSAL', 'HUMAN_CONFIRMED', 'HUMAN_EDITED']),
});
export type Mes4bNcrAffectedItem = z.infer<typeof Mes4bNcrAffectedItemSchema>;

export const Mes4bNcrBoardMemberSchema = z.object({
  personId: Uuid,
  identityLabel: ShortText(160),
  authority: ShortText(500),
  role: ShortText(80),
  independentIdentity: z.boolean(),
});
export type Mes4bNcrBoardMember = z.infer<typeof Mes4bNcrBoardMemberSchema>;

export const Mes4bNcrEvidenceSchema = z.object({
  reference: ShortText(500),
  digestSha256: Digest,
  observedAt: z.iso.datetime(),
});
export type Mes4bNcrEvidence = z.infer<typeof Mes4bNcrEvidenceSchema>;

export const Mes4bRaiseRequestSchema = z.object({
  sourceOperationInstanceId: Uuid,
  triggerKind: Mes4bNcrTriggerKindSchema,
  exceptionCode: ShortText(120),
  sourceActualIds: z.array(Uuid).min(1).max(40),
  boardClass: Mes4bNcrBoardClassSchema.default('INTERNAL'),
  rationale: ShortText(2000),
  observationTime: z.iso.datetime(),
});
export type Mes4bRaiseRequest = z.infer<typeof Mes4bRaiseRequestSchema>;

export const Mes4bContainmentRequestSchema = z.object({
  kind: Mes4bNcrContainmentKindSchema,
  action: Mes4bNcrContainmentActionSchema,
  location: ShortText(200),
  rationale: ShortText(2000),
  observedAt: z.iso.datetime(),
});
export type Mes4bContainmentRequest = z.infer<typeof Mes4bContainmentRequestSchema>;

export const Mes4bScopeRequestSchema = z.object({
  genealogyRevision: z.number().int().positive(),
  decision: Mes4bNcrScopeDecisionSchema,
  acceptedItems: z.array(Mes4bNcrAffectedItemSchema).max(500),
  rationale: ShortText(2000),
  observationTime: z.iso.datetime(),
});
export type Mes4bScopeRequest = z.infer<typeof Mes4bScopeRequestSchema>;

/** Historical decision/evaluator shape only. Command routes reject bundled votes. */
export const Mes4bBoardDecisionRequestSchema = z.object({
  boardType: Mes4bNcrBoardTypeSchema,
  disposition: Mes4bNcrDispositionSchema,
  boardMembers: z.array(Mes4bNcrBoardMemberSchema).min(2).max(20),
  quorum: z.number().int().min(2).max(20),
  votingRule: ShortText(240),
  rationale: ShortText(2000),
  evidence: z.array(Mes4bNcrEvidenceSchema).min(1).max(100),
  votes: z
    .array(
      z.object({
        personId: Uuid,
        sessionId: Uuid,
        vote: Mes4bNcrVoteSchema,
        authority: ShortText(500),
        rationale: ShortText(2000),
        evidence: z.array(Mes4bNcrEvidenceSchema).min(1).max(100),
      }),
    )
    .min(1)
    .max(20),
});
export type Mes4bBoardDecisionRequest = z.infer<typeof Mes4bBoardDecisionRequestSchema>;

/** A roster declares reviewers; it never authenticates their decisions. */
export const Mes4bBoardRoleSchema = z.enum([
  'QUALITY_ENGINEER',
  'MANUFACTURING_ENGINEER',
  'ENGINEER',
]);
export const Mes4bBoardProposalRequestSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    boardType: Mes4bNcrBoardTypeSchema,
    disposition: Mes4bNcrDispositionSchema,
    boardMembers: z
      .array(z.object({ personId: Uuid, role: Mes4bBoardRoleSchema }).strict())
      .min(2)
      .max(20),
    quorum: z.number().int().min(2).max(20),
    votingRule: z.enum(['UNANIMOUS', 'QUORUM']),
    rationale: ShortText(2000),
    evidence: z.array(Mes4bNcrEvidenceSchema).min(1).max(100),
  })
  .strict();
export type Mes4bBoardProposalRequest = z.infer<typeof Mes4bBoardProposalRequestSchema>;

/** The signer is exclusively the authenticated request principal. */
export const Mes4bBoardVoteRequestSchema = z
  .object({
    contentDigestSha256: Digest,
    vote: Mes4bNcrVoteSchema,
    rationale: ShortText(2000),
    evidence: z.array(Mes4bNcrEvidenceSchema).min(1).max(100),
  })
  .strict();
export type Mes4bBoardVoteRequest = z.infer<typeof Mes4bBoardVoteRequestSchema>;

export const Mes4bBoardProposalSchema = z.object({
  id: Uuid,
  revision: z.number().int().positive(),
  contentDigestSha256: Digest,
  request: Mes4bBoardProposalRequestSchema,
  boardMembers: z.array(Mes4bNcrBoardMemberSchema),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'STALE']),
  votes: z.array(
    z.object({
      approvalEventId: Uuid,
      personId: Uuid,
      sessionId: Uuid,
      role: Mes4bBoardRoleSchema,
      vote: Mes4bNcrVoteSchema,
      rationale: ShortText(2000),
      evidence: z.array(Mes4bNcrEvidenceSchema),
      createdAt: z.iso.datetime(),
    }),
  ),
});
export type Mes4bBoardProposal = z.infer<typeof Mes4bBoardProposalSchema>;

export const Mes4bDispositionOperationRequestSchema = z.object({
  operationInstanceId: Uuid.optional(),
  kind: z.enum(['REWORK', 'REPAIR']),
  terminalId: ShortText(80),
  expectedRevisionId: Uuid,
  equipment: z.unknown(),
  fixture: z.unknown(),
  metrology: z.unknown(),
});
export type Mes4bDispositionOperationRequest = z.infer<
  typeof Mes4bDispositionOperationRequestSchema
>;

export const Mes4bClosureRequestSchema = z.object({
  closingWorkItemId: Uuid.nullable().optional(),
  waiver: z
    .object({
      authority: ShortText(500),
      reason: ShortText(2000),
      evidence: z.array(Mes4bNcrEvidenceSchema).min(1).max(100),
    })
    .nullable()
    .optional(),
  effectivenessEvidence: z.array(Mes4bNcrEvidenceSchema).max(100).default([]),
});
export type Mes4bClosureRequest = z.infer<typeof Mes4bClosureRequestSchema>;

export const Mes4bReopenVoidRequestSchema = z.object({
  authority: ShortText(500),
  rationale: ShortText(2000),
});
export type Mes4bReopenVoidRequest = z.infer<typeof Mes4bReopenVoidRequestSchema>;

export const Mes4bEscapeRequestSchema = z.object({
  identityId: Uuid,
  notifiedScope: z.array(ShortText(200)).min(1).max(100),
  authorityRecord: ShortText(2000),
  rationale: ShortText(2000),
});
export type Mes4bEscapeRequest = z.infer<typeof Mes4bEscapeRequestSchema>;

export const Mes4bNcrSnapshotSchema = z.object({
  unit: z.record(z.string(), z.unknown()),
  operation: z.record(z.string(), z.unknown()),
  travelerRevision: z.record(z.string(), z.unknown()),
  actuals: z.array(z.record(z.string(), z.unknown())),
  person: z.record(z.string(), z.unknown()),
  session: z.record(z.string(), z.unknown()),
  equipment: z.unknown(),
  workholdingTooling: z.unknown(),
  instrument: z.unknown(),
  marking: z.record(z.string(), z.unknown()),
  sourceDigests: z.array(Digest),
  capturedAt: z.iso.datetime(),
});
export type Mes4bNcrSnapshot = z.infer<typeof Mes4bNcrSnapshotSchema>;

export const Mes4bNcrDetailSchema = z.object({
  contractVersion: z.literal(MES4B_CONTRACT_VERSION),
  id: Uuid,
  organizationId: Uuid,
  projectId: Uuid,
  displayId: ShortText(120),
  state: Mes4bNcrStateSchema,
  version: z.number().int().positive().default(1),
  boardProposals: z.array(Mes4bBoardProposalSchema).default([]),
  boardReviewers: z
    .array(z.object({ personId: Uuid, displayName: ShortText(200), role: Mes4bBoardRoleSchema }))
    .default([]),
  sourceOperationInstanceId: Uuid,
  sourceTravelerInstanceId: Uuid,
  sourceIdentityId: Uuid,
  triggerKind: Mes4bNcrTriggerKindSchema,
  exceptionCode: ShortText(120),
  boardType: Mes4bNcrBoardTypeSchema,
  snapshot: Mes4bNcrSnapshotSchema,
  snapshotSha256: Digest,
  recordHoldState: z.enum(['OPEN', 'RELEASED']),
  physicalQuarantineState: z.enum(['OPEN', 'RELEASED']),
  disposition: Mes4bNcrDispositionSchema.nullable(),
  acceptanceBlocked: z.boolean(),
  genealogyRevision: z.number().int().positive(),
  acceptedAffectedItems: z.array(Mes4bNcrAffectedItemSchema),
  closureWorkItemId: Uuid.nullable(),
  packageId: Uuid.nullable(),
  escaped: z.boolean(),
  transitions: z.array(
    z.object({
      fromState: Mes4bNcrStateSchema.nullable(),
      toState: Mes4bNcrStateSchema,
      rationale: ShortText(2000).nullable(),
      authority: ShortText(500).nullable(),
      actorPersonId: Uuid,
      actorSessionId: Uuid,
      observedAt: z.iso.datetime(),
    }),
  ),
});
export type Mes4bNcrDetail = z.infer<typeof Mes4bNcrDetailSchema>;

export const MES4B_NCR_TRANSITIONS: Readonly<Record<Mes4bNcrState, readonly Mes4bNcrState[]>> =
  Object.freeze({
    OPEN: ['CONTAINED', 'VOIDED'],
    CONTAINED: ['INVESTIGATING', 'VOIDED'],
    INVESTIGATING: ['DISPOSITIONED', 'VOIDED'],
    DISPOSITIONED: ['VERIFIED', 'VOIDED'],
    VERIFIED: ['CLOSED', 'VOIDED'],
    CLOSED: ['REOPENED'],
    REOPENED: ['CONTAINED', 'INVESTIGATING', 'VOIDED'],
    VOIDED: [],
  });

export function evaluateMes4bNcrTransition(
  from: Mes4bNcrState,
  to: Mes4bNcrState,
): { ok: true } | { ok: false; code: string; message: string } {
  if (MES4B_NCR_TRANSITIONS[from].includes(to)) return { ok: true };
  return {
    ok: false,
    code: 'NCR_TRANSITION_NOT_ALLOWED',
    message: `An NCR cannot move from ${from} to ${to}.`,
  };
}

export function evaluateMes4bBoard(
  request: Mes4bBoardDecisionRequest,
): { ok: true } | { ok: false; code: string; message: string } {
  if (request.quorum > request.boardMembers.length) {
    return { ok: false, code: 'INCOMPLETE_QUORUM', message: 'The quorum exceeds the board size.' };
  }
  if (request.boardMembers.some((member) => !member.independentIdentity)) {
    return {
      ok: false,
      code: 'INDEPENDENCE_VIOLATION',
      message: 'Every board member must carry an independent identity.',
    };
  }
  const people = new Set(request.boardMembers.map((member) => member.personId));
  if (people.size !== request.boardMembers.length) {
    return {
      ok: false,
      code: 'INDEPENDENCE_VIOLATION',
      message: 'A board may not count the same person twice.',
    };
  }
  return { ok: true };
}

export function evaluateMes4bAcceptance(input: {
  state: Mes4bNcrState;
  acceptanceBlocked: boolean;
  markingKnown: boolean;
  recordHoldState: 'OPEN' | 'RELEASED';
  physicalQuarantineState: 'OPEN' | 'RELEASED';
  disposition: Mes4bNcrDisposition | null;
  correctiveActionComplete: boolean;
  waiverPresent: boolean;
}): { ok: true } | { ok: false; code: string; message: string } {
  if (input.acceptanceBlocked) {
    return { ok: false, code: 'GATE_OPEN_ITEM', message: 'The NCR blocks acceptance.' };
  }
  if (!input.markingKnown) {
    return { ok: false, code: 'UNKNOWN_MARKING', message: 'Unknown marking fails closed.' };
  }
  if (input.recordHoldState === 'OPEN' || input.physicalQuarantineState === 'OPEN') {
    return { ok: false, code: 'CONTAINMENT_OPEN', message: 'Open containment fails closed.' };
  }
  if (input.disposition === null) {
    return { ok: false, code: 'DISPOSITION_UNRESOLVED', message: 'The NCR has no disposition.' };
  }
  if (input.state !== 'CLOSED') {
    return { ok: false, code: 'GATE_OPEN_ITEM', message: 'The NCR is not closed.' };
  }
  if (!input.correctiveActionComplete && !input.waiverPresent) {
    return {
      ok: false,
      code: 'CORRECTIVE_ACTION_INCOMPLETE',
      message: 'Corrective action is incomplete and no scoped waiver exists.',
    };
  }
  return { ok: true };
}

export function isMes4bOperationComplete(state: string): boolean {
  return Mes0OperationStateSchema.safeParse(state).success && state === 'COMPLETE';
}
