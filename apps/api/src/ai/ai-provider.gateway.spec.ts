// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  AiExecutionRecordSchema,
  type AdjudicationAdvisorQuestionInput,
  type AiExecutionRecord,
  type AiExecutionRecordInput,
  type AiProviderKind,
  type AiTask,
  type AuthenticatedPrincipal,
  type ConversationalProviderInput,
  type DecisionDraftProviderInput,
  type RelationshipSuggestionPayload,
  type RelationshipSuggestionProviderInput,
  type TailoringAssistantInput,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  FakeOracleExtractionProvider,
  type OracleExtractionProvider,
} from '../tailoring/oracle-extraction.provider';
import {
  FakeTailoringAssistantProvider,
  TailoringAssistantProviderError,
  type TailoringAssistantProvider,
} from '../tailoring/tailoring-assistant.provider';
import { AiProviderCallError } from './ai-provider.contract';
import {
  AiExecutionLedgerError,
  AiProviderGateway,
  type AiInvocationContext,
} from './ai-provider.gateway';
import type { AiExecutionStore } from './ai-execution.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const OTHER_ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000002';
const PERSON_ID = '0190f000-0000-7000-8000-000000000003';
const SESSION_ID = '0190f000-0000-7000-8000-000000000004';
const PROJECT_ID = '0190f000-0000-7000-8000-000000000005';
const REQUIREMENT_SET_ID = '0190f000-0000-7000-8000-000000000006';
const REQUIREMENT_ID = '0190f000-0000-7000-8000-000000000007';
const REVISION_ID = '0190f000-0000-7000-8000-000000000008';
const RUN_ID = '0190f000-0000-7000-8000-000000000009';
const INTERACTION_RUN_ID = '0190f000-0000-7000-8000-000000000020';
const WORK_ID = '0190f000-0000-7000-8000-000000000021';
const WORK_REVISION_ID = '0190f000-0000-7000-8000-000000000022';

