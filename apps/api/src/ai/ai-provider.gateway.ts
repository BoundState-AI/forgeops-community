// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  AdjudicationAdvisorProposalOutputSchema,
  AdjudicationAdvisorQuestionOutputSchema,
  ConversationalProviderAnswerSchema,
  DecisionDraftProviderOutputSchema,
  RelationshipSuggestionProviderOutputSchema,
  suggestionEdgeKey,
  TailoringAssistantProposalSchema,
  type AdjudicationAdvisorProposalInput,
  type AdjudicationAdvisorProposalOutput,
  type AdjudicationAdvisorQuestionInput,
  type AdjudicationAdvisorQuestionOutput,
  type AiCitation,
  type AiCost,
  type AiExecutionOutcome,
  type AiExecutionRecord,
  type AiInputReference,
  type AiProviderKind,
  type AiRetrievalScope,
  type AiTask,
  type AiTokenUsage,
  type AuthenticatedPrincipal,
  type ConversationalProviderAnswer,
  type ConversationalProviderInput,
  type DecisionDraftProviderInput,
  type DecisionDraftProviderOutput,
  type RelationshipSuggestionProviderInput,
  type RelationshipSuggestionProviderOutput,
  type RetrievalCitation,
  type TailoringAssistantInput,
} from '@forgeops/shared';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { emitAiExecutionTelemetry } from '../common/observability/ai-execution.telemetry';
import { getTelemetryRuntime } from '../common/observability/telemetry.runtime';
import {
  ORACLE_EXTRACTION_PROVIDER,
  OracleExtractionProviderError,
  type OracleExtractionJobRef,
  type OracleExtractionProvider,
  type OracleExtractionResult,
  type OracleExtractionStatus,
  type OracleExtractionSubmitRequest,
  type OracleExtractionSubmitResult,
} from '../tailoring/oracle-extraction.provider';
import {
  TAILORING_ASSISTANT_PROVIDER,
  TailoringAssistantProviderError,
  type TailoringAssistantProvider,
  type TailoringAssistantProviderExecution,
} from '../tailoring/tailoring-assistant.provider';
import {
  ADJUDICATION_ADVISOR_PROMPT_TEMPLATE_VERSION,
  AiProviderCallError,
  CONVERSATIONAL_ANSWER_PROMPT_TEMPLATE_VERSION,
  DECISION_DRAFT_PROMPT_TEMPLATE_VERSION,
  RELATIONSHIP_SUGGESTION_PROMPT_TEMPLATE_VERSION,
  TAILORING_ASSISTANT_PROMPT_TEMPLATE_VERSION,
} from './ai-provider.contract';
import { AI_EXECUTION_STORE, type AiExecutionStore } from './ai-execution.store';

type SafeInputReference = Omit<AiInputReference, 'inputSha256'>;
type AssistantAiTask = Extract<
  AiTask,
  | 'TAILORING_PROPOSAL'
  | 'ADJUDICATION_FOCUSED_QUESTION'
  | 'ADJUDICATION_PROPOSAL'
  | 'CONVERSATIONAL_ANSWER'
  | 'DECISION_DRAFT_PROPOSAL'
  | 'RELATIONSHIP_SUGGESTION'
>;

export interface AssistantAiRoute {
  model: string;
  promptTemplateVersion: string;
}

export interface AiInvocationContext {
  principal: AuthenticatedPrincipal;
  action: string;
  inputReference: SafeInputReference;
  retrievalScope: AiRetrievalScope;
}

export interface AiGatewayExecution<T> {
  value: T;
  executionRecord: AiExecutionRecord;
}

interface ProviderDescriptor {
  kind: AiProviderKind;
  model: string | null;
  engine: string;
}

interface ProviderResult<T> {
  output: T;
  outputState: 'PARSED' | 'EMPTY' | 'MALFORMED';
  tokenUsage: AiTokenUsage | null;
  cost: AiCost | null;
}

interface ClassifiedOutput {
  outcome: AiExecutionOutcome;
  outputHash: string | null;
  citations: AiCitation[];
  failureCode: string | null;
  limitations: string | null;
}

