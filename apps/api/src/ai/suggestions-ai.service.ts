// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  RelationshipSuggestionAcceptanceRequestSchema,
  RelationshipSuggestionAcceptanceResultSchema,
  RelationshipSuggestionGenerateResultSchema,
  RelationshipSuggestionPayloadSchema,
  RelationshipSuggestionProposalSchema,
  RelationshipSuggestionProviderInputSchema,
  RelationshipSuggestionRejectionRequestSchema,
  RelationshipSuggestionRejectionResultSchema,
  RelationshipSuggestionRequestSchema,
  ValidatedRelationshipSuggestionProposalSchema,
  suggestionEdgeKey,
  type AuthenticatedPrincipal,
  type RelationshipEndpoint,
  type RelationshipSuggestionAcceptanceResult,
  type RelationshipSuggestionGenerateResult,
  type RelationshipSuggestionPayload,
  type RelationshipSuggestionRejectionResult,
  type RetrievalItem,
  type RetrievalScope,
  type SuggestionCitation,
  type ValidatedRelationshipSuggestionProposal,
  type WorkItem,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DecisionsService } from '../decisions/decisions.service';
import { DocumentReviewService } from '../document-reviews/document-review.service';
import { RelationshipsService } from '../relationships/relationships.service';
import { WorkService } from '../work/work.service';
import { AI_INTERACTION_STORE, type AiInteractionStore } from './ai-interaction.store';
import { canonicalJsonSha256 } from './ai-json';
import { type AiGatewayExecution, AiProviderGateway } from './ai-provider.gateway';
import { AI_RETRIEVAL_SERVICE, type AiRetrievalService } from './ai-retrieval.service';

export const SUGGESTIONS_AI_SERVICE = Symbol('SUGGESTIONS_AI_SERVICE');

interface AdmittedEndpoint {
  endpoint: RelationshipEndpoint;
  citation: SuggestionCitation;
}

@Injectable()
export class SuggestionsAiService {
  constructor(
    @Inject(AI_RETRIEVAL_SERVICE) private readonly retrieval: AiRetrievalService,
    @Inject(AiProviderGateway) private readonly gateway: AiProviderGateway,
    @Inject(AI_INTERACTION_STORE) private readonly interactions: AiInteractionStore,
    @Inject(WorkService) private readonly work: WorkService,
    @Inject(DocumentReviewService) private readonly documentReviews: DocumentReviewService,
    @Inject(DecisionsService) private readonly decisions: DecisionsService,
    @Inject(RelationshipsService) private readonly relationships: RelationshipsService,
  ) {}

  async generate(
    principal: AuthenticatedPrincipal,
    rawRequest: unknown,
  ): Promise<RelationshipSuggestionGenerateResult> {
    const parsed = RelationshipSuggestionRequestSchema.safeParse(rawRequest);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', 'The relationship suggestion request is invalid.');
    }
    const request = parsed.data;
    const retrieval = await this.retrieval.retrieve(principal, {
      q: request.focusQuery,
      scope: request.scope,
      limit: 50,
      offset: 0,
    });
    if (retrieval.availability !== 'READY') {
      return RelationshipSuggestionGenerateResultSchema.parse({
        proposals: [],
        aiExecutionRecordId: null,
        availability: 'REBUILDING',
        disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
      });
    }
    if (retrieval.items.length === 0) {
      return RelationshipSuggestionGenerateResultSchema.parse({
        proposals: [],
        aiExecutionRecordId: null,
        availability: 'READY',
        disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
      });
    }

    const projectId =
      request.scope.kind === 'PROJECT'
        ? request.scope.projectId
        : (await this.work.list(principal)).find(
            (item) => item.id === (request.focusWorkItemId ?? retrieval.items[0]?.recordId),
          )?.projectId;

    const workItems = await this.work.list(principal, projectId);
    const documentAnchors = await this.documentReviews.listDocumentAnchors(principal);
    const decisions = projectId
      ? await this.decisions.listSuggestionAnchors(principal, projectId)
      : [];

