// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  RetrievalCitationSchema,
  RetrievalItemSchema,
  RetrievalScopeSchema,
} from './retrieval';

export const ConversationalQueryClassSchema = z.enum([
  'WHAT_IS_WAITING_ON_ME',
  'GENERAL_RETRIEVAL',
]);
export type ConversationalQueryClass = z.infer<typeof ConversationalQueryClassSchema>;

export const ConversationalClaimCategorySchema = z.enum([
  'AUTHORITATIVE_FACT',
  'DERIVED_CALCULATION',
  'AI_INFERENCE',
  'MISSING_INFORMATION',
]);
export type ConversationalClaimCategory = z.infer<typeof ConversationalClaimCategorySchema>;

export const ConversationalClaimSchema = z
  .object({
    category: ConversationalClaimCategorySchema,
    text: z.string().trim().min(1).max(4_000),
    citations: z.array(RetrievalCitationSchema).max(50),
  })
  .strict()
  .superRefine((claim, context) => {
    if (claim.category === 'MISSING_INFORMATION' && claim.citations.length !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['citations'],
        message: 'Missing-information claims cannot cite a record as supporting fact.',
      });
    }
    if (claim.category !== 'MISSING_INFORMATION' && claim.citations.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['citations'],
        message: 'Factual, calculated, and inferred claims require an authorized citation.',
      });
    }
  });
export type ConversationalClaim = z.infer<typeof ConversationalClaimSchema>;

function citationKey(citation: z.infer<typeof RetrievalCitationSchema>): string {
  return `${citation.recordKind}:${citation.recordId}:${citation.revisionId}`;
}

function validateCitationEnvelope(
  value: {
    claims: ReadonlyArray<z.infer<typeof ConversationalClaimSchema>>;
    citations: ReadonlyArray<z.infer<typeof RetrievalCitationSchema>>;
  },
  context: z.RefinementCtx,
): void {
  const keys = value.citations.map(citationKey);
  if (new Set(keys).size !== keys.length) {
    context.addIssue({
      code: 'custom',
      path: ['citations'],
      message: 'Top-level citations must be unique.',
    });
  }
  const allowed = new Set(keys);
  const used = new Set<string>();
  for (const [claimIndex, claim] of value.claims.entries()) {
    const claimKeys = claim.citations.map(citationKey);
    if (new Set(claimKeys).size !== claimKeys.length) {
      context.addIssue({
        code: 'custom',
        path: ['claims', claimIndex, 'citations'],
        message: 'Claim citations must be unique.',
      });
    }
    for (const [citationIndex, citation] of claim.citations.entries()) {
      const key = citationKey(citation);
      used.add(key);
      if (!allowed.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['claims', claimIndex, 'citations', citationIndex],
          message: 'Claim citations must be present in the authorized top-level set.',
        });
      }
    }
  }
  for (const [citationIndex, citation] of value.citations.entries()) {
    if (!used.has(citationKey(citation))) {
      context.addIssue({
        code: 'custom',
        path: ['citations', citationIndex],
        message: 'Every top-level citation must support at least one response claim.',
      });
    }
  }
}

export const ConversationalQueryRequestSchema = z
  .object({
    q: z.string().trim().min(1).max(200),
    scope: RetrievalScopeSchema.default({ kind: 'ORGANIZATION' }),
  })
  .strict();
export type ConversationalQueryRequest = z.infer<typeof ConversationalQueryRequestSchema>;

export const ConversationalProviderInputSchema = z
  .object({
    organizationId: z.uuid(),
    q: z.string().trim().min(1).max(200),
    queryClass: z.literal('GENERAL_RETRIEVAL'),
    scope: RetrievalScopeSchema,
    items: z.array(RetrievalItemSchema).max(50),
    citations: z.array(RetrievalCitationSchema).max(50),
  })
  .strict();
export type ConversationalProviderInput = z.infer<typeof ConversationalProviderInputSchema>;

export const ConversationalProviderAnswerSchema = z
  .object({
    claims: z.array(ConversationalClaimSchema).min(1).max(100),
    citations: z.array(RetrievalCitationSchema).max(50),
  })
  .strict()
  .superRefine(validateCitationEnvelope);
export type ConversationalProviderAnswer = z.infer<typeof ConversationalProviderAnswerSchema>;

export const ConversationalAnswerSchema = z
  .object({
    queryClass: ConversationalQueryClassSchema,
    claims: z.array(ConversationalClaimSchema).max(100),
    citations: z.array(RetrievalCitationSchema).max(50),
    availability: z.enum(['READY', 'REBUILDING']),
    disclaimer: z.literal(RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER),
    aiExecutionRecordId: z.uuid().nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    validateCitationEnvelope(value, context);
    if (value.availability === 'READY' && value.claims.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['claims'],
        message: 'A ready conversational answer must contain at least one categorized claim.',
      });
    }
    if (
      value.availability === 'REBUILDING' &&
      (value.claims.length !== 0 ||
        value.citations.length !== 0 ||
        value.aiExecutionRecordId !== null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['availability'],
        message:
          'A rebuilding response cannot expose partial claims, citations, or execution metadata.',
      });
    }
  });
export type ConversationalAnswer = z.infer<typeof ConversationalAnswerSchema>;

const DecisionAlternativeDraftSchema = z
  .object({
    label: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(8_000).nullable(),
    selected: z.boolean(),
  })
  .strict();

