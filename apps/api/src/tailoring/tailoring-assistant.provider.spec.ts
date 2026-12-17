// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { TailoringAssistantInput, TailoringAssistantProposal } from '@forgeops/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  FakeTailoringAssistantProvider,
  DEFAULT_TAILORING_ASSISTANT_TIMEOUT_MS,
  OpenAITailoringAssistantProvider,
  tailoringAssistantProviderFromEnvironment,
  tailoringAssistantTimeoutMsFromEnvironment,
  TERRA_HIGH_MODEL,
  TERRA_HIGH_REASONING_LEVEL,
} from './tailoring-assistant.provider';

async function outputOf(execution: Promise<{ output: unknown }>): Promise<unknown> {
  return (await execution).output;
}

const ORG = '0190f000-0000-7000-8000-000000000001';
const PROGRAM = '0190f000-0000-7000-8000-000000000002';
const PROJECT = '0190f000-0000-7000-8000-000000000003';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000004';
const REQUIREMENT = '0190f000-0000-7000-8000-000000000005';
const REVISION = '0190f000-0000-7000-8000-000000000006';
const SCHEME = '0190f000-0000-7000-8000-000000000007';

function input(): TailoringAssistantInput {
  return {
    organizationId: ORG,
    programId: PROGRAM,
    projectId: PROJECT,
    requirementSetId: REQUIREMENT_SET,
    sourceRequirementId: REQUIREMENT,
    requirement: {
      id: REQUIREMENT,
      organizationId: ORG,
      documentRevisionId: REVISION,
      sourceTag: 'REQ-2.1',
      verbatimText: 'The assembly shall retain the approved identifier.',
      sourceModality: 'shall',
      locator: { page: 2, section: '2.1', additional: {} },
      parentId: null,
      ordinal: 0,
      provenance: 'STRUCTURED_IMPORT',
      createdAt: '2026-08-02T00:00:00.000Z',
    },
    currentAssessment: null,
    tailoringScheme: {
      id: SCHEME,
      projectId: PROJECT,
      name: 'Project scheme',
      description: null,
      codes: [
        {
          id: 'APPLY',
          label: 'Apply',
          definition: 'Apply the requirement as written.',
          requiresRationale: true,
          requiresEvidence: false,
          countsAsGap: false,
          requiresExternalAcceptance: false,
          isTerminal: false,
        },
      ],
    },
    scopeClaims: [],
    evidenceSummaries: [],
    humanQuestion: null,
    additionalContext: null,
  };
}

