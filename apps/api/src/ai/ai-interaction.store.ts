// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AiExecutionRecord,
  ConversationalProviderAnswer,
  DecisionDraftPayload,
  RelationshipSuggestionPayload,
  RetrievalCitation,
  RetrievalScope,
  SuggestionCitation,
} from '@forgeops/shared';

export const AI_INTERACTION_STORE = Symbol('AI_INTERACTION_STORE');

export type AiInteractionKind =
  'CONVERSATIONAL_ANSWER' | 'DECISION_DRAFT_PROPOSAL' | 'RELATIONSHIP_SUGGESTION';

export type AiDraftProposalKind = 'DECISION_RECORD_DRAFT' | 'RELATIONSHIP_SUGGESTION';

export interface AiInteractionRunRecord {
  id: string;
  organizationId: string;
  kind: AiInteractionKind;
  actorPersonId: string;
  actorSessionId: string | null;
  queryClass: string;
  retrievalScope: RetrievalScope;
  inputSha256: string;
  requestedAt: Date;
}

export interface AiDraftProposalRecord {
  id: string;
  organizationId: string;
  aiInteractionRunId: string;
  aiExecutionRecordId: string;
  kind: AiDraftProposalKind;
  payload: DecisionDraftPayload | RelationshipSuggestionPayload;
  payloadSha256: string;
  providerOutputSha256: string;
  citations: RetrievalCitation[];
  createdAt: Date;
  executionOutcome: AiExecutionRecord['outcome'];
  executionOutputHash: string | null;
}

export interface AiDecisionDraftProposalRecord extends Omit<
  AiDraftProposalRecord,
  'kind' | 'payload'
> {
  kind: 'DECISION_RECORD_DRAFT';
  payload: DecisionDraftPayload;
}

export interface AiRelationshipSuggestionProposalRecord {
  id: string;
  organizationId: string;
  aiInteractionRunId: string;
  aiExecutionRecordId: string;
  kind: 'RELATIONSHIP_SUGGESTION';
  payload: RelationshipSuggestionPayload;
  payloadSha256: string;
  providerOutputSha256: string;
  citations: SuggestionCitation[];
  createdAt: Date;
  executionOutcome: AiExecutionRecord['outcome'];
  executionOutputHash: string | null;
}

export interface AiInteractionStore {
  createRun(params: {
    organizationId: string;
    kind: AiInteractionKind;
    actorPersonId: string;
    actorSessionId: string | null;
    queryClass: string;
    retrievalScope: RetrievalScope;
    inputSha256: string;
  }): Promise<AiInteractionRunRecord>;

  recordAnswer(params: {
    organizationId: string;
    aiInteractionRunId: string;
    execution: AiExecutionRecord;
    output: ConversationalProviderAnswer;
    citations: RetrievalCitation[];
  }): Promise<void>;

  recordDecisionProposal(params: {
    organizationId: string;
    aiInteractionRunId: string;
    execution: AiExecutionRecord;
    payload: DecisionDraftPayload;
    providerOutputSha256: string;
    citations: RetrievalCitation[];
  }): Promise<AiDecisionDraftProposalRecord>;

  recordRelationshipProposals(params: {
    organizationId: string;
    aiInteractionRunId: string;
    execution: AiExecutionRecord;
    proposals: ReadonlyArray<{
      payload: RelationshipSuggestionPayload;
      citations: readonly SuggestionCitation[];
    }>;
    providerOutputSha256: string;
  }): Promise<AiRelationshipSuggestionProposalRecord[]>;

  loadDecisionProposal(
    organizationId: string,
    proposalId: string,
  ): Promise<AiDecisionDraftProposalRecord | null>;

  loadRelationshipProposal(
    organizationId: string,
    proposalId: string,
  ): Promise<AiRelationshipSuggestionProposalRecord | null>;

  rejectDecisionProposal(params: {
    organizationId: string;
    proposalId: string;
    rejectedByPersonId: string;
    rejectedBySessionId: string | null;
    reason: string;
  }): Promise<
    | { status: 'REJECTED'; proposalId: string; rejectedAt: Date }
    | { status: 'NOT_FOUND' }
    | { status: 'VERSION_CONFLICT' }
  >;

  rejectRelationshipProposal(params: {
    organizationId: string;
    proposalId: string;
    rejectedByPersonId: string;
    rejectedBySessionId: string | null;
    reason: string;
  }): Promise<
    | { status: 'REJECTED'; proposalId: string; rejectedAt: Date }
    | { status: 'NOT_FOUND' }
    | { status: 'VERSION_CONFLICT' }
  >;
}
