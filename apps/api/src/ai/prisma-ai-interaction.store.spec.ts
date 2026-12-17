// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AiExecutionRecord,
  ConversationalProviderAnswer,
  DecisionDraftPayload,
  RelationshipSuggestionPayload,
  RetrievalCitation,
  SuggestionCitation,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../infrastructure/database/prisma.service';
import { canonicalJsonSha256 } from './ai-json';
import { PrismaAiInteractionStore } from './prisma-ai-interaction.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const SESSION_ID = '0190f000-0000-7000-8000-000000000003';
const RUN_ID = '0190f000-0000-7000-8000-000000000004';
const EXECUTION_ID = '0190f000-0000-7000-8000-000000000005';
const PROPOSAL_ID = '0190f000-0000-7000-8000-000000000006';
const WORK_ID = '0190f000-0000-7000-8000-000000000007';
const TARGET_WORK_ID = '0190f000-0000-7000-8000-00000000000a';
const REVISION_ID = '0190f000-0000-7000-8000-000000000008';
const PROJECT_ID = '0190f000-0000-7000-8000-000000000009';
const AUTHORITY_ID = '0190f000-0000-7000-8000-000000000010';
const timestamp = new Date('2026-08-16T12:00:00.000Z');

const citation: RetrievalCitation = {
  recordKind: 'WORK_ITEM',
  recordId: WORK_ID,
  revisionId: REVISION_ID,
};

const relationshipPayload: RelationshipSuggestionPayload = {
  kind: 'DUPLICATE_WORK',
  relationshipType: 'RELATES_TO',
  source: { objectType: 'WorkItem', objectId: WORK_ID, revision: null },
  target: { objectType: 'WorkItem', objectId: TARGET_WORK_ID, revision: null },
  rationale: 'Synthetic work items overlap.',
  confidence: 0.8,
};

const suggestionCitations: SuggestionCitation[] = [
  { recordKind: 'WORK_ITEM', recordId: WORK_ID, revisionId: REVISION_ID },
  {
    recordKind: 'WORK_ITEM',
    recordId: TARGET_WORK_ID,
    revisionId: '0190f000-0000-7000-8000-00000000000b',
  },
];

const answer: ConversationalProviderAnswer = {
  claims: [
    {
      category: 'AUTHORITATIVE_FACT',
      text: 'The synthetic work record remains open.',
      citations: [citation],
    },
  ],
  citations: [citation],
};

const payload: DecisionDraftPayload = {
  question: 'Which synthetic route should be used?',
  context: null,
  constraints: null,
  selectedOption: 'Route A',
  rationale: 'The authorized synthetic work supports Route A.',
  evidenceSummary: null,
  dissentOrUncertainty: 'Human acceptance is required.',
  reconsiderationTrigger: null,
  alternatives: [{ label: 'Route A', description: null, selected: true }],
  projectId: PROJECT_ID,
  decisionOwnerPersonId: PERSON_ID,
  decisionAuthorityPersonId: AUTHORITY_ID,
  decisionDate: timestamp.toISOString(),
  reviewDate: null,
  consultedPersonIds: [],
};

