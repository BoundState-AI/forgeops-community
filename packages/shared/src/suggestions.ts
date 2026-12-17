// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import {
  RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER,
  RetrievalItemSchema,
  RetrievalScopeSchema,
} from './retrieval';
import { RelationshipEndpointSchema, RelationshipTypeKeySchema } from './relationships';

export const RelationshipSuggestionKindSchema = z.enum([
  'DUPLICATE_WORK',
  'MISSING_DEPENDENCY',
  'RELEVANT_REQUIREMENT',
  'AFFECTED_DOCUMENT',
  'LIKELY_REVIEWER',
  'RELATED_PRIOR_DECISION',
  'POSSIBLE_RESOURCE_CONFLICT',
]);
export type RelationshipSuggestionKind = z.infer<typeof RelationshipSuggestionKindSchema>;

/** Citations for suggestion endpoints; broader than retrieval-only kinds. */
export const SuggestionCitationSchema = z
  .object({
    recordKind: z.enum([
      'WORK_ITEM',
      'SOURCE_REQUIREMENT',
      'NARRATIVE_DOCUMENT',
      'DOCUMENT',
      'PERSON',
      'DECISION',
    ]),
    recordId: z.uuid(),
    revisionId: z.uuid().nullable(),
  })
  .strict();
export type SuggestionCitation = z.infer<typeof SuggestionCitationSchema>;

export const RelationshipSuggestionRequestSchema = z
  .object({
    focusQuery: z.string().trim().min(1).max(200),
    scope: RetrievalScopeSchema.default({ kind: 'ORGANIZATION' }),
    focusWorkItemId: z.uuid().optional(),
    limit: z.number().int().min(1).max(20).default(10),
  })
  .strict();
export type RelationshipSuggestionRequest = z.infer<typeof RelationshipSuggestionRequestSchema>;

export const RelationshipSuggestionPayloadSchema = z
  .object({
    kind: RelationshipSuggestionKindSchema,
    relationshipType: RelationshipTypeKeySchema,
    source: RelationshipEndpointSchema,
    target: RelationshipEndpointSchema,
    rationale: z.string().trim().min(1).max(4_000),
    confidence: z.number().min(0).max(1).nullable(),
  })
  .strict();
export type RelationshipSuggestionPayload = z.infer<typeof RelationshipSuggestionPayloadSchema>;

/** Human may only refine narrative fields; type/endpoints stay frozen from the proposal. */
export const RelationshipSuggestionEditSchema = z
  .object({
    rationale: z.string().trim().min(1).max(4_000).optional(),
    confidence: z.number().min(0).max(1).nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.rationale === undefined && value.confidence === undefined) {
      context.addIssue({
        code: 'custom',
        message: 'An edit must include rationale and/or confidence.',
      });
    }
  });
export type RelationshipSuggestionEdit = z.infer<typeof RelationshipSuggestionEditSchema>;

export const RelationshipSuggestionProviderInputSchema = z
  .object({
    organizationId: z.uuid(),
    focusQuery: z.string().trim().min(1).max(200),
    scope: RetrievalScopeSchema,
    focusWorkItemId: z.uuid().nullable(),
    items: z.array(RetrievalItemSchema).min(1).max(50),
    candidateSuggestions: z.array(RelationshipSuggestionPayloadSchema).max(20),
  })
  .strict();
export type RelationshipSuggestionProviderInput = z.infer<
  typeof RelationshipSuggestionProviderInputSchema
>;

export const RelationshipSuggestionProviderOutputSchema = z
  .object({
    authoritative: z.literal(false),
    suggestions: z.array(RelationshipSuggestionPayloadSchema).max(20),
  })
  .strict()
  .superRefine((value, context) => {
    const keys = value.suggestions.map(suggestionEdgeKey);
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: 'custom',
        path: ['suggestions'],
        message: 'Provider suggestions must be unique by proposed edge.',
      });
    }
  });
