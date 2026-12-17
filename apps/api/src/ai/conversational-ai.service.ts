// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  ConversationalAnswerSchema,
  ConversationalProviderInputSchema,
  ConversationalQueryRequestSchema,
  DecisionDraftPayloadSchema,
  DecisionDraftProposalSchema,
  DecisionDraftProviderInputSchema,
  DecisionDraftRejectionRequestSchema,
  DecisionDraftRejectionResultSchema,
  DecisionDraftRequestSchema,
  RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  ValidatedDecisionDraftProposalSchema,
  type AiRetrievalScope,
  type AuthenticatedPrincipal,
  type ConversationalAnswer,
  type ConversationalClaim,
  type ConversationalQueryClass,
  type DecisionDraftProposal,
  type DecisionDraftRejectionResult,
  type RetrievalCitation,
  type RetrievalItem,
  type RetrievalScope,
  type ValidatedDecisionDraftProposal,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { PolicyService } from '../policy/policy.service';
import { AI_CITATION_RESOLVER, type AiCitationResolver } from './ai-citation.resolver';
import { AI_INTERACTION_STORE, type AiInteractionStore } from './ai-interaction.store';
import { canonicalJsonSha256 } from './ai-json';
import { type AiGatewayExecution, AiProviderGateway } from './ai-provider.gateway';
import type { AiProposalValidator } from './ai-proposal.validator';
import { AI_RETRIEVAL_SERVICE, type AiRetrievalService } from './ai-retrieval.service';

export const CONVERSATIONAL_AI_SERVICE = Symbol('CONVERSATIONAL_AI_SERVICE');

@Injectable()
export class ConversationalAiService implements AiProposalValidator {
  constructor(
    @Inject(AI_RETRIEVAL_SERVICE) private readonly retrieval: AiRetrievalService,
    @Inject(AiProviderGateway) private readonly gateway: AiProviderGateway,
    @Inject(AI_INTERACTION_STORE) private readonly interactions: AiInteractionStore,
    @Inject(AI_CITATION_RESOLVER) private readonly citationResolver: AiCitationResolver,
    @Inject(PolicyService) private readonly policy: PolicyService,
  ) {}

  async answer(
    principal: AuthenticatedPrincipal,
    rawRequest: unknown,
  ): Promise<ConversationalAnswer> {
    const parsed = ConversationalQueryRequestSchema.safeParse(rawRequest);
    if (!parsed.success)
      throw new ForgeOpsError('BAD_REQUEST', 'The conversational query is invalid.');
    const request = parsed.data;
    const queryClass = classifyQuery(request.q);
    const result = await this.retrieval.retrieve(principal, {
      q: request.q,
      scope: request.scope,
      ...(queryClass === 'WHAT_IS_WAITING_ON_ME'
        ? { kinds: ['WORK_ITEM'] as const, workAssignment: 'CALLER' as const }
        : {}),
      limit: 50,
      offset: 0,
    });
    if (result.availability !== 'READY') return unavailableAnswer(queryClass);

    if (queryClass === 'WHAT_IS_WAITING_ON_ME') {
      return assignedWorkAnswer(result.items, result.citations);
    }
    if (result.items.length === 0) return emptyAnswer(queryClass);

    const providerInput = ConversationalProviderInputSchema.parse({
      organizationId: principal.organizationId,
      q: request.q,
      queryClass,
      scope: request.scope,
      items: result.items,
      citations: result.citations,
    });
    const run = await this.interactions.createRun({
      organizationId: principal.organizationId,
      kind: 'CONVERSATIONAL_ANSWER',
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      queryClass,
      retrievalScope: request.scope,
      inputSha256: canonicalJsonSha256(providerInput),
    });
    this.policy.authorize({
      principal,
      action: 'tailoring.assistant.request',
      resource: { organizationId: principal.organizationId },
    });
    const generated = await this.gateway.answerConversation(
      invocationContext(principal, run.id, request.scope, 'tailoring.assistant.request'),
      providerInput,
    );
    await this.assertCitationsRemainAuthorized(principal, generated.value.citations);
    await this.interactions.recordAnswer({
      organizationId: principal.organizationId,
      aiInteractionRunId: run.id,
      execution: generated.executionRecord,
      output: generated.value,
      citations: generated.value.citations,
    });
    return ConversationalAnswerSchema.parse({
      queryClass,
      claims: generated.value.claims,
      citations: generated.value.citations,
      availability: 'READY',
      disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
      aiExecutionRecordId: generated.executionRecord.id,
    });
  }

