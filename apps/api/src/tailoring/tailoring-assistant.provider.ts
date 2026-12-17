// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Injectable } from '@nestjs/common';
import {
  RELATIONSHIP_TYPES,
  type AdjudicationAdvisorProposalInput,
  type AdjudicationAdvisorQuestionInput,
  type AiCost,
  type AiProviderKind,
  type AiTokenUsage,
  type ConversationalProviderInput,
  type DecisionDraftProviderInput,
  type RelationshipSuggestionProviderInput,
  type TailoringAssistantInput,
  type TailoringAssistantProposal,
} from '@forgeops/shared';

import { TERRA_HIGH_MODEL, TERRA_HIGH_REASONING_LEVEL } from '../ai/ai-provider.contract';

export {
  ADJUDICATION_ADVISOR_PROMPT_TEMPLATE_VERSION,
  TAILORING_ASSISTANT_PROMPT_TEMPLATE_VERSION,
  TERRA_HIGH_MODEL,
  TERRA_HIGH_REASONING_LEVEL,
} from '../ai/ai-provider.contract';

/**
 * The only model boundary in ForgeOps. The service owns persistence and Zod
 * validation; a provider returns an untrusted JSON value and never receives a
 * Prisma client or an authoritative-write capability.
 */
export interface TailoringAssistantProvider {
  readonly kind: Extract<AiProviderKind, 'openai' | 'fake'>;
  readonly model: string;
  readonly engine: string;
  propose(
    input: TailoringAssistantInput | AdjudicationAdvisorProposalInput,
  ): Promise<TailoringAssistantProviderExecution>;
  askFocusedQuestion(
    input: AdjudicationAdvisorQuestionInput,
  ): Promise<TailoringAssistantProviderExecution>;
  answerConversation(
    input: ConversationalProviderInput,
  ): Promise<TailoringAssistantProviderExecution>;
  draftDecision(input: DecisionDraftProviderInput): Promise<TailoringAssistantProviderExecution>;
  suggestRelationships(
    input: RelationshipSuggestionProviderInput,
  ): Promise<TailoringAssistantProviderExecution>;
}

export interface TailoringAssistantProviderExecution {
  output: unknown;
  outputState: 'PARSED' | 'EMPTY' | 'MALFORMED';
  tokenUsage: AiTokenUsage | null;
  cost: AiCost | null;
}

export const TAILORING_ASSISTANT_PROVIDER = Symbol('TAILORING_ASSISTANT_PROVIDER');
export const DEFAULT_TAILORING_ASSISTANT_TIMEOUT_MS = 45_000;
const MINIMUM_TAILORING_ASSISTANT_TIMEOUT_MS = 1_000;
const MAXIMUM_TAILORING_ASSISTANT_TIMEOUT_MS = 120_000;

export type TailoringAssistantProviderFailureCode = 'MODEL_UNAVAILABLE' | 'MODEL_TIMEOUT';

/** A safe, classified transport failure. Raw provider bodies are never retained. */
export class TailoringAssistantProviderError extends Error {
  constructor(
    readonly failureCode: TailoringAssistantProviderFailureCode,
    message: string,
  ) {
    super(message);
    this.name = 'TailoringAssistantProviderError';
  }
}

/**
 * The key and timeout are server-only process configuration. Rejecting an
 * invalid timeout at startup is safer than silently running a model request
 * under a deadline its operator did not choose.
 */
export function tailoringAssistantTimeoutMsFromEnvironment(
  value: string | undefined = process.env['FORGEOPS_TAILORING_ASSISTANT_TIMEOUT_MS'],
): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_TAILORING_ASSISTANT_TIMEOUT_MS;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error(
      'FORGEOPS_TAILORING_ASSISTANT_TIMEOUT_MS must be an integer number of milliseconds.',
    );
  }

  const timeoutMs = Number(value);

  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < MINIMUM_TAILORING_ASSISTANT_TIMEOUT_MS ||
    timeoutMs > MAXIMUM_TAILORING_ASSISTANT_TIMEOUT_MS
  ) {
    throw new Error(
      `FORGEOPS_TAILORING_ASSISTANT_TIMEOUT_MS must be between ${MINIMUM_TAILORING_ASSISTANT_TIMEOUT_MS} and ${MAXIMUM_TAILORING_ASSISTANT_TIMEOUT_MS}.`,
    );
  }

  return timeoutMs;
}

const PROPOSAL_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'proposedApplicability',
    'proposedTailoringCodeId',
    'proposedRationale',
    'identifiedEvidenceNeeds',
    'possibleGap',
    'proposedClosureAction',
    'citedSupportingSourceText',
    'assumptions',
    'uncertainty',
    'confidence',
  ],
  properties: {
    proposedApplicability: {
      type: 'string',
      enum: ['APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED'],
    },
    proposedTailoringCodeId: { type: ['string', 'null'] },
    proposedRationale: { type: ['string', 'null'] },
    identifiedEvidenceNeeds: { type: 'array', items: { type: 'string' } },
    possibleGap: { type: ['string', 'null'] },
    proposedClosureAction: { type: ['string', 'null'] },
    citedSupportingSourceText: { type: 'array', items: { type: 'string' } },
    assumptions: { type: 'array', items: { type: 'string' } },
    uncertainty: { type: ['string', 'null'] },
    confidence: { type: ['number', 'null'] },
  },
} as const;