interface ExecuteParams<T> {
  context: AiInvocationContext;
  task: AiTask;
  provider: ProviderDescriptor;
  providerOrganizationId: string;
  promptTemplateVersion: string;
  providerInput: unknown;
  call: () => Promise<ProviderResult<T>>;
  classify: (result: ProviderResult<T>) => ClassifiedOutput;
}

export class AiExecutionLedgerError extends Error {
  constructor() {
    super('The AI execution ledger could not record the provider operation.');
    this.name = 'AiExecutionLedgerError';
  }
}

function canonicalizeJson(value: unknown, ancestors = new Set<unknown>()): unknown {
  if (Array.isArray(value)) {
    if (ancestors.has(value)) {
      throw new TypeError('Cyclic JSON value.');
    }
    ancestors.add(value);
    try {
      return value.map((child) => canonicalizeJson(child, ancestors));
    } finally {
      ancestors.delete(value);
    }
  }
  if (typeof value === 'object' && value !== null) {
    if (ancestors.has(value)) {
      throw new TypeError('Cyclic JSON value.');
    }
    ancestors.add(value);
    try {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([left], [right]) => Buffer.from(left, 'utf8').compare(Buffer.from(right, 'utf8')))
          .map(([key, child]) => [key, canonicalizeJson(child, ancestors)]),
      );
    } finally {
      ancestors.delete(value);
    }
  }
  return value;
}

function sha256OrNull(value: unknown): string | null {
  try {
    const serialized = JSON.stringify(canonicalizeJson(value));
    return serialized === undefined
      ? null
      : createHash('sha256').update(serialized, 'utf8').digest('hex');
  } catch {
    return null;
  }
}

function requiredSha256(value: unknown): string {
  const digest = sha256OrNull(value);
  if (digest === null) {
    throw new TypeError('The AI execution value is not canonical JSON.');
  }
  return digest;
}

function elapsedMilliseconds(startedAt: number): number {
  return Math.max(0, Date.now() - startedAt);
}

function assistantProviderResult(
  execution: TailoringAssistantProviderExecution,
): ProviderResult<unknown> {
  return execution;
}

function unavailableLimitations(providerKind: AiProviderKind): string {
  if (providerKind === 'fake') {
    return 'Deterministic in-process provider; token usage and monetary cost are not applicable.';
  }
  if (providerKind === 'oracle') {
    return 'The extraction provider does not report token usage or monetary cost.';
  }
  return 'The provider does not report monetary cost; token usage is captured when supplied.';
}

function classifyTransportState<T>(result: ProviderResult<T>): ClassifiedOutput | null {
  if (result.outputState === 'EMPTY') {
    return {
      outcome: 'FAILED_EMPTY_OUTPUT',
      outputHash: null,
      citations: [],
      failureCode: 'EMPTY_OUTPUT',
      limitations: 'The provider returned no structured output.',
    };
  }
  if (result.outputState === 'MALFORMED') {
    return {
      outcome: 'FAILED_MALFORMED_OUTPUT',
      outputHash: null,
      citations: [],
      failureCode: 'MALFORMED_OUTPUT',
      limitations: 'The provider returned unreadable structured output.',
    };
  }
  return null;
}

function promptTemplateVersionFor(task: AssistantAiTask): string {
  switch (task) {
    case 'TAILORING_PROPOSAL':
      return TAILORING_ASSISTANT_PROMPT_TEMPLATE_VERSION;
    case 'ADJUDICATION_FOCUSED_QUESTION':
    case 'ADJUDICATION_PROPOSAL':
      return ADJUDICATION_ADVISOR_PROMPT_TEMPLATE_VERSION;
    case 'CONVERSATIONAL_ANSWER':
      return CONVERSATIONAL_ANSWER_PROMPT_TEMPLATE_VERSION;
    case 'DECISION_DRAFT_PROPOSAL':
      return DECISION_DRAFT_PROMPT_TEMPLATE_VERSION;
    case 'RELATIONSHIP_SUGGESTION':
      return RELATIONSHIP_SUGGESTION_PROMPT_TEMPLATE_VERSION;
  }
}

function retrievalCitationKey(citation: RetrievalCitation): string {
  return `${citation.recordKind}:${citation.recordId}:${citation.revisionId}`;
}

