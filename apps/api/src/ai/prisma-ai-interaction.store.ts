// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  ConversationalProviderAnswerSchema,
  DecisionDraftPayloadSchema,
  RelationshipSuggestionPayloadSchema,
  RetrievalCitationSchema,
  RetrievalScopeSchema,
  SuggestionCitationSchema,
  type AiExecutionRecord,
  type ConversationalProviderAnswer,
  type DecisionDraftPayload,
  type RelationshipSuggestionPayload,
  type RetrievalCitation,
  type RetrievalScope,
  type SuggestionCitation,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import {
  type AiDecisionDraftProposalRecord,
  type AiInteractionKind,
  type AiInteractionRunRecord,
  type AiInteractionStore,
  type AiRelationshipSuggestionProposalRecord,
} from './ai-interaction.store';
import { canonicalJsonSha256 } from './ai-json';

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function parseCitations(value: unknown): RetrievalCitation[] {
  if (!Array.isArray(value)) throw new Error('Stored AI citations are malformed.');
  return value.map((citation) => RetrievalCitationSchema.parse(citation));
}

function parseSuggestionCitations(value: unknown): SuggestionCitation[] {
  if (!Array.isArray(value)) throw new Error('Stored AI citations are malformed.');
  return value.map((citation) => SuggestionCitationSchema.parse(citation));
}

function isAiProposalRejectionConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('AiDraftProposal rejection is invalid or already accepted')
  );
}

@Injectable()
export class PrismaAiInteractionStore implements AiInteractionStore {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async createRun(params: {
    organizationId: string;
    kind: AiInteractionKind;
    actorPersonId: string;
    actorSessionId: string | null;
    queryClass: string;
    retrievalScope: RetrievalScope;
    inputSha256: string;
  }): Promise<AiInteractionRunRecord> {
    const retrievalScope = RetrievalScopeSchema.parse(params.retrievalScope);
    if (!SHA256_PATTERN.test(params.inputSha256)) {
      throw new TypeError('AI interaction input hash is invalid.');
    }
    const row = await this.prisma.aiInteractionRun.create({
      data: {
        id: uuidv7(),
        organizationId: params.organizationId,
        kind: params.kind,
        actorPersonId: params.actorPersonId,
        actorSessionId: params.actorSessionId,
        queryClass: params.queryClass,
        retrievalScope: asJson(retrievalScope),
        inputSha256: params.inputSha256,
      },
    });
    return {
      ...row,
      kind: row.kind as AiInteractionKind,
      retrievalScope,
    };
  }

  async recordAnswer(params: {
    organizationId: string;
    aiInteractionRunId: string;
    execution: AiExecutionRecord;
    output: ConversationalProviderAnswer;
    citations: RetrievalCitation[];
  }): Promise<void> {
    const output = ConversationalProviderAnswerSchema.parse(params.output);
    const citations = params.citations.map((citation) => RetrievalCitationSchema.parse(citation));
    const outputSha256 = canonicalJsonSha256(output);
    this.assertSuccessfulExecution(params, outputSha256);

    await this.prisma.aiInteractionResult.create({
      data: {
        id: uuidv7(),
        organizationId: params.organizationId,
        aiInteractionRunId: params.aiInteractionRunId,
        aiExecutionRecordId: params.execution.id,
        output: asJson(output),
        outputSha256,
        citations: asJson(citations),
      },
    });
  }

  async recordDecisionProposal(params: {
    organizationId: string;
    aiInteractionRunId: string;
    execution: AiExecutionRecord;
    payload: DecisionDraftPayload;
    providerOutputSha256: string;
    citations: RetrievalCitation[];
  }): Promise<AiDecisionDraftProposalRecord> {
    const payload = DecisionDraftPayloadSchema.parse(params.payload);
    const citations = params.citations.map((citation) => RetrievalCitationSchema.parse(citation));
    this.assertSuccessfulExecution(params, params.providerOutputSha256);
    const payloadSha256 = canonicalJsonSha256(payload);
    const row = await this.prisma.aiDraftProposal.create({
      data: {
        id: uuidv7(),
        organizationId: params.organizationId,
        aiInteractionRunId: params.aiInteractionRunId,
        aiExecutionRecordId: params.execution.id,
        kind: 'DECISION_RECORD_DRAFT',
        payload: asJson(payload),
        payloadSha256,
        providerOutputSha256: params.providerOutputSha256,
        citations: asJson(citations),
      },
    });
    return {
      id: row.id,
      organizationId: row.organizationId,
      aiInteractionRunId: row.aiInteractionRunId,
      aiExecutionRecordId: row.aiExecutionRecordId,
      kind: 'DECISION_RECORD_DRAFT',
      payload,
      payloadSha256: row.payloadSha256,
      providerOutputSha256: row.providerOutputSha256,
      citations,
      createdAt: row.createdAt,
      executionOutcome: params.execution.outcome,
      executionOutputHash: params.execution.outputHash,
    };
  }