    const built = buildAuthorizedCandidates({
      items: retrieval.items,
      workItems,
      documentAnchors,
      decisions,
      focusWorkItemId: request.focusWorkItemId ?? null,
    });

    const endpointIds = [
      ...new Set(
        built.candidates.flatMap((entry) => [
          entry.payload.source.objectId,
          entry.payload.target.objectId,
        ]),
      ),
    ];
    const existingRelationships =
      endpointIds.length === 0
        ? []
        : await this.relationships.listForEndpoints(principal, endpointIds);
    const existingEdges = new Set(
      existingRelationships.map((relationship) =>
        canonicalRelationshipKey(relationship.type, relationship.source, relationship.target),
      ),
    );
    const candidates = built.candidates
      .filter(
        (entry) =>
          !existingEdges.has(
            canonicalRelationshipKey(
              entry.payload.relationshipType,
              entry.payload.source,
              entry.payload.target,
            ),
          ),
      )
      .slice(0, request.limit);

    if (candidates.length === 0) {
      return RelationshipSuggestionGenerateResultSchema.parse({
        proposals: [],
        aiExecutionRecordId: null,
        availability: 'READY',
        disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
      });
    }

    const providerInput = RelationshipSuggestionProviderInputSchema.parse({
      organizationId: principal.organizationId,
      focusQuery: request.focusQuery,
      scope: request.scope,
      focusWorkItemId: request.focusWorkItemId ?? null,
      items: retrieval.items,
      candidateSuggestions: candidates.map((entry) => entry.payload),
    });
    const run = await this.interactions.createRun({
      organizationId: principal.organizationId,
      kind: 'RELATIONSHIP_SUGGESTION',
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      queryClass: 'RELATIONSHIP_SUGGESTION',
      retrievalScope: request.scope,
      inputSha256: canonicalJsonSha256(providerInput),
    });
    const generated = await this.gateway.suggestRelationships(
      invocationContext(principal, run.id, request.scope),
      providerInput,
    );

    const admittedByKey = new Map(
      candidates.map((entry) => [suggestionEdgeKey(entry.payload), entry] as const),
    );
    const accepted = generated.value.suggestions
      .map((suggestion) => RelationshipSuggestionPayloadSchema.parse(suggestion))
      .map((payload) => admittedByKey.get(suggestionEdgeKey(payload)))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined)
      .slice(0, request.limit);

    if (accepted.length !== generated.value.suggestions.length) {
      throw new ForgeOpsError(
        'CONFLICT',
        'The provider returned relationship suggestions outside the authorized candidate set.',
      );
    }

    const proposals = await this.interactions.recordRelationshipProposals({
      organizationId: principal.organizationId,
      aiInteractionRunId: run.id,
      execution: generated.executionRecord,
      proposals: accepted.map((entry) => ({
        payload: entry.payload,
        citations: entry.citations,
      })),
      providerOutputSha256: requiredOutputHash(generated),
    });

    return RelationshipSuggestionGenerateResultSchema.parse({
      proposals: proposals.map((proposal) =>
        RelationshipSuggestionProposalSchema.parse({
          proposalId: proposal.id,
          aiExecutionRecordId: proposal.aiExecutionRecordId,
          authoritative: false,
          payload: proposal.payload,
          citations: proposal.citations,
          disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
        }),
      ),
      aiExecutionRecordId: generated.executionRecord.id,
      availability: 'READY',
      disclaimer: RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
    });
  }

  async validateRelationshipProposalForAcceptance(
    principal: AuthenticatedPrincipal,
    proposalId: string,
  ): Promise<ValidatedRelationshipSuggestionProposal | null> {
    let proposal;
    try {
      proposal = await this.interactions.loadRelationshipProposal(
        principal.organizationId,
        proposalId,
      );
    } catch {
      throw new ForgeOpsError('CONFLICT', 'The relationship proposal cannot be validated.');
    }
    if (!proposal) return null;
    return ValidatedRelationshipSuggestionProposalSchema.parse({
      proposalId: proposal.id,
      organizationId: proposal.organizationId,
      aiExecutionRecordId: proposal.aiExecutionRecordId,
      payload: proposal.payload,
      citations: proposal.citations,
    });
  }

  async accept(
    principal: AuthenticatedPrincipal,
    rawRequest: unknown,
  ): Promise<RelationshipSuggestionAcceptanceResult> {
    const request = RelationshipSuggestionAcceptanceRequestSchema.parse(rawRequest);
    const proposal = await this.validateRelationshipProposalForAcceptance(
      principal,
      request.proposalId,
    );
    if (!proposal) {
      throw new ForgeOpsError('NOT_FOUND', 'The relationship proposal was not found.');
    }
    const relationship = await this.relationships.createFromValidatedAiSuggestion(
      principal,
      proposal,
      request.editedPayload,
    );
    return RelationshipSuggestionAcceptanceResultSchema.parse({
      proposalId: proposal.proposalId,
      aiExecutionRecordId: proposal.aiExecutionRecordId,
      relationshipId: relationship.id,
    });
  }

  async reject(
    principal: AuthenticatedPrincipal,
    rawRequest: unknown,
  ): Promise<RelationshipSuggestionRejectionResult> {
    const request = RelationshipSuggestionRejectionRequestSchema.parse(rawRequest);
    const result = await this.interactions.rejectRelationshipProposal({
      organizationId: principal.organizationId,
      proposalId: request.proposalId,
      rejectedByPersonId: principal.personId,
      rejectedBySessionId: principal.sessionId,
      reason: request.reason,
    });
    if (result.status === 'NOT_FOUND') {
      throw new ForgeOpsError('NOT_FOUND', 'The relationship proposal was not found.');
    }
    if (result.status === 'VERSION_CONFLICT') {
      throw new ForgeOpsError(
        'VERSION_CONFLICT',
        'The relationship proposal already has a disposition.',
      );
    }
    return RelationshipSuggestionRejectionResultSchema.parse({
      proposalId: result.proposalId,
      rejectedAt: result.rejectedAt.toISOString(),
    });
  }
}