function citationsAreAuthorized(
  citations: readonly RetrievalCitation[],
  authorized: readonly RetrievalCitation[],
): boolean {
  const authorizedKeys = new Set(authorized.map(retrievalCitationKey));
  const citationKeys = citations.map(retrievalCitationKey);
  return (
    citationKeys.length === new Set(citationKeys).size &&
    citationKeys.every((key) => authorizedKeys.has(key))
  );
}

function interactionSuccess(
  output: { citations: RetrievalCitation[] },
  providerKind: AiProviderKind,
): ClassifiedOutput {
  return {
    outcome: 'SUCCEEDED',
    outputHash: requiredSha256(output),
    citations: output.citations.map((citation) => ({
      sourceKind: citation.recordKind,
      sourceId: citation.recordId,
      sourceTag: null,
      locator: citation.revisionId,
    })),
    failureCode: null,
    limitations: unavailableLimitations(providerKind),
  };
}

@Injectable()
export class AiProviderGateway {
  constructor(
    @Inject(AI_EXECUTION_STORE) private readonly store: AiExecutionStore,
    @Inject(TAILORING_ASSISTANT_PROVIDER)
    private readonly assistantProvider: TailoringAssistantProvider,
    @Inject(ORACLE_EXTRACTION_PROVIDER)
    private readonly extractionProvider: OracleExtractionProvider,
  ) {}

  extractionProviderKind(): 'ORACLE' | 'FAKE' {
    return this.extractionProvider.kind === 'oracle' ? 'ORACLE' : 'FAKE';
  }

  assistantRoute(task: AssistantAiTask): AssistantAiRoute {
    return {
      model: this.assistantProvider.model,
      promptTemplateVersion: promptTemplateVersionFor(task),
    };
  }

  async proposeTailoring(
    context: AiInvocationContext,
    input: TailoringAssistantInput,
  ): Promise<unknown> {
    return this.execute({
      context,
      task: 'TAILORING_PROPOSAL',
      provider: this.assistantProvider,
      providerOrganizationId: input.organizationId,
      promptTemplateVersion: TAILORING_ASSISTANT_PROMPT_TEMPLATE_VERSION,
      providerInput: input,
      call: async () => assistantProviderResult(await this.assistantProvider.propose(input)),
      classify: (result) => {
        const transportFailure = classifyTransportState(result);
        if (transportFailure !== null) {
          return transportFailure;
        }
        const parsed = TailoringAssistantProposalSchema.safeParse(result.output);
        if (!parsed.success) {
          return this.malformedOutput(result.output);
        }
        return {
          outcome: 'SUCCEEDED',
          outputHash: requiredSha256(parsed.data),
          citations: parsed.data.citedSupportingSourceText.map(() => ({
            sourceKind: 'REQUIREMENT',
            sourceId: input.sourceRequirementId,
            sourceTag: input.requirement.sourceTag,
            locator: input.requirement.locator.section,
          })),
          failureCode: null,
          limitations: unavailableLimitations(this.assistantProvider.kind),
        };
      },
    });
  }

  async askAdjudicationQuestion(
    context: AiInvocationContext,
    input: AdjudicationAdvisorQuestionInput,
    isOutputAdmissible: (output: AdjudicationAdvisorQuestionOutput) => boolean,
  ): Promise<unknown> {
    return this.execute({
      context,
      task: 'ADJUDICATION_FOCUSED_QUESTION',
      provider: this.assistantProvider,
      providerOrganizationId: input.organizationId,
      promptTemplateVersion: ADJUDICATION_ADVISOR_PROMPT_TEMPLATE_VERSION,
      providerInput: input,
      call: async () =>
        assistantProviderResult(await this.assistantProvider.askFocusedQuestion(input)),
      classify: (result) => {
        const transportFailure = classifyTransportState(result);
        if (transportFailure !== null) {
          return transportFailure;
        }
        const parsed = AdjudicationAdvisorQuestionOutputSchema.safeParse(result.output);
        if (!parsed.success) {
          return this.malformedOutput(result.output);
        }
        if (!isOutputAdmissible(parsed.data)) {
          return this.domainRejectedOutput(parsed.data);
        }
        return this.adjudicationSuccess(parsed.data, this.assistantProvider.kind);
      },
    });
  }