  async draftDecision(
    principal: AuthenticatedPrincipal,
    rawRequest: unknown,
  ): Promise<DecisionDraftProposal> {
    const parsed = DecisionDraftRequestSchema.safeParse(rawRequest);
    if (!parsed.success)
      throw new ForgeOpsError('BAD_REQUEST', 'The decision draft request is invalid.');
    const request = parsed.data;
    const retrieval = await this.retrieval.retrieve(principal, {
      q: request.groundingQuery,
      scope: request.scope,
      limit: 50,
      offset: 0,
    });
    if (retrieval.availability !== 'READY' || retrieval.items.length === 0) {
      throw new ForgeOpsError('CONFLICT', 'Authorized grounding is temporarily unavailable.');
    }
    const providerInput = DecisionDraftProviderInputSchema.parse({
      ...request,
      organizationId: principal.organizationId,
      items: retrieval.items,
      citations: retrieval.citations,
    });
    const run = await this.interactions.createRun({
      organizationId: principal.organizationId,
      kind: 'DECISION_DRAFT_PROPOSAL',
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      queryClass: 'DECISION_RECORD_DRAFT',
      retrievalScope: request.scope,
      inputSha256: canonicalJsonSha256(providerInput),
    });
    const generated = await this.gateway.draftDecision(
      invocationContext(principal, run.id, request.scope, 'decision.create'),
      providerInput,
    );
    await this.assertCitationsRemainAuthorized(principal, generated.value.citations);
    const payload = DecisionDraftPayloadSchema.parse({
      question: generated.value.question,
      context: generated.value.context,
      constraints: generated.value.constraints,
      selectedOption: generated.value.selectedOption,
      rationale: generated.value.rationale,
      evidenceSummary: generated.value.evidenceSummary,
      dissentOrUncertainty: generated.value.dissentOrUncertainty,
      reconsiderationTrigger: generated.value.reconsiderationTrigger,
      alternatives: generated.value.alternatives,
      projectId: request.projectId,
      decisionOwnerPersonId: request.decisionOwnerPersonId,
      decisionAuthorityPersonId: request.decisionAuthorityPersonId,
      decisionDate: request.decisionDate,
      reviewDate: request.reviewDate,
      consultedPersonIds: request.consultedPersonIds,
    });
    const proposal = await this.interactions.recordDecisionProposal({
      organizationId: principal.organizationId,
      aiInteractionRunId: run.id,
      execution: generated.executionRecord,
      payload,
      providerOutputSha256: requiredOutputHash(generated),
      citations: generated.value.citations,
    });
    return DecisionDraftProposalSchema.parse({
      proposalId: proposal.id,
      aiExecutionRecordId: proposal.aiExecutionRecordId,
      authoritative: false,
      payload,
      citations: proposal.citations,
      disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    });
  }

  async validateDecisionProposalForAcceptance(
    principal: AuthenticatedPrincipal,
    proposalId: string,
  ): Promise<ValidatedDecisionDraftProposal | null> {
    let proposal;
    try {
      proposal = await this.interactions.loadDecisionProposal(principal.organizationId, proposalId);
    } catch {
      throw new ForgeOpsError('CONFLICT', 'The decision proposal cannot be validated.');
    }
    if (!proposal) return null;
    await this.assertCitationsRemainAuthorized(principal, proposal.citations);
    return ValidatedDecisionDraftProposalSchema.parse({
      proposalId: proposal.id,
      organizationId: proposal.organizationId,
      aiExecutionRecordId: proposal.aiExecutionRecordId,
      payload: proposal.payload,
      citations: proposal.citations,
    });
  }

