// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AiExecutionRecord,
  AuthenticatedPrincipal,
  RelationshipSuggestionPayload,
  RetrievalResult,
  WorkItem,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DecisionsService } from '../decisions/decisions.service';
import type { DocumentReviewService } from '../document-reviews/document-review.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import type { WorkService } from '../work/work.service';
import type { AiInteractionStore } from './ai-interaction.store';
import type { AiProviderGateway } from './ai-provider.gateway';
import type { AiRetrievalService } from './ai-retrieval.service';
import { SuggestionsAiService } from './suggestions-ai.service';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const RUN_ID = '0190f000-0000-7000-8000-000000000004';
const EXECUTION_ID = '0190f000-0000-7000-8000-000000000005';
const PROPOSAL_ID = '0190f000-0000-7000-8000-000000000006';
const WORK_A = '0190f000-0000-7000-8000-000000000007';
const WORK_B = '0190f000-0000-7000-8000-000000000008';
const REV_A = '0190f000-0000-7000-8000-000000000009';
const REV_B = '0190f000-0000-7000-8000-00000000000a';
const PROJECT_ID = '0190f000-0000-7000-8000-00000000000b';
const REQUIREMENT_ID = '0190f000-0000-7000-8000-00000000000c';
const DOCUMENT_ID = '0190f000-0000-7000-8000-00000000000d';
const DOCUMENT_REVISION_ID = '0190f000-0000-7000-8000-00000000000e';
const DECISION_ID = '0190f000-0000-7000-8000-00000000000f';
const DECISION_REVISION_ID = '0190f000-0000-7000-8000-000000000010';
const RELATIONSHIP_ID = '0190f000-0000-7000-8000-000000000011';