  async proposeAdjudication(
    context: AiInvocationContext,
    input: AdjudicationAdvisorProposalInput,
    isOutputAdmissible: (output: AdjudicationAdvisorProposalOutput) => boolean,
  ): Promise<unknown> {
    return this.execute({
      context,
      task: 'ADJUDICATION_PROPOSAL',
      provider: this.assistantProvider,
      providerOrganizationId: input.organizationId,
      promptTemplateVersion: ADJUDICATION_ADVISOR_PROMPT_TEMPLATE_VERSION,
      providerInput: input,
      call: async () => assistantProviderResult(await this.assistantProvider.propose(input)),
      classify: (result) => {
        const transportFailure = classifyTransportState(result);
        if (transportFailure !== null) {
          return transportFailure;
        }
        const parsed = AdjudicationAdvisorProposalOutputSchema.safeParse(result.output);
        if (!parsed.success) {
          return this.malformedOutput(result.output);
        }
        if (!isOutputAdmissible(parsed.data)) {
          return this.domainRejectedOutput(parsed.data);
        }
        return this.adjudicationSuccess(parsed.data, this.assistantProvider.kind);
      },
    });
  }

  async answerConversation(
    context: AiInvocationContext,
    input: ConversationalProviderInput,
  ): Promise<AiGatewayExecution<ConversationalProviderAnswer>> {
    const execution = await this.executeRecorded({
      context,
      task: 'CONVERSATIONAL_ANSWER',
      provider: this.assistantProvider,
      providerOrganizationId: input.organizationId,
      promptTemplateVersion: CONVERSATIONAL_ANSWER_PROMPT_TEMPLATE_VERSION,
      providerInput: input,
      call: async () =>
        assistantProviderResult(await this.assistantProvider.answerConversation(input)),
      classify: (result) => {
        const transportFailure = classifyTransportState(result);
        if (transportFailure !== null) return transportFailure;
        const parsed = ConversationalProviderAnswerSchema.safeParse(result.output);
        if (!parsed.success || !citationsAreAuthorized(parsed.data.citations, input.citations)) {
          return this.domainRejectedOutput(result.output);
        }
        return interactionSuccess(parsed.data, this.assistantProvider.kind);
      },
    });
    if (execution.executionRecord.outcome !== 'SUCCEEDED') {
      throw new ForgeOpsError('INTERNAL', 'The conversational answer is temporarily unavailable.');
    }
    return {
      value: ConversationalProviderAnswerSchema.parse(execution.output),
      executionRecord: execution.executionRecord,
    };
  }

  async draftDecision(
    context: AiInvocationContext,
    input: DecisionDraftProviderInput,
  ): Promise<AiGatewayExecution<DecisionDraftProviderOutput>> {
    const execution = await this.executeRecorded({
      context,
      task: 'DECISION_DRAFT_PROPOSAL',
      provider: this.assistantProvider,
      providerOrganizationId: input.organizationId,
      promptTemplateVersion: DECISION_DRAFT_PROMPT_TEMPLATE_VERSION,
      providerInput: input,
      call: async () => assistantProviderResult(await this.assistantProvider.draftDecision(input)),
      classify: (result) => {
        const transportFailure = classifyTransportState(result);
        if (transportFailure !== null) return transportFailure;
        const parsed = DecisionDraftProviderOutputSchema.safeParse(result.output);
        if (!parsed.success || !citationsAreAuthorized(parsed.data.citations, input.citations)) {
          return this.domainRejectedOutput(result.output);
        }
        return interactionSuccess(parsed.data, this.assistantProvider.kind);
      },
    });
    if (execution.executionRecord.outcome !== 'SUCCEEDED') {
      throw new ForgeOpsError('INTERNAL', 'The decision draft is temporarily unavailable.');
    }
    return {
      value: DecisionDraftProviderOutputSchema.parse(execution.output),
      executionRecord: execution.executionRecord,
    };
  }

