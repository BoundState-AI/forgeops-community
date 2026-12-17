// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { RelationshipListItemSchema } from './relationships';

const RiskText = (maximum: number) => z.string().trim().min(1).max(maximum);
const RiskRatingSchema = z.number().int().min(1).max(5);

export const RiskStateSchema = z.enum(['OPEN', 'MITIGATING', 'ACCEPTED', 'CLOSED']);
export type RiskState = z.infer<typeof RiskStateSchema>;

export const RiskDisplayIdSchema = z.string().regex(/^RISK-\d{6,}$/);

export const RiskIdParamSchema = z.uuid();
export const RiskRevisionIdParamSchema = z.uuid();

export const RiskSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    projectId: z.uuid(),
    displayId: RiskDisplayIdSchema,
    createdByPersonId: z.uuid(),
    createdAt: z.iso.datetime(),
  })
  .strict();
export type Risk = z.infer<typeof RiskSchema>;

const RiskRevisionFields = {
  title: RiskText(200),
  description: RiskText(8_000),
  cause: RiskText(4_000),
  event: RiskText(4_000),
  consequence: RiskText(4_000),
  likelihood: RiskRatingSchema,
  severity: RiskRatingSchema,
  detectability: RiskRatingSchema.nullable(),
  mitigationOwnerPersonId: z.uuid(),
  mitigationPlan: RiskText(8_000),
  residualLikelihood: RiskRatingSchema.nullable(),
  residualSeverity: RiskRatingSchema.nullable(),
  reviewDate: z.iso.datetime(),
  state: RiskStateSchema,
  rationale: RiskText(20_000),
};

function validateResidualRatings(
  value: { residualLikelihood: number | null; residualSeverity: number | null },
  context: z.RefinementCtx,
): void {
  if ((value.residualLikelihood === null) !== (value.residualSeverity === null)) {
    context.addIssue({
      code: 'custom',
      path: ['residualLikelihood'],
      message: 'residual likelihood and severity must be provided together',
    });
  }
}

export const RiskRevisionSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    riskId: z.uuid(),
    revisionNumber: z.number().int().positive(),
    ...RiskRevisionFields,
    riskScore: z.number().int().min(1).max(25),
    residualScore: z.number().int().min(1).max(25).nullable(),
    recordedByPersonId: z.uuid(),
    predecessorRevisionId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
  })
  .strict()
  .superRefine((value, context) => {
    validateResidualRatings(value, context);
    if (value.riskScore !== computeRiskScore(value.likelihood, value.severity)) {
      context.addIssue({ code: 'custom', path: ['riskScore'], message: 'risk score is invalid' });
    }
    const expectedResidual =
      value.residualLikelihood === null || value.residualSeverity === null
        ? null
        : computeRiskScore(value.residualLikelihood, value.residualSeverity);
    if (value.residualScore !== expectedResidual) {
      context.addIssue({
        code: 'custom',
        path: ['residualScore'],
        message: 'residual score is invalid',
      });
    }
  });
export type RiskRevision = z.infer<typeof RiskRevisionSchema>;

export const RiskCreateRequestSchema = z
  .object({
    projectId: z.uuid(),
    ...RiskRevisionFields,
    state: z.literal('OPEN').default('OPEN'),
  })
  .strict()
  .superRefine(validateResidualRatings);
export type RiskCreateRequest = z.infer<typeof RiskCreateRequestSchema>;

export const RiskListQuerySchema = z
  .object({
    projectId: z.uuid(),
    state: RiskStateSchema.optional(),
  })
  .strict();
export type RiskListQuery = z.infer<typeof RiskListQuerySchema>;

export const RiskRevisionCreateRequestSchema = z
  .object({
    expectedRevisionNumber: z.number().int().positive(),
    predecessorRevisionId: z.uuid(),
    ...RiskRevisionFields,
  })
  .strict()
  .superRefine(validateResidualRatings);
export type RiskRevisionCreateRequest = z.infer<typeof RiskRevisionCreateRequestSchema>;

export const RiskDetailSchema = z
  .object({
    risk: RiskSchema,
    latestRevision: RiskRevisionSchema,
    revisions: z.array(RiskRevisionSchema),
    affectedLinks: z.array(RelationshipListItemSchema),
    mitigationLinks: z.array(RelationshipListItemSchema),
    evidenceLinks: z.array(RelationshipListItemSchema),
  })
  .strict();
export type RiskDetail = z.infer<typeof RiskDetailSchema>;

const ALLOWED_RISK_TRANSITIONS: Readonly<Record<RiskState, readonly RiskState[]>> = {
  OPEN: ['MITIGATING', 'ACCEPTED', 'CLOSED'],
  MITIGATING: ['OPEN', 'ACCEPTED', 'CLOSED'],
  ACCEPTED: ['OPEN', 'CLOSED'],
  CLOSED: ['OPEN'],
};

export function riskTransitionAllowed(from: RiskState, to: RiskState): boolean {
  return from === to || ALLOWED_RISK_TRANSITIONS[from].includes(to);
}

export function formatRiskDisplayId(sequence: number): string {
  return RiskDisplayIdSchema.parse(`RISK-${String(sequence).padStart(6, '0')}`);
}

export function computeRiskScore(likelihood: number, severity: number): number {
  return RiskRatingSchema.parse(likelihood) * RiskRatingSchema.parse(severity);
}