const principal: AuthenticatedPrincipal = {
  organizationId: ORGANIZATION_ID,
  personId: PERSON_ID,
  sessionId: SESSION_ID,
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const retrieval: RetrievalResult = {
  organizationId: ORGANIZATION_ID,
  availability: 'READY',
  disclaimer: 'Results are limited to your authorized data.',
  limit: 50,
  offset: 0,
  total: 2,
  hasMore: false,
  items: [
    {
      recordKind: 'WORK_ITEM',
      recordId: WORK_A,
      revisionId: REV_A,
      displayId: 'WORK-000001',
      title: 'Synthetic powder qualification follow-up',
      snippet: 'blocked waiting on supplier',
      rank: 1,
    },
    {
      recordKind: 'WORK_ITEM',
      recordId: WORK_B,
      revisionId: REV_B,
      displayId: 'WORK-000002',
      title: 'Synthetic powder qualification review',
      snippet: 'OPEN',
      rank: 2,
    },
  ],
  citations: [
    { recordKind: 'WORK_ITEM', recordId: WORK_A, revisionId: REV_A },
    { recordKind: 'WORK_ITEM', recordId: WORK_B, revisionId: REV_B },
  ],
};

function workItem(id: string, displayId: string, title: string): WorkItem {
  return {
    id,
    organizationId: ORGANIZATION_ID,
    displayId,
    title,
    description: 'Synthetic',
    type: 'ACTION',
    state: 'IN_PROGRESS',
    requesterUrgency: null,
    priority: 'P3',
    projectId: PROJECT_ID,
    requesterPersonId: PERSON_ID,
    approverPersonId: null,
    accountableOwnerPersonId: PERSON_ID,
    executorPersonId: PERSON_ID,
    requestedDate: '2026-08-01T00:00:00.000Z',
    targetDate: null,
    nextAction: null,
    acceptanceCriteria: null,
    securityClassification: 'UNCONTROLLED',
    estimatedEffortHours: null,
    remainingEffortHours: null,
    plannedStart: null,
    plannedFinish: null,
    actualStart: null,
    actualFinish: null,
    riskLevel: null,
    confidence: null,
    costEstimate: null,
    tags: [],
    location: 'Bay-1',
    requiredSkills: ['powder-handling'],
    externalReference: null,
    stateBeforeBlock: null,
    blockerDescription: null,
    blockerOwnerPersonId: null,
    dateBlocked: null,
    expectedResolutionDate: null,
    blockerImpact: null,
    escalationState: null,
    version: 1,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    contributorPersonIds: [],
    reviewerPersonIds: [PERSON_ID],
  };
}

function execution(): AiExecutionRecord {
  return {
    id: EXECUTION_ID,
    organizationId: ORGANIZATION_ID,
    occurredAt: new Date('2026-08-16T12:00:00.000Z'),
    actorPersonId: PERSON_ID,
    actorSessionId: SESSION_ID,
    correlationId: null,
    task: 'RELATIONSHIP_SUGGESTION',
    providerKind: 'fake',
    model: 'fake-deterministic',
    engine: 'in-process',
    promptTemplateVersion: 'relationship-suggestion/v1',
    inputReference: {
      aiInteractionRunId: RUN_ID,
      inputSha256: 'a'.repeat(64),
    },
    retrievalScope: { kind: 'ORGANIZATION' },
    policyContext: {
      action: 'relationship.create',
      roles: ['ENGINEER'],
      permissionVersion: null,
    },
    outputHash: 'b'.repeat(64),
    citations: [],
    tokenUsage: null,
    cost: null,
    latencyMs: 1,
    limitations: null,
    outcome: 'SUCCEEDED',
    failureCode: null,
    assistantRunId: null,
    extractionRunId: null,
    aiInteractionRunId: RUN_ID,
  };
}

describe('SuggestionsAiService', () => {
  let retrievalService: { retrieve: ReturnType<typeof vi.fn> };
  let gateway: { suggestRelationships: ReturnType<typeof vi.fn> };
  let interactions: {
    createRun: ReturnType<typeof vi.fn>;
    recordRelationshipProposals: ReturnType<typeof vi.fn>;
    loadRelationshipProposal: ReturnType<typeof vi.fn>;
    rejectRelationshipProposal: ReturnType<typeof vi.fn>;
  };
  let workService: { list: ReturnType<typeof vi.fn> };
  let documentReviews: { listDocumentAnchors: ReturnType<typeof vi.fn> };
  let decisions: { listSuggestionAnchors: ReturnType<typeof vi.fn> };
  let relationships: {
    createFromValidatedAiSuggestion: ReturnType<typeof vi.fn>;
    listForEndpoints: ReturnType<typeof vi.fn>;
  };
  let service: SuggestionsAiService;

  beforeEach(() => {
    retrievalService = { retrieve: vi.fn().mockResolvedValue(retrieval) };
    gateway = {
      suggestRelationships: vi.fn().mockImplementation(async (_ctx, input) => ({
        value: {
          authoritative: false,
          suggestions: input.candidateSuggestions,
        },
        executionRecord: execution(),
      })),
    };
    interactions = {
      createRun: vi.fn().mockResolvedValue({
        id: RUN_ID,
        organizationId: ORGANIZATION_ID,
        kind: 'RELATIONSHIP_SUGGESTION',
        actorPersonId: PERSON_ID,
        actorSessionId: SESSION_ID,
        queryClass: 'RELATIONSHIP_SUGGESTION',
        retrievalScope: { kind: 'ORGANIZATION' },
        inputSha256: 'a'.repeat(64),
        requestedAt: new Date(),
      }),
      recordRelationshipProposals: vi
        .fn()
        .mockImplementation(
          async (params: {
            proposals: Array<{ payload: RelationshipSuggestionPayload; citations: unknown[] }>;
          }) =>
            params.proposals.map((proposal, index) => ({
              id: index === 0 ? PROPOSAL_ID : `0190f000-0000-7000-8000-0000000000${10 + index}`,
              organizationId: ORGANIZATION_ID,
              aiInteractionRunId: RUN_ID,
              aiExecutionRecordId: EXECUTION_ID,
              kind: 'RELATIONSHIP_SUGGESTION',
              payload: proposal.payload,
              payloadSha256: 'c'.repeat(64),
              providerOutputSha256: 'b'.repeat(64),
              citations: proposal.citations,
              createdAt: new Date(),
              executionOutcome: 'SUCCEEDED',
              executionOutputHash: 'b'.repeat(64),
            })),
        ),
      loadRelationshipProposal: vi.fn(),
      rejectRelationshipProposal: vi.fn(),
    };
    workService = {
      list: vi
        .fn()
        .mockResolvedValue([
          workItem(WORK_A, 'WORK-000001', 'Synthetic powder qualification follow-up'),
          workItem(WORK_B, 'WORK-000002', 'Synthetic powder qualification review'),
        ]),
    };
    documentReviews = { listDocumentAnchors: vi.fn().mockResolvedValue([]) };
    decisions = { listSuggestionAnchors: vi.fn().mockResolvedValue([]) };
    relationships = {
      createFromValidatedAiSuggestion: vi.fn(),
      listForEndpoints: vi.fn().mockResolvedValue([]),
    };
    service = new SuggestionsAiService(
      retrievalService as unknown as AiRetrievalService,
      gateway as unknown as AiProviderGateway,
      interactions as unknown as AiInteractionStore,
      workService as unknown as WorkService,
      documentReviews as unknown as DocumentReviewService,
      decisions as unknown as DecisionsService,
      relationships as unknown as RelationshipsService,
    );
  });

  it('persists only authorized candidates with per-proposal endpoint citations', async () => {
    const result = await service.generate(principal, {
      focusQuery: 'synthetic powder qualification',
      scope: { kind: 'ORGANIZATION' },
    });

    expect(result.availability).toBe('READY');
    expect(result.proposals.length).toBeGreaterThan(0);
    expect(result.proposals.every((proposal) => proposal.authoritative === false)).toBe(true);
    expect(
      result.proposals.every((proposal) =>
        [proposal.payload.source.objectId, proposal.payload.target.objectId].every((id) =>
          proposal.citations.some((citation) => citation.recordId === id),
        ),
      ),
    ).toBe(true);
    const kinds = new Set(result.proposals.map((proposal) => proposal.payload.kind));
    expect(kinds.has('DUPLICATE_WORK') || kinds.has('MISSING_DEPENDENCY')).toBe(true);
    expect(kinds.has('LIKELY_REVIEWER') || kinds.has('POSSIBLE_RESOURCE_CONFLICT')).toBe(true);
  });

  it('rejects invalid requests before retrieval', async () => {
    await expect(service.generate(principal, { focusQuery: '' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(retrievalService.retrieve).not.toHaveBeenCalled();
  });

  it('returns explicit empty states without opening an AI run', async () => {
    retrievalService.retrieve.mockResolvedValueOnce({
      ...retrieval,
      availability: 'REBUILDING',
      items: [],
      citations: [],
      total: 0,
    });
    await expect(
      service.generate(principal, { focusQuery: 'synthetic powder qualification' }),
    ).resolves.toMatchObject({ availability: 'REBUILDING', proposals: [] });

    retrievalService.retrieve.mockResolvedValueOnce({
      ...retrieval,
      items: [],
      citations: [],
      total: 0,
    });
    await expect(
      service.generate(principal, { focusQuery: 'synthetic powder qualification' }),
    ).resolves.toMatchObject({ availability: 'READY', proposals: [] });
    expect(interactions.createRun).not.toHaveBeenCalled();
    expect(workService.list).not.toHaveBeenCalled();
  });

  it('returns no candidates when retrieval contains no focus work item', async () => {
    retrievalService.retrieve.mockResolvedValue({
      ...retrieval,
      total: 1,
      items: [
        {
          recordKind: 'SOURCE_REQUIREMENT',
          recordId: REQUIREMENT_ID,
          revisionId: DOCUMENT_REVISION_ID,
          displayId: 'REQ-001',
          title: 'Synthetic powder qualification requirement',
          snippet: 'The synthetic powder qualification shall be reviewed.',
          rank: 1,
        },
      ],
      citations: [
        {
          recordKind: 'SOURCE_REQUIREMENT',
          recordId: REQUIREMENT_ID,
          revisionId: DOCUMENT_REVISION_ID,
        },
      ],
    });

    await expect(
      service.generate(principal, { focusQuery: 'synthetic powder qualification' }),
    ).resolves.toMatchObject({ proposals: [], aiExecutionRecordId: null });
    expect(relationships.listForEndpoints).not.toHaveBeenCalled();
    expect(gateway.suggestRelationships).not.toHaveBeenCalled();
  });

  it('returns no candidates when the requested focus work item was not retrieved', async () => {
    retrievalService.retrieve.mockResolvedValue({
      ...retrieval,
      total: 1,
      items: [retrieval.items[1]],
      citations: [retrieval.citations[1]],
    });

    await expect(
      service.generate(principal, {
        focusQuery: 'synthetic powder qualification',
        focusWorkItemId: WORK_A,
      }),
    ).resolves.toMatchObject({ proposals: [], aiExecutionRecordId: null });
    expect(relationships.listForEndpoints).not.toHaveBeenCalled();
    expect(gateway.suggestRelationships).not.toHaveBeenCalled();
  });

  it('builds all seven suggestion kinds from authorized project records', async () => {
    const matchingOther = {
      ...retrieval.items[1],
      title: retrieval.items[0]?.title ?? 'Synthetic powder qualification follow-up',
      snippet: retrieval.items[0]?.snippet ?? 'blocked waiting on supplier',
    };
    retrievalService.retrieve.mockResolvedValue({
      ...retrieval,
      total: 4,
      items: [
        retrieval.items[0],
        matchingOther,
        {
          recordKind: 'SOURCE_REQUIREMENT',
          recordId: REQUIREMENT_ID,
          revisionId: DOCUMENT_REVISION_ID,
          displayId: 'REQ-001',
          title: 'Synthetic powder qualification follow-up',
          snippet: 'Blocked waiting on synthetic supplier qualification.',
          rank: 3,
        },
        {
          recordKind: 'SOURCE_REQUIREMENT',
          recordId: DOCUMENT_ID,
          revisionId: DOCUMENT_REVISION_ID,
          displayId: 'REQ-002',
          title: 'Unrelated fictional record',
          snippet: 'Completely separate tokens.',
          rank: 4,
        },
      ],
    });
    documentReviews.listDocumentAnchors.mockResolvedValue([
      {
        documentId: DOCUMENT_ID,
        documentRevisionId: DOCUMENT_REVISION_ID,
        documentNumber: 'SYN-QUAL-001',
        title: 'Synthetic powder qualification follow-up',
        revisionLabel: 'A',
      },
      {
        documentId: REQUIREMENT_ID,
        documentRevisionId: REV_B,
        documentNumber: 'SYN-OTHER-001',
        title: 'Unrelated fictional record',
        revisionLabel: 'B',
      },
    ]);
    decisions.listSuggestionAnchors.mockResolvedValue([
      {
        id: DECISION_ID,
        displayId: 'DEC-000001',
        projectId: PROJECT_ID,
        revisionId: DECISION_REVISION_ID,
        revisionNumber: 1,
        question: 'Which synthetic qualification route?',
      },
    ]);

    const result = await service.generate(principal, {
      focusQuery: 'synthetic powder qualification',
      scope: { kind: 'PROJECT', projectId: PROJECT_ID },
      focusWorkItemId: WORK_A,
      limit: 20,
    });

    expect(new Set(result.proposals.map((proposal) => proposal.payload.kind))).toEqual(
      new Set([
        'DUPLICATE_WORK',
        'MISSING_DEPENDENCY',
        'RELEVANT_REQUIREMENT',
        'AFFECTED_DOCUMENT',
        'LIKELY_REVIEWER',
        'RELATED_PRIOR_DECISION',
        'POSSIBLE_RESOURCE_CONFLICT',
      ]),
    );
    expect(workService.list).toHaveBeenCalledTimes(1);
    expect(workService.list).toHaveBeenCalledWith(principal, PROJECT_ID);
  });

  it('admits retrieval work without mutable work metadata', async () => {
    workService.list
      .mockResolvedValueOnce([workItem(WORK_A, 'WORK-000001', 'Synthetic focus')])
      .mockResolvedValueOnce([]);

    const result = await service.generate(principal, {
      focusQuery: 'synthetic powder qualification',
    });

    expect(result.proposals.length).toBeGreaterThan(0);
    expect(
      result.proposals.every(
        (proposal) =>
          proposal.payload.source.revision === null && proposal.payload.target.revision === null,
      ),
    ).toBe(true);
  });

  it('uses shared location when no shared skill exists', async () => {
    workService.list.mockResolvedValue([
      { ...workItem(WORK_A, 'WORK-000001', 'Synthetic focus'), requiredSkills: ['skill-a'] },
      { ...workItem(WORK_B, 'WORK-000002', 'Synthetic other'), requiredSkills: ['skill-b'] },
    ]);

    const result = await service.generate(principal, {
      focusQuery: 'synthetic powder qualification',
    });
    expect(
      result.proposals.find((proposal) => proposal.payload.kind === 'POSSIBLE_RESOURCE_CONFLICT')
        ?.payload.rationale,
    ).toBe('Both authorized work items share the same location resource.');
  });

  it('returns no proposals for tokenless unrelated work', async () => {
    retrievalService.retrieve.mockResolvedValue({
      ...retrieval,
      items: retrieval.items.map((item, index) => ({
        ...item,
        title: index === 0 ? 'a' : 'b',
        snippet: index === 0 ? 'x' : 'y',
      })),
    });
    workService.list.mockResolvedValue([]);

    await expect(service.generate(principal, { focusQuery: 'synthetic' })).resolves.toMatchObject({
      proposals: [],
    });
    expect(gateway.suggestRelationships).not.toHaveBeenCalled();
  });

  it('rejects provider inventions outside the deterministic candidate set', async () => {
    gateway.suggestRelationships.mockResolvedValue({
      value: {
        authoritative: false,
        suggestions: [
          {
            kind: 'DUPLICATE_WORK',
            relationshipType: 'RELATES_TO',
            source: {
              objectType: 'WorkItem',
              objectId: '0190f000-0000-7000-8000-00000000ffff',
              revision: null,
            },
            target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
            rationale: 'Invented edge',
            confidence: 0.9,
          },
        ],
      },
      executionRecord: execution(),
    });

    await expect(
      service.generate(principal, { focusQuery: 'synthetic powder qualification' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(interactions.recordRelationshipProposals).not.toHaveBeenCalled();
  });

  it('fails closed when an authorized domain read fails', async () => {
    workService.list.mockRejectedValue(new Error('synthetic domain read failure'));

    await expect(
      service.generate(principal, { focusQuery: 'synthetic powder qualification' }),
    ).rejects.toThrow('synthetic domain read failure');
    expect(interactions.createRun).not.toHaveBeenCalled();
  });

  it('does not propose edges that already exist authoritatively', async () => {
    relationships.listForEndpoints.mockResolvedValue([
      {
        type: 'RELATES_TO',
        source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
        target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
      },
      {
        type: 'DEPENDS_ON',
        source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
        target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
      },
      {
        type: 'CONFLICTS_WITH',
        source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
        target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
      },
      {
        type: 'REVIEWED_BY',
        source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
        target: { objectType: 'Person', objectId: PERSON_ID, revision: null },
      },
    ]);

    await expect(
      service.generate(principal, { focusQuery: 'synthetic powder qualification' }),
    ).resolves.toMatchObject({ proposals: [], aiExecutionRecordId: null });
    expect(gateway.suggestRelationships).not.toHaveBeenCalled();
  });

  it('applies the request limit after removing existing authoritative edges', async () => {
    relationships.listForEndpoints.mockResolvedValue([
      {
        type: 'RELATES_TO',
        source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
        target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
      },
    ]);

    const result = await service.generate(principal, {
      focusQuery: 'synthetic powder qualification',
      limit: 1,
    });

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.payload.kind).toBe('MISSING_DEPENDENCY');
    expect(gateway.suggestRelationships).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        candidateSuggestions: [expect.objectContaining({ kind: 'MISSING_DEPENDENCY' })],
      }),
    );
  });

  it('rejects acceptance when the proposal is missing', async () => {
    interactions.loadRelationshipProposal.mockResolvedValue(null);

    await expect(service.accept(principal, { proposalId: PROPOSAL_ID })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(relationships.createFromValidatedAiSuggestion).not.toHaveBeenCalled();
  });

  it('maps unreadable proposals to a conflict', async () => {
    interactions.loadRelationshipProposal.mockRejectedValue(new Error('synthetic corruption'));

    await expect(service.accept(principal, { proposalId: PROPOSAL_ID })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('accepts a validated proposal through the authoritative relationship boundary', async () => {
    const proposalPayload: RelationshipSuggestionPayload = {
      kind: 'DUPLICATE_WORK',
      relationshipType: 'RELATES_TO',
      source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
      target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
      rationale: 'Synthetic duplicate candidate.',
      confidence: 0.8,
    };
    interactions.loadRelationshipProposal.mockResolvedValue({
      id: PROPOSAL_ID,
      organizationId: ORGANIZATION_ID,
      aiExecutionRecordId: EXECUTION_ID,
      payload: proposalPayload,
      citations: [
        { recordKind: 'WORK_ITEM', recordId: WORK_A, revisionId: REV_A },
        { recordKind: 'WORK_ITEM', recordId: WORK_B, revisionId: REV_B },
      ],
    });
    relationships.createFromValidatedAiSuggestion.mockResolvedValue({ id: RELATIONSHIP_ID });

    await expect(
      service.accept(principal, {
        proposalId: PROPOSAL_ID,
        editedPayload: { rationale: 'Human-confirmed synthetic duplicate.' },
      }),
    ).resolves.toEqual({
      proposalId: PROPOSAL_ID,
      aiExecutionRecordId: EXECUTION_ID,
      relationshipId: RELATIONSHIP_ID,
    });
    expect(relationships.createFromValidatedAiSuggestion).toHaveBeenCalledWith(
      principal,
      expect.objectContaining({ proposalId: PROPOSAL_ID }),
      { rationale: 'Human-confirmed synthetic duplicate.' },
    );
  });

  it('maps every rejection disposition result', async () => {
    interactions.rejectRelationshipProposal.mockResolvedValueOnce({ status: 'NOT_FOUND' });
    await expect(
      service.reject(principal, { proposalId: PROPOSAL_ID, reason: 'Synthetic rejection.' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    interactions.rejectRelationshipProposal.mockResolvedValueOnce({
      status: 'VERSION_CONFLICT',
    });
    await expect(
      service.reject(principal, { proposalId: PROPOSAL_ID, reason: 'Synthetic rejection.' }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    interactions.rejectRelationshipProposal.mockResolvedValueOnce({
      status: 'REJECTED',
      proposalId: PROPOSAL_ID,
      rejectedAt: new Date('2026-08-16T12:00:00.000Z'),
    });
    await expect(
      service.reject(principal, { proposalId: PROPOSAL_ID, reason: 'Synthetic rejection.' }),
    ).resolves.toEqual({
      proposalId: PROPOSAL_ID,
      rejectedAt: '2026-08-16T12:00:00.000Z',
    });
  });

  it('fails if a successful provider execution omits its output hash', async () => {
    gateway.suggestRelationships.mockImplementation(async (_context, input) => ({
      value: { authoritative: false, suggestions: input.candidateSuggestions },
      executionRecord: { ...execution(), outputHash: null },
    }));

    await expect(
      service.generate(principal, { focusQuery: 'synthetic powder qualification' }),
    ).rejects.toThrow('Successful AI execution did not record an output hash.');
    expect(interactions.recordRelationshipProposals).not.toHaveBeenCalled();
  });
});
