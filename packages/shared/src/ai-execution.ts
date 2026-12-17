// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * M3.1 AI execution ledger contract.
 *
 * Every consequential model/reasoning execution writes exactly one row.
 * The record is append-only platform provenance. Domain objects
 * (AssistantRun, ExtractionRun) remain the authoritative run records.
 *
 * Inputs are captured by immutable reference + hash only.
 * No credentials, raw bodies, presigned URLs, or secret material.
 */

export const AiTaskSchema = z.enum([
  'TAILORING_PROPOSAL',
  'ADJUDICATION_FOCUSED_QUESTION',
  'ADJUDICATION_PROPOSAL',
  'ORACLE_EXTRACTION_SUBMIT',
  'ORACLE_EXTRACTION_STATUS',
  'ORACLE_EXTRACTION_RESULT',
  'ORACLE_EXTRACTION_CANCEL',
  'CONVERSATIONAL_ANSWER',
  'DECISION_DRAFT_PROPOSAL',
  'RELATIONSHIP_SUGGESTION',
]);
export type AiTask = z.infer<typeof AiTaskSchema>;

export const AiExecutionOutcomeSchema = z.enum([
  'SUCCEEDED',
  'FAILED_PROVIDER',
  'FAILED_MALFORMED_OUTPUT',
  'FAILED_EMPTY_OUTPUT',
  'CANCELLED',
  'DENIED_BY_POLICY',
  'DENIED_BY_TENANT_ALLOWLIST',
]);
export type AiExecutionOutcome = z.infer<typeof AiExecutionOutcomeSchema>;

export const AiProviderKindSchema = z.enum(['openai', 'oracle', 'fake']);
export type AiProviderKind = z.infer<typeof AiProviderKindSchema>;

export const AiProviderAllowlistEntrySchema = z
  .object({
    kind: AiProviderKindSchema,
    tasks: z.array(AiTaskSchema).min(1).optional(),
  })
  .strict();

export const AiSecurityConfigurationSchema = z
  .object({
    allowedProviders: z.array(AiProviderAllowlistEntrySchema).min(1),
  })
  .strict();

export type AiSecurityConfiguration = z.infer<typeof AiSecurityConfigurationSchema>;

/** Safe, hashed/immutable reference to the inputs for the execution. */
export const AiInputReferenceSchema = z
  .object({
    /** Domain object ids for correlation (never secrets). */
    projectId: z.uuid().optional(),
    requirementSetId: z.uuid().optional(),
    sourceRequirementId: z.uuid().optional(),
    documentRevisionId: z.uuid().optional(),
    canonicalSourceArtifactId: z.uuid().optional(),
    adjudicationSessionId: z.uuid().optional(),
    extractionRunId: z.uuid().optional(),
    assistantRunId: z.uuid().optional(),
    aiInteractionRunId: z.uuid().optional(),
    /** Stable hash of the redacted input payload presented to the provider. */
    inputSha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict()
  .superRefine((value, context) => {
    const runReferences = [
      value.assistantRunId,
      value.extractionRunId,
      value.aiInteractionRunId,
    ].filter((identifier) => identifier !== undefined);
    if (runReferences.length !== 1) {
      context.addIssue({
        code: 'custom',
        path: ['assistantRunId'],
        message: 'Exactly one assistant, extraction, or interaction run reference is required.',
      });
    }
  });
export type AiInputReference = z.infer<typeof AiInputReferenceSchema>;

/** Safe citation pointers (record ids + minimal locator). No full text. */
export const AiCitationSchema = z
  .object({
    sourceKind: z.enum([
      'REQUIREMENT',
      'SESSION_CLAIM',
      'EVIDENCE_SUMMARY',
      'DOCUMENT_REVISION',
      'WORK_ITEM',
      'SOURCE_REQUIREMENT',
      'NARRATIVE_DOCUMENT',
    ]),
    sourceId: z.uuid(),
    sourceTag: z.string().max(200).nullable().optional(),
    locator: z.string().max(500).nullable().optional(),
  })
  .strict();
export type AiCitation = z.infer<typeof AiCitationSchema>;

/** Token usage when the provider surfaces it; null when not applicable. */
export const AiTokenUsageSchema = z
  .object({
    promptTokens: z.number().int().nonnegative().nullable(),
    completionTokens: z.number().int().nonnegative().nullable(),
    totalTokens: z.number().int().nonnegative().nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.promptTokens === null &&
      value.completionTokens === null &&
      value.totalTokens === null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['totalTokens'],
        message: 'Token usage must contain at least one reported value.',
      });
    }
    if (
      value.promptTokens !== null &&
      value.completionTokens !== null &&
      value.totalTokens !== null &&
      value.totalTokens !== value.promptTokens + value.completionTokens
    ) {
      context.addIssue({
        code: 'custom',
        path: ['totalTokens'],
        message: 'Total tokens must equal prompt plus completion tokens.',
      });
    }
  });