function invocationContext(
  principal: AuthenticatedPrincipal,
  aiInteractionRunId: string,
  scope: RetrievalScope,
) {
  return {
    principal,
    action: 'relationship.create',
    inputReference: { aiInteractionRunId },
    retrievalScope: scope,
  };
}

function requiredOutputHash<T>(execution: AiGatewayExecution<T>): string {
  const outputHash = execution.executionRecord.outputHash;
  if (!outputHash) throw new Error('Successful AI execution did not record an output hash.');
  return outputHash;
}

function canonicalRelationshipKey(
  type: string,
  source: RelationshipEndpoint,
  target: RelationshipEndpoint,
): string {
  return [type, source.objectType, source.objectId, target.objectType, target.objectId].join('|');
}

function buildAuthorizedCandidates(input: {
  items: readonly RetrievalItem[];
  workItems: readonly WorkItem[];
  documentAnchors: ReadonlyArray<{
    documentId: string;
    documentRevisionId: string;
    documentNumber: string;
    title: string;
    revisionLabel: string;
  }>;
  decisions: ReadonlyArray<{
    id: string;
    displayId: string;
    projectId: string;
    revisionId: string;
    revisionNumber: number;
    question: string;
  }>;
  focusWorkItemId: string | null;
}): {
  candidates: Array<{ payload: RelationshipSuggestionPayload; citations: SuggestionCitation[] }>;
} {
  const workById = new Map(input.workItems.map((item) => [item.id, item]));
  const retrievalWork = input.items.filter((item) => item.recordKind === 'WORK_ITEM');
  const requirements = input.items.filter((item) => item.recordKind === 'SOURCE_REQUIREMENT');

  const focusRetrieval = input.focusWorkItemId
    ? retrievalWork.find((item) => item.recordId === input.focusWorkItemId)
    : retrievalWork[0];
  if (!focusRetrieval) return { candidates: [] };

  const focusWork = workById.get(focusRetrieval.recordId);
  const focusAdmitted = admitWork(focusRetrieval, focusWork);
  const candidates: Array<{
    payload: RelationshipSuggestionPayload;
    citations: SuggestionCitation[];
  }> = [];
  const focusTokens = tokenize(`${focusRetrieval.title} ${focusRetrieval.snippet}`);

  for (const other of retrievalWork) {
    if (other.recordId === focusRetrieval.recordId) continue;
    const otherWork = workById.get(other.recordId);
    const otherAdmitted = admitWork(other, otherWork);
    const overlap = jaccard(focusTokens, tokenize(`${other.title} ${other.snippet}`));

    if (overlap >= 0.45) {
      pushCandidate(
        candidates,
        {
          kind: 'DUPLICATE_WORK',
          relationshipType: 'RELATES_TO',
          source: focusAdmitted.endpoint,
          target: otherAdmitted.endpoint,
          rationale: `Authorized work titles share overlapping tokens (score ${overlap.toFixed(2)}).`,
          confidence: Number(overlap.toFixed(2)),
        },
        [focusAdmitted.citation, otherAdmitted.citation],
      );
    }

    if (/\bblock|depend|waiting|blocked\b/iu.test(`${focusRetrieval.snippet} ${other.snippet}`)) {
      pushCandidate(
        candidates,
        {
          kind: 'MISSING_DEPENDENCY',
          relationshipType: 'DEPENDS_ON',
          source: focusAdmitted.endpoint,
          target: otherAdmitted.endpoint,
          rationale:
            'Authorized snippets mention blocking or dependency language without a confirmed edge.',
          confidence: 0.55,
        },
        [focusAdmitted.citation, otherAdmitted.citation],
      );
    }

    const sharedSkill = (focusWork?.requiredSkills ?? []).find((skill) =>
      (otherWork?.requiredSkills ?? []).includes(skill),
    );
    const sharedLocation =
      focusWork?.location && otherWork?.location && focusWork.location === otherWork.location;
    if (sharedSkill || sharedLocation) {
      pushCandidate(
        candidates,
        {
          kind: 'POSSIBLE_RESOURCE_CONFLICT',
          relationshipType: 'CONFLICTS_WITH',
          source: focusAdmitted.endpoint,
          target: otherAdmitted.endpoint,
          rationale: sharedSkill
            ? `Both authorized work items require skill "${sharedSkill}".`
            : 'Both authorized work items share the same location resource.',
          confidence: 0.6,
        },
        [focusAdmitted.citation, otherAdmitted.citation],
      );
    }
  }

  for (const requirement of requirements) {
    const overlap = jaccard(focusTokens, tokenize(`${requirement.title} ${requirement.snippet}`));
    if (overlap < 0.2) continue;
    const reqEndpoint: AdmittedEndpoint = {
      endpoint: {
        objectType: 'SourceRequirement',
        objectId: requirement.recordId,
        revision: null,
      },
      citation: {
        recordKind: 'SOURCE_REQUIREMENT',
        recordId: requirement.recordId,
        revisionId: requirement.revisionId,
      },
    };
    pushCandidate(
      candidates,
      {
        kind: 'RELEVANT_REQUIREMENT',
        relationshipType: 'IMPLEMENTS',
        source: reqEndpoint.endpoint,
        target: focusAdmitted.endpoint,
        rationale: 'Authorized requirement text overlaps the focus work item.',
        confidence: Number(Math.min(0.95, overlap + 0.2).toFixed(2)),
      },
      [reqEndpoint.citation, focusAdmitted.citation],
    );
  }

  for (const anchor of input.documentAnchors.slice(0, 20)) {
    const overlap = jaccard(
      focusTokens,
      tokenize(`${anchor.title} ${anchor.documentNumber} ${anchor.revisionLabel}`),
    );
    if (overlap < 0.15) continue;
    const documentEndpoint: AdmittedEndpoint = {
      endpoint: {
        objectType: 'Document',
        objectId: anchor.documentId,
        revision: {
          kind: 'DOCUMENT_REVISION',
          revisionId: anchor.documentRevisionId,
        },
      },
      citation: {
        recordKind: 'DOCUMENT',
        recordId: anchor.documentId,
        revisionId: anchor.documentRevisionId,
      },
    };
    pushCandidate(
      candidates,
      {
        kind: 'AFFECTED_DOCUMENT',
        relationshipType: 'RELATES_TO',
        source: focusAdmitted.endpoint,
        target: documentEndpoint.endpoint,
        rationale: `Authorized document ${anchor.documentNumber} overlaps the focus work context.`,
        confidence: Number(Math.min(0.9, overlap + 0.2).toFixed(2)),
      },
      [focusAdmitted.citation, documentEndpoint.citation],
    );
  }

  for (const work of input.workItems) {
    if (work.id !== focusRetrieval.recordId) continue;
    for (const reviewerId of work.reviewerPersonIds) {
      const person: AdmittedEndpoint = {
        endpoint: { objectType: 'Person', objectId: reviewerId, revision: null },
        citation: { recordKind: 'PERSON', recordId: reviewerId, revisionId: null },
      };
      pushCandidate(
        candidates,
        {
          kind: 'LIKELY_REVIEWER',
          relationshipType: 'REVIEWED_BY',
          source: focusAdmitted.endpoint,
          target: person.endpoint,
          rationale: 'The focus work item already names this person as a reviewer party.',
          confidence: 0.75,
        },
        [focusAdmitted.citation, person.citation],
      );
    }
  }

  for (const decision of input.decisions.slice(0, 10)) {
    const decisionEndpoint: AdmittedEndpoint = {
      endpoint: {
        objectType: 'Decision',
        objectId: decision.id,
        revision: { kind: 'DECISION_REVISION', revisionId: decision.revisionId },
      },
      citation: {
        recordKind: 'DECISION',
        recordId: decision.id,
        revisionId: decision.revisionId,
      },
    };
    pushCandidate(
      candidates,
      {
        kind: 'RELATED_PRIOR_DECISION',
        relationshipType: 'RELATES_TO',
        source: decisionEndpoint.endpoint,
        target: focusAdmitted.endpoint,
        rationale: `Prior decision ${decision.displayId} revision ${decision.revisionNumber} is in the same authorized project scope as the focus work.`,
        confidence: 0.5,
      },
      [decisionEndpoint.citation, focusAdmitted.citation],
    );
  }

  return { candidates };
}