  async rejectDecisionProposal(
    principal: AuthenticatedPrincipal,
    rawRequest: unknown,
  ): Promise<DecisionDraftRejectionResult> {
    const request = DecisionDraftRejectionRequestSchema.parse(rawRequest);
    const result = await this.interactions.rejectDecisionProposal({
      organizationId: principal.organizationId,
      proposalId: request.proposalId,
      rejectedByPersonId: principal.personId,
      rejectedBySessionId: principal.sessionId,
      reason: request.reason,
    });
    if (result.status === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The decision proposal was not found.');
    }
    if (result.status === 'VERSION_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The decision proposal already has a disposition.',
      );
    }
    return DecisionDraftRejectionResultSchema.parse({
      proposalId: result.proposalId,
      rejectedAt: result.rejectedAt.toISOString(),
    });
  }

  private async assertCitationsRemainAuthorized(
    principal: AuthenticatedPrincipal,
    citations: readonly RetrievalCitation[],
  ): Promise<void> {
    try {
      for (const citation of citations) {
        if ((await this.citationResolver.resolveAndCheck(principal, citation)) !== 'AUTHORIZED') {
          throw new Error('Citation is no longer authorized.');
        }
      }
    } catch {
      throw new ForgeOpsError('CONFLICT', 'The generated result can no longer be grounded.');
    }
  }
}

function classifyQuery(query: string): ConversationalQueryClass {
  const normalized = query.trim().toLocaleLowerCase();
  return /\b(waiting on me|assigned to me|my open work)\b/u.test(normalized)
    ? 'WHAT_IS_WAITING_ON_ME'
    : 'GENERAL_RETRIEVAL';
}

function invocationContext(
  principal: AuthenticatedPrincipal,
  aiInteractionRunId: string,
  scope: RetrievalScope,
  action: string,
) {
  return {
    principal,
    action,
    inputReference: { aiInteractionRunId },
    retrievalScope: toExecutionScope(scope),
  };
}

function toExecutionScope(scope: RetrievalScope): AiRetrievalScope {
  return scope;
}

function assignedWorkAnswer(
  items: readonly RetrievalItem[],
  citations: readonly RetrievalCitation[],
): ConversationalAnswer {
  const citationByRecord = new Map(
    citations.map((citation) => [`${citation.recordId}:${citation.revisionId}`, citation]),
  );
  const claims: ConversationalClaim[] = items.map((item) => {
    const citation = citationByRecord.get(`${item.recordId}:${item.revisionId}`);
    if (!citation) throw new Error('Assigned work is missing its authorized citation.');
    return {
      category: 'AUTHORITATIVE_FACT',
      text: `${item.displayId}: ${item.title} is assigned to you and remains open.`,
      citations: [citation],
    };
  });
  if (claims.length === 0) {
    claims.push({
      category: 'MISSING_INFORMATION',
      text: 'No open work assigned to you was found in the authorized records.',
      citations: [],
    });
  }
  return ConversationalAnswerSchema.parse({
    queryClass: 'WHAT_IS_WAITING_ON_ME',
    claims,
    citations,
    availability: 'READY',
    disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    aiExecutionRecordId: null,
  });
}

function unavailableAnswer(queryClass: ConversationalQueryClass): ConversationalAnswer {
  return ConversationalAnswerSchema.parse({
    queryClass,
    claims: [],
    citations: [],
    availability: 'REBUILDING',
    disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    aiExecutionRecordId: null,
  });
}

function emptyAnswer(queryClass: ConversationalQueryClass): ConversationalAnswer {
  return ConversationalAnswerSchema.parse({
    queryClass,
    claims: [
      {
        category: 'MISSING_INFORMATION',
        text: 'No matching information was found in the authorized records.',
        citations: [],
      },
    ],
    citations: [],
    availability: 'READY',
    disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    aiExecutionRecordId: null,
  });
}

function requiredOutputHash<T>(execution: AiGatewayExecution<T>): string {
  const outputHash = execution.executionRecord.outputHash;
  if (!outputHash) throw new Error('Successful AI execution did not record an output hash.');
  return outputHash;
}
