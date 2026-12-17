// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { TOUR_SCENARIO_ID } from './catalog';
import type { TourStep } from './contract';

export const TOUR_PREPARATION_TARGETS = Object.freeze({
  OPEN_SYNTHETIC_PUMP_COVER_TAILORING: [
    'tailoring.synthetic-project-link',
    'tailoring.synthetic-requirement-link',
  ],
  OPEN_SYNTHETIC_PUMP_COVER_TRACE: ['tailoring.synthetic-trace-link'],
  OPEN_SYNTHETIC_PUMP_COVER_TRAVELER: ['travelers.synthetic-unit-link'],
});

export interface TourTargetElement {
  getAttribute(name: string): string | null;
}

export interface TourTargetRoot {
  querySelectorAll(selector: string): ArrayLike<TourTargetElement>;
}

export type TourTargetResult<TElement extends TourTargetElement = TourTargetElement> =
  | { readonly kind: 'READY'; readonly element: TElement }
  | { readonly kind: 'MISSING'; readonly targetId: string }
  | { readonly kind: 'DUPLICATE'; readonly targetId: string; readonly count: number };

export function acquireTourTarget<TElement extends TourTargetElement = TourTargetElement>(
  root: TourTargetRoot,
  targetId: string,
): TourTargetResult<TElement> {
  const registered = Array.from(root.querySelectorAll('[data-forgeops-tour]')).filter(
    (element) => element.getAttribute('data-forgeops-tour') === targetId,
  );

  if (registered.length === 0) return { kind: 'MISSING', targetId };
  if (registered.length !== 1) {
    return { kind: 'DUPLICATE', targetId, count: registered.length };
  }
  return { kind: 'READY', element: registered[0] as TElement };
}

export function targetMatchesExpectedState(
  target: TourTargetElement,
  expectedState: TourStep['moments'][number]['expectedState'],
): boolean {
  if (expectedState === 'SURFACE_READY') return true;
  if (!targetMatchesScenario(target)) return false;
  const states = target.getAttribute('data-forgeops-tour-state')?.split(/\s+/u) ?? [];
  return states.includes(expectedState);
}

export function targetMatchesScenario(target: TourTargetElement): boolean {
  return target.getAttribute('data-forgeops-tour-scenario') === TOUR_SCENARIO_ID;
}
