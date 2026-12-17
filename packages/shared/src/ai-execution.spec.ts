// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  AiInputReferenceSchema,
  AiPolicyContextSchema,
  AiProviderExecutionSchema,
  AiRetrievalScopeSchema,
  AiTokenUsageSchema,
  AiExecutionRecordInputSchema,
  AiTaskSchema,
  AiExecutionOutcomeSchema,
  AiProviderKindSchema,
  AiSecurityConfigurationSchema,
} from './ai-execution';

const baseInput = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  actorPersonId: '0190f000-0000-7000-8000-000000000010',
  actorSessionId: '0190f000-0000-7000-8000-000000000011',
  correlationId: 'corr-abc-123',
  task: 'TAILORING_PROPOSAL' as const,
  providerKind: 'fake' as const,
  model: 'gpt-5.6-terra',
  engine: 'openai-responses',
  promptTemplateVersion: 'tailoring-assist/v2',
  inputReference: {
    projectId: '0190f000-0000-7000-8000-000000000020',
    requirementSetId: '0190f000-0000-7000-8000-000000000021',
    sourceRequirementId: '0190f000-0000-7000-8000-000000000022',
    assistantRunId: '0190f000-0000-7000-8000-000000000023',
    inputSha256: 'a'.repeat(64),
  },
  retrievalScope: { kind: 'PROJECT' as const, projectId: '0190f000-0000-7000-8000-000000000020' },
  policyContext: {
    action: 'tailoring.assistant.request',
    roles: ['ENGINEER'],
    permissionVersion: 1,
  },
  outputHash: 'b'.repeat(64),
  citations: [
    {
      sourceKind: 'REQUIREMENT' as const,
      sourceId: '0190f000-0000-7000-8000-000000000022',
      sourceTag: 'REQ-2.1',
      locator: '2.1',
    },
  ],
  tokenUsage: { promptTokens: 120, completionTokens: 40, totalTokens: 160 },
  cost: { currency: 'USD', amount: '0.0023' },
  latencyMs: 1234,
  limitations: 'Synthetic provider; no retrieval performed.',
  outcome: 'SUCCEEDED' as const,
  failureCode: null,
  assistantRunId: '0190f000-0000-7000-8000-000000000023',
  extractionRunId: null,
};

