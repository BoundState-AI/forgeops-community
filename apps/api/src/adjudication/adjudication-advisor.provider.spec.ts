// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  AdjudicationAdvisorProposalInput,
  AdjudicationAdvisorQuestionInput,
} from '@forgeops/shared';
import {
  DEFAULT_TAILORING_ASSISTANT_TIMEOUT_MS,
  FakeTailoringAssistantProvider,
  OpenAITailoringAssistantProvider,
  TERRA_HIGH_MODEL,
  TERRA_HIGH_REASONING_LEVEL,
  tailoringAssistantTimeoutMsFromEnvironment,
} from '../tailoring/tailoring-assistant.provider';

async function outputOf(execution: Promise<{ output: unknown }>): Promise<unknown> {
  return (await execution).output;
}

const ORG = '0190f000-0000-7000-8000-000000000001';
const PROGRAM = '0190f000-0000-7000-8000-000000000002';
const PROJECT = '0190f000-0000-7000-8000-000000000003';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000004';
const SESSION = '0190f000-0000-7000-8000-000000000005';
const REQUIREMENT = '0190f000-0000-7000-8000-000000000006';
const PACK = '0190f000-0000-7000-8000-000000000007';
const PACK_REVISION = '0190f000-0000-7000-8000-000000000008';
const SCHEME = '0190f000-0000-7000-8000-000000000009';
const DOCUMENT_REVISION = '0190f000-0000-7000-8000-000000000010';
const ACTOR = '0190f000-0000-7000-8000-000000000011';
const AT = '2026-08-07T12:00:00.000Z';

function questionInput(): AdjudicationAdvisorQuestionInput {
  return {
    operation: 'ASK_FOCUSED_QUESTION',
    organizationId: ORG,
    programId: PROGRAM,
    projectId: PROJECT,
    adjudicationSessionId: SESSION,
    requirementSetId: REQUIREMENT_SET,
    sourceRequirementId: REQUIREMENT,
    engagementPackRevision: {
      id: PACK_REVISION,
      organizationId: ORG,
      engagementPackId: PACK,
      revision: 1,
      configuration: {
        tailoringSchemeId: SCHEME,
        sourceRequirementIds: [REQUIREMENT],
        terminology: { disposition: 'Disposition' },
        readinessMappings: [
          {
            id: 'ready',
            label: 'Ready',
            definition: 'Implementation, verification, and evidence are complete.',
            implementationFacts: ['IMPLEMENTED'],
            verificationFacts: ['VERIFIED'],
            evidenceFacts: ['ACCEPTED'],
            requiresLifecycleTrigger: false,
            requiresOpenAction: false,
          },
        ],
        responsibilityRoleNames: ['Synthetic quality authority'],
        outputTemplateId: null,
      },
      contentSha256: 'a'.repeat(64),
      supersedesEngagementPackRevisionId: null,
      createdByPersonId: ACTOR,
      createdAt: AT,
    },
    requirement: {
      id: REQUIREMENT,
      organizationId: ORG,
      documentRevisionId: DOCUMENT_REVISION,
      sourceTag: 'SYN-T2-003',
      verbatimText: 'The assembly shall retain the approved identifier.',
      sourceModality: 'shall',
      locator: { page: 2, section: '2.3', additional: {} },
      parentId: null,
      ordinal: 0,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: AT,
    },
    currentAssessment: null,
    tailoringScheme: {
      id: SCHEME,
      projectId: PROJECT,
      name: 'Synthetic scheme',
      description: null,
      codes: [
        {
          id: 'APPLY',
          label: 'Apply',
          definition: 'Apply as written.',
          requiresRationale: true,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: false,
        },
      ],
    },
    relevantClaims: [],
    linkedEvidenceSummaries: [],
    humanQuestion: null,
    additionalContext: null,
  };
}

function proposalInput(): AdjudicationAdvisorProposalInput {
  const {
    operation: _operation,
    humanQuestion: _humanQuestion,
    additionalContext: _additionalContext,
    ...context
  } = questionInput();
  void _operation;
  void _humanQuestion;
  void _additionalContext;

  return {
    ...context,
    operation: 'PROPOSE_AFTER_ANSWER',
    advisorQuestionTurnId: '0190f000-0000-7000-8000-000000000012',
    question: focusedQuestion(),
    advisorAnswerTurnId: '0190f000-0000-7000-8000-000000000013',
    answer: { answer: '  The assembly is in scope.\n' },
    additionalContext: null,
  };
}