  async recordRelationshipProposals(params: {
    organizationId: string;
    aiInteractionRunId: string;
    execution: AiExecutionRecord;
    proposals: ReadonlyArray<{
      payload: RelationshipSuggestionPayload;
      citations: readonly SuggestionCitation[];
    }>;
    providerOutputSha256: string;
  }): Promise<AiRelationshipSuggestionProposalRecord[]> {
    this.assertSuccessfulExecution(params, params.providerOutputSha256);
    const validated = params.proposals.map((proposal) => {
      const payload = RelationshipSuggestionPayloadSchema.parse(proposal.payload);
      const citations = proposal.citations.map((citation) =>
        SuggestionCitationSchema.parse(citation),
      );
      return { payload, citations, payloadSha256: canonicalJsonSha256(payload) };
    });
    if (new Set(validated.map((proposal) => proposal.payloadSha256)).size !== validated.length) {
      throw new TypeError('Relationship suggestion proposals must be unique.');
    }
    return this.prisma.$transaction(async (transaction) => {
      const records: AiRelationshipSuggestionProposalRecord[] = [];
      for (const proposal of validated) {
        const row = await transaction.aiDraftProposal.create({
          data: {
            id: uuidv7(),
            organizationId: params.organizationId,
            aiInteractionRunId: params.aiInteractionRunId,
            aiExecutionRecordId: params.execution.id,
            kind: 'RELATIONSHIP_SUGGESTION',
            payload: asJson(proposal.payload),
            payloadSha256: proposal.payloadSha256,
            providerOutputSha256: params.providerOutputSha256,
            citations: asJson(proposal.citations),
          },
        });
        records.push({
          id: row.id,
          organizationId: row.organizationId,
          aiInteractionRunId: row.aiInteractionRunId,
          aiExecutionRecordId: row.aiExecutionRecordId,
          kind: 'RELATIONSHIP_SUGGESTION',
          payload: proposal.payload,
          payloadSha256: row.payloadSha256,
          providerOutputSha256: row.providerOutputSha256,
          citations: proposal.citations,
          createdAt: row.createdAt,
          executionOutcome: params.execution.outcome,
          executionOutputHash: params.execution.outputHash,
        });
      }
      return records;
    });
  }

  async loadDecisionProposal(
    organizationId: string,
    proposalId: string,
  ): Promise<AiDecisionDraftProposalRecord | null> {
    const row = await this.prisma.aiDraftProposal.findFirst({
      where: { organizationId, id: proposalId, kind: 'DECISION_RECORD_DRAFT' },
      include: { executionRecord: true, acceptedRevision: true, rejection: true },
    });
    if (!row) return null;
    if (row.acceptedRevision !== null || row.rejection !== null) {
      throw new Error('Stored AI proposal already has a human disposition.');
    }
    const payload = DecisionDraftPayloadSchema.parse(row.payload);
    const citations = parseCitations(row.citations);
    if (
      canonicalJsonSha256(payload) !== row.payloadSha256 ||
      row.executionRecord.aiInteractionRunId !== row.aiInteractionRunId ||
      row.executionRecord.outcome !== 'SUCCEEDED' ||
      row.executionRecord.outputHash !== row.providerOutputSha256
    ) {
      throw new Error('Stored AI proposal provenance is inconsistent.');
    }
    return {
      id: row.id,
      organizationId: row.organizationId,
      aiInteractionRunId: row.aiInteractionRunId,
      aiExecutionRecordId: row.aiExecutionRecordId,
      kind: 'DECISION_RECORD_DRAFT',
      payload,
      payloadSha256: row.payloadSha256,
      providerOutputSha256: row.providerOutputSha256,
      citations,
      createdAt: row.createdAt,
      executionOutcome: row.executionRecord.outcome as AiExecutionRecord['outcome'],
      executionOutputHash: row.executionRecord.outputHash,
    };
  }

  async loadRelationshipProposal(
    organizationId: string,
    proposalId: string,
  ): Promise<AiRelationshipSuggestionProposalRecord | null> {
    const row = await this.prisma.aiDraftProposal.findFirst({
      where: { organizationId, id: proposalId, kind: 'RELATIONSHIP_SUGGESTION' },
      include: {
        executionRecord: true,
        acceptedRevision: true,
        acceptedRelationship: true,
        rejection: true,
      },
    });
    if (!row) return null;
    if (
      row.acceptedRevision !== null ||
      row.acceptedRelationship !== null ||
      row.rejection !== null
    ) {
      throw new Error('Stored AI proposal already has a human disposition.');
    }
    const payload = RelationshipSuggestionPayloadSchema.parse(row.payload);
    const citations = parseSuggestionCitations(row.citations);
    if (
      canonicalJsonSha256(payload) !== row.payloadSha256 ||
      row.executionRecord.aiInteractionRunId !== row.aiInteractionRunId ||
      row.executionRecord.outcome !== 'SUCCEEDED' ||
      row.executionRecord.outputHash !== row.providerOutputSha256
    ) {
      throw new Error('Stored AI proposal provenance is inconsistent.');
    }
    return {
      id: row.id,
      organizationId: row.organizationId,
      aiInteractionRunId: row.aiInteractionRunId,
      aiExecutionRecordId: row.aiExecutionRecordId,
      kind: 'RELATIONSHIP_SUGGESTION',
      payload,
      payloadSha256: row.payloadSha256,
      providerOutputSha256: row.providerOutputSha256,
      citations,
      createdAt: row.createdAt,
      executionOutcome: row.executionRecord.outcome as AiExecutionRecord['outcome'],
      executionOutputHash: row.executionRecord.outputHash,
    };
  }