  async suggestRelationships(
    context: AiInvocationContext,
    input: RelationshipSuggestionProviderInput,
  ): Promise<AiGatewayExecution<RelationshipSuggestionProviderOutput>> {
    const execution = await this.executeRecorded({
      context,
      task: 'RELATIONSHIP_SUGGESTION',
      provider: this.assistantProvider,
      providerOrganizationId: input.organizationId,
      promptTemplateVersion: RELATIONSHIP_SUGGESTION_PROMPT_TEMPLATE_VERSION,
      providerInput: input,
      call: async () =>
        assistantProviderResult(await this.assistantProvider.suggestRelationships(input)),
      classify: (result) => {
        const transportFailure = classifyTransportState(result);
        if (transportFailure !== null) return transportFailure;
        const parsed = RelationshipSuggestionProviderOutputSchema.safeParse(result.output);
        if (!parsed.success) {
          return this.domainRejectedOutput(result.output);
        }
        // Provider may only return edges from the deterministic authorized candidate set.
        const admitted = new Set(
          input.candidateSuggestions.map((candidate) => suggestionEdgeKey(candidate)),
        );
        const subset = parsed.data.suggestions.every((suggestion) =>
          admitted.has(suggestionEdgeKey(suggestion)),
        );
        if (!subset) {
          return this.domainRejectedOutput(parsed.data);
        }
        return {
          outcome: 'SUCCEEDED',
          outputHash: requiredSha256(parsed.data),
          citations: [],
          failureCode: null,
          limitations: unavailableLimitations(this.assistantProvider.kind),
        };
      },
    });
    if (execution.executionRecord.outcome !== 'SUCCEEDED') {
      throw new ForgeOpsError(
        'INTERNAL',
        'The relationship suggestion result is temporarily unavailable.',
      );
    }
    return {
      value: RelationshipSuggestionProviderOutputSchema.parse(execution.output),
      executionRecord: execution.executionRecord,
    };
  }

  async submitExtraction(
    context: AiInvocationContext,
    request: OracleExtractionSubmitRequest,
  ): Promise<OracleExtractionSubmitResult> {
    return this.executeOracle(
      context,
      'ORACLE_EXTRACTION_SUBMIT',
      `oracle-extraction/${request.contractVersion}`,
      request.organizationId,
      request,
      () => this.extractionProvider.submit(request),
    );
  }

  async getExtractionStatus(
    context: AiInvocationContext,
    request: OracleExtractionJobRef,
    contractVersion: string,
  ): Promise<OracleExtractionStatus> {
    return this.executeOracle(
      context,
      'ORACLE_EXTRACTION_STATUS',
      `oracle-extraction/${contractVersion}`,
      request.organizationId,
      request,
      () => this.extractionProvider.getStatus(request),
    );
  }

  async fetchExtractionResult(
    context: AiInvocationContext,
    request: OracleExtractionJobRef,
    contractVersion: string,
  ): Promise<OracleExtractionResult> {
    return this.executeOracle(
      context,
      'ORACLE_EXTRACTION_RESULT',
      `oracle-extraction/${contractVersion}`,
      request.organizationId,
      request,
      () => this.extractionProvider.fetchResult(request),
    );
  }

  async cancelExtraction(
    context: AiInvocationContext,
    request: OracleExtractionJobRef,
    contractVersion: string,
  ): Promise<void> {
    return this.executeOracle(
      context,
      'ORACLE_EXTRACTION_CANCEL',
      `oracle-extraction/${contractVersion}`,
      request.organizationId,
      request,
      () => this.extractionProvider.cancel(request),
      'CANCELLED',
    );
  }

  private async executeOracle<T>(
    context: AiInvocationContext,
    task: AiTask,
    promptTemplateVersion: string,
    providerOrganizationId: string,
    providerInput: unknown,
    call: () => Promise<T>,
    outcome: AiExecutionOutcome = 'SUCCEEDED',
  ): Promise<T> {
    return this.execute({
      context,
      task,
      provider: this.extractionProvider,
      providerOrganizationId,
      promptTemplateVersion,
      providerInput,
      call: async () => ({
        output: await call(),
        outputState: 'PARSED',
        tokenUsage: null,
        cost: null,
      }),
      classify: (result) => ({
        outcome,
        outputHash: result.output === undefined ? null : requiredSha256(result.output),
        citations: [],
        failureCode: null,
        limitations: unavailableLimitations(this.extractionProvider.kind),
      }),
    });
  }