function execution(task: AiExecutionRecord['task'], outputHash: string): AiExecutionRecord {
  return {
    id: EXECUTION_ID,
    organizationId: ORGANIZATION_ID,
    occurredAt: timestamp,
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
    policyContext: { action: 'search.read', roles: ['ENGINEER'] },
    outputHash,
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

function storedProposal(overrides: Record<string, unknown> = {}) {
  return {
    id: PROPOSAL_ID,
    organizationId: ORGANIZATION_ID,
    aiInteractionRunId: RUN_ID,
    aiExecutionRecordId: EXECUTION_ID,
    kind: 'DECISION_RECORD_DRAFT',
    payload,
    payloadSha256: canonicalJsonSha256(payload),
    providerOutputSha256: 'b'.repeat(64),
    citations: [citation],
    createdAt: timestamp,
    executionRecord: {
      aiInteractionRunId: RUN_ID,
      outcome: 'SUCCEEDED',
      outputHash: 'b'.repeat(64),
    },
    acceptedRevision: null,
    rejection: null,
    ...overrides,
  };
}

function storedRelationshipProposal(overrides: Record<string, unknown> = {}) {
  return {
    id: PROPOSAL_ID,
    organizationId: ORGANIZATION_ID,
    aiInteractionRunId: RUN_ID,
    aiExecutionRecordId: EXECUTION_ID,
    kind: 'RELATIONSHIP_SUGGESTION',
    payload: relationshipPayload,
    payloadSha256: canonicalJsonSha256(relationshipPayload),
    providerOutputSha256: 'b'.repeat(64),
    citations: suggestionCitations,
    createdAt: timestamp,
    executionRecord: {
      aiInteractionRunId: RUN_ID,
      outcome: 'SUCCEEDED',
      outputHash: 'b'.repeat(64),
    },
    acceptedRevision: null,
    acceptedRelationship: null,
    rejection: null,
    ...overrides,
  };
}

describe('PrismaAiInteractionStore', () => {
  it('creates an immutable interaction run with a validated input hash', async () => {
    const create = vi.fn().mockResolvedValue({
      id: RUN_ID,
      organizationId: ORGANIZATION_ID,
      kind: 'CONVERSATIONAL_ANSWER',
      actorPersonId: PERSON_ID,
      actorSessionId: SESSION_ID,
      queryClass: 'GENERAL_RETRIEVAL',
      retrievalScope: { kind: 'ORGANIZATION' },
      inputSha256: 'a'.repeat(64),
      requestedAt: timestamp,
    });
    const store = new PrismaAiInteractionStore({
      aiInteractionRun: { create },
    } as unknown as PrismaService);

    await expect(
      store.createRun({
        organizationId: ORGANIZATION_ID,
        kind: 'CONVERSATIONAL_ANSWER',
        actorPersonId: PERSON_ID,
        actorSessionId: SESSION_ID,
        queryClass: 'GENERAL_RETRIEVAL',
        retrievalScope: { kind: 'ORGANIZATION' },
        inputSha256: 'a'.repeat(64),
      }),
    ).resolves.toMatchObject({ id: RUN_ID, retrievalScope: { kind: 'ORGANIZATION' } });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rejects an interaction run with a malformed input hash', async () => {
    const create = vi.fn();
    const store = new PrismaAiInteractionStore({
      aiInteractionRun: { create },
    } as unknown as PrismaService);

    await expect(
      store.createRun({
        organizationId: ORGANIZATION_ID,
        kind: 'CONVERSATIONAL_ANSWER',
        actorPersonId: PERSON_ID,
        actorSessionId: SESSION_ID,
        queryClass: 'GENERAL_RETRIEVAL',
        retrievalScope: { kind: 'ORGANIZATION' },
        inputSha256: 'not-a-hash',
      }),
    ).rejects.toThrow('input hash is invalid');
    expect(create).not.toHaveBeenCalled();
  });

  it('persists a conversational result only when the execution output hash matches', async () => {
    const create = vi.fn();
    const store = new PrismaAiInteractionStore({
      aiInteractionResult: { create },
    } as unknown as PrismaService);
    const outputHash = canonicalJsonSha256(answer);

    await store.recordAnswer({
      organizationId: ORGANIZATION_ID,
      aiInteractionRunId: RUN_ID,
      execution: execution('CONVERSATIONAL_ANSWER', outputHash),
      output: answer,
      citations: [citation],
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ outputSha256: outputHash }) }),
    );

    await expect(
      store.recordAnswer({
        organizationId: ORGANIZATION_ID,
        aiInteractionRunId: RUN_ID,
        execution: execution('CONVERSATIONAL_ANSWER', 'f'.repeat(64)),
        output: answer,
        citations: [citation],
      }),
    ).rejects.toThrow('does not match');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('stores decision content as a proposal instead of a decision revision', async () => {
    const create = vi
      .fn()
      .mockImplementation(({ data }) =>
        Promise.resolve({ ...data, id: PROPOSAL_ID, createdAt: timestamp }),
      );
    const store = new PrismaAiInteractionStore({
      aiDraftProposal: { create },
    } as unknown as PrismaService);

    await expect(
      store.recordDecisionProposal({
        organizationId: ORGANIZATION_ID,
        aiInteractionRunId: RUN_ID,
        execution: execution('DECISION_DRAFT_PROPOSAL', 'b'.repeat(64)),
        payload,
        providerOutputSha256: 'b'.repeat(64),
        citations: [citation],
      }),
    ).resolves.toMatchObject({
      id: PROPOSAL_ID,
      aiExecutionRecordId: EXECUTION_ID,
      payload,
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ kind: 'DECISION_RECORD_DRAFT' }),
      }),
    );
  });

  it('persists relationship proposal batches in one transaction', async () => {
    const create = vi
      .fn()
      .mockImplementation(({ data }) =>
        Promise.resolve({ ...data, id: PROPOSAL_ID, createdAt: timestamp }),
      );
    const transaction = vi.fn(async (callback: (client: unknown) => Promise<unknown>) =>
      callback({ aiDraftProposal: { create } }),
    );
    const store = new PrismaAiInteractionStore({
      $transaction: transaction,
    } as unknown as PrismaService);

    await expect(
      store.recordRelationshipProposals({
        organizationId: ORGANIZATION_ID,
        aiInteractionRunId: RUN_ID,
        execution: execution('RELATIONSHIP_SUGGESTION', 'b'.repeat(64)),
        proposals: [{ payload: relationshipPayload, citations: suggestionCitations }],
        providerOutputSha256: 'b'.repeat(64),
      }),
    ).resolves.toHaveLength(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate relationship proposals before opening a transaction', async () => {
    const transaction = vi.fn();
    const store = new PrismaAiInteractionStore({
      $transaction: transaction,
    } as unknown as PrismaService);

    await expect(
      store.recordRelationshipProposals({
        organizationId: ORGANIZATION_ID,
        aiInteractionRunId: RUN_ID,
        execution: execution('RELATIONSHIP_SUGGESTION', 'b'.repeat(64)),
        proposals: [
          { payload: relationshipPayload, citations: suggestionCitations },
          { payload: relationshipPayload, citations: suggestionCitations },
        ],
        providerOutputSha256: 'b'.repeat(64),
      }),
    ).rejects.toThrow('must be unique');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('locks a tenant-scoped proposal before recording human rejection', async () => {
    const rejectionCreate = vi.fn().mockResolvedValue({ rejectedAt: timestamp });
    const transaction = {
      $queryRaw: vi
        .fn()
        .mockResolvedValue([
          { acceptedRevisionId: null, acceptedRelationshipId: null, rejectionId: null },
        ]),
      aiDraftProposalRejection: { create: rejectionCreate },
    };
    const store = new PrismaAiInteractionStore({
      $transaction: vi.fn(async (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    } as unknown as PrismaService);

    await expect(
      store.rejectDecisionProposal({
        organizationId: ORGANIZATION_ID,
        proposalId: PROPOSAL_ID,
        rejectedByPersonId: PERSON_ID,
        rejectedBySessionId: SESSION_ID,
        reason: 'Synthetic human rejection.',
      }),
    ).resolves.toEqual({ status: 'REJECTED', proposalId: PROPOSAL_ID, rejectedAt: timestamp });
    expect(transaction.$queryRaw.mock.calls[0]?.[0].strings.join(' ')).toContain(
      'FOR UPDATE OF proposal',
    );
    expect(rejectionCreate).toHaveBeenCalledTimes(1);
  });

  it('never returns an accepted or rejected proposal for acceptance', async () => {
    const store = new PrismaAiInteractionStore({
      aiDraftProposal: {
        findFirst: vi.fn().mockResolvedValue({
          acceptedRevision: { id: REVISION_ID },
          rejection: null,
        }),
      },
    } as unknown as PrismaService);

    await expect(store.loadDecisionProposal(ORGANIZATION_ID, PROPOSAL_ID)).rejects.toThrow(
      'already has a human disposition',
    );

    const rejectedStore = new PrismaAiInteractionStore({
      aiDraftProposal: {
        findFirst: vi.fn().mockResolvedValue(
          storedProposal({
            rejection: { id: '0190f000-0000-7000-8000-000000000011' },
          }),
        ),
      },
    } as unknown as PrismaService);
    await expect(rejectedStore.loadDecisionProposal(ORGANIZATION_ID, PROPOSAL_ID)).rejects.toThrow(
      'already has a human disposition',
    );
  });

  it('returns only a proposal with exact immutable execution provenance', async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(storedProposal())
      .mockResolvedValueOnce(storedProposal({ payloadSha256: 'c'.repeat(64) }))
      .mockResolvedValueOnce(
        storedProposal({
          executionRecord: {
            aiInteractionRunId: '0190f000-0000-7000-8000-000000000012',
            outcome: 'SUCCEEDED',
            outputHash: 'b'.repeat(64),
          },
        }),
      )
      .mockResolvedValueOnce(
        storedProposal({
          executionRecord: {
            aiInteractionRunId: RUN_ID,
            outcome: 'FAILED_PROVIDER',
            outputHash: 'b'.repeat(64),
          },
        }),
      )
      .mockResolvedValueOnce(
        storedProposal({
          executionRecord: {
            aiInteractionRunId: RUN_ID,
            outcome: 'SUCCEEDED',
            outputHash: 'd'.repeat(64),
          },
        }),
      )
      .mockResolvedValueOnce(storedProposal({ citations: { malformed: true } }));
    const store = new PrismaAiInteractionStore({
      aiDraftProposal: { findFirst },
    } as unknown as PrismaService);

    await expect(store.loadDecisionProposal(ORGANIZATION_ID, PROPOSAL_ID)).resolves.toBeNull();
    await expect(store.loadDecisionProposal(ORGANIZATION_ID, PROPOSAL_ID)).resolves.toMatchObject({
      id: PROPOSAL_ID,
      payload,
      citations: [citation],
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(store.loadDecisionProposal(ORGANIZATION_ID, PROPOSAL_ID)).rejects.toThrow(
        'provenance is inconsistent',
      );
    }
    await expect(store.loadDecisionProposal(ORGANIZATION_ID, PROPOSAL_ID)).rejects.toThrow(
      'citations are malformed',
    );
  });

  it('loads only an undisposed relationship proposal with exact provenance', async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(
        storedRelationshipProposal({ acceptedRelationship: { id: 'accepted' } }),
      )
      .mockResolvedValueOnce(storedRelationshipProposal({ acceptedRevision: { id: 'accepted' } }))
      .mockResolvedValueOnce(storedRelationshipProposal({ rejection: { id: 'rejected' } }))
      .mockResolvedValueOnce(storedRelationshipProposal())
      .mockResolvedValueOnce(storedRelationshipProposal({ payloadSha256: 'c'.repeat(64) }))
      .mockResolvedValueOnce(
        storedRelationshipProposal({
          executionRecord: {
            aiInteractionRunId: '0190f000-0000-7000-8000-000000000012',
            outcome: 'SUCCEEDED',
            outputHash: 'b'.repeat(64),
          },
        }),
      )
      .mockResolvedValueOnce(
        storedRelationshipProposal({
          executionRecord: {
            aiInteractionRunId: RUN_ID,
            outcome: 'FAILED_PROVIDER',
            outputHash: 'b'.repeat(64),
          },
        }),
      )
      .mockResolvedValueOnce(
        storedRelationshipProposal({
          executionRecord: {
            aiInteractionRunId: RUN_ID,
            outcome: 'SUCCEEDED',
            outputHash: 'c'.repeat(64),
          },
        }),
      )
      .mockResolvedValueOnce(storedRelationshipProposal({ citations: { malformed: true } }));
    const store = new PrismaAiInteractionStore({
      aiDraftProposal: { findFirst },
    } as unknown as PrismaService);

    await expect(store.loadRelationshipProposal(ORGANIZATION_ID, PROPOSAL_ID)).resolves.toBeNull();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(store.loadRelationshipProposal(ORGANIZATION_ID, PROPOSAL_ID)).rejects.toThrow(
        'already has a human disposition',
      );
    }
    await expect(
      store.loadRelationshipProposal(ORGANIZATION_ID, PROPOSAL_ID),
    ).resolves.toMatchObject({
      id: PROPOSAL_ID,
      payload: relationshipPayload,
      citations: suggestionCitations,
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(store.loadRelationshipProposal(ORGANIZATION_ID, PROPOSAL_ID)).rejects.toThrow(
        'provenance is inconsistent',
      );
    }
    await expect(store.loadRelationshipProposal(ORGANIZATION_ID, PROPOSAL_ID)).rejects.toThrow(
      'citations are malformed',
    );
  });

  it('maps missing and already-disposed proposal locks without writing a rejection', async () => {
    const rejectionCreate = vi.fn();
    const transaction = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ acceptedRevisionId: REVISION_ID, rejectionId: null }])
        .mockResolvedValueOnce([
          {
            acceptedRevisionId: null,
            rejectionId: '0190f000-0000-7000-8000-000000000011',
          },
        ]),
      aiDraftProposalRejection: { create: rejectionCreate },
    };
    const store = new PrismaAiInteractionStore({
      $transaction: vi.fn(async (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    } as unknown as PrismaService);
    const request = {
      organizationId: ORGANIZATION_ID,
      proposalId: PROPOSAL_ID,
      rejectedByPersonId: PERSON_ID,
      rejectedBySessionId: SESSION_ID,
      reason: 'Synthetic human rejection.',
    };

    await expect(store.rejectDecisionProposal(request)).resolves.toEqual({ status: 'NOT_FOUND' });
    await expect(store.rejectDecisionProposal(request)).resolves.toEqual({
      status: 'VERSION_CONFLICT',
    });
    await expect(store.rejectDecisionProposal(request)).resolves.toEqual({
      status: 'VERSION_CONFLICT',
    });
    expect(rejectionCreate).not.toHaveBeenCalled();
  });

  it('normalizes a concurrent database rejection guard into a version conflict', async () => {
    const transaction = vi
      .fn()
      .mockRejectedValue(new Error('AiDraftProposal rejection is invalid or already accepted'));
    const store = new PrismaAiInteractionStore({
      $transaction: transaction,
    } as unknown as PrismaService);

    await expect(
      store.rejectRelationshipProposal({
        organizationId: ORGANIZATION_ID,
        proposalId: PROPOSAL_ID,
        rejectedByPersonId: PERSON_ID,
        rejectedBySessionId: SESSION_ID,
        reason: 'Synthetic concurrent rejection.',
      }),
    ).resolves.toEqual({ status: 'VERSION_CONFLICT' });
  });
});
