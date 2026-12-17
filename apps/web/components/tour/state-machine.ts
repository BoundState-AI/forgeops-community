// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export type TourRuntimePhase =
  | 'IDLE'
  | 'PREFLIGHT'
  | 'RUNNING'
  | 'PAUSED'
  | 'WAITING_FOR_RESULT'
  | 'COMPLETE'
  | 'FAILED'
  | 'TAKE_CONTROL'
  | 'EXITED';

export type TourFailureClass =
  | 'AUTH_PERMISSION_MISSING'
  | 'ROUTE_UNRESOLVED'
  | 'API_UNAVAILABLE'
  | 'SCENARIO_MISMATCH'
  | 'TARGET_INVALID'
  | 'EXPECTED_STATE_TIMEOUT'
  | 'FORBIDDEN_ACTION';

export interface TourFailure {
  readonly class: TourFailureClass;
  readonly detail?: string | undefined;
  readonly targetId?: string | undefined;
}

export interface TourRuntimeState {
  readonly phase: TourRuntimePhase;
  readonly tourId: string | null;
  readonly stepId: string | null;
  readonly momentIndex: number;
  readonly pausedFrom: 'PREFLIGHT' | 'RUNNING' | 'WAITING_FOR_RESULT' | null;
  readonly failure: TourFailure | null;
}

export type TourRuntimeEvent =
  | { readonly type: 'START'; readonly tourId: string; readonly stepId: string }
  | {
      readonly type: 'RESTORE';
      readonly tourId: string;
      readonly stepId: string;
      readonly momentIndex: number;
      readonly paused: boolean;
    }
  | { readonly type: 'PREFLIGHT_OK' }
  | { readonly type: 'BEGIN_WAIT' }
  | { readonly type: 'RESULT_OK' }
  | { readonly type: 'GOTO'; readonly stepId: string; readonly momentIndex: number }
  | { readonly type: 'PAUSE' }
  | { readonly type: 'RESUME' }
  | { readonly type: 'COMPLETE' }
  | { readonly type: 'FAIL'; readonly failure: TourFailure }
  | { readonly type: 'FORBIDDEN_ACTION'; readonly detail?: string | undefined }
  | { readonly type: 'RETRY' }
  | { readonly type: 'TAKE_CONTROL' }
  | { readonly type: 'EXIT' }
  | { readonly type: 'RESET' };

export const INITIAL_TOUR_STATE: TourRuntimeState = Object.freeze({
  phase: 'IDLE',
  tourId: null,
  stepId: null,
  momentIndex: 0,
  pausedFrom: null,
  failure: null,
});

const ACTIVE_PHASES: readonly TourRuntimePhase[] = [
  'PREFLIGHT',
  'RUNNING',
  'PAUSED',
  'WAITING_FOR_RESULT',
  'FAILED',
];

function terminalState(state: TourRuntimeState, phase: 'TAKE_CONTROL' | 'EXITED') {
  return { ...state, phase, pausedFrom: null, failure: null } satisfies TourRuntimeState;
}

export function tourStateReducer(
  state: TourRuntimeState,
  event: TourRuntimeEvent,
): TourRuntimeState {
  switch (event.type) {
    case 'START':
      return {
        phase: 'PREFLIGHT',
        tourId: event.tourId,
        stepId: event.stepId,
        momentIndex: 0,
        pausedFrom: null,
        failure: null,
      };
    case 'RESTORE':
      return {
        phase: event.paused ? 'PAUSED' : 'PREFLIGHT',
        tourId: event.tourId,
        stepId: event.stepId,
        momentIndex: event.momentIndex,
        pausedFrom: event.paused ? 'RUNNING' : null,
        failure: null,
      };
    case 'PREFLIGHT_OK':
      return state.phase === 'PREFLIGHT' ? { ...state, phase: 'RUNNING', failure: null } : state;
    case 'BEGIN_WAIT':
      return state.phase === 'RUNNING' ? { ...state, phase: 'WAITING_FOR_RESULT' } : state;
    case 'RESULT_OK':
      return state.phase === 'WAITING_FOR_RESULT' ? { ...state, phase: 'RUNNING' } : state;
    case 'GOTO':
      return ACTIVE_PHASES.includes(state.phase)
        ? {
            ...state,
            phase: 'PREFLIGHT',
            stepId: event.stepId,
            momentIndex: event.momentIndex,
            pausedFrom: null,
            failure: null,
          }
        : state;
    case 'PAUSE':
      return state.phase === 'PREFLIGHT' ||
        state.phase === 'RUNNING' ||
        state.phase === 'WAITING_FOR_RESULT'
        ? { ...state, phase: 'PAUSED', pausedFrom: state.phase }
        : state;
    case 'RESUME':
      return state.phase === 'PAUSED'
        ? { ...state, phase: state.pausedFrom ?? 'PREFLIGHT', pausedFrom: null }
        : state;
    case 'COMPLETE':
      return state.phase === 'RUNNING'
        ? { ...state, phase: 'COMPLETE', pausedFrom: null, failure: null }
        : state;
    case 'FAIL':
      return ACTIVE_PHASES.includes(state.phase)
        ? { ...state, phase: 'FAILED', pausedFrom: null, failure: event.failure }
        : state;
    case 'FORBIDDEN_ACTION':
      return ACTIVE_PHASES.includes(state.phase)
        ? {
            ...state,
            phase: 'FAILED',
            pausedFrom: null,
            failure: { class: 'FORBIDDEN_ACTION', detail: event.detail },
          }
        : state;
    case 'RETRY':
      return state.phase === 'FAILED'
        ? { ...state, phase: 'PREFLIGHT', pausedFrom: null, failure: null }
        : state;
    case 'TAKE_CONTROL':
      return ACTIVE_PHASES.includes(state.phase) || state.phase === 'COMPLETE'
        ? terminalState(state, 'TAKE_CONTROL')
        : state;
    case 'EXIT':
      return ACTIVE_PHASES.includes(state.phase) || state.phase === 'COMPLETE'
        ? terminalState(state, 'EXITED')
        : state;
    case 'RESET':
      return INITIAL_TOUR_STATE;
  }
}