function validateDecisionAlternatives(
  value: {
    selectedOption: string;
    alternatives: ReadonlyArray<{ label: string; selected: boolean }>;
  },
  context: z.RefinementCtx,
): void {
  const selected = value.alternatives.filter((alternative) => alternative.selected);
  if (selected.length !== 1) {
    context.addIssue({
      code: 'custom',
      path: ['alternatives'],
      message: 'Exactly one decision alternative must be selected.',
    });
  } else if (selected[0]?.label !== value.selectedOption) {
    context.addIssue({
      code: 'custom',
      path: ['selectedOption'],
      message: 'The selected option must equal the selected alternative label.',
    });
  }
}

export const DecisionDraftRequestSchema = z
  .object({
    instruction: z.string().trim().min(1).max(2_000),
    groundingQuery: z.string().trim().min(1).max(200),
    scope: RetrievalScopeSchema,
    projectId: z.uuid(),
    decisionOwnerPersonId: z.uuid(),
    decisionAuthorityPersonId: z.uuid(),
    decisionDate: z.iso.datetime(),
    reviewDate: z.iso.datetime().nullable().default(null),
    consultedPersonIds: z.array(z.uuid()).max(200).default([]),
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.consultedPersonIds).size !== value.consultedPersonIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['consultedPersonIds'],
        message: 'Consulted participants must be unique.',
      });
    }
  });
export type DecisionDraftRequest = z.infer<typeof DecisionDraftRequestSchema>;

export const DecisionDraftProviderInputSchema = DecisionDraftRequestSchema.safeExtend({
  organizationId: z.uuid(),
  items: z.array(RetrievalItemSchema).min(1).max(50),
  citations: z.array(RetrievalCitationSchema).min(1).max(50),
}).strict();
export type DecisionDraftProviderInput = z.infer<typeof DecisionDraftProviderInputSchema>;

const DecisionDraftNarrativeShape = {
  question: z.string().trim().min(1).max(4_000),
  context: z.string().trim().min(1).max(20_000).nullable(),
  constraints: z.string().trim().min(1).max(20_000).nullable(),
  selectedOption: z.string().trim().min(1).max(2_000),
  rationale: z.string().trim().min(1).max(20_000),
  evidenceSummary: z.string().trim().min(1).max(20_000).nullable(),
  dissentOrUncertainty: z.string().trim().min(1).max(20_000).nullable(),
  reconsiderationTrigger: z.string().trim().min(1).max(4_000).nullable(),
  alternatives: z.array(DecisionAlternativeDraftSchema).min(1).max(50),
};

export const DecisionDraftProviderOutputSchema = z
  .object({
    authoritative: z.literal(false),
    ...DecisionDraftNarrativeShape,
    citations: z.array(RetrievalCitationSchema).min(1).max(50),
  })
  .strict()
  .superRefine(validateDecisionAlternatives);
export type DecisionDraftProviderOutput = z.infer<typeof DecisionDraftProviderOutputSchema>;

export const DecisionDraftPayloadSchema = z
  .object({
    ...DecisionDraftNarrativeShape,
    projectId: z.uuid(),
    decisionOwnerPersonId: z.uuid(),
    decisionAuthorityPersonId: z.uuid(),
    decisionDate: z.iso.datetime(),
    reviewDate: z.iso.datetime().nullable(),
    consultedPersonIds: z.array(z.uuid()).max(200),
  })
  .strict()
  .superRefine((value, context) => {
    validateDecisionAlternatives(value, context);
    if (new Set(value.consultedPersonIds).size !== value.consultedPersonIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['consultedPersonIds'],
        message: 'Consulted participants must be unique.',
      });
    }
  });
export type DecisionDraftPayload = z.infer<typeof DecisionDraftPayloadSchema>;

export const DecisionDraftProposalSchema = z
  .object({
    proposalId: z.uuid(),
    aiExecutionRecordId: z.uuid(),
    authoritative: z.literal(false),
    payload: DecisionDraftPayloadSchema,
    citations: z.array(RetrievalCitationSchema).min(1).max(50),
    disclaimer: z.literal(RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER),
  })
  .strict();
export type DecisionDraftProposal = z.infer<typeof DecisionDraftProposalSchema>;

export const DecisionDraftAcceptanceRequestSchema = z
  .object({
    proposalId: z.uuid(),
    editedPayload: DecisionDraftPayloadSchema.optional(),
  })
  .strict();
export type DecisionDraftAcceptanceRequest = z.infer<typeof DecisionDraftAcceptanceRequestSchema>;

export const DecisionDraftAcceptanceResultSchema = z
  .object({
    proposalId: z.uuid(),
    aiExecutionRecordId: z.uuid(),
    decisionId: z.uuid(),
    decisionRevisionId: z.uuid(),
  })
  .strict();
export type DecisionDraftAcceptanceResult = z.infer<typeof DecisionDraftAcceptanceResultSchema>;

export const DecisionDraftRejectionRequestSchema = z
  .object({
    proposalId: z.uuid(),
    reason: z.string().trim().min(1).max(2_000),
  })
  .strict();
export type DecisionDraftRejectionRequest = z.infer<typeof DecisionDraftRejectionRequestSchema>;

export const DecisionDraftRejectionResultSchema = z
  .object({
    proposalId: z.uuid(),
    rejectedAt: z.iso.datetime(),
  })
  .strict();
export type DecisionDraftRejectionResult = z.infer<typeof DecisionDraftRejectionResultSchema>;

export const ValidatedDecisionDraftProposalSchema = z
  .object({
    proposalId: z.uuid(),
    organizationId: z.uuid(),
    aiExecutionRecordId: z.uuid(),
    payload: DecisionDraftPayloadSchema,
    citations: z.array(RetrievalCitationSchema).min(1).max(50),
  })
  .strict();
export type ValidatedDecisionDraftProposal = z.infer<typeof ValidatedDecisionDraftProposalSchema>;
