// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AiExecutionRecord,
  AuthenticatedPrincipal,
  DecisionDraftPayload,
  RetrievalCitation,
  RetrievalResult,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AiCitationResolver } from './ai-citation.resolver';
import type { AiInteractionStore } from './ai-interaction.store';
import type { AiProviderGateway } from './ai-provider.gateway';
import type { PolicyService } from '../policy/policy.service';
import type { AiRetrievalService } from './ai-retrieval.service';
import { ConversationalAiService } from './conversational-ai.service';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const RUN_ID = '0190f000-0000-7000-8000-000000000004';
const EXECUTION_ID = '0190f000-0000-7000-8000-000000000005';
const PROPOSAL_ID = '0190f000-0000-7000-8000-000000000006';
const WORK_ID = '0190f000-0000-7000-8000-000000000007';
const WORK_REVISION_ID = '0190f000-0000-7000-8000-000000000008';
const PROJECT_ID = '0190f000-0000-7000-8000-000000000009';
const AUTHORITY_ID = '0190f000-0000-7000-8000-000000000010';

const citation: RetrievalCitation = {
  recordKind: 'WORK_ITEM',
  recordId: WORK_ID,
  revisionId: WORK_REVISION_ID,
};

const readyWork: RetrievalResult = {
  organizationId: ORGANIZATION_ID,
  availability: 'READY',
  disclaimer: 'Results are limited to your authorized data.',
  limit: 50,
  offset: 0,
  total: 1,
  hasMore: false,
  items: [
    {
      recordKind: 'WORK_ITEM',
      recordId: WORK_ID,
      revisionId: WORK_REVISION_ID,
      displayId: 'WORK-000001',
      title: 'Synthetic assigned follow-up',
      snippet: 'OPEN\nSynthetic assigned follow-up',
      rank: 1,
    },
  ],
  citations: [citation],
};

const payload: DecisionDraftPayload = {
  question: 'Which synthetic route should be selected?',
  context: null,
  constraints: null,
  selectedOption: 'Route A',
  rationale: 'The authorized work record supports Route A.',
  evidenceSummary: 'Synthetic assigned follow-up remains open.',
  dissentOrUncertainty: 'A human must review this proposal.',
  reconsiderationTrigger: null,
  alternatives: [
    { label: 'Route A', description: null, selected: true },
    { label: 'Route B', description: null, selected: false },
  ],
  projectId: PROJECT_ID,
  decisionOwnerPersonId: PERSON_ID,
  decisionAuthorityPersonId: AUTHORITY_ID,
  decisionDate: '2026-08-16T12:00:00.000Z',
  reviewDate: null,
  consultedPersonIds: [],
};