  private async execute<T>(params: ExecuteParams<T>): Promise<T> {
    return (await this.executeRecorded(params)).output;
  }

  private async executeRecorded<T>(
    params: ExecuteParams<T>,
  ): Promise<{ output: T; executionRecord: AiExecutionRecord }> {
    if (params.providerOrganizationId !== params.context.principal.organizationId) {
      throw new ForgeOpsError('FORBIDDEN', 'AI execution is not permitted for this organization.');
    }
    const inputSha256 = requiredSha256(params.providerInput);
    await this.assertTenantAllows(
      params.context.principal.organizationId,
      params.task,
      params.provider.kind,
    );
    const startedAt = Date.now();
    const providerSpan = getTelemetryRuntime().startSpan('ai.provider.execute', {
      task: params.task,
      providerKind: params.provider.kind,
      engine: params.provider.engine,
      promptTemplateVersion: params.promptTemplateVersion,
    });
    let result: ProviderResult<T>;
    try {
      result = await params.call();
    } catch (error) {
      const providerError = this.providerCallError(error, params.provider.kind);
      const surfacedError =
        error instanceof TailoringAssistantProviderError ||
        error instanceof OracleExtractionProviderError
          ? providerError
          : error;
      const failure = this.classifyProviderFailure(providerError);
      try {
        await this.appendOrThrow(params, inputSha256, {
          ...failure,
          tokenUsage: null,
          cost: null,
          latencyMs: elapsedMilliseconds(startedAt),
        });
      } finally {
        providerSpan.end('ERROR', {
          outcome: failure.outcome,
          failureCode: failure.failureCode ?? 'UNKNOWN',
        });
      }
      throw surfacedError;
    }

    let classified: ClassifiedOutput;
    try {
      classified = params.classify(result);
    } catch (error) {
      try {
        await this.appendOrThrow(params, inputSha256, {
          outcome: 'FAILED_MALFORMED_OUTPUT',
          outputHash: sha256OrNull(result.output),
          citations: [],
          failureCode: 'OUTPUT_CLASSIFICATION_FAILED',
          limitations: 'The provider output could not be safely classified.',
          tokenUsage: result.tokenUsage,
          cost: result.cost,
          latencyMs: elapsedMilliseconds(startedAt),
        });
      } finally {
        providerSpan.end('ERROR', {
          outcome: 'FAILED_MALFORMED_OUTPUT',
          failureCode: 'OUTPUT_CLASSIFICATION_FAILED',
        });
      }
      throw error;
    }
    let executionRecord: AiExecutionRecord;
    try {
      executionRecord = await this.appendOrThrow(params, inputSha256, {
        ...classified,
        tokenUsage: result.tokenUsage,
        cost: result.cost,
        latencyMs: elapsedMilliseconds(startedAt),
      });
    } finally {
      providerSpan.end(classified.outcome === 'SUCCEEDED' ? 'OK' : 'ERROR', {
        outcome: classified.outcome,
        failureCode: classified.failureCode ?? 'NONE',
      });
    }
    return { output: result.output, executionRecord };
  }

  private async assertTenantAllows(
    organizationId: string,
    task: AiTask,
    providerKind: AiProviderKind,
  ): Promise<void> {
    let allowed: ReadonlyArray<AiProviderKind>;
    try {
      allowed = await this.store.getAllowedProviderKinds(organizationId, task);
    } catch {
      throw new ForgeOpsError('FORBIDDEN', 'AI execution is not permitted for this organization.');
    }
    if (!allowed.includes(providerKind)) {
      throw new ForgeOpsError('FORBIDDEN', 'AI execution is not permitted for this organization.');
    }
  }