describe('shared ai-execution contract', () => {
  it('accepts a minimal successful tailoring execution record input', () => {
    const parsed = AiExecutionRecordInputSchema.parse({
      ...baseInput,
      id: '0190f000-0000-7000-8000-000000000099',
    });
    expect(parsed.task).toBe('TAILORING_PROPOSAL');
    expect(parsed.outcome).toBe('SUCCEEDED');
  });

  it('rejects unknown tasks and outcomes', () => {
    expect(AiTaskSchema.safeParse('UNKNOWN_TASK').success).toBe(false);
    expect(AiExecutionOutcomeSchema.safeParse('WEIRD').success).toBe(false);
  });

  it('accepts oracle extraction tasks and provider kinds', () => {
    expect(AiTaskSchema.parse('ORACLE_EXTRACTION_SUBMIT')).toBe('ORACLE_EXTRACTION_SUBMIT');
    expect(AiProviderKindSchema.parse('oracle')).toBe('oracle');
  });

  it('rejects input references without a sha256', () => {
    const bad = {
      ...baseInput,
      inputReference: { ...baseInput.inputReference, inputSha256: 'not-a-sha' },
    };
    expect(AiExecutionRecordInputSchema.safeParse(bad).success).toBe(false);
  });

  it('requires exactly one task-matching domain run and matching input reference', () => {
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        assistantRunId: null,
        inputReference: {
          ...baseInput.inputReference,
          assistantRunId: undefined,
        },
      }).success,
    ).toBe(false);
    expect(
      AiInputReferenceSchema.safeParse({
        ...baseInput.inputReference,
        extractionRunId: '0190f000-0000-7000-8000-000000000025',
      }).success,
    ).toBe(false);
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        assistantRunId: '0190f000-0000-7000-8000-000000000024',
      }).success,
    ).toBe(false);
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        task: 'ORACLE_EXTRACTION_RESULT',
        providerKind: 'oracle',
        model: null,
      }).success,
    ).toBe(false);
  });

  it('accepts a provider-failure outcome with a code and no output hash', () => {
    const failed = {
      ...baseInput,
      outcome: 'FAILED_PROVIDER' as const,
      failureCode: 'MODEL_UNAVAILABLE',
      outputHash: null,
      tokenUsage: null,
      cost: null,
      latencyMs: null,
    };
    const parsed = AiExecutionRecordInputSchema.parse(failed);
    expect(parsed.outcome).toBe('FAILED_PROVIDER');
    expect(parsed.outputHash).toBeNull();
  });

  it('accepts tenant allowlist denial without a model', () => {
    const denied = {
      ...baseInput,
      outcome: 'DENIED_BY_TENANT_ALLOWLIST' as const,
      failureCode: 'PROVIDER_NOT_ALLOWED',
      outputHash: null,
      tokenUsage: null,
      cost: null,
      latencyMs: null,
      limitations: 'Provider not in tenant allowlist.',
    };
    expect(AiExecutionRecordInputSchema.safeParse(denied).success).toBe(true);
  });

  it('rejects inconsistent success, failure, token, and retrieval metadata', () => {
    expect(AiExecutionRecordInputSchema.safeParse({ ...baseInput, outputHash: null }).success).toBe(
      false,
    );
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        outcome: 'FAILED_PROVIDER',
        outputHash: null,
      }).success,
    ).toBe(false);
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        failureCode: 'UNEXPECTED_FAILURE',
      }).success,
    ).toBe(false);
    expect(
      AiTokenUsageSchema.safeParse({
        promptTokens: null,
        completionTokens: null,
        totalTokens: null,
      }).success,
    ).toBe(false);
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        tokenUsage: { promptTokens: 2, completionTokens: 3, totalTokens: 6 },
      }).success,
    ).toBe(false);
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        retrievalScope: { kind: 'NONE', projectId: baseInput.inputReference.projectId },
      }).success,
    ).toBe(false);
  });

  it('validates every retrieval-scope discriminator and policy role uniqueness', () => {
    expect(AiRetrievalScopeSchema.safeParse({ kind: 'REQUIREMENT_SET' }).success).toBe(false);
    expect(
      AiRetrievalScopeSchema.safeParse({
        kind: 'REQUIREMENT_SET',
        requirementSetId: baseInput.inputReference.requirementSetId,
      }).success,
    ).toBe(true);
    expect(AiRetrievalScopeSchema.safeParse({ kind: 'DOCUMENT_REVISION' }).success).toBe(false);
    expect(
      AiRetrievalScopeSchema.safeParse({
        kind: 'DOCUMENT_REVISION',
        documentRevisionId: '0190f000-0000-7000-8000-000000000026',
      }).success,
    ).toBe(true);
    expect(AiRetrievalScopeSchema.safeParse({ kind: 'NONE' }).success).toBe(true);
    expect(
      AiPolicyContextSchema.safeParse({
        action: 'tailoring.assistant.request',
        roles: ['ENGINEER', 'ENGINEER'],
      }).success,
    ).toBe(false);
  });

  it('rejects provider/task mismatches and accepts a complete extraction execution', () => {
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        providerKind: 'oracle',
      }).success,
    ).toBe(false);
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...baseInput,
        model: null,
      }).success,
    ).toBe(false);

    const extractionRunId = '0190f000-0000-7000-8000-000000000027';
    const extraction = {
      ...baseInput,
      task: 'ORACLE_EXTRACTION_RESULT' as const,
      providerKind: 'oracle' as const,
      model: null,
      promptTemplateVersion: 'oracle-extraction/v1',
      inputReference: {
        documentRevisionId: '0190f000-0000-7000-8000-000000000026',
        extractionRunId,
        inputSha256: 'a'.repeat(64),
      },
      retrievalScope: {
        kind: 'DOCUMENT_REVISION' as const,
        documentRevisionId: '0190f000-0000-7000-8000-000000000026',
      },
      citations: [],
      assistantRunId: null,
      extractionRunId,
    };
    expect(AiExecutionRecordInputSchema.safeParse(extraction).success).toBe(true);
    expect(
      AiExecutionRecordInputSchema.safeParse({
        ...extraction,
        providerKind: 'openai',
      }).success,
    ).toBe(false);
  });

  it('validates the generic safe provider execution envelope', () => {
    const schema = AiProviderExecutionSchema(AiTaskSchema);
    expect(
      schema.parse({
        value: 'TAILORING_PROPOSAL',
        model: 'synthetic-model',
        tokenUsage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 },
        cost: null,
      }),
    ).toMatchObject({ value: 'TAILORING_PROPOSAL', model: 'synthetic-model' });
    expect(
      schema.safeParse({
        value: 'UNKNOWN_TASK',
        model: null,
        tokenUsage: null,
        cost: null,
      }).success,
    ).toBe(false);
  });

  it('strictly validates tenant AI provider policy', () => {
    expect(
      AiSecurityConfigurationSchema.parse({
        allowedProviders: [{ kind: 'openai', tasks: ['TAILORING_PROPOSAL'] }],
      }),
    ).toEqual({
      allowedProviders: [{ kind: 'openai', tasks: ['TAILORING_PROPOSAL'] }],
    });
    expect(AiSecurityConfigurationSchema.safeParse({ allowedProviders: [] }).success).toBe(false);
    expect(
      AiSecurityConfigurationSchema.safeParse({
        allowedProviders: [{ kind: 'unknown' }],
      }).success,
    ).toBe(false);
    expect(
      AiSecurityConfigurationSchema.safeParse({
        allowedProviders: [{ kind: 'openai', unexpected: true }],
      }).success,
    ).toBe(false);
  });
});