function admitWork(item: RetrievalItem, work: WorkItem | undefined): AdmittedEndpoint {
  return {
    endpoint: {
      objectType: 'WorkItem',
      objectId: item.recordId,
      revision: work ? { kind: 'WORK_ITEM_VERSION', version: work.version } : null,
    },
    citation: {
      recordKind: 'WORK_ITEM',
      recordId: item.recordId,
      revisionId: item.revisionId,
    },
  };
}

function pushCandidate(
  candidates: Array<{ payload: RelationshipSuggestionPayload; citations: SuggestionCitation[] }>,
  raw: RelationshipSuggestionPayload,
  citations: SuggestionCitation[],
): void {
  const payload = RelationshipSuggestionPayloadSchema.parse(raw);
  const key = suggestionEdgeKey(payload);
  if (candidates.some((entry) => suggestionEdgeKey(entry.payload) === key)) return;
  // Both endpoints must be represented in citations.
  const endpointIds = new Set([payload.source.objectId, payload.target.objectId]);
  const citedIds = new Set(citations.map((citation) => citation.recordId));
  for (const endpointId of endpointIds) {
    if (!citedIds.has(endpointId)) return;
  }
  candidates.push({ payload, citations: dedupeCitations(citations) });
}

function dedupeCitations(citations: readonly SuggestionCitation[]): SuggestionCitation[] {
  const seen = new Set<string>();
  const result: SuggestionCitation[] = [];
  for (const citation of citations) {
    const key = `${citation.recordKind}:${citation.recordId}:${citation.revisionId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(citation);
  }
  return result;
}

function tokenize(value: string): Set<string> {
  return new Set(
    value
      .toLocaleLowerCase()
      .split(/[^a-z0-9]+/u)
      .map((token) => token.trim())
      .filter((token) => token.length >= 3),
  );
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const token of left) {
    if (right.has(token)) intersection += 1;
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