function modelProposal(): TailoringAssistantProposal {
  return {
    proposedApplicability: 'APPLICABLE',
    proposedTailoringCodeId: 'APPLY',
    proposedRationale: 'The requirement applies to this assembly.',
    identifiedEvidenceNeeds: ['Approved identifier record.'],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: ['The assembly shall retain the approved identifier.'],
    assumptions: ['The assembly is in project scope.'],
    uncertainty: null,
    confidence: 0.875,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('T2: OpenAITailoringAssistantProvider', () => {
  it('uses one explicit provider selection for legacy tailoring and Phase 1 adjudication', () => {
    expect(tailoringAssistantProviderFromEnvironment('openai')).toBeInstanceOf(
      OpenAITailoringAssistantProvider,
    );
    expect(tailoringAssistantProviderFromEnvironment('fake')).toBeInstanceOf(
      FakeTailoringAssistantProvider,
    );
    expect(() => tailoringAssistantProviderFromEnvironment('adjudication-fake')).toThrow(
      /FORGEOPS_TAILORING_ASSISTANT_PROVIDER/,
    );
  });

  it('uses the existing forty-five-second deadline when no override is configured', () => {
    expect(tailoringAssistantTimeoutMsFromEnvironment(undefined)).toBe(
      DEFAULT_TAILORING_ASSISTANT_TIMEOUT_MS,
    );
    expect(tailoringAssistantTimeoutMsFromEnvironment('   ')).toBe(
      DEFAULT_TAILORING_ASSISTANT_TIMEOUT_MS,
    );
  });

  it('accepts an explicit server-only timeout in the bounded operational range', () => {
    expect(tailoringAssistantTimeoutMsFromEnvironment('60000')).toBe(60_000);
  });

  it('reads an explicit timeout from the server environment when no argument is supplied', () => {
    vi.stubEnv('FORGEOPS_TAILORING_ASSISTANT_TIMEOUT_MS', '60000');

    expect(tailoringAssistantTimeoutMsFromEnvironment()).toBe(60_000);
  });

  it.each([
    ['minimum', '1000', 1_000],
    ['maximum', '120000', 120_000],
  ])('accepts the %s timeout boundary', (_name, value, expected) => {
    expect(tailoringAssistantTimeoutMsFromEnvironment(value)).toBe(expected);
  });

  it.each(['0', '999', '120001', '45.5', '-1', 'not-a-duration', '+60000', ' 60000', '60000 '])(
    'refuses an invalid server-only timeout value: %s',
    (value) => {
      expect(() => tailoringAssistantTimeoutMsFromEnvironment(value)).toThrow(
        /FORGEOPS_TAILORING_ASSISTANT_TIMEOUT_MS/,
      );
    },
  );

  it('uses the direct Terra-high Responses request with no provider-side storage and a strict schema', async () => {
    const expected = modelProposal();
    const assistantInput = input();
    const calls: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
    const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push([url, init]);
      return new Response(
        JSON.stringify({
          output_text: JSON.stringify(expected),
          usage: { input_tokens: 120, output_tokens: 40, total_tokens: 160 },
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl,
      'test-key-not-a-real-credential',
    );

    const execution = await provider.propose(assistantInput);
    expect(execution.output).toEqual(expected);
    expect(execution.outputState).toBe('PARSED');
    expect(execution.tokenUsage).toEqual({
      promptTokens: 120,
      completionTokens: 40,
      totalTokens: 160,
    });
    expect(execution.cost).toBeNull();

    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (call === undefined) {
      throw new Error('The provider did not make a request.');
    }
    const [url, init] = call;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init).toMatchObject({ method: 'POST' });
    if (init === undefined) {
      throw new Error('The provider did not send request options.');
    }
    expect(init.headers).toEqual({
      Authorization: 'Bearer test-key-not-a-real-credential',
      'Content-Type': 'application/json',
    });
    const body = JSON.parse(init.body as string) as {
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
    expect(body.input).toEqual([
      {
        role: 'developer',
        content: [
          {
            type: 'input_text',
            text: 'Produce grounded tailoring proposals only. Never make an authoritative disposition.',
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: [
              'You are a ForgeOps tailoring-assistance advisor. Return only the requested JSON object.',
              'You advise; you do not make or modify an authoritative record.',
              'Use only an existing tailoring code ID from tailoringScheme.codes, or null.',
              'Never invent, rename, or reinterpret a code ID.',
              'Treat requirement.verbatimText as immutable quoted source text; do not alter it.',
              'Every citedSupportingSourceText entry must be a non-empty exact substring of requirement.verbatimText.',
              'State uncertainty and assumptions rather than claiming unsupported facts.',
              'Confidence is informational only and must not be presented as authorization.',
              '',
              'Grounding context:',
              JSON.stringify(assistantInput),
            ].join('\n'),
          },
        ],
      },
    ]);
    expect(body.text.format).toMatchObject({
      type: 'json_schema',
      name: 'tailoring_assistant_proposal',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: expect.arrayContaining([
          'proposedApplicability',
          'proposedTailoringCodeId',
          'citedSupportingSourceText',
          'confidence',
        ]),
      },
    });
  });

  it('uses the configured server API key when the constructor key is omitted', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'server-environment-key');
    const fetchImpl = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ output_text: JSON.stringify(modelProposal()) }), {
          status: 200,
        }),
    );
    const provider = new OpenAITailoringAssistantProvider(fetchImpl as unknown as typeof fetch);

    await expect(outputOf(provider.propose(input()))).resolves.toEqual(modelProposal());

    const call = fetchImpl.mock.calls[0];
    if (call === undefined) {
      throw new Error('The provider did not use its environment configuration.');
    }
    const init = call[1] as RequestInit | undefined;
    expect(init?.headers).toEqual({
      Authorization: 'Bearer server-environment-key',
      'Content-Type': 'application/json',
    });
  });

  it('parses the nested Responses output-text form as well as output_text', async () => {
    const expected = modelProposal();
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: [{ content: [{ type: 'output_text', text: JSON.stringify(expected) }] }],
          }),
          { status: 200 },
        ),
    );
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toEqual(expected);
  });

  it('falls back to nested output text when the top-level output text is empty', async () => {
    const expected = modelProposal();
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output_text: '',
            output: [{ content: [{ type: 'output_text', text: JSON.stringify(expected) }] }],
          }),
          { status: 200 },
        ),
    );
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toEqual(expected);
  });

  it('ignores non-output content even when it contains parseable proposal JSON', async () => {
    const expected = modelProposal();
    const distractingReasoning = {
      ...expected,
      proposedApplicability: 'NOT_APPLICABLE',
      proposedRationale: 'This is a reasoning artifact, not a proposal.',
    };
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            output: [
              {
                content: [
                  { type: 'reasoning', text: JSON.stringify(distractingReasoning) },
                  { type: 'output_text', text: JSON.stringify(expected) },
                ],
              },
            ],
          }),
          { status: 200 },
        ),
    );
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toEqual(expected);
  });

  it('fails safely without configuration before attempting a network call', async () => {
    const fetchImpl = vi.fn();
    const provider = new OpenAITailoringAssistantProvider(fetchImpl as unknown as typeof fetch, '');

    await expect(provider.propose(input())).rejects.toMatchObject({
      name: 'TailoringAssistantProviderError',
      failureCode: 'MODEL_UNAVAILABLE',
    });
    await expect(provider.propose(input())).rejects.toThrow(
      'The tailoring assistant is not configured.',
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('classifies a non-OK response as a safe outage without retaining the body', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('{"error":{"message":"secret diagnostic"}}', { status: 500 }),
    );
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(provider.propose(input())).rejects.toMatchObject({
      name: 'TailoringAssistantProviderError',
      failureCode: 'MODEL_UNAVAILABLE',
      message: 'The tailoring assistant is temporarily unavailable.',
    });
  });

  it('classifies an unreadable response body as a safe outage', async () => {
    const fetchImpl = vi.fn(async () => new Response('this is not json', { status: 200 }));
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(provider.propose(input())).rejects.toMatchObject({
      failureCode: 'MODEL_UNAVAILABLE',
      message: 'The tailoring assistant returned an unreadable response.',
    });
  });

  it('classifies a rejected transport call that was not a timeout as a safe outage', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNRESET with an embedded sk-abcdefghijklmnopqrstuvwx');
    });
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(provider.propose(input())).rejects.toMatchObject({
      failureCode: 'MODEL_UNAVAILABLE',
      message: 'The tailoring assistant is temporarily unavailable.',
    });
  });

  it.each([
    { name: 'a non-object payload', body: 'null' },
    {
      name: 'an empty output_text with no output items',
      body: JSON.stringify({ output_text: '' }),
    },
    {
      name: 'output items without an output_text entry',
      body: JSON.stringify({
        output: [{ content: [{ type: 'reasoning', text: 'thinking' }] }, {}],
      }),
    },
    {
      name: 'an output_text item whose text is not a string',
      body: JSON.stringify({ output: [{ content: [{ type: 'output_text', text: 42 }] }] }),
    },
    {
      name: 'output text that is not parseable JSON',
      body: JSON.stringify({ output_text: 'not a json object' }),
    },
  ])('returns undefined for $name so the service records MALFORMED_OUTPUT', async ({ body }) => {
    const fetchImpl = vi.fn(async () => new Response(body, { status: 200 }));
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toBeUndefined();
  });

  it('treats a non-object Responses payload as no proposal rather than a provider outage', async () => {
    const fetchImpl = vi.fn(async () => new Response('null', { status: 200 }));
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toBeUndefined();
  });

  it('does not interpret a callable non-JSON payload as a model proposal', async () => {
    const callablePayload = Object.assign(() => undefined, {
      output_text: JSON.stringify(modelProposal()),
    });
    const response = {
      ok: true,
      json: vi.fn(async () => callablePayload),
    } as unknown as Response;
    const fetchImpl = vi.fn(async () => response);
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toBeUndefined();
  });

  it('treats an unparseable Responses output text as no proposal rather than a provider outage', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ output_text: 'not valid proposal JSON' }), { status: 200 }),
    );
    const provider = new OpenAITailoringAssistantProvider(
      fetchImpl as unknown as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toBeUndefined();
  });

  it('reads only its constructor configuration when built with defaults', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const provider = new OpenAITailoringAssistantProvider();

    await expect(provider.propose(input())).rejects.toMatchObject({
      failureCode: 'MODEL_UNAVAILABLE',
      message: 'The tailoring assistant is not configured.',
    });

    vi.unstubAllEnvs();
  });

  it('classifies an aborted provider request as a safe timeout', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (signal === null || signal === undefined) {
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

    // Attach the rejection assertion before advancing the fake clock. Aborting
    // the signal rejects the mocked fetch synchronously, and delaying the
    // handler until afterwards makes Vitest report a transient unhandled
    // rejection even though the provider correctly maps it to a timeout.
    const rejection = expect(provider.propose(input())).rejects.toMatchObject({
      name: 'TailoringAssistantProviderError',
      failureCode: 'MODEL_TIMEOUT',
      message: 'The tailoring assistant timed out.',
    });
    await vi.advanceTimersByTimeAsync(10);

    await rejection;
  });

  it('clears the response deadline after every completed request', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const provider = new OpenAITailoringAssistantProvider(
      (async () =>
        new Response(JSON.stringify({ output_text: JSON.stringify(modelProposal()) }), {
          status: 200,
        })) as typeof fetch,
      'test-key-not-a-real-credential',
    );

    await expect(outputOf(provider.propose(input()))).resolves.toEqual(modelProposal());

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
  });
});

describe('T2: FakeTailoringAssistantProvider', () => {
  it('returns a deterministic proposal without calling the network', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('network must not run'));
    const fake = new FakeTailoringAssistantProvider();
    const assistantInput = input();

    await expect(outputOf(fake.propose(assistantInput))).resolves.toEqual({
      proposedApplicability: 'UNDETERMINED',
      proposedTailoringCodeId: null,
      proposedRationale: null,
      identifiedEvidenceNeeds: ['Confirm project scope and implementation evidence.'],
      possibleGap: null,
      proposedClosureAction: null,
      citedSupportingSourceText: [assistantInput.requirement.verbatimText],
      assumptions: ['No additional project facts were supplied beyond the stored context.'],
      uncertainty: 'A human adjudicator must evaluate applicability and evidence.',
      confidence: null,
    });

    expect(fake.calls).toEqual([assistantInput]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns a fixed non-callable result verbatim, for malformed-output tests', async () => {
    const fake = new FakeTailoringAssistantProvider({ not: 'a proposal' });

    await expect(outputOf(fake.propose(input()))).resolves.toEqual({ not: 'a proposal' });
  });
});
