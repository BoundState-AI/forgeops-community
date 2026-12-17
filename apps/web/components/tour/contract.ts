// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

export const TOUR_CATALOG_CONTRACT_VERSION = 'forgeops-guided-tour/1.0.0' as const;

const OPAQUE_TOUR_ID = /^t_[a-z0-9]{8}$/u;
const OPAQUE_STEP_ID = /^s_[a-z0-9]{8}$/u;
const OPAQUE_SCENARIO_ID = /^scn_[a-z0-9]{8}$/u;
const STABLE_TARGET_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;
const SURFACE_ID = /^[a-z][a-z0-9-]*$/u;

export const TourIdSchema = z.string().regex(OPAQUE_TOUR_ID);
export const TourStepIdSchema = z.string().regex(OPAQUE_STEP_ID);
export const TourScenarioIdSchema = z.string().regex(OPAQUE_SCENARIO_ID);
export const TourTargetIdSchema = z.string().regex(STABLE_TARGET_ID);
export const TourSurfaceIdSchema = z.string().regex(SURFACE_ID);

export const TourKindSchema = z.enum(['EXECUTIVE', 'FUNCTIONAL']);
export const TourChapterSchema = z.enum([
  'EXECUTIVE',
  'MY_WORK',
  'ENGINEERING',
  'GOVERNANCE',
  'EVIDENCE',
  'MANUFACTURING',
]);

export const TourCoverageKindSchema = z.enum(['CANONICAL', 'NARRATIVE']);

/**
 * Runtime behavior is a closed registry key, never executable catalog content.
 * These preparation keys may only select/follow existing read-only UI links.
 */
export const TourPreparationKeySchema = z.enum([
  'NONE',
  'OPEN_SYNTHETIC_PUMP_COVER_TAILORING',
  'OPEN_SYNTHETIC_PUMP_COVER_TRACE',
  'OPEN_SYNTHETIC_PUMP_COVER_TRAVELER',
]);

/** Expected-state keys are resolved by the runtime's closed preflight registry. */
export const TourExpectedStateKeySchema = z.enum([
  'SURFACE_READY',
  'SYNTHETIC_PUMP_COVER_PROJECT_READY',
  'SYNTHETIC_REQUIREMENT_SOURCE_READY',
  'SYNTHETIC_TRACE_CHAIN_READY',
  'SYNTHETIC_SUPPLIER_SCOPE_READY',
  'SYNTHETIC_RECEIPT_READY',
  'SYNTHETIC_COMPETENCY_READY',
  'SYNTHETIC_TRAVELER_READY',
  'SYNTHETIC_NCR_READY',
  'SYNTHETIC_AS_BUILT_READY',
  'SYNTHETIC_COMMAND_ROLLUP_READY',
]);

const ReadOnlyActionBaseSchema = z.object({ mode: z.literal('READ_ONLY') }).strict();

export const TourActionSchema = z.discriminatedUnion('kind', [
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('NAVIGATE') }).strict(),
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('SPOTLIGHT') }).strict(),
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('SELECT') }).strict(),
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('FILTER') }).strict(),
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('EXPAND') }).strict(),
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('INSPECT') }).strict(),
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('FOLLOW_RELATIONSHIP') }).strict(),
  ReadOnlyActionBaseSchema.extend({ kind: z.literal('WAIT_FOR_STATE') }).strict(),
]);

export const TourMomentSchema = z
  .object({
    surfaceId: TourSurfaceIdSchema,
    targetId: TourTargetIdSchema,
    expectedState: TourExpectedStateKeySchema,
    dwellMs: z.number().int().min(0).max(10_000),
  })
  .strict();

export const TourStepSchema = z
  .object({
    id: TourStepIdSchema,
    order: z.number().int().positive(),
    coverage: TourCoverageKindSchema,
    preparation: TourPreparationKeySchema,
    moments: z.array(TourMomentSchema).min(1),
    title: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(600),
    evidence: z.string().trim().min(1).max(180).optional(),
    action: TourActionSchema,
    timeoutMs: z.number().int().min(1_000).max(30_000),
    inspectionNotice: z.string().trim().min(1).max(180).optional(),
  })
  .strict()
  .superRefine((step, context) => {
    const targetIds = step.moments.map((moment) => moment.targetId);
    if (new Set(targetIds).size !== targetIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['moments'],
        message: `Step ${step.id} contains a duplicate target id.`,
      });
    }
  });