function focusedQuestion(): AdjudicationAdvisorProposalInput['question'] {
  return {
    renderedMessage: 'Which approved scope basis establishes whether this requirement applies?',
    focusedQuestion: 'Which approved scope basis establishes whether this requirement applies?',
    citedSupportingSourceText: [requirementCitation()],
    assumptions: ['No approved scope basis was supplied.'],
    uncertainty: 'A human must confirm the scope basis.',
  };
}

function proposal() {
  return {
    authoritative: false,
    renderedMessage: 'The source requirement applies to the assembly, subject to human review.',
    proposedContractDisposition: {
      applicability: 'APPLICABLE',
      tailoringSchemeId: SCHEME,
      tailoringCodeId: 'APPLY',
      rationale: 'The source requirement applies to the assembly.',
      scopeBasisSessionClaimId: null,
      evidenceDocumentRevisionIds: [],
    },
    proposedExecutionReadiness: {
      implementationFact: 'IN_PROGRESS',
      verificationFact: 'PLANNED',
      evidenceFact: 'NOT_COLLECTED',
      lifecycleTrigger: null,
      openActionRecordIds: [],
      externalDependency: null,
      basisSessionClaimIds: [],
    },
    proposedResponsibilityAuthority: {
      obligatedActor: 'Engineering',
      performingOrganization: 'ForgeOps',
      decisionAuthority: 'Quality',
      supportingOrganization: null,
      externalDependency: null,
      confidence: 'ASSUMED',
      basisSessionClaimIds: [],
    },
    proposedWorkPackage: {
      title: 'Resolve approved identifier evidence',
      objective: 'Establish a human-reviewed basis for the source requirement.',
      ownerOrganization: 'ForgeOps',
      responsibleRole: 'Quality',
      affectedSourceRequirementIds: [REQUIREMENT],
      dependencyDescription: null,
      deliverable: 'A reviewed approved identifier record.',
      evidenceExpectation: 'The approved identifier record.',
      exitCriteria: 'A human has recorded the required facts.',
      gateOrApprovalPoint: null,
      authoritative: false,
    },
    proposedActions: [
      {
        workPackageId: null,
        sourceRequirementId: REQUIREMENT,
        title: 'Collect approved identifier evidence',
        description: 'Collect the approved identifier record for human review.',
        ownerOrganization: 'ForgeOps',
        responsibleRole: 'Quality',
        responsiblePersonId: null,
        priority: null,
        dueAt: null,
        lifecycleTrigger: null,
        deliverable: 'A reviewed approved identifier record.',
        objectiveExitCriteria: 'The identifier record is available for human review.',
        evidenceExpectation: 'The approved identifier record.',
        approvalAuthority: null,
        dependencyDescription: null,
        authoritative: false,
      },
    ],
    identifiedEvidenceNeeds: ['Approved identifier record.'],
    possibleGap: 'The approved identifier record has not been supplied.',
    proposedClosureAction: 'Collect and review the approved identifier record.',
    citedSupportingSourceText: [requirementCitation()],
    assumptions: ['The assembly is in project scope.'],
    uncertainty: null,
    confidence: 0.75,
  };
}

