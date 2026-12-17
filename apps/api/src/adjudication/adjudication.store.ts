// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  ActionRecord,
  AdjudicationAdvisorProposalInput,
  AdjudicationAdvisorQuestionInput,
  AdjudicationAdvisorRunFailure,
  AdjudicationAdvisorRunSummary,
  AdjudicationAdvisorProposalOutput,
  AdjudicationAdvisorQuestionOutput,
  AdjudicationSession,
  AdjudicationSessionCandidate,
  AdjudicationSessionCandidateQuery,
  AdjudicationSessionCreateRequest,
  AdjudicationSessionDetail,
  AdjudicationSessionListItem,
  AdjudicationSessionListQuery,
  AdjudicationSessionRequirement,
  AdjudicationFreeze,
  AdjudicationFreezePreview,
  AdjudicationStalenessFlag,
  AdjudicationStalenessListQuery,
  AdjudicationStalenessResolveRequest,
  AdjudicationStalenessResolution,
  AdjudicationJudgmentAcceptRequest,
  CurrentRequirementJudgments,
  SessionClaim,
  SessionClaimCreateRequest,
  SessionClaimSupersedeRequest,
} from '@forgeops/shared';

export const ADJUDICATION_STORE = Symbol('ADJUDICATION_STORE');

/**
 * The exact, server-built context that is frozen into an advisor run. It is
 * intentionally a separate return type so no controller can supply source
 * text, pack configuration, code definitions, claims, or evidence itself.
 */
export interface AdjudicationAdvisorContextLoad {
  kind: 'FOUND';
  detail: AdjudicationSessionDetail;
}

export interface AdjudicationRunCreate {
  id: string;
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  retryOfAssistantRunId: string | null;
  input: AdjudicationAdvisorQuestionInput | AdjudicationAdvisorProposalInput;
  inputSha256: string;
  model: string;
  reasoningLevel: 'high';
  promptTemplateVersion: string;
  requestedAt: Date;
}

export interface AdjudicationQuestionWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assistantRunId: string;
  output: AdjudicationAdvisorQuestionOutput;
  outputSha256: string;
}

export interface AdjudicationAnswerAndRunCreate extends AdjudicationRunCreate {
  questionTurnId: string;
  answerTurnId: string;
  answer: string;
  answerSha256: string;
}

export interface AdjudicationProposalWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assistantRunId: string;
  output: AdjudicationAdvisorProposalOutput;
  outputSha256: string;
}

export interface AdjudicationFailureWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  assistantRunId: string;
  failure: AdjudicationAdvisorRunFailure;
}

export interface AdjudicationJudgmentWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  request: AdjudicationJudgmentAcceptRequest;
}

export interface AdjudicationActionConfirmationWrite {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string | null;
  projectId: string;
  adjudicationSessionId: string;
  actionRecordId: string;
  workItemId: string;
}

export type AdjudicationSessionCreateResult =
  | { kind: 'CREATED'; session: AdjudicationSession }
  | { kind: 'NOT_FOUND' }
  | { kind: 'LEGACY_AUTHORITY_EXISTS' }
  | { kind: 'NATIVE_AUTHORITY_EXISTS' }
  | { kind: 'ACTIVE_SESSION_EXISTS' }
  | { kind: 'PACK_UNAVAILABLE' };

export type AdjudicationClaimResult =
  | { kind: 'RECORDED'; claim: SessionClaim }
  | { kind: 'NOT_FOUND' }
  | { kind: 'PREDECESSOR_CONFLICT' }
  | { kind: 'CONTEXT_LIMIT_EXCEEDED' };

export type AdjudicationQuestionRunResult =
  | { kind: 'CREATED'; run: AdjudicationAdvisorRunSummary }
  | { kind: 'NOT_FOUND' }
  | { kind: 'RETRY_UNAVAILABLE' }
  /** A pending run, active transcript, or completed answer/proposal pair owns this advisor cycle. */
  | { kind: 'ADVISOR_CYCLE_ACTIVE' }
  | { kind: 'CONTEXT_CONFLICT' };

export type AdjudicationAnswerRunResult =
  | { kind: 'CREATED'; run: AdjudicationAdvisorRunSummary }
  | { kind: 'NOT_FOUND' }
  | { kind: 'QUESTION_UNAVAILABLE' }
  | { kind: 'RETRY_UNAVAILABLE' }
  | { kind: 'CONTEXT_CONFLICT' };

