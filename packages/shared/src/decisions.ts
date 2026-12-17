// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { RelationshipListItemSchema } from './relationships';

const DecisionText = (maximum: number) => z.string().trim().min(1).max(maximum);
const NullableDecisionText = (maximum: number) => DecisionText(maximum).nullable();

export const DecisionDisplayIdSchema = z.string().regex(/^DEC-\d{6,}$/);
export const DecisionIdParamSchema = z.uuid();
export const DecisionRevisionIdParamSchema = z.uuid();

export const DecisionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    displayId: DecisionDisplayIdSchema,
    createdByPersonId: z.uuid(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type Decision = z.infer<typeof DecisionSchema>;

export const DecisionRevisionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    decisionId: z.uuid(),
    revisionNumber: z.number().int().positive(),
    question: DecisionText(4_000),
    context: NullableDecisionText(20_000),
    constraints: NullableDecisionText(20_000),
    selectedOption: DecisionText(2_000),
    rationale: DecisionText(20_000),
    evidenceSummary: NullableDecisionText(20_000),
    dissentOrUncertainty: NullableDecisionText(20_000),
    decisionOwnerPersonId: z.uuid(),
    decisionAuthorityPersonId: z.uuid(),
    decisionDate: z.iso.datetime(),
    reconsiderationTrigger: NullableDecisionText(4_000),
    reviewDate: z.iso.datetime().nullable(),
    recordedByPersonId: z.uuid(),
    predecessorRevisionId: z.uuid().nullable(),
    originatingAiExecutionRecordId: z.uuid().nullable().optional(),
    originatingAiProposalId: z.uuid().nullable().optional(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type DecisionRevision = z.infer<typeof DecisionRevisionSchema>;

export const DecisionAlternativeSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    decisionRevisionId: z.uuid(),
    ordinal: z.number().int().nonnegative(),
    label: DecisionText(200),
    description: NullableDecisionText(8_000),
    selected: z.boolean(),
  })
  .strict();
export type DecisionAlternative = z.infer<typeof DecisionAlternativeSchema>;

export const DecisionConsultedParticipantSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    decisionRevisionId: z.uuid(),
    personId: z.uuid(),
  })
  .strict();
export type DecisionConsultedParticipant = z.infer<typeof DecisionConsultedParticipantSchema>;

const DecisionAlternativeInputSchema = z
  .object({
    label: DecisionText(200),
    description: NullableDecisionText(8_000),
    selected: z.boolean(),
  })
  .strict();

const DecisionRevisionInputShape = {
  question: DecisionText(4_000),
  context: NullableDecisionText(20_000),
  constraints: NullableDecisionText(20_000),
  selectedOption: DecisionText(2_000),
  rationale: DecisionText(20_000),
  evidenceSummary: NullableDecisionText(20_000),
  dissentOrUncertainty: NullableDecisionText(20_000),
  decisionOwnerPersonId: z.uuid(),
  decisionAuthorityPersonId: z.uuid(),
  decisionDate: z.iso.datetime(),
  reconsiderationTrigger: NullableDecisionText(4_000),
  reviewDate: z.iso.datetime().nullable(),
  alternatives: z.array(DecisionAlternativeInputSchema).min(1).max(50),
  consultedPersonIds: z.array(z.uuid()).max(200).default([]),
};

function validateDecisionInput(
  value: {
    selectedOption: string;
    alternatives: readonly { label: string; selected: boolean }[];
    consultedPersonIds: readonly string[];
  },
  context: z.RefinementCtx,
): void {
  const selected = value.alternatives.filter((alternative) => alternative.selected);
  if (selected.length !== 1) {
    context.addIssue({
      code: 'custom',
      path: ['alternatives'],
      message: 'exactly one decision alternative must be selected',
    });
  } else if (selected[0]?.label !== value.selectedOption) {
    context.addIssue({
      code: 'custom',
      path: ['selectedOption'],
      message: 'selectedOption must equal the selected alternative label',
    });
  }

  if (new Set(value.consultedPersonIds).size !== value.consultedPersonIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['consultedPersonIds'],
      message: 'consulted participants must be unique',
    });
  }
}

export const DecisionCreateRequestSchema = z
  .object({ projectId: z.uuid(), ...DecisionRevisionInputShape })
  .strict()
  .superRefine(validateDecisionInput);
export type DecisionCreateRequest = z.infer<typeof DecisionCreateRequestSchema>;

export const DecisionListQuerySchema = z.object({ projectId: z.uuid() }).strict();
export type DecisionListQuery = z.infer<typeof DecisionListQuerySchema>;

export const DecisionRevisionCreateRequestSchema = z
  .object({
    expectedRevisionNumber: z.number().int().positive(),
    predecessorRevisionId: z.uuid(),
    ...DecisionRevisionInputShape,
  })
  .strict()
  .superRefine(validateDecisionInput);
export type DecisionRevisionCreateRequest = z.infer<typeof DecisionRevisionCreateRequestSchema>;

export const DecisionDetailSchema = z
  .object({
    decision: DecisionSchema,
    latestRevision: DecisionRevisionSchema,
    revisions: z.array(DecisionRevisionSchema),
    alternatives: z.array(DecisionAlternativeSchema),
    consultedParticipants: z.array(DecisionConsultedParticipantSchema),
    affectedLinks: z.array(RelationshipListItemSchema),
    evidenceLinks: z.array(RelationshipListItemSchema),
  })
  .strict();
export type DecisionDetail = z.infer<typeof DecisionDetailSchema>;

export function formatDecisionDisplayId(sequence: number): string {
  return DecisionDisplayIdSchema.parse(`DEC-${String(sequence).padStart(6, '0')}`);
}
