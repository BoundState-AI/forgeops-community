// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { EXECUTIVE_ENTRY_STEP_ID, EXECUTIVE_TOUR_ID, TOUR_CATALOG } from './catalog';
import {
  loadTourProgress,
  saveTourProgress,
  TOUR_PROGRESS_STORAGE_KEY,
  TourProgressSchema,
  type TourStorage,
} from './persistence';
import { INITIAL_TOUR_STATE, tourStateReducer } from './state-machine';
import {
  acquireTourTarget,
  targetMatchesExpectedState,
  type TourTargetElement,
} from './target-registry';

class MemoryStorage implements TourStorage {
  readonly values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

function element(attributes: Readonly<Record<string, string>>): TourTargetElement {
  return { getAttribute: (name) => attributes[name] ?? null };
}

describe('UX-T01A state machine', () => {
  it('runs preflight, wait, pause, resume, navigation, completion, and exit explicitly', () => {
    let state = tourStateReducer(INITIAL_TOUR_STATE, {
      type: 'START',
      tourId: EXECUTIVE_TOUR_ID,
      stepId: EXECUTIVE_ENTRY_STEP_ID,
    });
    expect(state.phase).toBe('PREFLIGHT');
    state = tourStateReducer(state, { type: 'PREFLIGHT_OK' });
    expect(state.phase).toBe('RUNNING');
    state = tourStateReducer(state, { type: 'BEGIN_WAIT' });
    expect(state.phase).toBe('WAITING_FOR_RESULT');
    state = tourStateReducer(state, { type: 'PAUSE' });
    expect(state.phase).toBe('PAUSED');
    state = tourStateReducer(state, { type: 'RESUME' });
    expect(state.phase).toBe('WAITING_FOR_RESULT');
    state = tourStateReducer(state, { type: 'RESULT_OK' });
    state = tourStateReducer(state, { type: 'GOTO', stepId: 's_h4p9w2k6', momentIndex: 0 });
    expect(state).toMatchObject({ phase: 'PREFLIGHT', stepId: 's_h4p9w2k6', momentIndex: 0 });
    state = tourStateReducer(state, { type: 'PREFLIGHT_OK' });
    state = tourStateReducer(state, { type: 'COMPLETE' });
    expect(state.phase).toBe('COMPLETE');
    state = tourStateReducer(state, { type: 'EXIT' });
    expect(state.phase).toBe('EXITED');
  });

  it('fails terminally when a forbidden action is attempted and retries only from failure', () => {
    const started = tourStateReducer(INITIAL_TOUR_STATE, {
      type: 'START',
      tourId: EXECUTIVE_TOUR_ID,
      stepId: EXECUTIVE_ENTRY_STEP_ID,
    });
    const failed = tourStateReducer(started, {
      type: 'FORBIDDEN_ACTION',
      detail: 'SUBMIT is outside UX-T01A.',
    });
    expect(failed).toMatchObject({
      phase: 'FAILED',
      failure: { class: 'FORBIDDEN_ACTION' },
    });
    expect(tourStateReducer(failed, { type: 'RETRY' }).phase).toBe('PREFLIGHT');
  });
});

describe('UX-T01A session persistence', () => {
  it('round-trips only compatible opaque progress', () => {
    const storage = new MemoryStorage();
    const running = tourStateReducer(
      tourStateReducer(INITIAL_TOUR_STATE, {
        type: 'START',
        tourId: EXECUTIVE_TOUR_ID,
        stepId: EXECUTIVE_ENTRY_STEP_ID,
      }),
      { type: 'PREFLIGHT_OK' },
    );
    saveTourProgress(storage, running);
    expect(loadTourProgress(storage)).toMatchObject({
      kind: 'COMPATIBLE',
      progress: { tourId: EXECUTIVE_TOUR_ID, stepId: EXECUTIVE_ENTRY_STEP_ID },
    });

    const serialized = storage.getItem(TOUR_PROGRESS_STORAGE_KEY);
    expect(serialized).not.toContain('organization');
    expect(serialized).not.toContain('token');
    expect(serialized).not.toContain('0190');
  });

  it('clears stale, malformed, and private-field-bearing progress', () => {
    const storage = new MemoryStorage();
    const valid = TourProgressSchema.parse({
      catalogVersion: TOUR_CATALOG.catalogVersion,
      scenarioId: 'scn_4r8k2m7q',
      scenarioVersion: '2026-08-30.1',
      tourId: EXECUTIVE_TOUR_ID,
      stepId: EXECUTIVE_ENTRY_STEP_ID,
      momentIndex: 0,
      phase: 'RUNNING',
    });
    storage.setItem(
      TOUR_PROGRESS_STORAGE_KEY,
      JSON.stringify({ ...valid, catalogVersion: TOUR_CATALOG.catalogVersion - 1 }),
    );
    expect(loadTourProgress(storage).kind).toBe('STALE');
    expect(storage.getItem(TOUR_PROGRESS_STORAGE_KEY)).toBeNull();

    storage.setItem(
      TOUR_PROGRESS_STORAGE_KEY,
      JSON.stringify({ ...valid, organizationId: '0190f000-0000-7000-8000-000000000001' }),
    );
    expect(loadTourProgress(storage).kind).toBe('STALE');
    expect(storage.getItem(TOUR_PROGRESS_STORAGE_KEY)).toBeNull();

    storage.setItem(TOUR_PROGRESS_STORAGE_KEY, '{');
    expect(loadTourProgress(storage).kind).toBe('CORRUPT');
  });
});

describe('UX-T01A stable target registry', () => {
  it('requires one exact data-forgeops-tour target', () => {
    const target = element({ 'data-forgeops-tour': 'command.count-tiles' });
    expect(
      acquireTourTarget({ querySelectorAll: () => [target] }, 'command.count-tiles').kind,
    ).toBe('READY');
    expect(acquireTourTarget({ querySelectorAll: () => [] }, 'command.count-tiles').kind).toBe(
      'MISSING',
    );
    expect(
      acquireTourTarget({ querySelectorAll: () => [target, target] }, 'command.count-tiles'),
    ).toMatchObject({ kind: 'DUPLICATE', count: 2 });
  });

  it('requires the exact synthetic scenario and expected-state marker', () => {
    const target = element({
      'data-forgeops-tour-scenario': 'scn_4r8k2m7q',
      'data-forgeops-tour-state': 'SYNTHETIC_TRAVELER_READY SYNTHETIC_AS_BUILT_READY',
    });
    expect(targetMatchesExpectedState(target, 'SYNTHETIC_TRAVELER_READY')).toBe(true);
    expect(targetMatchesExpectedState(target, 'SYNTHETIC_NCR_READY')).toBe(false);
    expect(targetMatchesExpectedState(element({}), 'SYNTHETIC_TRAVELER_READY')).toBe(false);
    expect(targetMatchesExpectedState(element({}), 'SURFACE_READY')).toBe(true);
  });
});
