// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const SYNTHETIC_MARKING_TAXONOMY_VERSION = 'synthetic-m4.3.1';

/**
 * Closed synthetic lattice. Rank increases with restriction. These tokens are
 * deliberately not CUI, ITAR, or any operational control marking.
 */
export const SyntheticMarkingLevelSchema = z.enum([
  'SYNTHETIC_UNCONTROLLED',
  'SYNTHETIC_INTERNAL',
  'SYNTHETIC_RESTRICTED',
  'SYNTHETIC_HIGHLY_RESTRICTED',
]);
export type SyntheticMarkingLevel = z.infer<typeof SyntheticMarkingLevelSchema>;

export const SYNTHETIC_MARKING_LEVEL_RANK: Record<SyntheticMarkingLevel, number> = {
  SYNTHETIC_UNCONTROLLED: 0,
  SYNTHETIC_INTERNAL: 1,
  SYNTHETIC_RESTRICTED: 2,
  SYNTHETIC_HIGHLY_RESTRICTED: 3,
};

export const SyntheticCompartmentSchema = z.enum([
  'SYNTHETIC_COMPARTMENT_RED',
  'SYNTHETIC_COMPARTMENT_BLUE',
]);
export type SyntheticCompartment = z.infer<typeof SyntheticCompartmentSchema>;

export const SyntheticExclusiveRegimeSchema = z.enum([
  'SYNTHETIC_REGIME_NORTH',
  'SYNTHETIC_REGIME_SOUTH',
]);
export type SyntheticExclusiveRegime = z.infer<typeof SyntheticExclusiveRegimeSchema>;

export const SyntheticPersonStatusSchema = z.enum([
  'SYNTHETIC_DOMESTIC',
  'SYNTHETIC_FOREIGN',
  'SYNTHETIC_UNKNOWN',
]);
export type SyntheticPersonStatus = z.infer<typeof SyntheticPersonStatusSchema>;

export const MarkingDerivativeKindSchema = z.enum([
  'relationship',
  'evidence_bundle',
  'baseline',
  'audit_event',
  'ai_execution_record',
  'search_chunk',
  'embedding',
  'cache',
  'export',
  'notification',
  'backup',
  'log',
  'integration',
  'trace',
  'ai_prompt',
]);
export type MarkingDerivativeKind = z.infer<typeof MarkingDerivativeKindSchema>;

export const MARKING_DERIVATIVE_KINDS = MarkingDerivativeKindSchema.options;

export const MarkingEvaluationOutcomeSchema = z.enum([
  'OK',
  'UNKNOWN',
  'CONFLICT',
  'INCOMPARABLE',
  'DENIED',
]);
export type MarkingEvaluationOutcome = z.infer<typeof MarkingEvaluationOutcomeSchema>;

export const SyntheticMarkingSchema = z.object({
  taxonomyVersion: z.literal(SYNTHETIC_MARKING_TAXONOMY_VERSION),
  level: SyntheticMarkingLevelSchema,
  compartments: z.array(SyntheticCompartmentSchema).default([]),
  exclusiveRegime: SyntheticExclusiveRegimeSchema.optional(),
});
export type SyntheticMarking = z.infer<typeof SyntheticMarkingSchema>;

export const MarkingClearanceSchema = z.object({
  taxonomyVersion: z.literal(SYNTHETIC_MARKING_TAXONOMY_VERSION),
  maxLevel: SyntheticMarkingLevelSchema,
  compartments: z.array(SyntheticCompartmentSchema).default([]),
  exclusiveRegimes: z.array(SyntheticExclusiveRegimeSchema).default([]),
  personStatus: SyntheticPersonStatusSchema,
  foreignPersonException: z.boolean().default(false),
  exportEligible: z.boolean().default(false),
});
export type MarkingClearance = z.infer<typeof MarkingClearanceSchema>;

export const MarkingAuditOperationSchema = z.enum([
  'inherit',
  'aggregate',
  'propagate',
  'access',
  'downgrade',
]);
export type MarkingAuditOperation = z.infer<typeof MarkingAuditOperationSchema>;

export const MarkingAuditDetailsSchema = z.object({
  taxonomyVersion: z.literal(SYNTHETIC_MARKING_TAXONOMY_VERSION),
  operation: MarkingAuditOperationSchema,
  outcome: MarkingEvaluationOutcomeSchema,
  reason: z.string().trim().min(1).max(200),
  retainedMarking: SyntheticMarkingSchema.nullable(),
  requestedMarking: SyntheticMarkingSchema.nullable().default(null),
  derivativeKind: MarkingDerivativeKindSchema.nullable().default(null),
  sourceCount: z.number().int().min(0),
});
export type MarkingAuditDetails = z.infer<typeof MarkingAuditDetailsSchema>;

export const UNCONTROLLED_MARKING_ALIAS = 'UNCONTROLLED';

export function markingRank(level: SyntheticMarkingLevel): number {
  return SYNTHETIC_MARKING_LEVEL_RANK[level];
}

export function isExportGovernedAction(action: string): boolean {
  return action.endsWith('.export');
}