export type AdjudicationJudgmentResult =
  | {
      kind: 'RECORDED';
      judgments: CurrentRequirementJudgments;
      actions: readonly ActionRecord[];
    }
  | { kind: 'NOT_FOUND' }
  | { kind: 'PROPOSAL_UNAVAILABLE' }
  | { kind: 'PREDECESSOR_CONFLICT' }
  | { kind: 'ACTION_UNAVAILABLE' };

export type AdjudicationActionConfirmationResult =
  | { kind: 'CONFIRMED'; action: ActionRecord }
  | { kind: 'NOT_FOUND' }
  | { kind: 'NOT_ACCEPTED' }
  | { kind: 'WORK_ITEM_UNAVAILABLE' };

export type AdjudicationStalenessResolutionResult =
  | { kind: 'RESOLVED'; resolution: AdjudicationStalenessResolution }
  | { kind: 'NOT_FOUND' }
  | { kind: 'ALREADY_RESOLVED' };

export type AdjudicationFreezeResult =
  | { kind: 'FROZEN'; freeze: AdjudicationFreeze }
  | { kind: 'NOT_FOUND' }
  | { kind: 'INCOMPLETE'; preview: AdjudicationFreezePreview }
  | { kind: 'ALREADY_FROZEN'; freeze: AdjudicationFreeze | null };

export interface AdjudicationStore {
  list(
    organizationId: string,
    query: AdjudicationSessionListQuery,
  ): Promise<readonly AdjudicationSessionListItem[]>;
  /** Only immutable-pack configured, currently unassessed source selectors. */
  listCandidates(
    organizationId: string,
    query: AdjudicationSessionCandidateQuery,
  ): Promise<readonly AdjudicationSessionCandidate[]>;
  findDetail(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationSessionDetail | null>;
  loadAdvisorContext(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
    sourceRequirementId: string,
  ): Promise<AdjudicationAdvisorContextLoad | null>;
  /** Loads only a failed PROPOSE_AFTER_ANSWER snapshot for a transport retry. */
  loadFailedProposalRetryInput(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
    retryOfAssistantRunId: string,
  ): Promise<AdjudicationAdvisorProposalInput | null>;
  createSession(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    command: AdjudicationSessionCreateRequest,
  ): Promise<AdjudicationSessionCreateResult>;
  recordClaim(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    command: SessionClaimCreateRequest | SessionClaimSupersedeRequest,
  ): Promise<AdjudicationClaimResult>;
  createQuestionRun(write: AdjudicationRunCreate): Promise<AdjudicationQuestionRunResult>;
  createAnswerAndProposalRun(
    write: AdjudicationAnswerAndRunCreate,
  ): Promise<AdjudicationAnswerRunResult>;
  /** Returns the exact immutable run that reached the requested terminal state. */
  recordQuestion(write: AdjudicationQuestionWrite): Promise<AdjudicationAdvisorRunSummary>;
  /** Returns the exact immutable run that reached the requested terminal state. */
  recordProposal(write: AdjudicationProposalWrite): Promise<AdjudicationAdvisorRunSummary>;
  /** Returns the exact immutable run that received the visible failure. */
  recordFailure(write: AdjudicationFailureWrite): Promise<AdjudicationAdvisorRunSummary>;
  recordJudgments(write: AdjudicationJudgmentWrite): Promise<AdjudicationJudgmentResult>;
  confirmAction(
    write: AdjudicationActionConfirmationWrite,
  ): Promise<AdjudicationActionConfirmationResult>;
}

/** Phase 2A capability surface, kept separate so Phase 1 test doubles remain valid. */
export interface AdjudicationPhase2Store extends AdjudicationStore {
  listMembership(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<readonly AdjudicationSessionRequirement[]>;
  listStaleness(
    organizationId: string,
    query: AdjudicationStalenessListQuery,
  ): Promise<readonly AdjudicationStalenessFlag[]>;
  resolveStaleness(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    command: AdjudicationStalenessResolveRequest,
  ): Promise<AdjudicationStalenessResolutionResult>;
  previewFreeze(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationFreezePreview | null>;
  freeze(
    organizationId: string,
    actorPersonId: string,
    actorSessionId: string | null,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationFreezeResult>;
  findFreeze(
    organizationId: string,
    projectId: string,
    adjudicationSessionId: string,
  ): Promise<AdjudicationFreeze | null>;
}