function principal(organizationId = ORGANIZATION_ID): AuthenticatedPrincipal {
  return {
    organizationId,
    personId: PERSON_ID,
    sessionId: SESSION_ID,
    displayName: 'Synthetic Engineer',
    email: 'engineer@example.invalid',
    roleKeys: ['ENGINEER'],
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

function tailoringInput(): TailoringAssistantInput {
  return {
    organizationId: ORGANIZATION_ID,
    programId: '0190f000-0000-7000-8000-000000000010',
    projectId: PROJECT_ID,
    requirementSetId: REQUIREMENT_SET_ID,
    sourceRequirementId: REQUIREMENT_ID,
    requirement: {
      id: REQUIREMENT_ID,
      organizationId: ORGANIZATION_ID,
      documentRevisionId: REVISION_ID,
      sourceTag: 'SYN-M3-1',
      verbatimText: 'The synthetic assembly shall retain its fictional identifier.',
      sourceModality: 'shall',
      locator: { page: 1, section: '1.1', additional: {} },
      parentId: null,
      ordinal: 0,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: '2026-08-16T00:00:00.000Z',
    },
    currentAssessment: null,
    tailoringScheme: {
      id: '0190f000-0000-7000-8000-000000000011',
      projectId: PROJECT_ID,
      name: 'Synthetic scheme',
      description: null,
      codes: [],
    },
    scopeClaims: [],
    evidenceSummaries: [],
    humanQuestion: null,
    additionalContext: null,
  };
}

function tailoringProposal() {
  return {
    proposedApplicability: 'UNDETERMINED' as const,
    proposedTailoringCodeId: null,
    proposedRationale: null,
    identifiedEvidenceNeeds: ['Collect synthetic evidence.'],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: ['The synthetic assembly shall retain its fictional identifier.'],
    assumptions: [],
    uncertainty: 'Human review is required.',
    confidence: null,
  };
}

function tailoringContext(organizationId = ORGANIZATION_ID): AiInvocationContext {
  return {
    principal: principal(organizationId),
    action: 'tailoring.assistant.request',
    inputReference: {
      projectId: PROJECT_ID,
      requirementSetId: REQUIREMENT_SET_ID,
      sourceRequirementId: REQUIREMENT_ID,
      assistantRunId: RUN_ID,
    },
    retrievalScope: { kind: 'PROJECT', projectId: PROJECT_ID },
  };
}

function interactionContext(): AiInvocationContext {
  return {
    principal: principal(),
    action: 'search.read',
    inputReference: { aiInteractionRunId: INTERACTION_RUN_ID },
    retrievalScope: { kind: 'ORGANIZATION' },
  };
}

const retrievalCitation = {
  recordKind: 'WORK_ITEM' as const,
  recordId: WORK_ID,
  revisionId: WORK_REVISION_ID,
};

function conversationalInput(): ConversationalProviderInput {
  return {
    organizationId: ORGANIZATION_ID,
    q: 'Summarize the synthetic work.',
    queryClass: 'GENERAL_RETRIEVAL',
    scope: { kind: 'ORGANIZATION' },
    items: [
      {
        recordKind: 'WORK_ITEM',
        recordId: WORK_ID,
        revisionId: WORK_REVISION_ID,
        displayId: 'WORK-000001',
        title: 'Synthetic work',
        snippet: 'Synthetic work remains open.',
        rank: 1,
      },
    ],
    citations: [retrievalCitation],
  };
}

function decisionDraftInput(): DecisionDraftProviderInput {
  return {
    organizationId: ORGANIZATION_ID,
    instruction: 'Draft a synthetic decision.',
    groundingQuery: 'synthetic work',
    scope: { kind: 'ORGANIZATION' },
    projectId: PROJECT_ID,
    decisionOwnerPersonId: PERSON_ID,
    decisionAuthorityPersonId: PERSON_ID,
    decisionDate: '2026-08-16T00:00:00.000Z',
    reviewDate: null,
    consultedPersonIds: [],
    items: conversationalInput().items,
    citations: [retrievalCitation],
  };
}

const relationshipSuggestion: RelationshipSuggestionPayload = {
  kind: 'DUPLICATE_WORK',
  relationshipType: 'RELATES_TO',
  source: { objectType: 'WorkItem', objectId: WORK_ID, revision: null },
  target: {
    objectType: 'WorkItem',
    objectId: '0190f000-0000-7000-8000-000000000023',
    revision: null,
  },
  rationale: 'The synthetic work records overlap.',
  confidence: 0.8,
};

function relationshipSuggestionInput(): RelationshipSuggestionProviderInput {
  return {
    organizationId: ORGANIZATION_ID,
    focusQuery: 'synthetic work overlap',
    scope: { kind: 'ORGANIZATION' },
    focusWorkItemId: WORK_ID,
    items: conversationalInput().items,
    candidateSuggestions: [relationshipSuggestion],
  };
}

function relationshipContext(): AiInvocationContext {
  return {
    ...interactionContext(),
    action: 'relationship.create',
  };
}

class MemoryAiExecutionStore implements AiExecutionStore {
  readonly records: AiExecutionRecord[] = [];
  appendFailure: Error | null = null;

  constructor(
    private readonly allowedByOrganization: ReadonlyMap<string, ReadonlyArray<AiProviderKind>>,
  ) {}

  async append(input: AiExecutionRecordInput): Promise<AiExecutionRecord> {
    if (this.appendFailure !== null) {
      throw this.appendFailure;
    }
    const record = AiExecutionRecordSchema.parse({
      ...input,
      id:
        input.id ?? `0190f000-0000-7000-8000-${String(this.records.length + 1).padStart(12, '0')}`,
      occurredAt: new Date('2026-08-16T00:00:00.000Z'),
    });
    this.records.push(record);
    return record;
  }

  async getAllowedProviderKinds(
    organizationId: string,
    _task: AiTask,
  ): Promise<ReadonlyArray<AiProviderKind>> {
    return this.allowedByOrganization.get(organizationId) ?? [];
  }
}

function gateway(
  store: AiExecutionStore,
  assistantProvider: TailoringAssistantProvider,
  extractionProvider: OracleExtractionProvider = new FakeOracleExtractionProvider(),
): AiProviderGateway {
  return new AiProviderGateway(store, assistantProvider, extractionProvider);
}

describe('M3.1: provider gateway and execution records', () => {
  it('captures provider/model/engine, prompt version, token usage, cost, and safe citations', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['openai'] as const]]));
    const provider: TailoringAssistantProvider = {
      kind: 'openai',
      model: 'synthetic-model',
      engine: 'synthetic-responses',
      propose: vi.fn().mockResolvedValue({
        output: tailoringProposal(),
        outputState: 'PARSED',
        tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        cost: { currency: 'USD', amount: '0.001' },
      }),
      askFocusedQuestion: vi.fn(),
      answerConversation: vi.fn(),
      draftDecision: vi.fn(),
      suggestRelationships: vi.fn(),
    };

    await expect(
      gateway(store, provider).proposeTailoring(tailoringContext(), tailoringInput()),
    ).resolves.toEqual(tailoringProposal());

    expect(store.records).toHaveLength(1);
    expect(store.records[0]).toMatchObject({
      task: 'TAILORING_PROPOSAL',
      providerKind: 'openai',
      model: 'synthetic-model',
      engine: 'synthetic-responses',
      promptTemplateVersion: 'tailoring-assist/v2',
      outcome: 'SUCCEEDED',
      tokenUsage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      cost: { currency: 'USD', amount: '0.001' },
      assistantRunId: RUN_ID,
    });
    expect(store.records[0]?.inputReference.inputSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(store.records[0]?.citations).toEqual([
      {
        sourceKind: 'REQUIREMENT',
        sourceId: REQUIREMENT_ID,
        sourceTag: 'SYN-M3-1',
        locator: '1.1',
      },
    ]);
  });

  it('swaps provider implementations without changing the task call site', async () => {
    async function invoke(ai: AiProviderGateway) {
      return ai.proposeTailoring(tailoringContext(), tailoringInput());
    }

    const firstStore = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const secondStore = new MemoryAiExecutionStore(
      new Map([[ORGANIZATION_ID, ['openai'] as const]]),
    );
    const fake = new FakeTailoringAssistantProvider(tailoringProposal());
    const alternate: TailoringAssistantProvider = {
      kind: 'openai',
      model: 'alternate-model',
      engine: 'alternate-engine',
      propose: vi.fn().mockResolvedValue({
        output: tailoringProposal(),
        outputState: 'PARSED',
        tokenUsage: null,
        cost: null,
      }),
      askFocusedQuestion: vi.fn(),
      answerConversation: vi.fn(),
      draftDecision: vi.fn(),
      suggestRelationships: vi.fn(),
    };

    await expect(invoke(gateway(firstStore, fake))).resolves.toEqual(tailoringProposal());
    await expect(invoke(gateway(secondStore, alternate))).resolves.toEqual(tailoringProposal());
    expect(firstStore.records[0]?.providerKind).toBe('fake');
    expect(secondStore.records[0]?.providerKind).toBe('openai');
  });

  it('fails closed before network I/O for missing, mismatched, or cross-tenant allowlists', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['oracle'] as const]]));
    const provider = new FakeTailoringAssistantProvider(tailoringProposal());
    const ai = gateway(store, provider);

    await expect(ai.proposeTailoring(tailoringContext(), tailoringInput())).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      ai.proposeTailoring(tailoringContext(OTHER_ORGANIZATION_ID), tailoringInput()),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(provider.calls).toEqual([]);
    expect(store.records).toEqual([]);
  });

  it('rejects a provider input from another tenant before policy lookup or network I/O', async () => {
    const store = new MemoryAiExecutionStore(new Map([[OTHER_ORGANIZATION_ID, ['fake'] as const]]));
    const provider = new FakeTailoringAssistantProvider(tailoringProposal());

    await expect(
      gateway(store, provider).proposeTailoring(
        tailoringContext(OTHER_ORGANIZATION_ID),
        tailoringInput(),
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(provider.calls).toEqual([]);
    expect(store.records).toEqual([]);
  });

  it('records only classified provider failure details and never raw diagnostics', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const secret = 'sk-not-a-real-secret-but-must-never-persist';
    const provider = new FakeTailoringAssistantProvider(() => {
      throw new TailoringAssistantProviderError('MODEL_UNAVAILABLE', secret);
    });

    await expect(
      gateway(store, provider).proposeTailoring(tailoringContext(), tailoringInput()),
    ).rejects.toBeInstanceOf(AiProviderCallError);
    expect(store.records[0]).toMatchObject({
      outcome: 'FAILED_PROVIDER',
      failureCode: 'MODEL_UNAVAILABLE',
      limitations: 'The model provider was unavailable.',
    });
    expect(JSON.stringify(store.records)).not.toContain(secret);
  });

  it('records domain-rejected adjudication output as failed without persisting unsafe citations', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['openai'] as const]]));
    const secret = 'sk-synthetic-sensitive-citation-value';
    const output = {
      renderedMessage: 'Review the synthetic requirement context.',
      focusedQuestion: 'Which synthetic condition should govern the review?',
      citedSupportingSourceText: [
        {
          sourceKind: 'REQUIREMENT' as const,
          sourceId: REQUIREMENT_ID,
          sourceTag: secret,
          locator: null,
          quotedText: 'The synthetic assembly shall retain its fictional identifier.',
        },
      ],
      assumptions: [],
      uncertainty: null,
    };
    const provider: TailoringAssistantProvider = {
      kind: 'openai',
      model: 'synthetic-model',
      engine: 'synthetic-responses',
      propose: vi.fn(),
      askFocusedQuestion: vi.fn().mockResolvedValue({
        output,
        outputState: 'PARSED',
        tokenUsage: null,
        cost: null,
      }),
      answerConversation: vi.fn(),
      draftDecision: vi.fn(),
      suggestRelationships: vi.fn(),
    };

    await expect(
      gateway(store, provider).askAdjudicationQuestion(
        tailoringContext(),
        { organizationId: ORGANIZATION_ID } as AdjudicationAdvisorQuestionInput,
        () => false,
      ),
    ).resolves.toEqual(output);
    expect(store.records[0]).toMatchObject({
      outcome: 'FAILED_MALFORMED_OUTPUT',
      failureCode: 'DOMAIN_REJECTED_OUTPUT',
      citations: [],
    });
    expect(JSON.stringify(store.records)).not.toContain(secret);
  });

  it('fails closed when the immutable ledger cannot record a completed provider call', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    store.appendFailure = new Error('synthetic database failure');
    const provider = new FakeTailoringAssistantProvider(tailoringProposal());

    await expect(
      gateway(store, provider).proposeTailoring(tailoringContext(), tailoringInput()),
    ).rejects.toBeInstanceOf(AiExecutionLedgerError);
    expect(provider.calls).toHaveLength(1);
  });

  it.each([
    [(): unknown => ({ not: 'a proposal' }), 'FAILED_MALFORMED_OUTPUT'],
    [(): unknown => undefined, 'FAILED_EMPTY_OUTPUT'],
  ] as const)(
    'classifies invalid provider output without persisting it',
    async (output, outcome) => {
      const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
      const provider = new FakeTailoringAssistantProvider(output);

      await gateway(store, provider).proposeTailoring(tailoringContext(), tailoringInput());
      expect(store.records[0]?.outcome).toBe(outcome);
      expect(JSON.stringify(store.records)).not.toContain('a proposal');
    },
  );

  it('records a cyclic malformed output without hashing or persisting the raw value', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const output: Record<string, unknown> = { not: 'a proposal' };
    output['cycle'] = output;
    const provider = new FakeTailoringAssistantProvider(output);

    await expect(
      gateway(store, provider).proposeTailoring(tailoringContext(), tailoringInput()),
    ).resolves.toBe(output);
    expect(store.records[0]).toMatchObject({
      outcome: 'FAILED_MALFORMED_OUTPUT',
      outputHash: null,
      failureCode: 'MALFORMED_OUTPUT',
    });
  });

  it('records a safe failure when output classification itself throws', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const output = Object.defineProperty({}, 'proposedApplicability', {
      enumerable: true,
      get: () => {
        throw new Error('synthetic hostile getter');
      },
    });
    const provider = new FakeTailoringAssistantProvider(output);

    await expect(
      gateway(store, provider).proposeTailoring(tailoringContext(), tailoringInput()),
    ).rejects.toThrow('synthetic hostile getter');
    expect(store.records[0]).toMatchObject({
      outcome: 'FAILED_MALFORMED_OUTPUT',
      failureCode: 'OUTPUT_CLASSIFICATION_FAILED',
      limitations: 'The provider output could not be safely classified.',
    });
  });

  it('routes every Oracle operation through the same immutable ledger boundary', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const oracle = new FakeOracleExtractionProvider();
    const ai = gateway(store, new FakeTailoringAssistantProvider(), oracle);
    const context: AiInvocationContext = {
      principal: principal(),
      action: 'tailoring.extraction.request',
      inputReference: { extractionRunId: RUN_ID, documentRevisionId: REVISION_ID },
      retrievalScope: { kind: 'DOCUMENT_REVISION', documentRevisionId: REVISION_ID },
    };
    const submitted = await ai.submitExtraction(context, {
      extractionRunId: RUN_ID,
      organizationId: ORGANIZATION_ID,
      documentRevisionId: REVISION_ID,
      originalSourceFileSha256: 'a'.repeat(64),
      canonicalContentSha256: 'b'.repeat(64),
      canonicalText: 'Synthetic public text.',
      rulePack: { name: 'synthetic', version: '1', digest: 'c'.repeat(64) },
      analysisOptions: {},
      contractVersion: 'v1',
      jobType: 'SYNTHETIC',
    });
    const ref = {
      organizationId: ORGANIZATION_ID,
      externalJobId: submitted.externalJobId,
    };
    await ai.getExtractionStatus(context, ref, 'v1');
    await ai.getExtractionStatus(context, ref, 'v1');
    await ai.getExtractionStatus(context, ref, 'v1');
    await ai.fetchExtractionResult(context, ref, 'v1');
    await ai.cancelExtraction(context, ref, 'v1');

    expect(new Set(store.records.map((record) => record.task))).toEqual(
      new Set([
        'ORACLE_EXTRACTION_SUBMIT',
        'ORACLE_EXTRACTION_STATUS',
        'ORACLE_EXTRACTION_RESULT',
        'ORACLE_EXTRACTION_CANCEL',
      ]),
    );
    expect(store.records.every((record) => record.extractionRunId === RUN_ID)).toBe(true);
  });

  it('records a grounded conversational answer against its immutable interaction run', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const output = {
      claims: [
        {
          category: 'AUTHORITATIVE_FACT',
          text: 'The synthetic work remains open.',
          citations: [retrievalCitation],
        },
      ],
      citations: [retrievalCitation],
    };
    const provider = new FakeTailoringAssistantProvider({ conversationalAnswer: output });

    await expect(
      gateway(store, provider).answerConversation(interactionContext(), conversationalInput()),
    ).resolves.toMatchObject({ value: output });
    expect(store.records[0]).toMatchObject({
      task: 'CONVERSATIONAL_ANSWER',
      outcome: 'SUCCEEDED',
      aiInteractionRunId: INTERACTION_RUN_ID,
      correlationId: INTERACTION_RUN_ID,
      assistantRunId: null,
      extractionRunId: null,
    });
    expect(store.records[0]?.citations).toEqual([
      {
        sourceKind: 'WORK_ITEM',
        sourceId: WORK_ID,
        sourceTag: null,
        locator: WORK_REVISION_ID,
      },
    ]);
  });

  it('rejects a provider citation outside the pre-authorized retrieval envelope', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const foreignCitation = {
      ...retrievalCitation,
      recordId: '0190f000-0000-7000-8000-000000000099',
    };
    const provider = new FakeTailoringAssistantProvider({
      conversationalAnswer: {
        claims: [
          {
            category: 'AI_INFERENCE',
            text: 'A foreign synthetic inference.',
            citations: [foreignCitation],
          },
        ],
        citations: [foreignCitation],
      },
    });

    await expect(
      gateway(store, provider).answerConversation(interactionContext(), conversationalInput()),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(store.records[0]).toMatchObject({
      outcome: 'FAILED_MALFORMED_OUTPUT',
      failureCode: 'DOMAIN_REJECTED_OUTPUT',
      citations: [],
    });
  });

  it('rejects any provider attempt to mark a decision draft authoritative', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const provider = new FakeTailoringAssistantProvider({
      decisionDraft: {
        authoritative: true,
        question: 'Which synthetic route?',
        context: null,
        constraints: null,
        selectedOption: 'Route A',
        rationale: 'Synthetic rationale.',
        evidenceSummary: null,
        dissentOrUncertainty: null,
        reconsiderationTrigger: null,
        alternatives: [{ label: 'Route A', description: null, selected: true }],
        citations: [retrievalCitation],
      },
    });

    await expect(
      gateway(store, provider).draftDecision(interactionContext(), decisionDraftInput()),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(store.records[0]).toMatchObject({
      task: 'DECISION_DRAFT_PROPOSAL',
      outcome: 'FAILED_MALFORMED_OUTPUT',
    });
  });

  it('records an authorized relationship suggestion subset', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const provider = new FakeTailoringAssistantProvider({
      relationshipSuggestion: {
        authoritative: false,
        suggestions: [relationshipSuggestion],
      },
    });

    await expect(
      gateway(store, provider).suggestRelationships(
        relationshipContext(),
        relationshipSuggestionInput(),
      ),
    ).resolves.toMatchObject({
      value: { authoritative: false, suggestions: [relationshipSuggestion] },
    });
    expect(store.records[0]).toMatchObject({
      task: 'RELATIONSHIP_SUGGESTION',
      outcome: 'SUCCEEDED',
      aiInteractionRunId: INTERACTION_RUN_ID,
    });
  });

  it('rejects invented and malformed relationship suggestion output', async () => {
    const inventedStore = new MemoryAiExecutionStore(
      new Map([[ORGANIZATION_ID, ['fake'] as const]]),
    );
    const invented = {
      ...relationshipSuggestion,
      target: {
        ...relationshipSuggestion.target,
        objectId: '0190f000-0000-7000-8000-000000000099',
      },
    };
    const inventedProvider = new FakeTailoringAssistantProvider({
      relationshipSuggestion: { authoritative: false, suggestions: [invented] },
    });

    await expect(
      gateway(inventedStore, inventedProvider).suggestRelationships(
        relationshipContext(),
        relationshipSuggestionInput(),
      ),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(inventedStore.records[0]).toMatchObject({
      outcome: 'FAILED_MALFORMED_OUTPUT',
      failureCode: 'DOMAIN_REJECTED_OUTPUT',
    });

    const malformedStore = new MemoryAiExecutionStore(
      new Map([[ORGANIZATION_ID, ['fake'] as const]]),
    );
    const malformedProvider = new FakeTailoringAssistantProvider({
      relationshipSuggestion: { authoritative: true, suggestions: [] },
    });
    await expect(
      gateway(malformedStore, malformedProvider).suggestRelationships(
        relationshipContext(),
        relationshipSuggestionInput(),
      ),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(malformedStore.records[0]).toMatchObject({
      outcome: 'FAILED_MALFORMED_OUTPUT',
      failureCode: 'DOMAIN_REJECTED_OUTPUT',
    });
  });

  it('records empty relationship suggestion output as a transport failure', async () => {
    const store = new MemoryAiExecutionStore(new Map([[ORGANIZATION_ID, ['fake'] as const]]));
    const provider = new FakeTailoringAssistantProvider({
      relationshipSuggestion: () => undefined,
    });

    await expect(
      gateway(store, provider).suggestRelationships(
        relationshipContext(),
        relationshipSuggestionInput(),
      ),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(store.records[0]).toMatchObject({
      outcome: 'FAILED_EMPTY_OUTPUT',
      failureCode: 'EMPTY_OUTPUT',
    });
  });
});
