// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

import { TOUR_CATALOG, TOUR_SCENARIO_ID, TOUR_SCENARIO_VERSION } from './catalog';
import { TourIdSchema, TourStepIdSchema } from './contract';
import type { TourRuntimeState } from './state-machine';

export const TOUR_PROGRESS_STORAGE_KEY = 'forgeops:tour:progress:v1' as const;
export const TOUR_NAVIGATION_STORAGE_KEY = 'forgeops:tour:navigating:v1' as const;

export const TourProgressSchema = z
  .object({
    catalogVersion: z.literal(TOUR_CATALOG.catalogVersion),
    scenarioId: z.literal(TOUR_SCENARIO_ID),
    scenarioVersion: z.literal(TOUR_SCENARIO_VERSION),
    tourId: TourIdSchema,
    stepId: TourStepIdSchema,
    momentIndex: z.number().int().nonnegative(),
    phase: z.enum(['PREFLIGHT', 'RUNNING', 'PAUSED', 'WAITING_FOR_RESULT']),
  })
  .strict();

export type TourProgress = z.infer<typeof TourProgressSchema>;

export interface TourStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LoadedTourProgress =
  | { readonly kind: 'NONE' }
  | { readonly kind: 'COMPATIBLE'; readonly progress: TourProgress }
  | { readonly kind: 'STALE' }
  | { readonly kind: 'CORRUPT' };

function catalogContains(progress: TourProgress): boolean {
  const tour = TOUR_CATALOG.tours.find((candidate) => candidate.id === progress.tourId);
  const step = tour?.steps.find((candidate) => candidate.id === progress.stepId);
  return step !== undefined && progress.momentIndex < step.moments.length;
}

export function loadTourProgress(storage: TourStorage): LoadedTourProgress {
  const serialized = storage.getItem(TOUR_PROGRESS_STORAGE_KEY);
  if (serialized === null) return { kind: 'NONE' };

  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    storage.removeItem(TOUR_PROGRESS_STORAGE_KEY);
    return { kind: 'CORRUPT' };
  }

  const parsed = TourProgressSchema.safeParse(value);
  if (!parsed.success) {
    storage.removeItem(TOUR_PROGRESS_STORAGE_KEY);
    return { kind: 'STALE' };
  }
  if (!catalogContains(parsed.data)) {
    storage.removeItem(TOUR_PROGRESS_STORAGE_KEY);
    return { kind: 'STALE' };
  }
  return { kind: 'COMPATIBLE', progress: parsed.data };
}

export function saveTourProgress(storage: TourStorage, state: TourRuntimeState): void {
  if (
    state.tourId === null ||
    state.stepId === null ||
    !['PREFLIGHT', 'RUNNING', 'PAUSED', 'WAITING_FOR_RESULT'].includes(state.phase)
  ) {
    return;
  }

  const progress = TourProgressSchema.parse({
    catalogVersion: TOUR_CATALOG.catalogVersion,
    scenarioId: TOUR_SCENARIO_ID,
    scenarioVersion: TOUR_SCENARIO_VERSION,
    tourId: state.tourId,
    stepId: state.stepId,
    momentIndex: state.momentIndex,
    phase: state.phase,
  });
  storage.setItem(TOUR_PROGRESS_STORAGE_KEY, JSON.stringify(progress));
}

export function clearTourProgress(storage: TourStorage): void {
  storage.removeItem(TOUR_PROGRESS_STORAGE_KEY);
  storage.removeItem(TOUR_NAVIGATION_STORAGE_KEY);
}