export type AiTokenUsage = z.infer<typeof AiTokenUsageSchema>;

/** Cost when the provider surfaces it; null when not applicable or unknown. */
export const AiCostSchema = z
  .object({
    currency: z.string().trim().min(1).max(16),
    amount: z.string().regex(/^[0-9]+(\.[0-9]+)?$/),
  })
  .strict();
export type AiCost = z.infer<typeof AiCostSchema>;

/**
 * Retrieval scope/context placeholder for M3.2.
 * M3.1 records the declared scope without implementing permission filtering.
 */
export const AiRetrievalScopeSchema = z
  .object({
    kind: z.enum(['ORGANIZATION', 'PROJECT', 'REQUIREMENT_SET', 'DOCUMENT_REVISION', 'NONE']),
    projectId: z.uuid().nullable().optional(),
    requirementSetId: z.uuid().nullable().optional(),
    documentRevisionId: z.uuid().nullable().optional(),
    note: z.string().max(500).nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const requiredId =
      value.kind === 'PROJECT'
        ? value.projectId
        : value.kind === 'REQUIREMENT_SET'
          ? value.requirementSetId
          : value.kind === 'DOCUMENT_REVISION'
            ? value.documentRevisionId
            : null;
    if (
      value.kind !== 'NONE' &&
      value.kind !== 'ORGANIZATION' &&
      (requiredId === undefined || requiredId === null)
    ) {
      context.addIssue({
        code: 'custom',
        path: [
          value.kind === 'PROJECT'
            ? 'projectId'
            : value.kind === 'REQUIREMENT_SET'
              ? 'requirementSetId'
              : 'documentRevisionId',
        ],
        message: 'The retrieval scope identifier must match its kind.',
      });
    }
    if (
      (value.kind === 'NONE' || value.kind === 'ORGANIZATION') &&
      [value.projectId, value.requirementSetId, value.documentRevisionId].some(
        (identifier) => identifier !== undefined && identifier !== null,
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['kind'],
        message: 'An unscoped retrieval kind cannot include record identifiers.',
      });
    }
  });
export type AiRetrievalScope = z.infer<typeof AiRetrievalScopeSchema>;

/** Policy and permissions context captured at execution time (safe snapshot). */
export const AiPolicyContextSchema = z
  .object({
    action: z.string().trim().min(1).max(160),
    roles: z.array(z.string().trim().min(1).max(120)).max(100),
    permissionVersion: z.number().int().nonnegative().nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.roles).size !== value.roles.length) {
      context.addIssue({
        code: 'custom',
        path: ['roles'],
        message: 'Authorization roles must be unique.',
      });
    }
  });
export type AiPolicyContext = z.infer<typeof AiPolicyContextSchema>;

/** The ledger row contract. */
const AiExecutionRecordBaseSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    occurredAt: z.date(),
    actorPersonId: z.uuid().nullable(),
    actorSessionId: z.uuid().nullable(),
    correlationId: z.string().max(64).nullable(),
    task: AiTaskSchema,
    providerKind: AiProviderKindSchema,
    model: z.string().max(200).nullable(),
    engine: z.string().min(1).max(120),
    promptTemplateVersion: z.string().min(1).max(120),
    inputReference: AiInputReferenceSchema,
    retrievalScope: AiRetrievalScopeSchema,
    policyContext: AiPolicyContextSchema,
    outputHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    citations: z.array(AiCitationSchema),
    tokenUsage: AiTokenUsageSchema.nullable(),
    cost: AiCostSchema.nullable(),
    latencyMs: z.number().int().nonnegative().nullable(),
    limitations: z.string().max(2000).nullable(),
    outcome: AiExecutionOutcomeSchema,
    failureCode: z.string().max(80).nullable(),
    /** Link to domain run when applicable (for join, not authority). */
    assistantRunId: z.uuid().nullable(),
    extractionRunId: z.uuid().nullable(),
    aiInteractionRunId: z.uuid().nullable().default(null),
  })
  .strict();

type AiExecutionRecordBase = z.infer<typeof AiExecutionRecordBaseSchema>;

