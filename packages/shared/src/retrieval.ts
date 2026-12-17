// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const RetrievalRecordKindSchema = z.enum([
  'WORK_ITEM',
  'SOURCE_REQUIREMENT',
  'NARRATIVE_DOCUMENT',
]);
export type RetrievalRecordKind = z.infer<typeof RetrievalRecordKindSchema>;

export const RetrievalScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ORGANIZATION') }).strict(),
  z.object({ kind: z.literal('PROJECT'), projectId: z.uuid() }).strict(),
  z.object({ kind: z.literal('REQUIREMENT_SET'), requirementSetId: z.uuid() }).strict(),
  z.object({ kind: z.literal('DOCUMENT_REVISION'), documentRevisionId: z.uuid() }).strict(),
]);
export type RetrievalScope = z.infer<typeof RetrievalScopeSchema>;

export const RetrievalRequestSchema = z
  .object({
    q: z.string().trim().min(1).max(200),
    kinds: z.array(RetrievalRecordKindSchema).min(1).max(3).optional(),
    scope: RetrievalScopeSchema.default({ kind: 'ORGANIZATION' }),
    workAssignment: z.literal('CALLER').optional(),
    limit: z.number().int().min(1).max(50).default(25),
    offset: z.number().int().min(0).max(150).default(0),
  })
  .strict();
export type RetrievalRequest = z.infer<typeof RetrievalRequestSchema>;

export const RetrievalCitationSchema = z
  .object({
    recordKind: RetrievalRecordKindSchema,
    recordId: z.uuid(),
    revisionId: z.uuid(),
  })
  .strict();
export type RetrievalCitation = z.infer<typeof RetrievalCitationSchema>;

export const RetrievalItemSchema = RetrievalCitationSchema.extend({
  displayId: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(300),
  snippet: z.string().trim().min(1).max(500),
  rank: z.number().nonnegative(),
}).strict();
export type RetrievalItem = z.infer<typeof RetrievalItemSchema>;

export const RetrievalAvailabilitySchema = z.enum(['READY', 'REBUILDING']);
export type RetrievalAvailability = z.infer<typeof RetrievalAvailabilitySchema>;

export const RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER = 'Results are limited to your authorized data.';

export const RetrievalResultSchema = z
  .object({
    organizationId: z.uuid(),
    items: z.array(RetrievalItemSchema),
    citations: z.array(RetrievalCitationSchema),
    total: z.number().int().nonnegative(),
    limit: z.number().int().min(1).max(50),
    offset: z.number().int().min(0).max(150),
    hasMore: z.boolean(),
    availability: RetrievalAvailabilitySchema,
    disclaimer: z.literal(RETRIEVAL_AUTHORIZED_DATA_DISCLAIMER),
  })
  .strict()
  .superRefine((result, context) => {
    if (result.items.length !== result.citations.length) {
      context.addIssue({
        code: 'custom',
        path: ['citations'],
        message: 'Every retrieval item must have exactly one citation.',
      });
      return;
    }

    for (const [index, item] of result.items.entries()) {
      const citation = result.citations[index];
      if (
        !citation ||
        citation.recordKind !== item.recordKind ||
        citation.recordId !== item.recordId ||
        citation.revisionId !== item.revisionId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['citations', index],
          message: 'Retrieval citations must match their item and immutable revision.',
        });
      }
    }
  });
export type RetrievalResult = z.infer<typeof RetrievalResultSchema>;
