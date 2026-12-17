// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AssistantRun,
  AssistantRunSummary,
  AuthenticatedPrincipal,
  SourceRequirement,
  TailoringAssistantInput,
  TailoringAssistantProposal,
  TailoringScheme,
} from '@forgeops/shared';
import { AssistantRunSchema } from '@forgeops/shared';
import { beforeEach, describe, expect, it } from 'vitest';

import { AiProviderGateway } from '../ai/ai-provider.gateway';
import type { AiExecutionStore } from '../ai/ai-execution.store';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { FakeOracleExtractionProvider } from './oracle-extraction.provider';
import {
  FakeTailoringAssistantProvider,
  TailoringAssistantProviderError,
} from './tailoring-assistant.provider';
import { TailoringAssistantService } from './tailoring-assistant.service';
import type { AiExecutionRecord, AiExecutionRecordInput, AiTask } from '@forgeops/shared';

class NoopAiExecutionStore implements AiExecutionStore {
  async append(input: AiExecutionRecordInput): Promise<AiExecutionRecord> {
    return {
      id: '0190f000-0000-7000-8000-0000000000aa',
      organizationId: input.organizationId,
      occurredAt: new Date(),
      actorPersonId: input.actorPersonId ?? null,
      actorSessionId: input.actorSessionId ?? null,
      correlationId: input.correlationId ?? null,
      task: input.task,
      providerKind: input.providerKind,
      model: input.model ?? null,
      engine: input.engine,
      promptTemplateVersion: input.promptTemplateVersion,
      inputReference: input.inputReference,
      retrievalScope: input.retrievalScope,
      policyContext: input.policyContext,
      outputHash: input.outputHash ?? null,
      citations: input.citations,
      tokenUsage: input.tokenUsage ?? null,
      cost: input.cost ?? null,
      latencyMs: input.latencyMs ?? null,
      limitations: input.limitations ?? null,
      outcome: input.outcome,
      failureCode: input.failureCode ?? null,
      assistantRunId: input.assistantRunId ?? null,
      extractionRunId: input.extractionRunId ?? null,
      aiInteractionRunId: input.aiInteractionRunId ?? null,
    };
  }
  async getAllowedProviderKinds(_organizationId: string, _task: AiTask) {
    return ['fake'] as const;
  }
}
import type {
  AssistantContextLoadResult,
  AssistantDispositionWrite,
  AssistantFailureWrite,
  AssistantProposalWrite,
  AssistantRunCreate,
  RecordAssistantDispositionResult,
  TailoringAssistantStore,
} from './tailoring-assistant.store';
import {
  AssistantAdmissionError,
  AssistantContextConflictError,
} from './tailoring-assistant.store';

const ORG = '0190f000-0000-7000-8000-000000000001';
const OTHER_ORG = '0190f000-0000-7000-8000-000000000002';
const PERSON = '0190f000-0000-7000-8000-000000000003';
const PROGRAM = '0190f000-0000-7000-8000-000000000004';
const PROJECT = '0190f000-0000-7000-8000-000000000005';
const REQUIREMENT_SET = '0190f000-0000-7000-8000-000000000006';
const REQUIREMENT = '0190f000-0000-7000-8000-000000000007';
const REVISION = '0190f000-0000-7000-8000-000000000008';
const SCHEME = '0190f000-0000-7000-8000-000000000009';
const CODE = 'APPLY-AS-WRITTEN';
const SECOND_CODE = 'TAILOR-TO-SYNTHETIC-SCOPE';
const VERBATIM = '  The vehicle shall retain this exact source wording.\n';

function principal(
  organizationId = ORG,
  roleKeys: string[] = ['ENGINEER'],
): AuthenticatedPrincipal {
  return {
    organizationId,
    personId: PERSON,
    sessionId: '0190f000-0000-7000-8000-000000000010',
    displayName: 'Adjudicator',
    email: 'adjudicator@example.test',
    roleKeys,
    expiresAt: '2026-08-03T00:00:00.000Z',
  } as AuthenticatedPrincipal;
}

function sourceRequirement(): SourceRequirement {
  return {
    id: REQUIREMENT,
    organizationId: ORG,
    documentRevisionId: REVISION,
    sourceTag: 'REQ-7',
    verbatimText: VERBATIM,
    sourceModality: 'shall',
    locator: { page: 7, section: '7.1', additional: { paragraph: 'b' } },
    parentId: null,
    ordinal: 6,
    provenance: 'STRUCTURED_IMPORT',
    createdAt: '2026-08-02T00:00:00.000Z',
  };
}

function scheme(): TailoringScheme {
  return {
    id: SCHEME,
    projectId: PROJECT,
    name: 'Project tailoring scheme',
    description: 'Defined by the project.',
    codes: [
      {
        id: CODE,
        label: 'Apply as written',
        definition: 'The imported requirement applies without a project-specific change.',
        requiresRationale: true,
        requiresEvidence: false,
        countsAsGap: false,
        requiresExternalAcceptance: false,
        isTerminal: false,
      },
      {
        id: SECOND_CODE,
        label: 'Tailor to synthetic scope',
        definition: 'The imported requirement needs a project-specific tailoring decision.',
        requiresRationale: true,
        requiresEvidence: false,
        countsAsGap: false,
        requiresExternalAcceptance: false,
        isTerminal: false,
      },
    ],
  };
}