export const TourDefinitionSchema = z
  .object({
    id: TourIdSchema,
    order: z.number().int().positive(),
    kind: TourKindSchema,
    chapter: TourChapterSchema,
    title: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(240),
    scenarioId: TourScenarioIdSchema,
    scenarioVersion: z.string().trim().min(1).max(40),
    steps: z.array(TourStepSchema).min(1),
  })
  .strict()
  .superRefine((tour, context) => {
    const orders = tour.steps.map((step) => step.order);
    const expectedOrders = tour.steps.map((_, index) => index + 1);
    if (orders.some((order, index) => order !== expectedOrders[index])) {
      context.addIssue({
        code: 'custom',
        path: ['steps'],
        message: `Tour ${tour.id} steps must be stored in contiguous order.`,
      });
    }

    if (tour.kind === 'EXECUTIVE' && tour.chapter !== 'EXECUTIVE') {
      context.addIssue({
        code: 'custom',
        path: ['chapter'],
        message: 'The executive tour must use the EXECUTIVE chapter.',
      });
    }
    if (tour.kind === 'FUNCTIONAL' && tour.chapter === 'EXECUTIVE') {
      context.addIssue({
        code: 'custom',
        path: ['chapter'],
        message: 'A functional tour cannot use the EXECUTIVE chapter.',
      });
    }
    if (tour.kind === 'EXECUTIVE' && tour.steps.some((step) => step.coverage !== 'NARRATIVE')) {
      context.addIssue({
        code: 'custom',
        path: ['steps'],
        message:
          'Executive steps are narrative; canonical coverage belongs to functional chapters.',
      });
    }
  });

export const TourSurfaceExclusionSchema = z
  .object({
    surfaceId: TourSurfaceIdSchema,
    reason: z.string().trim().min(12).max(240),
    expiresOn: z.iso.date(),
    owner: z.string().trim().min(2).max(80),
  })
  .strict();

export const TourCatalogSchema = z
  .object({
    contractVersion: z.literal(TOUR_CATALOG_CONTRACT_VERSION),
    catalogVersion: z.number().int().positive(),
    tours: z.array(TourDefinitionSchema).min(1),
    exclusions: z.array(TourSurfaceExclusionSchema),
  })
  .strict()
  .superRefine((catalog, context) => {
    const tourIds = new Set<string>();
    const stepIds = new Set<string>();
    const tourOrders = new Set<number>();

    for (const tour of catalog.tours) {
      if (tourIds.has(tour.id)) {
        context.addIssue({
          code: 'custom',
          path: ['tours'],
          message: `Duplicate tour id ${tour.id}.`,
        });
      }
      tourIds.add(tour.id);

      if (tourOrders.has(tour.order)) {
        context.addIssue({
          code: 'custom',
          path: ['tours'],
          message: `Duplicate tour order ${String(tour.order)}.`,
        });
      }
      tourOrders.add(tour.order);

      for (const step of tour.steps) {
        if (stepIds.has(step.id)) {
          context.addIssue({
            code: 'custom',
            path: ['tours'],
            message: `Duplicate step id ${step.id}.`,
          });
        }
        stepIds.add(step.id);
      }
    }

    const expectedTourOrders = catalog.tours.map((_, index) => index + 1);
    if (catalog.tours.some((tour, index) => tour.order !== expectedTourOrders[index])) {
      context.addIssue({
        code: 'custom',
        path: ['tours'],
        message: 'Tours must be stored in contiguous deterministic order.',
      });
    }

    const excludedSurfaceIds = new Set<string>();
    for (const exclusion of catalog.exclusions) {
      if (excludedSurfaceIds.has(exclusion.surfaceId)) {
        context.addIssue({
          code: 'custom',
          path: ['exclusions'],
          message: `Duplicate exclusion for ${exclusion.surfaceId}.`,
        });
      }
      excludedSurfaceIds.add(exclusion.surfaceId);
    }
  });

export type TourAction = z.infer<typeof TourActionSchema>;
export type TourStep = z.infer<typeof TourStepSchema>;
export type TourDefinition = z.infer<typeof TourDefinitionSchema>;
export type TourSurfaceExclusion = z.infer<typeof TourSurfaceExclusionSchema>;
export type TourCatalog = z.infer<typeof TourCatalogSchema>;

export interface LocatedTourStep {
  readonly tour: TourDefinition;
  readonly step: TourStep;
  readonly stepIndex: number;
}