function principal(): AuthenticatedPrincipal {
  return {
    organizationId: ORGANIZATION_ID,
    personId: PERSON_ID,
    sessionId: SESSION_ID,
    displayName: 'Synthetic Engineer',
    email: 'engineer@synthetic.invalid',
    roleKeys: ['ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

function execution(task: AiExecutionRecord['task']): AiExecutionRecord {
  return {
    id: EXECUTION_ID,
    organizationId: ORGANIZATION_ID,
    occurredAt: new Date('2026-08-16T12:00:00.000Z'),
    actorPersonId: PERSON_ID,
    actorSessionId: SESSION_ID,
    correlationId: RUN_ID,
    task,
    providerKind: 'fake',
    model: 'fake-deterministic',
    engine: 'in-process',
    promptTemplateVersion: 'synthetic/v1',
    inputReference: { aiInteractionRunId: RUN_ID, inputSha256: 'a'.repeat(64) },
    retrievalScope: { kind: 'ORGANIZATION' },
    policyContext: {
      action: 'tailoring.assistant.request',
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

function harness(result: RetrievalResult = readyWork) {
  const retrieval = { retrieve: vi.fn().mockResolvedValue(result) };
  const gateway = {
    answerConversation: vi.fn().mockResolvedValue({
      value: {
        claims: [
          {
            category: 'AUTHORITATIVE_FACT',
            text: 'The synthetic work item remains open.',
            citations: [citation],
          },
        ],
        citations: [citation],
      },
      executionRecord: execution('CONVERSATIONAL_ANSWER'),
    }),
    draftDecision: vi.fn().mockResolvedValue({
      value: {
        authoritative: false,
        question: payload.question,
        context: payload.context,
        constraints: payload.constraints,
        selectedOption: payload.selectedOption,
        rationale: payload.rationale,
        evidenceSummary: payload.evidenceSummary,
        dissentOrUncertainty: payload.dissentOrUncertainty,
        reconsiderationTrigger: payload.reconsiderationTrigger,
        alternatives: payload.alternatives,
        citations: [citation],
      },
      executionRecord: execution('DECISION_DRAFT_PROPOSAL'),
    }),
  };
  const interactions = {
    createRun: vi.fn().mockResolvedValue({
      id: RUN_ID,
      organizationId: ORGANIZATION_ID,
      kind: 'CONVERSATIONAL_ANSWER',
      actorPersonId: PERSON_ID,
      actorSessionId: SESSION_ID,
      queryClass: 'GENERAL_RETRIEVAL',
      retrievalScope: { kind: 'ORGANIZATION' },
      inputSha256: 'a'.repeat(64),
      requestedAt: new Date('2026-08-16T12:00:00.000Z'),
    }),
    recordAnswer: vi.fn(),
    recordDecisionProposal: vi.fn().mockResolvedValue({
      id: PROPOSAL_ID,
      organizationId: ORGANIZATION_ID,
      aiInteractionRunId: RUN_ID,
      aiExecutionRecordId: EXECUTION_ID,
      payload,
      payloadSha256: 'c'.repeat(64),
      providerOutputSha256: 'b'.repeat(64),
      citations: [citation],
      createdAt: new Date('2026-08-16T12:00:00.000Z'),
      executionOutcome: 'SUCCEEDED',
      executionOutputHash: 'b'.repeat(64),
    }),
    loadDecisionProposal: vi.fn(),
    rejectDecisionProposal: vi.fn(),
  };
  const citationResolver = { resolveAndCheck: vi.fn().mockResolvedValue('AUTHORIZED') };
  const policy = { authorize: vi.fn() };
  return {
    service: new ConversationalAiService(
      retrieval as unknown as AiRetrievalService,
      gateway as unknown as AiProviderGateway,
      interactions as unknown as AiInteractionStore,
      citationResolver as unknown as AiCitationResolver,
      policy as unknown as PolicyService,
    ),
    retrieval,
    gateway,
    interactions,
    citationResolver,
    policy,
  };
}

describe('ConversationalAiService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('answers what is waiting on me only from caller-assigned open work', async () => {
    const { service, retrieval, gateway, interactions } = harness();

    await expect(service.answer(principal(), { q: 'What is waiting on me?' })).resolves.toEqual({
      queryClass: 'WHAT_IS_WAITING_ON_ME',
      claims: [
        {
          category: 'AUTHORITATIVE_FACT',
          text: 'WORK-000001: Synthetic assigned follow-up is assigned to you and remains open.',
          citations: [citation],
        },
      ],
      citations: [citation],
      availability: 'READY',
      disclaimer: 'Results are limited to your authorized data.',
      aiExecutionRecordId: null,
    });
    expect(retrieval.retrieve).toHaveBeenCalledWith(
      principal(),
      expect.objectContaining({ kinds: ['WORK_ITEM'], workAssignment: 'CALLER' }),
    );
    expect(gateway.answerConversation).not.toHaveBeenCalled();
    expect(interactions.createRun).not.toHaveBeenCalled();
  });

  it('returns static rebuilding output and rejects invalid requests before provider execution', async () => {
    const rebuilding: RetrievalResult = {
      ...readyWork,
      availability: 'REBUILDING',
      total: 0,
      items: [],
      citations: [],
    };
    const { service, gateway, interactions } = harness(rebuilding);

    await expect(service.answer(principal(), { q: '' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(service.answer(principal(), { q: 'Summarize synthetic work.' })).resolves.toEqual({
      queryClass: 'GENERAL_RETRIEVAL',
      claims: [],
      citations: [],
      availability: 'REBUILDING',
      disclaimer: 'Results are limited to your authorized data.',
      aiExecutionRecordId: null,
    });
    expect(gateway.answerConversation).not.toHaveBeenCalled();
    expect(interactions.createRun).not.toHaveBeenCalled();
  });

  it('handles empty assigned work without a provider and rejects a missing work citation', async () => {
    const empty: RetrievalResult = { ...readyWork, total: 0, items: [], citations: [] };
    const { service: emptyService, gateway } = harness(empty);

    await expect(
      emptyService.answer(principal(), { q: 'What is waiting on me?' }),
    ).resolves.toEqual(
      expect.objectContaining({
        queryClass: 'WHAT_IS_WAITING_ON_ME',
        claims: [
          expect.objectContaining({
            category: 'MISSING_INFORMATION',
            citations: [],
          }),
        ],
      }),
    );
    expect(gateway.answerConversation).not.toHaveBeenCalled();

    const { service: malformedService } = harness({ ...readyWork, citations: [] });
    await expect(
      malformedService.answer(principal(), { q: 'What is waiting on me?' }),
    ).rejects.toThrow('missing its authorized citation');
  });

  it('handles empty general retrieval without creating a run or calling a provider', async () => {
    const empty: RetrievalResult = { ...readyWork, total: 0, items: [], citations: [] };
    const { service, gateway, interactions } = harness(empty);

    await expect(service.answer(principal(), { q: 'Find an absent topic.' })).resolves.toEqual({
      queryClass: 'GENERAL_RETRIEVAL',
      claims: [
        {
          category: 'MISSING_INFORMATION',
          text: 'No matching information was found in the authorized records.',
          citations: [],
        },
      ],
      citations: [],
      availability: 'READY',
      disclaimer: 'Results are limited to your authorized data.',
      aiExecutionRecordId: null,
    });
    expect(gateway.answerConversation).not.toHaveBeenCalled();
    expect(interactions.createRun).not.toHaveBeenCalled();
  });

  it('records a generated categorized answer only after citation revalidation', async () => {
    const { service, gateway, interactions, citationResolver } = harness();

    const answer = await service.answer(principal(), { q: 'Summarize the synthetic work.' });

    expect(answer).toMatchObject({
      queryClass: 'GENERAL_RETRIEVAL',
      aiExecutionRecordId: EXECUTION_ID,
      citations: [citation],
    });
    expect(citationResolver.resolveAndCheck).toHaveBeenCalledWith(principal(), citation);
    expect(gateway.answerConversation).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'tailoring.assistant.request' }),
      expect.anything(),
    );
    expect(interactions.recordAnswer).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORGANIZATION_ID,
        aiInteractionRunId: RUN_ID,
        citations: [citation],
      }),
    );
  });

  it('suppresses a generated answer when its citation is no longer authorized', async () => {
    const { service, interactions, citationResolver } = harness();
    citationResolver.resolveAndCheck.mockResolvedValue('DENIED');

    await expect(
      service.answer(principal(), { q: 'Summarize the synthetic work.' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(interactions.recordAnswer).not.toHaveBeenCalled();
  });

  it('rejects a successful draft result without its immutable output hash', async () => {
    const { service, gateway, interactions } = harness();
    gateway.draftDecision.mockResolvedValue({
      value: {
        authoritative: false,
        question: payload.question,
        context: payload.context,
        constraints: payload.constraints,
        selectedOption: payload.selectedOption,
        rationale: payload.rationale,
        evidenceSummary: payload.evidenceSummary,
        dissentOrUncertainty: payload.dissentOrUncertainty,
        reconsiderationTrigger: payload.reconsiderationTrigger,
        alternatives: payload.alternatives,
        citations: [citation],
      },
      executionRecord: { ...execution('DECISION_DRAFT_PROPOSAL'), outputHash: null },
    });

    await expect(
      service.draftDecision(principal(), {
        instruction: 'Draft a synthetic decision record.',
        groundingQuery: 'synthetic follow-up',
        scope: { kind: 'ORGANIZATION' },
        projectId: PROJECT_ID,
        decisionOwnerPersonId: PERSON_ID,
        decisionAuthorityPersonId: AUTHORITY_ID,
        decisionDate: '2026-08-16T12:00:00.000Z',
      }),
    ).rejects.toThrow('did not record an output hash');
    expect(interactions.recordDecisionProposal).not.toHaveBeenCalled();
  });

  it('persists decision output only as a non-authoritative proposal with human-selected ids', async () => {
    const { service, interactions } = harness();

    const proposal = await service.draftDecision(principal(), {
      instruction: 'Draft a synthetic decision record.',
      groundingQuery: 'synthetic follow-up',
      scope: { kind: 'ORGANIZATION' },
      projectId: PROJECT_ID,
      decisionOwnerPersonId: PERSON_ID,
      decisionAuthorityPersonId: AUTHORITY_ID,
      decisionDate: '2026-08-16T12:00:00.000Z',
      reviewDate: null,
      consultedPersonIds: [],
    });

    expect(proposal).toMatchObject({
      proposalId: PROPOSAL_ID,
      aiExecutionRecordId: EXECUTION_ID,
      authoritative: false,
      payload: { projectId: PROJECT_ID, decisionAuthorityPersonId: AUTHORITY_ID },
      citations: [citation],
    });
    expect(interactions.recordDecisionProposal).toHaveBeenCalledWith(
      expect.objectContaining({ payload, providerOutputSha256: 'b'.repeat(64) }),
    );
  });

  it('rejects invalid and ungrounded decision draft requests before creating a run', async () => {
    const { service, interactions } = harness();
    await expect(service.draftDecision(principal(), {})).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    const empty: RetrievalResult = { ...readyWork, total: 0, items: [], citations: [] };
    const { service: emptyService, interactions: emptyInteractions } = harness(empty);
    await expect(
      emptyService.draftDecision(principal(), {
        instruction: 'Draft a synthetic decision record.',
        groundingQuery: 'synthetic follow-up',
        scope: { kind: 'ORGANIZATION' },
        projectId: PROJECT_ID,
        decisionOwnerPersonId: PERSON_ID,
        decisionAuthorityPersonId: AUTHORITY_ID,
        decisionDate: '2026-08-16T12:00:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(interactions.createRun).not.toHaveBeenCalled();
    expect(emptyInteractions.createRun).not.toHaveBeenCalled();
  });

  it('returns no cross-tenant proposal metadata and maps disposition races to conflicts', async () => {
    const { service, interactions } = harness();
    interactions.loadDecisionProposal.mockResolvedValue(null);
    await expect(
      service.validateDecisionProposalForAcceptance(principal(), PROPOSAL_ID),
    ).resolves.toBeNull();

    interactions.rejectDecisionProposal.mockResolvedValue({ status: 'VERSION_CONFLICT' });
    await expect(
      service.rejectDecisionProposal(principal(), {
        proposalId: PROPOSAL_ID,
        reason: 'Synthetic proposal needs human rework.',
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('validates an available proposal and fails closed on store errors', async () => {
    const { service, interactions, citationResolver } = harness();
    interactions.loadDecisionProposal.mockResolvedValue({
      id: PROPOSAL_ID,
      organizationId: ORGANIZATION_ID,
      aiInteractionRunId: RUN_ID,
      aiExecutionRecordId: EXECUTION_ID,
      payload,
      payloadSha256: 'c'.repeat(64),
      providerOutputSha256: 'b'.repeat(64),
      citations: [citation],
      createdAt: new Date('2026-08-16T12:00:00.000Z'),
      executionOutcome: 'SUCCEEDED',
      executionOutputHash: 'b'.repeat(64),
    });

    await expect(
      service.validateDecisionProposalForAcceptance(principal(), PROPOSAL_ID),
    ).resolves.toMatchObject({ proposalId: PROPOSAL_ID, payload, citations: [citation] });
    expect(citationResolver.resolveAndCheck).toHaveBeenCalledWith(principal(), citation);

    interactions.loadDecisionProposal.mockRejectedValue(new Error('synthetic store failure'));
    await expect(
      service.validateDecisionProposalForAcceptance(principal(), PROPOSAL_ID),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('maps missing rejections and returns append-only rejection facts', async () => {
    const { service, interactions } = harness();
    interactions.rejectDecisionProposal.mockResolvedValueOnce({ status: 'NOT_FOUND' });
    await expect(
      service.rejectDecisionProposal(principal(), {
        proposalId: PROPOSAL_ID,
        reason: 'Synthetic proposal is unavailable.',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const rejectedAt = new Date('2026-08-16T13:00:00.000Z');
    interactions.rejectDecisionProposal.mockResolvedValueOnce({
      status: 'REJECTED',
      proposalId: PROPOSAL_ID,
      rejectedAt,
    });
    await expect(
      service.rejectDecisionProposal(principal(), {
        proposalId: PROPOSAL_ID,
        reason: 'Synthetic proposal needs human rework.',
      }),
    ).resolves.toEqual({ proposalId: PROPOSAL_ID, rejectedAt: rejectedAt.toISOString() });
  });
});