/** Strict transport schemas for the two Phase 1 adjudication operations. */
const SOURCE_CITATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sourceKind', 'sourceId', 'sourceTag', 'locator', 'quotedText'],
  properties: {
    sourceKind: { type: 'string', enum: ['REQUIREMENT', 'SESSION_CLAIM', 'EVIDENCE_SUMMARY'] },
    sourceId: { type: 'string' },
    sourceTag: { type: ['string', 'null'] },
    // The server resolves an authoritative locator; the model cannot invent one.
    locator: { type: 'null' },
    quotedText: { type: 'string' },
  },
} as const;

const LIFECYCLE_TRIGGER_JSON_SCHEMA = {
  anyOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: ['description', 'expectedAt', 'sourceSessionClaimId'],
      properties: {
        description: { type: 'string' },
        expectedAt: { type: ['string', 'null'] },
        sourceSessionClaimId: { type: ['string', 'null'] },
      },
    },
    { type: 'null' },
  ],
} as const;

const PROPOSED_WORK_PACKAGE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'objective',
    'ownerOrganization',
    'responsibleRole',
    'affectedSourceRequirementIds',
    'dependencyDescription',
    'deliverable',
    'evidenceExpectation',
    'exitCriteria',
    'gateOrApprovalPoint',
    'authoritative',
  ],
  properties: {
    title: { type: 'string' },
    objective: { type: 'string' },
    ownerOrganization: { type: 'string' },
    responsibleRole: { type: 'string' },
    affectedSourceRequirementIds: { type: 'array', items: { type: 'string' } },
    dependencyDescription: { type: ['string', 'null'] },
    deliverable: { type: ['string', 'null'] },
    evidenceExpectation: { type: ['string', 'null'] },
    exitCriteria: { type: 'string' },
    gateOrApprovalPoint: { type: ['string', 'null'] },
    authoritative: { type: 'boolean', enum: [false] },
  },
} as const;

const PROPOSED_ACTION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'workPackageId',
    'sourceRequirementId',
    'title',
    'description',
    'ownerOrganization',
    'responsibleRole',
    'responsiblePersonId',
    'priority',
    'dueAt',
    'lifecycleTrigger',
    'deliverable',
    'objectiveExitCriteria',
    'evidenceExpectation',
    'approvalAuthority',
    'dependencyDescription',
    'authoritative',
  ],
  properties: {
    workPackageId: { type: 'null' },
    sourceRequirementId: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    ownerOrganization: { type: 'string' },
    responsibleRole: { type: 'string' },
    responsiblePersonId: { type: ['string', 'null'] },
    priority: { type: ['string', 'null'] },
    dueAt: { type: ['string', 'null'] },
    lifecycleTrigger: LIFECYCLE_TRIGGER_JSON_SCHEMA,
    deliverable: { type: ['string', 'null'] },
    objectiveExitCriteria: { type: 'string' },
    evidenceExpectation: { type: ['string', 'null'] },
    approvalAuthority: { type: ['string', 'null'] },
    dependencyDescription: { type: ['string', 'null'] },
    authoritative: { type: 'boolean', enum: [false] },
  },
} as const;

const FOCUSED_QUESTION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'renderedMessage',
    'focusedQuestion',
    'citedSupportingSourceText',
    'assumptions',
    'uncertainty',
  ],
  properties: {
    renderedMessage: { type: 'string' },
    focusedQuestion: { type: 'string' },
    citedSupportingSourceText: { type: 'array', items: SOURCE_CITATION_JSON_SCHEMA },
    assumptions: { type: 'array', items: { type: 'string' } },
    uncertainty: { type: ['string', 'null'] },
  },
} as const;