function context(): AssistantContextLoadResult {
  return {
    kind: 'FOUND',
    programId: PROGRAM,
    requirement: sourceRequirement(),
    currentAssessment: null,
    tailoringScheme: scheme(),
    scopeClaims: [
      {
        id: '0190f000-0000-7000-8000-000000000011',
        projectId: PROJECT,
        sourceRequirementId: null,
        statement: 'The project fabricates one synthetic cold-spray assembly.',
        sourceLabel: 'Scope declaration §1',
      },
    ],
    evidenceSummaries: [
      {
        id: '0190f000-0000-7000-8000-000000000012',
        projectId: PROJECT,
        sourceRequirementId: REQUIREMENT,
        tailoringAssessmentId: null,
        artifactDocumentRevisionId: null,
        summary: 'A synthetic process record demonstrates the retained wording.',
        sourceLabel: null,
      },
    ],
  };
}

function contextWithProposedCodeSemantics(
  semantics: Partial<TailoringScheme['codes'][number]>,
): AssistantContextLoadResult {
  const loaded = context();

  if (loaded.kind !== 'FOUND') {
    throw new Error('The assistant context fixture must include an active tailoring scheme.');
  }

  return {
    ...loaded,
    tailoringScheme: {
      ...loaded.tailoringScheme,
      codes: loaded.tailoringScheme.codes.map((code) =>
        code.id === CODE ? { ...code, ...semantics } : code,
      ),
    },
  };
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    projectId: PROJECT,
    requirementSetId: REQUIREMENT_SET,
    sourceRequirementId: REQUIREMENT,
    humanQuestion: null,
    additionalContext: null,
    retryOfAssistantRunId: null,
    ...overrides,
  };
}

function proposal(
  input: TailoringAssistantInput,
  overrides: Partial<TailoringAssistantProposal> = {},
): TailoringAssistantProposal {
  return {
    proposedApplicability: 'APPLICABLE',
    proposedTailoringCodeId: CODE,
    proposedRationale: 'The wording is directly applicable to the project.',
    identifiedEvidenceNeeds: ['Implementation evidence for the retained wording.'],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: [input.requirement.verbatimText],
    assumptions: ['The imported scope is current.'],
    uncertainty: 'A human must determine the authoritative disposition.',
    confidence: 1,
    ...overrides,
  };
}

/**
 * This fake behaves like a tenant-indexed persistence adapter.  In particular,
 * it never answers a lookup merely because an ID exists in another tenant.
 * The transactionDepth instrumentation lets the provider assert that the
 * service did not retain a database transaction across its model await.
 */
class FakeAssistantStore implements TailoringAssistantStore {
  readonly runs = new Map<string, AssistantRun>();
  contextResult: AssistantContextLoadResult | null = null;
  dispositionResult: RecordAssistantDispositionResult = { kind: 'NOT_FOUND' };
  readonly contextLookups: {
    organizationId: string;
    projectId: string;
    requirementSetId: string;
    sourceRequirementId: string;
  }[] = [];
  readonly retryLookups: {
    organizationId: string;
    projectId: string;
    requirementSetId: string;
    sourceRequirementId: string;
    retryOfAssistantRunId: string;
  }[] = [];
  readonly creates: AssistantRunCreate[] = [];
  readonly proposalWrites: AssistantProposalWrite[] = [];
  readonly failureWrites: AssistantFailureWrite[] = [];
  readonly dispositionWrites: AssistantDispositionWrite[] = [];
  createRunFailure: Error | null = null;
  readonly findRunLookups: { organizationId: string; assistantRunId: string }[] = [];
  readonly modelCallTransactionDepths: number[] = [];
  transactionDepth = 0;

  async loadContext(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementId: string,
  ): Promise<AssistantContextLoadResult> {
    this.contextLookups.push({ organizationId, projectId, requirementSetId, sourceRequirementId });

    if (this.contextResult !== null) {
      return this.contextResult;
    }

    if (
      organizationId !== ORG ||
      projectId !== PROJECT ||
      requirementSetId !== REQUIREMENT_SET ||
      sourceRequirementId !== REQUIREMENT
    ) {
      return { kind: 'NOT_FOUND' };
    }

    return context();
  }

  async retryIsAvailable(
    organizationId: string,
    projectId: string,
    requirementSetId: string,
    sourceRequirementId: string,
    retryOfAssistantRunId: string,
  ): Promise<boolean> {
    this.retryLookups.push({
      organizationId,
      projectId,
      requirementSetId,
      sourceRequirementId,
      retryOfAssistantRunId,
    });
    const prior = this.runs.get(retryOfAssistantRunId);

    return (
      prior?.organizationId === organizationId &&
      prior.projectId === projectId &&
      prior.requirementSetId === requirementSetId &&
      prior.sourceRequirementId === sourceRequirementId
    );
  }