function requirementCitation() {
  return {
    sourceKind: 'REQUIREMENT' as const,
    sourceId: REQUIREMENT,
    sourceTag: 'SYN-T2-003',
    locator: null,
    quotedText: 'The assembly shall retain the approved identifier.',
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Adjudication advisor provider', () => {
  it('uses a bounded forty-five-second deadline by default', () => {
    expect(tailoringAssistantTimeoutMsFromEnvironment(undefined)).toBe(
      DEFAULT_TAILORING_ASSISTANT_TIMEOUT_MS,
    );
    expect(tailoringAssistantTimeoutMsFromEnvironment('60000')).toBe(60_000);
    expect(() => tailoringAssistantTimeoutMsFromEnvironment('999')).toThrow(
      /FORGEOPS_TAILORING_ASSISTANT_TIMEOUT_MS/,
    );
  });

  it('asks exactly through the Terra-high Responses API without provider-side storage', async () => {
    const expected = focusedQuestion();
    const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
    const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push([url, init]);
      return new Response(JSON.stringify({ output_text: JSON.stringify(expected) }), {
        status: 200,
      });
    }) as typeof fetch;
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl,
      'test-key-not-a-real-credential',
    );
    const input = questionInput();

    await expect(outputOf(provider.askFocusedQuestion(input))).resolves.toEqual(expected);

    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (call === undefined) {
      throw new Error('The provider did not make a focused-question request.');
    }
    const [url, init] = call;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init).toMatchObject({ method: 'POST' });
    expect(init?.headers).toEqual({
      Authorization: 'Bearer test-key-not-a-real-credential',
      'Content-Type': 'application/json',
    });
    const body = JSON.parse(init?.body as string) as {
      model: string;
      store: boolean;
      reasoning: { effort: string };
      input: Array<{ role: string; content: Array<{ type: string; text: string }> }>;
      text: {
        format: { type: string; name: string; strict: boolean; schema: Record<string, unknown> };
      };
    };
    expect(body.model).toBe(TERRA_HIGH_MODEL);
    expect(body.reasoning).toEqual({ effort: TERRA_HIGH_REASONING_LEVEL });
    expect(body.store).toBe(false);
    expect(body.input[0]).toEqual({
      role: 'developer',
      content: [
        {
          type: 'input_text',
          text: 'Produce grounded, non-authoritative adjudication advice only.',
        },
      ],
    });
    expect(body.input[1]?.content[0]?.text).toContain(JSON.stringify(input));
    expect(body.text.format).toMatchObject({
      type: 'json_schema',
      name: 'adjudication_advisor_focused_question',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: expect.arrayContaining(['renderedMessage', 'focusedQuestion']),
      },
    });
  });

  it('uses an independently strict schema for the post-answer proposal', async () => {
    const expected = proposal();
    const fetchImpl = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ output_text: JSON.stringify(expected) }), { status: 200 }),
    );
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(proposalInput()))).resolves.toEqual(expected);

    const call = fetchImpl.mock.calls[0];
    if (call === undefined) {
      throw new Error('The provider did not make a proposal request.');
    }
    const init = call[1] as RequestInit | undefined;
    const body = JSON.parse(init?.body as string) as {
      text: {
        format: { type: string; name: string; strict: boolean; schema: Record<string, unknown> };
      };
    };
    expect(body.text.format).toMatchObject({
      type: 'json_schema',
      name: 'adjudication_advisor_proposal',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: expect.arrayContaining([
          'authoritative',
          'renderedMessage',
          'proposedContractDisposition',
          'proposedExecutionReadiness',
          'proposedResponsibilityAuthority',
          'proposedActions',
        ]),
      },
    });
  });

  it('fails closed without an API key before a network call', async () => {
    const fetchImpl = vi.fn();
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      '   ',
    );

    await expect(provider.askFocusedQuestion(questionInput())).rejects.toMatchObject({
      name: 'TailoringAssistantProviderError',
      failureCode: 'MODEL_UNAVAILABLE',
      message: 'The adjudication advisor is not configured.',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('returns no proposal value for malformed structured output so the service can record it', async () => {
    const provider = new OpenAITailoringAssistantProvider(
      (async () =>
        new Response(JSON.stringify({ output_text: 'not json' }), { status: 200 })) as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(proposalInput()))).resolves.toBeUndefined();
  });

  it('classifies an aborted request as a safe timeout without leaking transport detail', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (signal === undefined || signal === null) {
            throw new Error('The provider must pass an abort signal.');
          }
          signal.addEventListener('abort', () => reject(new Error('request aborted')));
        }),
    );
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
      10,
    );

    const rejection = expect(provider.askFocusedQuestion(questionInput())).rejects.toMatchObject({
      name: 'TailoringAssistantProviderError',
      failureCode: 'MODEL_TIMEOUT',
      message: 'The adjudication advisor timed out.',
    });
    await vi.advanceTimersByTimeAsync(10);
    await rejection;
  });

  it('provides deterministic, non-network fake outputs for question and proposal tests', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('network must not run'));
    const fake = new FakeTailoringAssistantProvider();
    const question = questionInput();
    const draft = proposalInput();

    await expect(outputOf(fake.askFocusedQuestion(question))).resolves.toMatchObject({
      focusedQuestion: expect.any(String),
      citedSupportingSourceText: [
        { sourceId: question.sourceRequirementId, quotedText: question.requirement.verbatimText },
      ],
    });
    await expect(outputOf(fake.propose(draft))).resolves.toMatchObject({
      authoritative: false,
      proposedContractDisposition: { applicability: 'UNDETERMINED' },
      citedSupportingSourceText: [
        { sourceId: draft.sourceRequirementId, quotedText: draft.requirement.verbatimText },
      ],
    });
    expect(fake.questionCalls).toEqual([question]);
    expect(fake.proposalCalls).toEqual([draft]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lets tests deliberately return malformed output without changing production behavior', async () => {
    const fake = new FakeTailoringAssistantProvider({ proposal: { not: 'a proposal' } });

    await expect(outputOf(fake.propose(proposalInput()))).resolves.toEqual({ not: 'a proposal' });
  });
});