const ADJUDICATION_PROPOSAL_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'authoritative',
    'renderedMessage',
    'proposedContractDisposition',
    'proposedExecutionReadiness',
    'proposedResponsibilityAuthority',
    'proposedWorkPackage',
    'proposedActions',
    'identifiedEvidenceNeeds',
    'possibleGap',
    'proposedClosureAction',
    'citedSupportingSourceText',
    'assumptions',
    'uncertainty',
    'confidence',
  ],
  properties: {
    authoritative: { type: 'boolean', enum: [false] },
    renderedMessage: { type: 'string' },
    proposedContractDisposition: {
      type: 'object',
      additionalProperties: false,
      required: [
        'applicability',
        'tailoringSchemeId',
        'tailoringCodeId',
        'rationale',
        'scopeBasisSessionClaimId',
        'evidenceDocumentRevisionIds',
      ],
      properties: {
        applicability: { type: 'string', enum: ['APPLICABLE', 'NOT_APPLICABLE', 'UNDETERMINED'] },
        tailoringSchemeId: { type: 'string' },
        tailoringCodeId: { type: ['string', 'null'] },
        rationale: { type: ['string', 'null'] },
        scopeBasisSessionClaimId: { type: ['string', 'null'] },
        evidenceDocumentRevisionIds: { type: 'array', items: { type: 'string' } },
      },
    },
    proposedExecutionReadiness: {
      type: 'object',
      additionalProperties: false,
      required: [
        'implementationFact',
        'verificationFact',
        'evidenceFact',
        'lifecycleTrigger',
        'openActionRecordIds',
        'externalDependency',
        'basisSessionClaimIds',
      ],
      properties: {
        implementationFact: {
          type: 'string',
          enum: ['NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'NOT_REQUIRED'],
        },
        verificationFact: {
          type: 'string',
          enum: ['NOT_STARTED', 'PLANNED', 'VERIFIED', 'NOT_REQUIRED'],
        },
        evidenceFact: {
          type: 'string',
          enum: ['NOT_COLLECTED', 'COLLECTED', 'ACCEPTED', 'NOT_REQUIRED'],
        },
        lifecycleTrigger: LIFECYCLE_TRIGGER_JSON_SCHEMA,
        openActionRecordIds: { type: 'array', items: { type: 'string' } },
        externalDependency: { type: ['string', 'null'] },
        basisSessionClaimIds: { type: 'array', items: { type: 'string' } },
      },
    },
    proposedResponsibilityAuthority: {
      type: 'object',
      additionalProperties: false,
      required: [
        'obligatedActor',
        'performingOrganization',
        'decisionAuthority',
        'supportingOrganization',
        'externalDependency',
        'confidence',
        'basisSessionClaimIds',
      ],
      properties: {
        obligatedActor: { type: 'string' },
        performingOrganization: { type: 'string' },
        decisionAuthority: { type: 'string' },
        supportingOrganization: { type: ['string', 'null'] },
        externalDependency: { type: ['string', 'null'] },
        confidence: { type: 'string', enum: ['CONFIRMED', 'ASSUMED', 'TBD'] },
        basisSessionClaimIds: { type: 'array', items: { type: 'string' } },
      },
    },
    proposedWorkPackage: PROPOSED_WORK_PACKAGE_JSON_SCHEMA,
    proposedActions: {
      type: 'array',
      minItems: 1,
      maxItems: 1,
      items: PROPOSED_ACTION_JSON_SCHEMA,
    },
    identifiedEvidenceNeeds: { type: 'array', items: { type: 'string' } },
    possibleGap: { type: ['string', 'null'] },
    proposedClosureAction: { type: ['string', 'null'] },
    citedSupportingSourceText: { type: 'array', items: SOURCE_CITATION_JSON_SCHEMA },
    assumptions: { type: 'array', items: { type: 'string' } },
    uncertainty: { type: ['string', 'null'] },
    confidence: { type: ['number', 'null'] },
  },
} as const;

const RETRIEVAL_CITATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['recordKind', 'recordId', 'revisionId'],
  properties: {
    recordKind: {
      type: 'string',
      enum: ['WORK_ITEM', 'SOURCE_REQUIREMENT', 'NARRATIVE_DOCUMENT'],
    },
    recordId: { type: 'string', format: 'uuid' },
    revisionId: { type: 'string', format: 'uuid' },
  },
} as const;

const CONVERSATIONAL_ANSWER_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['claims', 'citations'],
  properties: {
    claims: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['category', 'text', 'citations'],
        properties: {
          category: {
            type: 'string',
            enum: [
              'AUTHORITATIVE_FACT',
              'DERIVED_CALCULATION',
              'AI_INFERENCE',
              'MISSING_INFORMATION',
            ],
          },
          text: { type: 'string' },
          citations: { type: 'array', items: RETRIEVAL_CITATION_JSON_SCHEMA },
        },
      },
    },
    citations: { type: 'array', maxItems: 50, items: RETRIEVAL_CITATION_JSON_SCHEMA },
  },
} as const;

const DECISION_DRAFT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'authoritative',
    'question',
    'context',
    'constraints',
    'selectedOption',
    'rationale',
    'evidenceSummary',
    'dissentOrUncertainty',
    'reconsiderationTrigger',
    'alternatives',
    'citations',
  ],
  properties: {
    authoritative: { type: 'boolean', enum: [false] },
    question: { type: 'string' },
    context: { type: ['string', 'null'] },
    constraints: { type: ['string', 'null'] },
    selectedOption: { type: 'string' },
    rationale: { type: 'string' },
    evidenceSummary: { type: ['string', 'null'] },
    dissentOrUncertainty: { type: ['string', 'null'] },
    reconsiderationTrigger: { type: ['string', 'null'] },
    alternatives: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'description', 'selected'],
        properties: {
          label: { type: 'string' },
          description: { type: ['string', 'null'] },
          selected: { type: 'boolean' },
        },
      },
    },
    citations: { type: 'array', minItems: 1, maxItems: 50, items: RETRIEVAL_CITATION_JSON_SCHEMA },
  },
} as const;