  async createRun(write: AssistantRunCreate): Promise<AssistantRun> {
    return this.commit(() => {
      if (this.createRunFailure !== null) {
        throw this.createRunFailure;
      }
      this.creates.push(write);
      const run = AssistantRunSchema.parse({
        id: write.id,
        organizationId: write.organizationId,
        programId: write.input.programId,
        projectId: write.input.projectId,
        requirementSetId: write.input.requirementSetId,
        sourceRequirementId: write.input.sourceRequirementId,
        tailoringSchemeId: write.input.tailoringScheme.id,
        retryOfAssistantRunId: write.retryOfAssistantRunId,
        actorPersonId: write.actorPersonId,
        actorSessionId: write.actorSessionId,
        model: write.model,
        reasoningLevel: write.reasoningLevel,
        promptTemplateVersion: write.promptTemplateVersion,
        inputSnapshot: write.input,
        inputSha256: write.inputSha256,
        requestedAt: write.requestedAt.toISOString(),
        status: 'PENDING',
        proposal: null,
        failure: null,
        disposition: null,
      });
      this.runs.set(run.id, run);
      return run;
    });
  }

  async recordProposal(write: AssistantProposalWrite): Promise<void> {
    await this.commit(() => {
      this.proposalWrites.push(write);
      const current = this.requireStoredRun(write.assistantRunId);
      this.runs.set(
        write.assistantRunId,
        AssistantRunSchema.parse({
          ...current,
          status: 'PROPOSED',
          proposal: write.proposal,
          failure: null,
        }),
      );
    });
  }

  async recordFailure(write: AssistantFailureWrite): Promise<void> {
    await this.commit(() => {
      this.failureWrites.push(write);
      const current = this.requireStoredRun(write.assistantRunId);
      this.runs.set(
        write.assistantRunId,
        AssistantRunSchema.parse({
          ...current,
          status: 'FAILED',
          proposal: null,
          failure: write.failure,
        }),
      );
    });
  }

  async findRun(organizationId: string, assistantRunId: string): Promise<AssistantRun | null> {
    this.findRunLookups.push({ organizationId, assistantRunId });
    const run = this.runs.get(assistantRunId);
    return run?.organizationId === organizationId ? run : null;
  }

  async latestRunSummaries(): Promise<ReadonlyMap<string, AssistantRunSummary>> {
    return new Map();
  }

  async activeTailoringScheme(
    organizationId: string,
    projectId: string,
  ): Promise<TailoringScheme | null> {
    if (organizationId !== ORG || projectId !== PROJECT) {
      return null;
    }

    const loaded = context();
    return loaded.kind === 'FOUND' ? loaded.tailoringScheme : null;
  }

  async recordDisposition(
    write: AssistantDispositionWrite,
  ): Promise<RecordAssistantDispositionResult> {
    this.dispositionWrites.push(write);
    return this.dispositionResult;
  }

  private async commit<T>(write: () => T): Promise<T> {
    this.transactionDepth += 1;
    try {
      return write();
    } finally {
      this.transactionDepth -= 1;
    }
  }

  private requireStoredRun(assistantRunId: string): AssistantRun {
    const run = this.runs.get(assistantRunId);
    if (run === undefined) {
      throw new Error(`Missing test run ${assistantRunId}`);
    }
    return run;
  }
}

let store: FakeAssistantStore;
let provider: FakeTailoringAssistantProvider;
let service: TailoringAssistantService;

function makeService(result?: unknown | ((input: TailoringAssistantInput) => unknown)) {
  provider = new FakeTailoringAssistantProvider(
    result ?? ((input: TailoringAssistantInput) => proposal(input)),
  );
  service = new TailoringAssistantService(
    store,
    new AiProviderGateway(new NoopAiExecutionStore(), provider, new FakeOracleExtractionProvider()),
    new PolicyService(DEFAULT_POLICY_ENGINE),
  );
}

beforeEach(() => {
  store = new FakeAssistantStore();
  makeService();
});

