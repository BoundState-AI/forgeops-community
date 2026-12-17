// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export const TERRA_HIGH_MODEL = 'gpt-5.6-terra';
export const TERRA_HIGH_REASONING_LEVEL = 'high';
export const TAILORING_ASSISTANT_PROMPT_TEMPLATE_VERSION = 'tailoring-assist/v2';
export const ADJUDICATION_ADVISOR_PROMPT_TEMPLATE_VERSION = 'adjudication-advisor/v1';
export const CONVERSATIONAL_ANSWER_PROMPT_TEMPLATE_VERSION = 'conversational-answer/v1';
export const DECISION_DRAFT_PROMPT_TEMPLATE_VERSION = 'decision-draft/v1';
export const RELATIONSHIP_SUGGESTION_PROMPT_TEMPLATE_VERSION = 'relationship-suggestion/v1';

export const EXTRACTION_PROVIDER_FAILURE_CODE_ALLOWLIST = [
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_TIMEOUT',
  'PROVIDER_REJECTED',
  'NOT_FOUND',
  'TENANT_MISMATCH',
  'JOB_ID_MISMATCH',
  'RULE_PACK',
] as const;

export type AiProviderCallFailureCode =
  | 'MODEL_UNAVAILABLE'
  | 'MODEL_TIMEOUT'
  | (typeof EXTRACTION_PROVIDER_FAILURE_CODE_ALLOWLIST)[number];

const EXTRACTION_PROVIDER_FAILURE_CODES: ReadonlySet<string> = new Set(
  EXTRACTION_PROVIDER_FAILURE_CODE_ALLOWLIST,
);

export function sanitizeExtractionProviderFailureCode(raw: unknown): string {
  return typeof raw === 'string' && EXTRACTION_PROVIDER_FAILURE_CODES.has(raw)
    ? raw
    : 'PROVIDER_REJECTED';
}

export class AiProviderCallError extends Error {
  constructor(readonly failureCode: AiProviderCallFailureCode) {
    super('The AI provider operation failed.');
    this.name = 'AiProviderCallError';
  }
}