  async rejectDecisionProposal(params: {
    organizationId: string;
    proposalId: string;
    rejectedByPersonId: string;
    rejectedBySessionId: string | null;
    reason: string;
  }): Promise<
    | { status: 'REJECTED'; proposalId: string; rejectedAt: Date }
    | { status: 'NOT_FOUND' }
    | { status: 'VERSION_CONFLICT' }
  > {
    return this.rejectProposal({ ...params, kind: 'DECISION_RECORD_DRAFT' });
  }

  async rejectRelationshipProposal(params: {
    organizationId: string;
    proposalId: string;
    rejectedByPersonId: string;
    rejectedBySessionId: string | null;
    reason: string;
  }): Promise<
    | { status: 'REJECTED'; proposalId: string; rejectedAt: Date }
    | { status: 'NOT_FOUND' }
    | { status: 'VERSION_CONFLICT' }
  > {
    return this.rejectProposal({ ...params, kind: 'RELATIONSHIP_SUGGESTION' });
  }

  private async rejectProposal(params: {
    organizationId: string;
    proposalId: string;
    rejectedByPersonId: string;
    rejectedBySessionId: string | null;
    reason: string;
    kind: 'DECISION_RECORD_DRAFT' | 'RELATIONSHIP_SUGGESTION';
  }): Promise<
    | { status: 'REJECTED'; proposalId: string; rejectedAt: Date }
    | { status: 'NOT_FOUND' }
    | { status: 'VERSION_CONFLICT' }
  > {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const proposals = await transaction.$queryRaw<
          Array<{
            acceptedRevisionId: string | null;
            acceptedRelationshipId: string | null;
            rejectionId: string | null;
          }>
        >(Prisma.sql`
        SELECT revision.decision_revision_id AS "acceptedRevisionId",
               relationship.relationship_id AS "acceptedRelationshipId",
               rejection.ai_draft_proposal_rejection_id AS "rejectionId"
          FROM ai_draft_proposals proposal
          LEFT JOIN decision_revisions revision
            ON revision.organization_id = proposal.organization_id
           AND revision.originating_ai_proposal_id = proposal.ai_draft_proposal_id
          LEFT JOIN relationships relationship
            ON relationship.organization_id = proposal.organization_id
           AND relationship.originating_ai_proposal_id = proposal.ai_draft_proposal_id
          LEFT JOIN ai_draft_proposal_rejections rejection
            ON rejection.organization_id = proposal.organization_id
           AND rejection.ai_draft_proposal_id = proposal.ai_draft_proposal_id
         WHERE proposal.organization_id = ${params.organizationId}::uuid
           AND proposal.ai_draft_proposal_id = ${params.proposalId}::uuid
           AND proposal.kind = ${params.kind}
         FOR UPDATE OF proposal
      `);
        const proposal = proposals[0];
        if (!proposal) return { status: 'NOT_FOUND' } as const;
        if (
          proposal.acceptedRevisionId !== null ||
          proposal.acceptedRelationshipId !== null ||
          proposal.rejectionId !== null
        ) {
          return { status: 'VERSION_CONFLICT' } as const;
        }
        const rejection = await transaction.aiDraftProposalRejection.create({
          data: {
            id: uuidv7(),
            organizationId: params.organizationId,
            aiDraftProposalId: params.proposalId,
            rejectedByPersonId: params.rejectedByPersonId,
            rejectedBySessionId: params.rejectedBySessionId,
            reason: params.reason,
          },
        });
        return {
          status: 'REJECTED',
          proposalId: params.proposalId,
          rejectedAt: rejection.rejectedAt,
        } as const;
      });
    } catch (error) {
      if (isAiProposalRejectionConflict(error)) {
        return { status: 'VERSION_CONFLICT' } as const;
      }
      throw error;
    }
  }

  private assertSuccessfulExecution(
    params: {
      organizationId: string;
      aiInteractionRunId: string;
      execution: AiExecutionRecord;
    },
    expectedOutputHash: string,
  ): void {
    if (
      params.execution.organizationId !== params.organizationId ||
      params.execution.aiInteractionRunId !== params.aiInteractionRunId ||
      params.execution.outcome !== 'SUCCEEDED' ||
      params.execution.outputHash !== expectedOutputHash
    ) {
      throw new Error('AI interaction output does not match its successful execution.');
    }
  }
}