describe('T2: TailoringAssistantService', () => {
  it('creates a non-authoritative proposal from the exact server-loaded source and calls the model outside persistence', async () => {
    makeService((input: TailoringAssistantInput) => {
      store.modelCallTransactionDepths.push(store.transactionDepth);
      return proposal(input);
    });

    const run = await service.assist(principal(), request());

    expect(run.status).toBe('PROPOSED');
    expect(run.proposal?.confidence).toBe(1);
    expect(run.disposition).toBeNull();
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0]?.requirement).toMatchObject({
      sourceTag: 'REQ-7',
      locator: { page: 7, section: '7.1', additional: { paragraph: 'b' } },
    });
    // Neither whitespace nor the trailing newline may be normalized before a
    // provider sees the immutable source quotation.
    expect(provider.calls[0]?.requirement.verbatimText).toBe(VERBATIM);
    expect(store.creates[0]?.input.requirement.verbatimText).toBe(VERBATIM);
    expect(store.modelCallTransactionDepths).toEqual([0]);
    expect(store.proposalWrites).toHaveLength(1);
    // Confidence is informational. A high-confidence model result alone has
    // not called the authoritative disposition/assessment transaction.
    expect(store.dispositionWrites).toEqual([]);
  });

  it('pins a canonical provenance digest without flattening ordered arrays or nested source objects', async () => {
    const loaded = context();
    if (loaded.kind !== 'FOUND') {
      throw new Error('The assistant context fixture must be available.');
    }

    store.contextResult = {
      ...loaded,
      requirement: {
        ...loaded.requirement,
        locator: {
          ...loaded.requirement.locator,
          additional: { zeta: 'last', alpha: 'first' },
        },
      },
      scopeClaims: [
        ...loaded.scopeClaims,
        {
          id: '0190f000-0000-7000-8000-000000000013',
          projectId: PROJECT,
          sourceRequirementId: null,
          statement: 'The synthetic project has a second independently recorded scope condition.',
          sourceLabel: 'Scope declaration section 2',
        },
      ],
      evidenceSummaries: [
        ...loaded.evidenceSummaries,
        {
          id: '0190f000-0000-7000-8000-000000000014',
          projectId: PROJECT,
          sourceRequirementId: REQUIREMENT,
          tailoringAssessmentId: null,
          artifactDocumentRevisionId: null,
          summary: 'A second synthetic evidence record is available to the adjudicator.',
          sourceLabel: 'Evidence index 2',
        },
      ],
    };

    const run = await service.assist(principal(), request());

    expect(run.inputSha256).toBe(
      'be8f55170fa589ad3a3b8d8c44809233d0dd57e7a09ab6c79bfc09758e429f86',
    );
  });

  it('keeps runs tenant-scoped, including a retry reference from another tenant', async () => {
    const first = await service.assist(principal(), request());

    await expect(service.findRun(principal(OTHER_ORG), first.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The tailoring assistant run is unavailable.',
    });
    await expect(
      service.assist(principal(OTHER_ORG), request({ retryOfAssistantRunId: first.id })),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The prior assistant run is unavailable for this matrix cell.',
    });

    expect(store.findRunLookups).toContainEqual({
      organizationId: OTHER_ORG,
      assistantRunId: first.id,
    });
    expect(store.retryLookups.at(-1)).toMatchObject({
      organizationId: OTHER_ORG,
      retryOfAssistantRunId: first.id,
    });
    expect(store.creates).toHaveLength(1);
    expect(provider.calls).toHaveLength(1);
  });

  it('links each retry to its prior immutable run instead of overwriting it', async () => {
    const first = await service.assist(principal(), request());
    const retry = await service.assist(principal(), request({ retryOfAssistantRunId: first.id }));

    expect(retry.id).not.toBe(first.id);
    expect(retry.retryOfAssistantRunId).toBe(first.id);
    expect(store.creates[1]?.retryOfAssistantRunId).toBe(first.id);
    expect(store.runs.get(first.id)?.status).toBe('PROPOSED');
    expect(store.runs).toHaveLength(2);
  });

  it('refuses an unavailable retry target before loading context or calling the provider', async () => {
    await expect(
      service.assist(
        principal(),
        request({ retryOfAssistantRunId: '0190f000-0000-7000-8000-000000000015' }),
      ),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The prior assistant run is unavailable for this matrix cell.',
    });

    expect(store.contextLookups).toEqual([]);
    expect(store.creates).toEqual([]);
    expect(provider.calls).toEqual([]);
  });

  it('turns a structurally valid but undefined tailoring code into a visible failed run', async () => {
    makeService((input: TailoringAssistantInput) =>
      proposal(input, { proposedTailoringCodeId: 'NOT-A-SCHEME-CODE' }),
    );

    const run = await service.assist(principal(), request());

    expect(run.status).toBe('FAILED');
    expect(run.failure?.code).toBe('UNSUPPORTED_CODE');
    expect(store.proposalWrites).toEqual([]);
    expect(store.dispositionWrites).toEqual([]);
  });

  it('turns a rationale-free proposal for a rationale-required code into a visible failure', async () => {
    store.contextResult = contextWithProposedCodeSemantics({ requiresRationale: true });
    makeService((input: TailoringAssistantInput) => proposal(input, { proposedRationale: null }));

    const run = await service.assist(principal(), request());

    expect(run).toMatchObject({
      status: 'FAILED',
      failure: {
        code: 'MALFORMED_OUTPUT',
        message:
          'The tailoring assistant omitted the rationale required by its proposed tailoring code.',
      },
    });
    expect(store.proposalWrites).toEqual([]);
    expect(store.failureWrites).toHaveLength(1);
  });

  it('allows a rationale-free proposal only when the selected immutable code permits it', async () => {
    store.contextResult = contextWithProposedCodeSemantics({ requiresRationale: false });
    makeService((input: TailoringAssistantInput) => proposal(input, { proposedRationale: null }));

    const run = await service.assist(principal(), request());

    expect(run.status).toBe('PROPOSED');
    expect(run.proposal?.proposedRationale).toBeNull();
    expect(store.failureWrites).toEqual([]);
  });

  it('allows a structured proposal that deliberately makes no tailoring-code selection', async () => {
    makeService((input: TailoringAssistantInput) =>
      proposal(input, { proposedTailoringCodeId: null }),
    );

    const run = await service.assist(principal(), request());

    expect(run.status).toBe('PROPOSED');
    expect(run.proposal?.proposedTailoringCodeId).toBeNull();
    expect(store.failureWrites).toEqual([]);
  });

  it('redacts credentials and presigned URLs before input or model-output text becomes immutable', async () => {
    const signedUrl = 'https://files.example.test/object?X-Amz-Signature=abc123';
    const shorthandSignedUrl = 'https://x.test?sig=abc123';
    const httpSignedUrl = 'http://x.test?sig=abc123';
    const credential = 'sk-abcdefghijklmnopqrstuvwxyz123456';
    makeService((input: TailoringAssistantInput) =>
      proposal(input, {
        proposedRationale: `Model echoed ${credential} and ${signedUrl}`,
        identifiedEvidenceNeeds: [`Review ${signedUrl}`],
      }),
    );
    const loaded = context();
    if (loaded.kind === 'FOUND') {
      store.contextResult = {
        ...loaded,
        scopeClaims: loaded.scopeClaims.map((claim) => ({
          ...claim,
          statement: `The scope spreadsheet lives at ${signedUrl}`,
        })),
        evidenceSummaries: loaded.evidenceSummaries.map((evidence) => ({
          ...evidence,
          summary: `The record system uses ${credential}`,
        })),
      };
    }

    const run = await service.assist(
      principal(),
      request({
        humanQuestion: `Please review ${credential}`,
        additionalContext: `First ${signedUrl} then ${shorthandSignedUrl} then ${httpSignedUrl}`,
      }),
    );

    expect(run.status).toBe('PROPOSED');
    expect(provider.calls[0]?.humanQuestion).not.toContain(credential);
    expect(provider.calls[0]?.additionalContext).toBe(
      'First [REDACTED_PRESIGNED_URL] then [REDACTED_PRESIGNED_URL] then [REDACTED_PRESIGNED_URL]',
    );
    expect(provider.calls[0]?.scopeClaims[0]?.statement).toContain('[REDACTED_PRESIGNED_URL]');
    expect(provider.calls[0]?.evidenceSummaries[0]?.summary).toContain('[REDACTED_CREDENTIAL]');
    expect(store.creates[0]?.input.humanQuestion).not.toContain(credential);
    expect(store.creates[0]?.input.additionalContext).toBe(
      'First [REDACTED_PRESIGNED_URL] then [REDACTED_PRESIGNED_URL] then [REDACTED_PRESIGNED_URL]',
    );
    expect(store.creates[0]?.input.scopeClaims[0]?.statement).not.toContain(signedUrl);
    expect(store.creates[0]?.input.evidenceSummaries[0]?.summary).not.toContain(credential);
    expect(store.proposalWrites[0]?.proposal.proposedRationale).not.toContain(credential);
    expect(store.proposalWrites[0]?.proposal.identifiedEvidenceNeeds.join(' ')).not.toContain(
      signedUrl,
    );
  });

  it('redacts server-loaded scope and evidence before they reach the provider or immutable run', async () => {
    const signedUrl = 'https://files.example.test/object?X-Amz-Signature=scope-signature';
    const credential = 'sk-abcdefghijklmnopqrstuvwxyz123456';
    const loaded = context();

    if (loaded.kind !== 'FOUND') {
      throw new Error('The assistant context fixture must be available.');
    }

    store.contextResult = {
      ...loaded,
      scopeClaims: [
        {
          id: '0190f000-0000-7000-8000-000000000011',
          projectId: PROJECT,
          sourceRequirementId: REQUIREMENT,
          statement: `Scope fact contains ${credential}.`,
          sourceLabel: signedUrl,
        },
      ],
      evidenceSummaries: [
        {
          id: '0190f000-0000-7000-8000-000000000012',
          projectId: PROJECT,
          sourceRequirementId: REQUIREMENT,
          tailoringAssessmentId: null,
          artifactDocumentRevisionId: null,
          summary: `Evidence summary contains ${credential}.`,
          sourceLabel: signedUrl,
        },
      ],
    };

    await service.assist(principal(), request());

    const providerInput = provider.calls[0];
    const persistedInput = store.creates[0]?.input;
    expect(providerInput?.scopeClaims[0]?.statement).not.toContain(credential);
    expect(providerInput?.scopeClaims[0]?.sourceLabel).not.toContain(signedUrl);
    expect(providerInput?.evidenceSummaries[0]?.summary).not.toContain(credential);
    expect(providerInput?.evidenceSummaries[0]?.sourceLabel).not.toContain(signedUrl);
    expect(persistedInput?.scopeClaims[0]?.statement).not.toContain(credential);
    expect(persistedInput?.evidenceSummaries[0]?.summary).not.toContain(credential);
  });

  it.each([
    {
      name: 'malformed model output',
      result: () => ({ not: 'a proposal' }),
      failureCode: 'MALFORMED_OUTPUT',
    },
    {
      name: 'classified model timeout',
      result: () => {
        throw new TailoringAssistantProviderError('MODEL_TIMEOUT', 'The provider timed out.');
      },
      failureCode: 'MODEL_TIMEOUT',
    },
  ])(
    'records $name without modifying an authoritative assessment',
    async ({ result, failureCode }) => {
      makeService(result);

      const run = await service.assist(principal(), request());

      expect(run.status).toBe('FAILED');
      expect(run.failure?.code).toBe(failureCode);
      expect(store.failureWrites).toHaveLength(1);
      expect(store.proposalWrites).toEqual([]);
      expect(store.dispositionWrites).toEqual([]);
    },
  );

  it('never persists a provider diagnostic as an immutable failure message', async () => {
    const credential = 'sk-abcdefghijklmnopqrstuvwxyz123456';
    makeService(() => {
      throw new TailoringAssistantProviderError(
        'MODEL_UNAVAILABLE',
        `Raw provider body included ${credential}`,
      );
    });

    const run = await service.assist(principal(), request());

    expect(run.failure).toMatchObject({
      code: 'MODEL_UNAVAILABLE',
      message: 'The tailoring assistant is temporarily unavailable.',
    });
    expect(store.failureWrites[0]?.failure.message).not.toContain(credential);
  });

  it.each([
    {
      failureCode: 'MODEL_UNAVAILABLE' as const,
      expectedMessage: 'The tailoring assistant is temporarily unavailable.',
    },
    {
      failureCode: 'MODEL_TIMEOUT' as const,
      expectedMessage: 'The tailoring assistant timed out.',
    },
  ])(
    'maps $failureCode to its exact stable public failure message',
    async ({ failureCode, expectedMessage }) => {
      makeService(() => {
        throw new TailoringAssistantProviderError(failureCode, 'Untrusted provider diagnostic.');
      });

      const run = await service.assist(principal(), request());

      expect(run.failure).toMatchObject({ code: failureCode, message: expectedMessage });
      expect(store.failureWrites[0]?.failure).toMatchObject({
        code: failureCode,
        message: expectedMessage,
      });
    },
  );

  it('enforces adjudicator authorization before reading context or calling the model', async () => {
    await expect(
      service.assist(principal(ORG, ['TECHNICIAN_OPERATOR']), request()),
    ).rejects.toThrow(/not permitted/i);

    expect(store.contextLookups).toEqual([]);
    expect(store.creates).toEqual([]);
    expect(provider.calls).toEqual([]);
  });

  it('rejects a malformed request before any context read or run is created', async () => {
    await expect(service.assist(principal(), { projectId: 'not-a-uuid' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The tailoring assistant request is not well formed.',
    });

    expect(store.contextLookups).toEqual([]);
    expect(store.creates).toEqual([]);
  });

  it('reports an unavailable matrix cell without creating a run', async () => {
    await expect(
      service.assist(principal(), request({ sourceRequirementId: PROGRAM })),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The tailoring matrix cell is unavailable.',
    });

    expect(store.creates).toEqual([]);
    expect(provider.calls).toEqual([]);
  });

  it('requires an active scheme with codes before the model is ever consulted', async () => {
    store.contextResult = { kind: 'NO_ACTIVE_SCHEME' };

    await expect(service.assist(principal(), request())).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'An active tailoring scheme with defined codes is required before asking the assistant.',
    });

    expect(store.creates).toEqual([]);
    expect(provider.calls).toEqual([]);
  });

  it('maps a context change before provenance commit to a retriable version conflict', async () => {
    store.createRunFailure = new AssistantContextConflictError();

    await expect(service.assist(principal(), request())).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'The tailoring context changed; reload the matrix before retrying the assistant.',
    });

    expect(provider.calls).toEqual([]);
    expect(store.proposalWrites).toEqual([]);
  });

  it.each([
    [
      'PENDING_CELL_RUN' as const,
      'A tailoring assistant request is already running for this matrix cell.',
    ],
    [
      'ACTOR_RATE_LIMIT' as const,
      'Too many tailoring assistant requests were submitted; retry later.',
    ],
  ])('rejects %s admission failures before calling the provider', async (reason, message) => {
    store.createRunFailure = new AssistantAdmissionError(reason);

    await expect(service.assist(principal(), request())).rejects.toMatchObject({
      code: 'CONFLICT',
      message,
    });
    expect(provider.calls).toEqual([]);
  });

  it('rethrows an unexpected provenance-commit failure unchanged', async () => {
    const failure = new Error('database transport closed');
    store.createRunFailure = failure;

    await expect(service.assist(principal(), request())).rejects.toBe(failure);

    expect(provider.calls).toEqual([]);
    expect(store.proposalWrites).toEqual([]);
  });

  it('fails a proposal whose citation is not an exact excerpt of the immutable source', async () => {
    makeService((input: TailoringAssistantInput) =>
      proposal(input, { citedSupportingSourceText: ['Wording the source never contained.'] }),
    );

    const run = await service.assist(principal(), request());

    expect(run.status).toBe('FAILED');
    expect(run.failure?.code).toBe('MALFORMED_OUTPUT');
    expect(run.failure?.message).toMatch(/outside the immutable source/i);
    expect(store.proposalWrites).toEqual([]);
  });

  it('fails a proposal when even one citation falls outside the immutable source', async () => {
    makeService((input: TailoringAssistantInput) =>
      proposal(input, {
        citedSupportingSourceText: [
          input.requirement.verbatimText,
          'A second citation that the immutable source never contained.',
        ],
      }),
    );

    const run = await service.assist(principal(), request());

    expect(run.status).toBe('FAILED');
    expect(run.failure?.code).toBe('MALFORMED_OUTPUT');
    expect(store.proposalWrites).toEqual([]);
  });

  it('classifies an unexpected provider fault as a safe visible outage', async () => {
    const diagnostic = 'raw transport diagnostic with sk-abcdefghijklmnopqrstuvwx';
    makeService(() => {
      throw new Error(diagnostic);
    });

    const run = await service.assist(principal(), request());

    expect(run.status).toBe('FAILED');
    expect(run.failure).toMatchObject({
      code: 'MODEL_UNAVAILABLE',
      message: 'The tailoring assistant is temporarily unavailable.',
    });
    expect(store.failureWrites[0]?.failure.message).not.toContain(diagnostic);
  });
});