  private async appendOrThrow<T>(
    params: ExecuteParams<T>,
    inputSha256: string,
    result: ClassifiedOutput & {
      tokenUsage: AiTokenUsage | null;
      cost: AiCost | null;
      latencyMs: number;
    },
  ): Promise<AiExecutionRecord> {
    const principal = params.context.principal;
    try {
      const executionRecord = await this.store.append({
        organizationId: principal.organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        correlationId:
          params.context.inputReference.assistantRunId ??
          params.context.inputReference.extractionRunId ??
          params.context.inputReference.aiInteractionRunId ??
          null,
        task: params.task,
        providerKind: params.provider.kind,
        model: params.provider.model,
        engine: params.provider.engine,
        promptTemplateVersion: params.promptTemplateVersion,
        inputReference: {
          ...params.context.inputReference,
          inputSha256,
        },
        retrievalScope: params.context.retrievalScope,
        policyContext: {
          action: params.context.action,
          roles: principal.roleKeys,
          permissionVersion: null,
        },
        outputHash: result.outputHash,
        citations: result.citations,
        tokenUsage: result.tokenUsage,
        cost: result.cost,
        latencyMs: result.latencyMs,
        limitations: result.limitations,
        outcome: result.outcome,
        failureCode: result.failureCode,
        assistantRunId: params.context.inputReference.assistantRunId ?? null,
        extractionRunId: params.context.inputReference.extractionRunId ?? null,
        aiInteractionRunId: params.context.inputReference.aiInteractionRunId ?? null,
      });
      emitAiExecutionTelemetry({
        task: params.task,
        providerKind: params.provider.kind,
        model: params.provider.model,
        engine: params.provider.engine,
        promptTemplateVersion: params.promptTemplateVersion,
        outcome: result.outcome,
        failureCode: result.failureCode,
        latencyMs: result.latencyMs,
        cost: result.cost,
        tokenUsage: result.tokenUsage,
      });
      return executionRecord;
    } catch {
      throw new AiExecutionLedgerError();
    }
  }

  private malformedOutput(output: unknown): ClassifiedOutput {
    return {
      outcome: 'FAILED_MALFORMED_OUTPUT',
      outputHash: output === undefined ? null : sha256OrNull(output),
      citations: [],
      failureCode: 'MALFORMED_OUTPUT',
      limitations: 'The provider output did not satisfy the task contract.',
    };
  }

  private domainRejectedOutput(output: unknown): ClassifiedOutput {
    return {
      outcome: 'FAILED_MALFORMED_OUTPUT',
      outputHash: sha256OrNull(output),
      citations: [],
      failureCode: 'DOMAIN_REJECTED_OUTPUT',
      limitations: 'The provider output was rejected by the task domain before persistence.',
    };
  }

  private adjudicationSuccess(
    output: {
      citedSupportingSourceText: Array<{
        sourceKind: 'REQUIREMENT' | 'SESSION_CLAIM' | 'EVIDENCE_SUMMARY';
        sourceId: string;
        sourceTag: string | null;
        locator: { section: string | null } | null;
      }>;
    },
    providerKind: AiProviderKind,
  ): ClassifiedOutput {
    return {
      outcome: 'SUCCEEDED',
      outputHash: requiredSha256(output),
      citations: output.citedSupportingSourceText.map((citation) => ({
        sourceKind: citation.sourceKind,
        sourceId: citation.sourceId,
        sourceTag: citation.sourceTag,
        locator: citation.locator?.section ?? null,
      })),
      failureCode: null,
      limitations: unavailableLimitations(providerKind),
    };
  }

  private providerCallError(error: unknown, providerKind: AiProviderKind): AiProviderCallError {
    if (error instanceof TailoringAssistantProviderError) {
      return new AiProviderCallError(error.failureCode);
    }
    if (error instanceof OracleExtractionProviderError) {
      return new AiProviderCallError(error.failureCode);
    }
    return new AiProviderCallError(
      providerKind === 'oracle' ? 'PROVIDER_UNAVAILABLE' : 'MODEL_UNAVAILABLE',
    );
  }

  private classifyProviderFailure(error: AiProviderCallError): ClassifiedOutput {
    const isModelFailure =
      error.failureCode === 'MODEL_UNAVAILABLE' || error.failureCode === 'MODEL_TIMEOUT';
    return {
      outcome: 'FAILED_PROVIDER',
      outputHash: null,
      citations: [],
      failureCode: error.failureCode,
      limitations: isModelFailure
        ? error.failureCode === 'MODEL_TIMEOUT'
          ? 'The model provider timed out.'
          : 'The model provider was unavailable.'
        : 'The extraction provider operation failed.',
    };
  }
}