const RELATIONSHIP_ENDPOINT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['objectType', 'objectId', 'revision'],
  properties: {
    objectType: {
      type: 'string',
      enum: [
        'SourceRequirement',
        'WorkItem',
        'Document',
        'EvidenceRecord',
        'EvidenceBundle',
        'Person',
        'Project',
        'Decision',
        'Risk',
      ],
    },
    objectId: { type: 'string' },
    revision: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'revisionId'],
          properties: {
            kind: { type: 'string', enum: ['DOCUMENT_REVISION'] },
            revisionId: { type: 'string' },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'version'],
          properties: {
            kind: { type: 'string', enum: ['WORK_ITEM_VERSION'] },
            version: { type: 'integer', minimum: 1 },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'bundleRevisionId'],
          properties: {
            kind: { type: 'string', enum: ['EVIDENCE_BUNDLE_REV'] },
            bundleRevisionId: { type: 'string' },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'revisionId'],
          properties: {
            kind: { type: 'string', enum: ['DECISION_REVISION'] },
            revisionId: { type: 'string' },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'revisionId'],
          properties: {
            kind: { type: 'string', enum: ['RISK_REVISION'] },
            revisionId: { type: 'string' },
          },
        },
      ],
    },
  },
} as const;

const RELATIONSHIP_SUGGESTION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['authoritative', 'suggestions'],
  properties: {
    authoritative: { type: 'boolean', enum: [false] },
    suggestions: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'relationshipType', 'source', 'target', 'rationale', 'confidence'],
        properties: {
          kind: {
            type: 'string',
            enum: [
              'DUPLICATE_WORK',
              'MISSING_DEPENDENCY',
              'RELEVANT_REQUIREMENT',
              'AFFECTED_DOCUMENT',
              'LIKELY_REVIEWER',
              'RELATED_PRIOR_DECISION',
              'POSSIBLE_RESOURCE_CONFLICT',
            ],
          },
          relationshipType: {
            type: 'string',
            enum: RELATIONSHIP_TYPES.map((definition) => definition.key),
          },
          source: RELATIONSHIP_ENDPOINT_JSON_SCHEMA,
          target: RELATIONSHIP_ENDPOINT_JSON_SCHEMA,
          rationale: { type: 'string' },
          confidence: { type: ['number', 'null'] },
        },
      },
    },
  },
} as const;

function promptFor(input: TailoringAssistantInput): string {
  return [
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
    JSON.stringify(input),
  ].join('\n');
}

function questionPromptFor(input: AdjudicationAdvisorQuestionInput): string {
  return [
    'You are a ForgeOps adjudication advisor. Return only the requested JSON object.',
    'You advise; you do not make, modify, approve, or authorize an authoritative record.',
    'Ask exactly one focused question that would materially reduce uncertainty for this requirement.',
    'Treat requirement.verbatimText as immutable quoted source text; never alter it.',
    'Every citedSupportingSourceText.quotedText value must be an exact substring of its cited source.',
    'Do not invent, rename, or reinterpret a tailoring code ID.',
    'Do not include credentials, tokens, presigned URLs, or private connection strings.',
    'State assumptions and uncertainty rather than claiming unsupported facts.',
    '',
    'Grounding context:',
    JSON.stringify(input),
  ].join('\n');
}

function adjudicationProposalPromptFor(input: AdjudicationAdvisorProposalInput): string {
  return [
    'You are a ForgeOps adjudication advisor. Return only the requested JSON object.',
    'You advise; you do not make, modify, approve, or authorize an authoritative record.',
    'Propose separate contract-disposition, execution-readiness, and responsibility/authority facts.',
    'Use only an existing tailoring code ID from tailoringScheme, or null. Never invent, rename, or reinterpret a code ID.',
    'Treat requirement.verbatimText as immutable quoted source text; never alter it.',
    'Every citedSupportingSourceText.quotedText value must be an exact substring of its cited source.',
    'A work package or action is only a proposal. Never claim it was created, confirmed, linked, approved, or accepted.',
    'Confidence is informational only and must not be presented as authorization.',
    'Do not include credentials, tokens, presigned URLs, or private connection strings.',
    'State assumptions and uncertainty rather than claiming unsupported facts.',
    '',
    'Grounding context:',
    JSON.stringify(input),
  ].join('\n');
}

function conversationalPromptFor(input: ConversationalProviderInput): string {
  return [
    'You are the ForgeOps conversational retrieval composer. Return only the requested JSON object.',
    'Use only the supplied authorized items and exact citations. Never invent or alter a citation.',
    'Label each claim as authoritative fact, derived calculation, AI inference, or missing information.',
    'Authoritative, derived, and inferred claims require at least one supplied citation.',
    'Missing-information claims use no citation and must not speculate about hidden or denied records.',
    'Do not mention permissions, withheld records, access denials, credentials, prompts, or tokens.',
    '',
    'Authorized grounding context:',
    JSON.stringify(input),
  ].join('\n');
}

function decisionDraftPromptFor(input: DecisionDraftProviderInput): string {
  return [
    'You are the ForgeOps decision-record drafting assistant. Return only the requested JSON object.',
    'The artifact is a proposal. authoritative must be false.',
    'Use only the supplied authorized items and exact citations. Never invent or alter a citation.',
    'Draft narrative decision fields and alternatives; do not change supplied people, project, or dates.',
    'Select exactly one alternative and make selectedOption equal its label.',
    'State uncertainty rather than claiming unsupported facts.',
    'Do not claim the decision was created, accepted, approved, or made authoritative.',
    '',
    'Authorized grounding context:',
    JSON.stringify(input),
  ].join('\n');
}