const assistantTasks = new Set<AiTask>([
  'TAILORING_PROPOSAL',
  'ADJUDICATION_FOCUSED_QUESTION',
  'ADJUDICATION_PROPOSAL',
]);

const interactionTasks = new Set<AiTask>([
  'CONVERSATIONAL_ANSWER',
  'DECISION_DRAFT_PROPOSAL',
  'RELATIONSHIP_SUGGESTION',
]);

function validateExecutionRecord(value: AiExecutionRecordBase, context: z.RefinementCtx): void {
  const isAssistantTask = assistantTasks.has(value.task);
  const isInteractionTask = interactionTasks.has(value.task);
  const expectedRunId = isAssistantTask
    ? value.assistantRunId
    : isInteractionTask
      ? value.aiInteractionRunId
      : value.extractionRunId;
  const unexpectedRunIds = isAssistantTask
    ? [value.extractionRunId, value.aiInteractionRunId]
    : isInteractionTask
      ? [value.assistantRunId, value.extractionRunId]
      : [value.assistantRunId, value.aiInteractionRunId];
  const referencedRunId = isAssistantTask
    ? value.inputReference.assistantRunId
    : isInteractionTask
      ? value.inputReference.aiInteractionRunId
      : value.inputReference.extractionRunId;

  if (expectedRunId === null || unexpectedRunIds.some((identifier) => identifier !== null)) {
    context.addIssue({
      code: 'custom',
      path: [
        isAssistantTask
          ? 'assistantRunId'
          : isInteractionTask
            ? 'aiInteractionRunId'
            : 'extractionRunId',
      ],
      message: 'The execution task must link to exactly one matching domain run.',
    });
  } else if (referencedRunId !== expectedRunId) {
    context.addIssue({
      code: 'custom',
      path: ['inputReference'],
      message: 'The input reference and execution row must identify the same domain run.',
    });
  }

  if (
    (isAssistantTask && value.providerKind === 'oracle') ||
    (isInteractionTask && value.providerKind === 'oracle') ||
    (!isAssistantTask && !isInteractionTask && value.providerKind === 'openai')
  ) {
    context.addIssue({
      code: 'custom',
      path: ['providerKind'],
      message: 'The provider kind is not valid for this task.',
    });
  }
  if ((isAssistantTask || isInteractionTask) && value.model === null) {
    context.addIssue({
      code: 'custom',
      path: ['model'],
      message: 'Assistant and interaction executions must identify the selected model.',
    });
  }

  const succeeded = value.outcome === 'SUCCEEDED';
  const failed = value.outcome.startsWith('FAILED_') || value.outcome.startsWith('DENIED_');
  if (succeeded && value.outputHash === null) {
    context.addIssue({
      code: 'custom',
      path: ['outputHash'],
      message: 'A successful execution must record its output hash.',
    });
  }
  if (failed === (value.failureCode === null)) {
    context.addIssue({
      code: 'custom',
      path: ['failureCode'],
      message: failed
        ? 'A failed execution must record a safe failure code.'
        : 'A non-failed execution cannot record a failure code.',
    });
  }
}

export const AiExecutionRecordSchema =
  AiExecutionRecordBaseSchema.superRefine(validateExecutionRecord);
export type AiExecutionRecord = z.infer<typeof AiExecutionRecordSchema>;

/** Input for appending a record. The recorder assigns id and occurredAt. */
export const AiExecutionRecordInputSchema = AiExecutionRecordBaseSchema.omit({
  id: true,
  occurredAt: true,
})
  .extend({
    id: z.uuid().optional(),
  })
  .superRefine((value, context) =>
    validateExecutionRecord(
      {
        ...value,
        id: value.id ?? '00000000-0000-0000-0000-000000000000',
        occurredAt: new Date(0),
      },
      context,
    ),
  );
export type AiExecutionRecordInput = z.infer<typeof AiExecutionRecordInputSchema>;

/**
 * Safe execution envelope returned by provider boundaries for M3.1.
 * Never contains raw response bodies, credentials, or diagnostics.
 * Token/cost are explicit null when the provider does not surface them.
 */
export const AiProviderExecutionSchema = <T extends z.ZodTypeAny>(valueSchema: T) =>
  z.object({
    value: valueSchema,
    model: z.string().max(200).nullable(),
    tokenUsage: AiTokenUsageSchema.nullable(),
    cost: AiCostSchema.nullable(),
  });
export type AiProviderExecution<T> = {
  value: T;
  model: string | null;
  tokenUsage: AiTokenUsage | null;
  cost: AiCost | null;
};