describe('T2: TailoringAssistantService dispositions stay human-authorized', () => {
  const DISPOSITION = {
    id: '0190f000-0000-7000-8000-000000000020',
    assistantRunId: '0190f000-0000-7000-8000-000000000021',
    assistantProposalId: '0190f000-0000-7000-8000-000000000022',
    action: 'ACCEPT',
    actorPersonId: PERSON,
    actorSessionId: null,
    assessmentId: '0190f000-0000-7000-8000-000000000023',
    rejectionReason: null,
    occurredAt: '2026-08-03T00:00:00.000Z',
  } as const;

  async function proposedRun(): Promise<AssistantRun> {
    return service.assist(principal(), request());
  }

  it('requires disposition authority before touching the store', async () => {
    await expect(
      service.disposition(principal(ORG, ['TECHNICIAN_OPERATOR']), DISPOSITION.assistantRunId, {
        action: 'ACCEPT',
      }),
    ).rejects.toThrow(/not permitted/i);

    expect(store.findRunLookups).toEqual([]);
    expect(store.dispositionWrites).toEqual([]);
  });

  it('rejects a malformed disposition request before any lookup', async () => {
    await expect(
      service.disposition(principal(), DISPOSITION.assistantRunId, { action: 'AUTO_APPROVE' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The assistant disposition is not well formed.',
    });

    expect(store.findRunLookups).toEqual([]);
    expect(store.dispositionWrites).toEqual([]);
  });

  it('reports an unknown or cross-tenant run as unavailable', async () => {
    await expect(
      service.disposition(principal(), DISPOSITION.assistantRunId, { action: 'ACCEPT' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The tailoring assistant run is unavailable.',
    });

    expect(store.dispositionWrites).toEqual([]);
  });

  it('only adjudicates a run that produced a proposal', async () => {
    makeService(() => {
      throw new TailoringAssistantProviderError('MODEL_TIMEOUT', 'The provider timed out.');
    });
    const failed = await service.assist(principal(), request());

    await expect(
      service.disposition(principal(), failed.id, { action: 'ACCEPT' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Only a completed assistant proposal can be adjudicated.',
    });

    expect(store.dispositionWrites).toEqual([]);
  });

  it('refuses to adjudicate the same proposal twice', async () => {
    const run = await proposedRun();
    store.runs.set(
      run.id,
      AssistantRunSchema.parse({
        ...run,
        disposition: { ...DISPOSITION, assistantRunId: run.id },
      }),
    );

    await expect(
      service.disposition(principal(), run.id, { action: 'ACCEPT' }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'This assistant proposal has already been adjudicated.',
    });

    expect(store.dispositionWrites).toEqual([]);
  });

  it('rejects an edited code that the proposal’s frozen scheme never defined', async () => {
    const run = await proposedRun();

    await expect(
      service.disposition(principal(), run.id, {
        action: 'EDIT_AND_ACCEPT',
        assessment: {
          applicability: 'APPLICABLE',
          code: 'CODE-FROM-ANOTHER-SCHEME',
          rationale: 'An edited judgement that names an undefined code.',
        },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code is not defined by the proposal’s tailoring scheme.',
    });

    expect(store.dispositionWrites).toEqual([]);
  });

  it('enforces a frozen code rationale requirement on a human edited acceptance', async () => {
    const run = await proposedRun();

    await expect(
      service.disposition(principal(), run.id, {
        action: 'EDIT_AND_ACCEPT',
        assessment: {
          applicability: 'APPLICABLE',
          code: CODE,
          rationale: null,
        },
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code requires a rationale.',
    });

    expect(store.dispositionWrites).toEqual([]);
  });

  it('requires artifact evidence when an accepted proposal’s frozen code requires it', async () => {
    store.contextResult = contextWithProposedCodeSemantics({ requiresEvidence: true });
    const run = await proposedRun();

    await expect(
      service.disposition(principal(), run.id, { action: 'ACCEPT' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The selected tailoring code requires at least one evidence link.',
    });

    expect(store.dispositionWrites).toEqual([]);
  });

  it('passes human-selected artifact evidence through an accepted proposal without giving the model authority', async () => {
    const artifactDocumentRevisionId = '0190f000-0000-7000-8000-000000000031';
    store.contextResult = contextWithProposedCodeSemantics({ requiresEvidence: true });
    const run = await proposedRun();
    store.dispositionResult = {
      kind: 'RECORDED',
      disposition: { ...DISPOSITION, assistantRunId: run.id },
    };

    await expect(
      service.disposition(principal(), run.id, {
        action: 'ACCEPT',
        evidence: [
          {
            artifactDocumentRevisionId,
            summary: 'The adjudicator selected the frozen inspection record.',
            sourceLabel: 'Inspection record 31',
          },
        ],
      }),
    ).resolves.toMatchObject({ action: 'ACCEPT' });

    expect(store.dispositionWrites[0]).toMatchObject({
      action: 'ACCEPT',
      evidence: [
        {
          artifactDocumentRevisionId,
          summary: 'The adjudicator selected the frozen inspection record.',
          sourceLabel: 'Inspection record 31',
        },
      ],
    });
  });

  it('maps a transaction-time invalid evidence artifact during acceptance to a safe request error', async () => {
    const artifactDocumentRevisionId = '0190f000-0000-7000-8000-000000000031';
    store.contextResult = contextWithProposedCodeSemantics({ requiresEvidence: true });
    const run = await proposedRun();
    store.dispositionResult = { kind: 'EVIDENCE_UNAVAILABLE' };

    await expect(
      service.disposition(principal(), run.id, {
        action: 'ACCEPT',
        evidence: [
          {
            artifactDocumentRevisionId,
            summary: 'The artifact changed from a selectable revision before acceptance.',
            sourceLabel: null,
          },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message:
        'Each evidence artifact must be a released, obsolete, or release-provenance archived revision.',
    });
  });

  it('accepting copies the proposal values verbatim into the assessment write', async () => {
    const run = await proposedRun();
    store.dispositionResult = {
      kind: 'RECORDED',
      disposition: { ...DISPOSITION, assistantRunId: run.id },
    };

    const disposition = await service.disposition(principal(), run.id, { action: 'ACCEPT' });

    expect(disposition.action).toBe('ACCEPT');
    expect(store.dispositionWrites[0]).toMatchObject({
      action: 'ACCEPT',
      rejectionReason: null,
      assessment: {
        applicability: run.proposal?.proposedApplicability,
        code: run.proposal?.proposedTailoringCodeId,
        rationale: run.proposal?.proposedRationale,
      },
    });
  });

  it('an edited acceptance records the human values, not the proposal', async () => {
    const run = await proposedRun();
    store.dispositionResult = {
      kind: 'RECORDED',
      disposition: { ...DISPOSITION, assistantRunId: run.id, action: 'EDIT_AND_ACCEPT' },
    };
    const edited = {
      applicability: 'NOT_APPLICABLE',
      code: null,
      rationale: 'The human ruled the requirement out for a documented reason.',
    } as const;

    const disposition = await service.disposition(principal(), run.id, {
      action: 'EDIT_AND_ACCEPT',
      assessment: edited,
      applicabilityRequestId: '0190f000-0000-7000-8000-000000000042',
    });

    expect(disposition.action).toBe('EDIT_AND_ACCEPT');
    expect(store.dispositionWrites[0]).toMatchObject({
      action: 'EDIT_AND_ACCEPT',
      rejectionReason: null,
      assessment: edited,
    });
  });

  it("allows a human edit using one valid code from the proposal's multi-code frozen scheme", async () => {
    const run = await proposedRun();
    store.dispositionResult = {
      kind: 'RECORDED',
      disposition: { ...DISPOSITION, assistantRunId: run.id, action: 'EDIT_AND_ACCEPT' },
    };

    await expect(
      service.disposition(principal(), run.id, {
        action: 'EDIT_AND_ACCEPT',
        assessment: {
          applicability: 'APPLICABLE',
          code: CODE,
          rationale: 'The human accepted the defined apply-as-written code.',
        },
      }),
    ).resolves.toMatchObject({ action: 'EDIT_AND_ACCEPT' });

    expect(store.dispositionWrites[0]).toMatchObject({
      action: 'EDIT_AND_ACCEPT',
      assessment: { code: CODE },
    });
  });

  it('a rejection carries its reason and never writes an assessment', async () => {
    const run = await proposedRun();
    store.dispositionResult = {
      kind: 'RECORDED',
      disposition: {
        ...DISPOSITION,
        assistantRunId: run.id,
        action: 'REJECT',
        assessmentId: null,
        rejectionReason: 'The proposal does not follow from the cited source.',
      },
    };

    const disposition = await service.disposition(principal(), run.id, {
      action: 'REJECT',
      rejectionReason: 'The proposal does not follow from the cited source.',
    });

    expect(disposition.action).toBe('REJECT');
    expect(store.dispositionWrites[0]).toMatchObject({
      action: 'REJECT',
      rejectionReason: 'The proposal does not follow from the cited source.',
      assessment: null,
    });
  });

  it.each([
    {
      kind: 'NOT_FOUND',
      code: 'NOT_FOUND',
      message: 'The tailoring assistant run is unavailable.',
    },
    {
      kind: 'NOT_PROPOSED',
      code: 'BAD_REQUEST',
      message: 'Only a completed assistant proposal can be adjudicated.',
    },
    {
      kind: 'ALREADY_DISPOSED',
      code: 'VERSION_CONFLICT',
      message: 'This assistant proposal has already been adjudicated.',
    },
  ] as const)(
    'surfaces the store’s $kind verdict as a usable error',
    async ({ kind, code, message }) => {
      const run = await proposedRun();
      store.dispositionResult = { kind } as RecordAssistantDispositionResult;

      await expect(
        service.disposition(principal(), run.id, { action: 'ACCEPT' }),
      ).rejects.toMatchObject({
        code,
        message,
      });
    },
  );

  it('a predecessor conflict names the assessment that got there first', async () => {
    const run = await proposedRun();
    const currentAssessmentId = '0190f000-0000-7000-8000-000000000030';
    store.dispositionResult = { kind: 'PREDECESSOR_CONFLICT', currentAssessmentId };

    await expect(
      service.disposition(principal(), run.id, { action: 'ACCEPT' }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message:
        'The authoritative assessment changed; reload the matrix before accepting this proposal.',
      details: { currentAssessmentId },
    });
  });
});