export type RelationshipSuggestionProviderOutput = z.infer<
  typeof RelationshipSuggestionProviderOutputSchema
>;

export const RelationshipSuggestionProposalSchema = z
  .object({
    proposalId: z.uuid(),
    aiExecutionRecordId: z.uuid(),
    authoritative: z.literal(false),
    payload: RelationshipSuggestionPayloadSchema,
    citations: z.array(SuggestionCitationSchema).min(1).max(50),
    disclaimer: z.literal(RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER),
  })
  .strict()
  .superRefine((value, context) => {
    const keys = value.citations.map(
      (citation) => `${citation.recordKind}:${citation.recordId}:${citation.revisionId ?? ''}`,
    );
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: 'custom',
        path: ['citations'],
        message: 'Suggestion citations must be unique.',
      });
    }
  });
export type RelationshipSuggestionProposal = z.infer<typeof RelationshipSuggestionProposalSchema>;

export const RelationshipSuggestionGenerateResultSchema = z
  .object({
    proposals: z.array(RelationshipSuggestionProposalSchema).max(20),
    aiExecutionRecordId: z.uuid().nullable(),
    availability: z.enum(['READY', 'REBUILDING']),
    disclaimer: z.literal(RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.availability === 'REBUILDING') {
      if (value.proposals.length !== 0 || value.aiExecutionRecordId !== null) {
        context.addIssue({
          code: 'custom',
          path: ['availability'],
          message: 'A rebuilding response cannot expose proposals or execution metadata.',
        });
      }
    }
  });
export type RelationshipSuggestionGenerateResult = z.infer<
  typeof RelationshipSuggestionGenerateResultSchema
>;

export const RelationshipSuggestionAcceptanceRequestSchema = z
  .object({
    proposalId: z.uuid(),
    editedPayload: RelationshipSuggestionEditSchema.optional(),
  })
  .strict();
export type RelationshipSuggestionAcceptanceRequest = z.infer<
  typeof RelationshipSuggestionAcceptanceRequestSchema
>;

export const RelationshipSuggestionAcceptanceResultSchema = z
  .object({
    proposalId: z.uuid(),
    aiExecutionRecordId: z.uuid(),
    relationshipId: z.uuid(),
  })
  .strict();
export type RelationshipSuggestionAcceptanceResult = z.infer<
  typeof RelationshipSuggestionAcceptanceResultSchema
>;

export const RelationshipSuggestionRejectionRequestSchema = z
  .object({
    proposalId: z.uuid(),
    reason: z.string().trim().min(1).max(2_000),
  })
  .strict();
export type RelationshipSuggestionRejectionRequest = z.infer<
  typeof RelationshipSuggestionRejectionRequestSchema
>;

export const RelationshipSuggestionRejectionResultSchema = z
  .object({
    proposalId: z.uuid(),
    rejectedAt: z.iso.datetime(),
  })
  .strict();
export type RelationshipSuggestionRejectionResult = z.infer<
  typeof RelationshipSuggestionRejectionResultSchema
>;

export const ValidatedRelationshipSuggestionProposalSchema = z
  .object({
    proposalId: z.uuid(),
    organizationId: z.uuid(),
    aiExecutionRecordId: z.uuid(),
    payload: RelationshipSuggestionPayloadSchema,
    citations: z.array(SuggestionCitationSchema).min(1).max(50),
  })
  .strict();
export type ValidatedRelationshipSuggestionProposal = z.infer<
  typeof ValidatedRelationshipSuggestionProposalSchema
>;

export function suggestionEdgeKey(payload: RelationshipSuggestionPayload): string {
  return [
    payload.kind,
    payload.relationshipType,
    payload.source.objectType,
    payload.source.objectId,
    JSON.stringify(payload.source.revision),
    payload.target.objectType,
    payload.target.objectId,
    JSON.stringify(payload.target.revision),
  ].join('|');
}