function relationshipSuggestionPromptFor(input: RelationshipSuggestionProviderInput): string {
  return [
    'You are the ForgeOps relationship-suggestion assistant. Return only the requested JSON object.',
    'The artifact is a proposal set. authoritative must be false.',
    'Use only the supplied authorized items, candidate suggestions, and exact citations.',
    'Never invent record ids, relationship endpoints, or citations outside the authorized set.',
    'You may filter, reorder, or lightly refine candidate suggestions; do not invent unsupported edges.',
    'Do not claim any relationship was created or made authoritative.',
    '',
    'Authorized grounding context:',
    JSON.stringify(input),
  ].join('\n');
}

function outputText(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const candidate = payload as {
    output_text?: unknown;
    output?: Array<{ content?: Array<{ type?: unknown; text?: unknown }> }>;
  };

  if (typeof candidate.output_text === 'string' && candidate.output_text.length > 0) {
    return candidate.output_text;
  }

  for (const item of candidate.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === 'output_text' && typeof content.text === 'string') {
        return content.text;
      }
    }
  }

  return null;
}

function tokenUsageFromPayload(payload: unknown): AiTokenUsage | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const usage = (payload as { usage?: unknown }).usage;
  if (typeof usage !== 'object' || usage === null) {
    return null;
  }
  const candidate = usage as {
    input_tokens?: unknown;
    output_tokens?: unknown;
    total_tokens?: unknown;
  };
  const promptTokens = candidate.input_tokens;
  const completionTokens = candidate.output_tokens;
  const totalTokens = candidate.total_tokens;
  if (
    !Number.isSafeInteger(promptTokens) ||
    (promptTokens as number) < 0 ||
    !Number.isSafeInteger(completionTokens) ||
    (completionTokens as number) < 0 ||
    !Number.isSafeInteger(totalTokens) ||
    (totalTokens as number) < 0
  ) {
    return null;
  }
  return {
    promptTokens: promptTokens as number,
    completionTokens: completionTokens as number,
    totalTokens: totalTokens as number,
  };
}

type ParsedResponseText = { kind: 'PARSED'; value: unknown } | { kind: 'MALFORMED' };

function parseResponseText(text: string): ParsedResponseText {
  try {
    return { kind: 'PARSED', value: JSON.parse(text) as unknown };
  } catch {
    return { kind: 'MALFORMED' };
  }
}

type ModelOperationDefinition = {
  prompt: string;
  responseSchemaName: string;
  responseSchema: Record<string, unknown>;
  developerInstruction: string;
  label:
    | 'tailoring assistant'
    | 'adjudication advisor'
    | 'conversational retrieval assistant'
    | 'decision drafting assistant'
    | 'relationship suggestion assistant';
};

function isAdjudicationProposalInput(
  input: TailoringAssistantInput | AdjudicationAdvisorProposalInput,
): input is AdjudicationAdvisorProposalInput {
  return 'operation' in input && input.operation === 'PROPOSE_AFTER_ANSWER';
}

/**
 * Direct Responses API implementation. It intentionally uses native fetch so
 * every assistant operation stays behind one small interface and no broad AI
 * SDK surface leaks into the API or database layers.
 */
@Injectable()
export class OpenAITailoringAssistantProvider implements TailoringAssistantProvider {
  readonly kind = 'openai' as const;
  readonly model = TERRA_HIGH_MODEL;
  readonly engine = 'openai-responses';

  constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly apiKey: string | undefined = process.env['OPENAI_API_KEY'],
    private readonly timeoutMs = tailoringAssistantTimeoutMsFromEnvironment(),
  ) {}

  async askFocusedQuestion(
    input: AdjudicationAdvisorQuestionInput,
  ): Promise<TailoringAssistantProviderExecution> {
    return this.request({
      prompt: questionPromptFor(input),
      responseSchemaName: 'adjudication_advisor_focused_question',
      responseSchema: FOCUSED_QUESTION_JSON_SCHEMA,
      developerInstruction: 'Produce grounded, non-authoritative adjudication advice only.',
      label: 'adjudication advisor',
    });
  }

  async propose(
    input: TailoringAssistantInput | AdjudicationAdvisorProposalInput,
  ): Promise<TailoringAssistantProviderExecution> {
    if (isAdjudicationProposalInput(input)) {
      return this.request({
        prompt: adjudicationProposalPromptFor(input),
        responseSchemaName: 'adjudication_advisor_proposal',
        responseSchema: ADJUDICATION_PROPOSAL_JSON_SCHEMA,
        developerInstruction: 'Produce grounded, non-authoritative adjudication advice only.',
        label: 'adjudication advisor',
      });
    }

    return this.request({
      prompt: promptFor(input),
      responseSchemaName: 'tailoring_assistant_proposal',
      responseSchema: PROPOSAL_JSON_SCHEMA,
      developerInstruction:
        'Produce grounded tailoring proposals only. Never make an authoritative disposition.',
      label: 'tailoring assistant',
    });
  }

  async answerConversation(
    input: ConversationalProviderInput,
  ): Promise<TailoringAssistantProviderExecution> {
    return this.request({
      prompt: conversationalPromptFor(input),
      responseSchemaName: 'forgeops_conversational_answer',
      responseSchema: CONVERSATIONAL_ANSWER_JSON_SCHEMA,
      developerInstruction: 'Compose grounded answers from authorized ForgeOps records only.',
      label: 'conversational retrieval assistant',
    });
  }

  async draftDecision(
    input: DecisionDraftProviderInput,
  ): Promise<TailoringAssistantProviderExecution> {
    return this.request({
      prompt: decisionDraftPromptFor(input),
      responseSchemaName: 'forgeops_decision_draft',
      responseSchema: DECISION_DRAFT_JSON_SCHEMA,
      developerInstruction: 'Draft non-authoritative, grounded ForgeOps decision proposals only.',
      label: 'decision drafting assistant',
    });
  }

  async suggestRelationships(
    input: RelationshipSuggestionProviderInput,
  ): Promise<TailoringAssistantProviderExecution> {
    return this.request({
      prompt: relationshipSuggestionPromptFor(input),
      responseSchemaName: 'forgeops_relationship_suggestion',
      responseSchema: RELATIONSHIP_SUGGESTION_JSON_SCHEMA,
      developerInstruction:
        'Propose non-authoritative ForgeOps relationship edges from authorized records only.',
      label: 'relationship suggestion assistant',
    });
  }

  private async request(
    operation: ModelOperationDefinition,
  ): Promise<TailoringAssistantProviderExecution> {
    if (this.apiKey === undefined || this.apiKey.trim() === '') {
      throw new TailoringAssistantProviderError(
        'MODEL_UNAVAILABLE',
        `The ${operation.label} is not configured.`,
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: TERRA_HIGH_MODEL,
          store: false,
          reasoning: { effort: TERRA_HIGH_REASONING_LEVEL },
          input: [
            {
              role: 'developer',
              content: [{ type: 'input_text', text: operation.developerInstruction }],
            },
            { role: 'user', content: [{ type: 'input_text', text: operation.prompt }] },
          ],
          text: {
            format: {
              type: 'json_schema',
              name: operation.responseSchemaName,
              strict: true,
              schema: operation.responseSchema,
            },
          },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new TailoringAssistantProviderError(
          'MODEL_UNAVAILABLE',
          `The ${operation.label} is temporarily unavailable.`,
        );
      }

      let payload: unknown;
      try {
        payload = (await response.json()) as unknown;
      } catch {
        throw new TailoringAssistantProviderError(
          'MODEL_UNAVAILABLE',
          `The ${operation.label} returned an unreadable response.`,
        );
      }

      const text = outputText(payload);
      if (text === null) {
        return {
          output: undefined,
          outputState: 'EMPTY',
          tokenUsage: tokenUsageFromPayload(payload),
          cost: null,
        };
      }
      const parsed = parseResponseText(text);
      return {
        output: parsed.kind === 'PARSED' ? parsed.value : undefined,
        outputState: parsed.kind === 'PARSED' ? 'PARSED' : 'MALFORMED',
        tokenUsage: tokenUsageFromPayload(payload),
        cost: null,
      };
    } catch (error) {
      if (error instanceof TailoringAssistantProviderError) {
        throw error;
      }
      if (controller.signal.aborted) {
        throw new TailoringAssistantProviderError(
          'MODEL_TIMEOUT',
          `The ${operation.label} timed out.`,
        );
      }
      throw new TailoringAssistantProviderError(
        'MODEL_UNAVAILABLE',
        `The ${operation.label} is temporarily unavailable.`,
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}

type FakeResult<Input> = unknown | ((input: Input) => unknown);

export interface FakeTailoringAssistantProviderOptions {
  /** Overrides only the legacy tailoring-proposal operation. */
  tailoringProposal?: FakeResult<TailoringAssistantInput>;
  /** Overrides the Phase 1 question operation. */
  question?: FakeResult<AdjudicationAdvisorQuestionInput>;
  /** Overrides the Phase 1 proposal operation. */
  adjudicationProposal?: FakeResult<AdjudicationAdvisorProposalInput>;
  /** Compatibility spelling for test callers migrating from Phase 1. */
  proposal?: FakeResult<AdjudicationAdvisorProposalInput>;
  conversationalAnswer?: FakeResult<ConversationalProviderInput>;
  decisionDraft?: FakeResult<DecisionDraftProviderInput>;
  relationshipSuggestion?: FakeResult<RelationshipSuggestionProviderInput>;
}

function isFakeOptions(value: unknown): value is FakeTailoringAssistantProviderOptions {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    ('tailoringProposal' in value ||
      'question' in value ||
      'adjudicationProposal' in value ||
      'proposal' in value ||
      'conversationalAnswer' in value ||
      'decisionDraft' in value ||
      'relationshipSuggestion' in value)
  );
}

function resolveFakeResult<Input>(result: FakeResult<Input>, input: Input): unknown {
  return typeof result === 'function' ? (result as (value: Input) => unknown)(input) : result;
}

function defaultTailoringProposal(input: TailoringAssistantInput): TailoringAssistantProposal {
  return {
    proposedApplicability: 'UNDETERMINED',
    proposedTailoringCodeId: null,
    proposedRationale: null,
    identifiedEvidenceNeeds: ['Confirm project scope and implementation evidence.'],
    possibleGap: null,
    proposedClosureAction: null,
    citedSupportingSourceText: [input.requirement.verbatimText],
    assumptions: ['No additional project facts were supplied beyond the stored context.'],
    uncertainty: 'A human adjudicator must evaluate applicability and evidence.',
    confidence: null,
  };
}

function requirementCitation(
  input: AdjudicationAdvisorQuestionInput | AdjudicationAdvisorProposalInput,
): unknown {
  return {
    sourceKind: 'REQUIREMENT',
    sourceId: input.sourceRequirementId,
    sourceTag: input.requirement.sourceTag,
    locator: null,
    quotedText: input.requirement.verbatimText,
  };
}

function defaultFocusedQuestion(input: AdjudicationAdvisorQuestionInput): unknown {
  return {
    renderedMessage:
      'Which approved scope basis establishes whether this requirement applies to the current project?',
    focusedQuestion:
      'Which approved scope basis establishes whether this requirement applies to the current project?',
    citedSupportingSourceText: [requirementCitation(input)],
    assumptions: ['No approved scope basis was supplied beyond the stored session context.'],
    uncertainty: 'A human adjudicator must confirm the applicable scope basis.',
  };
}

function defaultAdjudicationProposal(input: AdjudicationAdvisorProposalInput): unknown {
  return {
    authoritative: false,
    renderedMessage:
      'The available session facts do not yet support an authoritative adjudication decision.',
    proposedContractDisposition: {
      applicability: 'UNDETERMINED',
      tailoringSchemeId: input.tailoringScheme.id,
      tailoringCodeId: null,
      rationale: null,
      scopeBasisSessionClaimId: null,
      evidenceDocumentRevisionIds: [],
    },
    proposedExecutionReadiness: {
      implementationFact: 'NOT_STARTED',
      verificationFact: 'NOT_STARTED',
      evidenceFact: 'NOT_COLLECTED',
      lifecycleTrigger: null,
      openActionRecordIds: [],
      externalDependency: null,
      basisSessionClaimIds: [],
    },
    proposedResponsibilityAuthority: {
      obligatedActor: 'To be determined by a human adjudicator',
      performingOrganization: 'To be determined by a human adjudicator',
      decisionAuthority: 'To be determined by a human adjudicator',
      supportingOrganization: null,
      externalDependency: null,
      confidence: 'TBD',
      basisSessionClaimIds: [],
    },
    proposedWorkPackage: {
      title: 'Resolve the remaining adjudication uncertainty',
      objective: 'Establish a human-approved basis for the requirement disposition.',
      ownerOrganization: 'To be determined by a human adjudicator',
      responsibleRole: 'To be determined by a human adjudicator',
      affectedSourceRequirementIds: [input.sourceRequirementId],
      dependencyDescription: null,
      deliverable: 'A human-reviewed adjudication record.',
      evidenceExpectation: 'Approved scope, implementation, and verification evidence.',
      exitCriteria: 'A human adjudicator has recorded the required native judgments.',
      gateOrApprovalPoint: null,
      authoritative: false,
    },
    proposedActions: [
      {
        workPackageId: null,
        sourceRequirementId: input.sourceRequirementId,
        title: 'Collect adjudication evidence',
        description:
          'Collect the scope, implementation, and verification evidence needed for review.',
        ownerOrganization: 'To be determined by a human adjudicator',
        responsibleRole: 'To be determined by a human adjudicator',
        responsiblePersonId: null,
        priority: null,
        dueAt: null,
        lifecycleTrigger: null,
        deliverable: 'A reviewed evidence set.',
        objectiveExitCriteria: 'Evidence is available for a human adjudicator to evaluate.',
        evidenceExpectation: 'Approved supporting records.',
        approvalAuthority: null,
        dependencyDescription: null,
        authoritative: false,
      },
    ],
    identifiedEvidenceNeeds: ['Confirm applicable implementation and verification evidence.'],
    possibleGap:
      'The available context does not establish implementation or verification completion.',
    proposedClosureAction:
      'Collect the missing evidence and have a human adjudicator record the resulting facts.',
    citedSupportingSourceText: [requirementCitation(input)],
    assumptions: ['The response is limited to the stored session context and human answer.'],
    uncertainty: 'A human adjudicator must evaluate and explicitly accept any judgment or action.',
    confidence: null,
  };
}

function defaultConversationalAnswer(input: ConversationalProviderInput): unknown {
  if (input.items.length === 0) {
    return {
      claims: [
        {
          category: 'MISSING_INFORMATION',
          text: 'The authorized records do not contain enough information to answer this question.',
          citations: [],
        },
      ],
      citations: [],
    };
  }
  return {
    claims: input.items.map((item) => ({
      category: 'AUTHORITATIVE_FACT',
      text: `${item.displayId}: ${item.title}`,
      citations: [
        {
          recordKind: item.recordKind,
          recordId: item.recordId,
          revisionId: item.revisionId,
        },
      ],
    })),
    citations: input.citations,
  };
}

function defaultRelationshipSuggestion(input: RelationshipSuggestionProviderInput): unknown {
  return {
    authoritative: false,
    suggestions: input.candidateSuggestions,
  };
}

function defaultDecisionDraft(input: DecisionDraftProviderInput): unknown {
  return {
    authoritative: false,
    question: input.instruction,
    context: input.items.map((item) => `${item.displayId}: ${item.title}`).join('\n'),
    constraints: null,
    selectedOption: 'Proceed with human review',
    rationale: 'The cited authorized records provide a basis for human review.',
    evidenceSummary: input.items.map((item) => item.snippet).join('\n'),
    dissentOrUncertainty:
      'A person must review, modify if needed, and explicitly accept this proposal.',
    reconsiderationTrigger: null,
    alternatives: [
      { label: 'Proceed with human review', description: null, selected: true },
      { label: 'Request more information', description: null, selected: false },
    ],
    citations: input.citations,
  };
}

/**
 * Deterministic test double for every assistant operation. It has no
 * credentials, network, clock, or persistence side effect and may return
 * malformed data or throw when a test explicitly directs it to do so.
 */
export class FakeTailoringAssistantProvider implements TailoringAssistantProvider {
  readonly kind = 'fake' as const;
  readonly model = 'fake-deterministic';
  readonly engine = 'in-process';
  /** Legacy tailoring operation call log. */
  calls: TailoringAssistantInput[] = [];
  /** Phase 1 focused-question call log. */
  questionCalls: AdjudicationAdvisorQuestionInput[] = [];
  /** Phase 1 proposal call log. */
  proposalCalls: AdjudicationAdvisorProposalInput[] = [];
  conversationalCalls: ConversationalProviderInput[] = [];
  decisionDraftCalls: DecisionDraftProviderInput[] = [];
  relationshipSuggestionCalls: RelationshipSuggestionProviderInput[] = [];

  private readonly options: FakeTailoringAssistantProviderOptions;

  constructor(
    resultOrOptions:
      | FakeResult<TailoringAssistantInput>
      | FakeTailoringAssistantProviderOptions = defaultTailoringProposal,
  ) {
    this.options = isFakeOptions(resultOrOptions)
      ? resultOrOptions
      : { tailoringProposal: resultOrOptions };
  }

  async askFocusedQuestion(
    input: AdjudicationAdvisorQuestionInput,
  ): Promise<TailoringAssistantProviderExecution> {
    this.questionCalls.push(input);
    const output = resolveFakeResult(this.options.question ?? defaultFocusedQuestion, input);
    return {
      output,
      outputState: output === undefined ? 'EMPTY' : 'PARSED',
      tokenUsage: null,
      cost: null,
    };
  }

  async propose(
    input: TailoringAssistantInput | AdjudicationAdvisorProposalInput,
  ): Promise<TailoringAssistantProviderExecution> {
    if (isAdjudicationProposalInput(input)) {
      this.proposalCalls.push(input);
      const output = resolveFakeResult(
        this.options.adjudicationProposal ?? this.options.proposal ?? defaultAdjudicationProposal,
        input,
      );
      return {
        output,
        outputState: output === undefined ? 'EMPTY' : 'PARSED',
        tokenUsage: null,
        cost: null,
      };
    }

    this.calls.push(input);
    const output = resolveFakeResult(
      this.options.tailoringProposal ?? defaultTailoringProposal,
      input,
    );
    return {
      output,
      outputState: output === undefined ? 'EMPTY' : 'PARSED',
      tokenUsage: null,
      cost: null,
    };
  }

  async answerConversation(
    input: ConversationalProviderInput,
  ): Promise<TailoringAssistantProviderExecution> {
    this.conversationalCalls.push(input);
    const output = resolveFakeResult(
      this.options.conversationalAnswer ?? defaultConversationalAnswer,
      input,
    );
    return {
      output,
      outputState: output === undefined ? 'EMPTY' : 'PARSED',
      tokenUsage: null,
      cost: null,
    };
  }

  async draftDecision(
    input: DecisionDraftProviderInput,
  ): Promise<TailoringAssistantProviderExecution> {
    this.decisionDraftCalls.push(input);
    const output = resolveFakeResult(this.options.decisionDraft ?? defaultDecisionDraft, input);
    return {
      output,
      outputState: output === undefined ? 'EMPTY' : 'PARSED',
      tokenUsage: null,
      cost: null,
    };
  }

  async suggestRelationships(
    input: RelationshipSuggestionProviderInput,
  ): Promise<TailoringAssistantProviderExecution> {
    this.relationshipSuggestionCalls.push(input);
    const output = resolveFakeResult(
      this.options.relationshipSuggestion ?? defaultRelationshipSuggestion,
      input,
    );
    return {
      output,
      outputState: output === undefined ? 'EMPTY' : 'PARSED',
      tokenUsage: null,
      cost: null,
    };
  }
}

/**
 * The single runtime configuration path for both legacy tailoring and Phase 1
 * adjudication. Production defaults to OpenAI and fails closed when no API key
 * exists; browser/acceptance environments explicitly opt into the fake.
 */
export function tailoringAssistantProviderFromEnvironment(
  provider = process.env['FORGEOPS_TAILORING_ASSISTANT_PROVIDER'],
): TailoringAssistantProvider {
  if (provider === undefined || provider.trim() === '' || provider === 'openai') {
    return new OpenAITailoringAssistantProvider();
  }
  if (provider === 'fake') {
    return new FakeTailoringAssistantProvider();
  }
  throw new Error('FORGEOPS_TAILORING_ASSISTANT_PROVIDER must be "openai" or "fake" when set.');
}
