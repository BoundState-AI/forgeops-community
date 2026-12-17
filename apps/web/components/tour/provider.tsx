// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';

import { COCKPIT_SURFACES } from '../cockpit/surface-registry';
import { TOUR_CATALOG } from './catalog';
import type { LocatedTourStep, TourStep } from './contract';
import {
  clearTourProgress,
  loadTourProgress,
  saveTourProgress,
  TOUR_NAVIGATION_STORAGE_KEY,
  type TourProgress,
} from './persistence';
import { INITIAL_TOUR_STATE, tourStateReducer, type TourRuntimeState } from './state-machine';
import {
  acquireTourTarget,
  targetMatchesExpectedState,
  targetMatchesScenario,
  TOUR_PREPARATION_TARGETS,
} from './target-registry';

const TourOverlay = dynamic(() => import('./overlay').then((module) => module.TourOverlay), {
  ssr: false,
});
const TourDialogs = dynamic(() => import('./tour-dialogs').then((module) => module.TourDialogs), {
  ssr: false,
});

interface TourPrincipal {
  readonly roleKeys: readonly string[];
}

export interface TourContextValue {
  readonly openCatalog: () => void;
  readonly openCommandPalette: () => void;
  readonly startTour: (tourId: string, stepId?: string) => void;
}

const TourContext = createContext<TourContextValue | null>(null);

export function useTourControls(): TourContextValue {
  const context = useContext(TourContext);
  if (context === null) throw new Error('Tour controls require the authenticated TourProvider.');
  return context;
}

export function useOptionalTourControls(): TourContextValue | null {
  return useContext(TourContext);
}

function locateStep(tourId: string | null, stepId: string | null): LocatedTourStep | null {
  if (tourId === null || stepId === null) return null;
  const tour = TOUR_CATALOG.tours.find((candidate) => candidate.id === tourId);
  if (tour === undefined) return null;
  const stepIndex = tour.steps.findIndex((candidate) => candidate.id === stepId);
  const step = tour.steps[stepIndex];
  return step === undefined ? null : { tour, step, stepIndex };
}

function hasPermission(principal: TourPrincipal, surfaceId: string): boolean {
  const surface = COCKPIT_SURFACES.find((candidate) => candidate.id === surfaceId);
  if (surface === undefined || surface.state !== 'operational') return false;
  if (surface.requiredRoles === 'ANY_MEMBER') return true;
  return surface.requiredRoles.some((role) => principal.roleKeys.includes(role));
}

function safeLocalHref(target: HTMLElement): string | null {
  const href = target.getAttribute('href');
  return href !== null && href.startsWith('/') && !href.startsWith('//') ? href : null;
}

function preparationAllowsPath(preparation: TourStep['preparation'], pathname: string): boolean {
  if (preparation === 'OPEN_SYNTHETIC_PUMP_COVER_TAILORING') {
    return (
      pathname === '/tailoring' || /^\/projects\/[^/]+\/tailoring(?:\/[^/]+)?$/u.test(pathname)
    );
  }
  if (preparation === 'OPEN_SYNTHETIC_PUMP_COVER_TRAVELER') {
    return pathname === '/travelers' || /^\/travelers\/[^/]+$/u.test(pathname);
  }
  if (preparation === 'OPEN_SYNTHETIC_PUMP_COVER_TRACE') {
    return /^\/projects\/[^/]+\/tailoring\/[^/]+(?:\/traceability(?:\/[^/]+)?)?$/u.test(pathname);
  }
  return false;
}

export interface TourProviderProps {
  readonly principal: TourPrincipal;
  readonly children: ReactNode;
}

export function TourProvider({ principal, children }: TourProviderProps) {
  const pathname = usePathname() ?? '/';
  const [state, dispatch] = useReducer(tourStateReducer, INITIAL_TOUR_STATE);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [resumeProgress, setResumeProgress] = useState<TourProgress | null>(null);
  const [staleNotice, setStaleNotice] = useState(false);
  const initialized = useRef(false);
  const trigger = useRef<HTMLElement | null>(null);

  const located = useMemo(
    () => locateStep(state.tourId, state.stepId),
    [state.stepId, state.tourId],
  );
  const moment = located?.step.moments[state.momentIndex];

  const startTour = useCallback((tourId: string, stepId?: string) => {
    const tour = TOUR_CATALOG.tours.find((candidate) => candidate.id === tourId);
    const selectedStep =
      stepId === undefined
        ? tour?.steps[0]
        : tour?.steps.find((candidate) => candidate.id === stepId);
    if (tour === undefined || selectedStep === undefined) return;

    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    clearTourProgress(window.sessionStorage);
    setCatalogOpen(false);
    setPaletteOpen(false);
    setResumeProgress(null);
    setStaleNotice(false);
    setTarget(null);
    dispatch({ type: 'START', tourId: tour.id, stepId: selectedStep.id });
  }, []);

  const navigate = useCallback((href: string, runtimeState: TourRuntimeState) => {
    saveTourProgress(window.sessionStorage, runtimeState);
    window.sessionStorage.setItem(TOUR_NAVIGATION_STORAGE_KEY, '1');
    window.location.assign(href);
  }, []);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const query = new URLSearchParams(window.location.search);
    const tourId = query.get('tour');
    const stepId = query.get('step');
    if (tourId !== null && stepId !== null) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('tour');
      cleanUrl.searchParams.delete('step');
      window.history.replaceState(
        window.history.state,
        '',
        `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`,
      );
      const start = window.setTimeout(() => startTour(tourId, stepId), 0);
      return () => window.clearTimeout(start);
    }

    const loaded = loadTourProgress(window.sessionStorage);
    if (loaded.kind === 'COMPATIBLE') {
      const navigation = window.sessionStorage.getItem(TOUR_NAVIGATION_STORAGE_KEY) === '1';
      if (navigation) {
        window.sessionStorage.removeItem(TOUR_NAVIGATION_STORAGE_KEY);
        dispatch({
          type: 'RESTORE',
          tourId: loaded.progress.tourId,
          stepId: loaded.progress.stepId,
          momentIndex: loaded.progress.momentIndex,
          paused: loaded.progress.phase === 'PAUSED',
        });
      } else {
        const showResume = window.setTimeout(() => setResumeProgress(loaded.progress), 0);
        return () => window.clearTimeout(showResume);
      }
      return;
    }
    if (loaded.kind === 'STALE' || loaded.kind === 'CORRUPT') {
      const showStaleNotice = window.setTimeout(() => setStaleNotice(true), 0);
      return () => window.clearTimeout(showStaleNotice);
    }
  }, [startTour]);

  useEffect(() => {
    saveTourProgress(window.sessionStorage, state);
  }, [state]);

  useEffect(() => {
    if (state.phase !== 'PREFLIGHT' || located === null || moment === undefined) return;

    if (located.step.action.mode !== 'READ_ONLY') {
      dispatch({
        type: 'FORBIDDEN_ACTION',
        detail: `${located.step.action.kind} is not read-only.`,
      });
      return;
    }
    if (!hasPermission(principal, moment.surfaceId)) {
      dispatch({ type: 'FAIL', failure: { class: 'AUTH_PERMISSION_MISSING' } });
      return;
    }

    const surface = COCKPIT_SURFACES.find((candidate) => candidate.id === moment.surfaceId);
    if (surface === undefined || surface.state !== 'operational') {
      dispatch({ type: 'FAIL', failure: { class: 'ROUTE_UNRESOLVED' } });
      return;
    }

    const startedAt = Date.now();
    let cancelled = false;
    let navigating = false;
    const inspect = () => {
      if (cancelled || navigating) return;
      if (document.querySelector('[data-forgeops-tour-failure="API_UNAVAILABLE"]') !== null) {
        dispatch({ type: 'FAIL', failure: { class: 'API_UNAVAILABLE' } });
        return;
      }

      const result = acquireTourTarget<HTMLElement>(document, moment.targetId);
      if (result.kind === 'DUPLICATE') {
        dispatch({
          type: 'FAIL',
          failure: {
            class: 'TARGET_INVALID',
            targetId: moment.targetId,
            detail: `${String(result.count)} targets registered.`,
          },
        });
        return;
      }
      if (result.kind === 'READY') {
        if (moment.expectedState !== 'SURFACE_READY' && !targetMatchesScenario(result.element)) {
          dispatch({
            type: 'FAIL',
            failure: { class: 'SCENARIO_MISMATCH', targetId: moment.targetId },
          });
          return;
        }
        if (!targetMatchesExpectedState(result.element, moment.expectedState)) {
          if (Date.now() - startedAt >= located.step.timeoutMs) {
            dispatch({
              type: 'FAIL',
              failure: { class: 'EXPECTED_STATE_TIMEOUT', targetId: moment.targetId },
            });
          }
          return;
        }
        window.sessionStorage.removeItem(TOUR_NAVIGATION_STORAGE_KEY);
        setTarget(result.element);
        result.element.scrollIntoView({
          block: 'center',
          inline: 'nearest',
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'auto'
            : 'smooth',
        });
        dispatch({ type: 'PREFLIGHT_OK' });
        return;
      }

      if (located.step.preparation !== 'NONE') {
        const preparationTargets = TOUR_PREPARATION_TARGETS[located.step.preparation];
        for (const targetId of preparationTargets) {
          const preparationTarget = acquireTourTarget<HTMLElement>(document, targetId);
          if (preparationTarget.kind === 'DUPLICATE') {
            dispatch({
              type: 'FAIL',
              failure: {
                class: 'TARGET_INVALID',
                targetId,
                detail: 'Preparation target duplicated.',
              },
            });
            return;
          }
          if (preparationTarget.kind === 'READY') {
            const href = safeLocalHref(preparationTarget.element);
            if (href === null) {
              dispatch({
                type: 'FAIL',
                failure: { class: 'ROUTE_UNRESOLVED', targetId },
              });
              return;
            }
            navigating = true;
            navigate(href, state);
            return;
          }
        }
      }

      if (
        pathname !== surface.route &&
        !preparationAllowsPath(located.step.preparation, pathname)
      ) {
        navigating = true;
        navigate(surface.route, state);
        return;
      }

      if (Date.now() - startedAt >= located.step.timeoutMs) {
        dispatch({
          type: 'FAIL',
          failure: { class: 'TARGET_INVALID', targetId: moment.targetId },
        });
      }
    };

    inspect();
    const interval = window.setInterval(inspect, 120);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [located, moment, navigate, pathname, principal, state]);

  const advance = useCallback(() => {
    if (state.phase !== 'RUNNING' || located === null || moment === undefined) return;
    setTarget(null);
    if (state.momentIndex + 1 < located.step.moments.length) {
      dispatch({ type: 'GOTO', stepId: located.step.id, momentIndex: state.momentIndex + 1 });
      return;
    }
    const nextStep = located.tour.steps[located.stepIndex + 1];
    if (nextStep === undefined) {
      dispatch({ type: 'COMPLETE' });
      return;
    }
    dispatch({ type: 'GOTO', stepId: nextStep.id, momentIndex: 0 });
  }, [located, moment, state.momentIndex, state.phase]);

  const back = useCallback(() => {
    if (located === null || !['RUNNING', 'FAILED', 'PAUSED'].includes(state.phase)) return;
    setTarget(null);
    if (state.momentIndex > 0) {
      dispatch({ type: 'GOTO', stepId: located.step.id, momentIndex: state.momentIndex - 1 });
      return;
    }
    const previousStep = located.tour.steps[located.stepIndex - 1];
    if (previousStep !== undefined) {
      dispatch({
        type: 'GOTO',
        stepId: previousStep.id,
        momentIndex: previousStep.moments.length - 1,
      });
    }
  }, [located, state.momentIndex, state.phase]);

  useEffect(() => {
    if (
      state.phase !== 'RUNNING' ||
      located === null ||
      moment === undefined ||
      state.momentIndex + 1 >= located.step.moments.length ||
      moment.dwellMs === 0
    ) {
      return;
    }
    const timeout = window.setTimeout(advance, moment.dwellMs);
    return () => window.clearTimeout(timeout);
  }, [advance, located, moment, state.momentIndex, state.phase]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (state.phase !== 'RUNNING') return;
      if (event.target instanceof Element && event.target.closest('[data-forgeops-tour-ui]'))
        return;
      dispatch({ type: 'PAUSE' });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [state.phase]);

  const leave = useCallback((kind: 'EXIT' | 'TAKE_CONTROL') => {
    clearTourProgress(window.sessionStorage);
    dispatch({ type: kind });
    if (kind === 'EXIT') window.setTimeout(() => trigger.current?.focus(), 0);
  }, []);

  const reset = useCallback(() => {
    clearTourProgress(window.sessionStorage);
    dispatch({ type: 'RESET' });
    setTarget(null);
  }, []);

  const context = useMemo<TourContextValue>(
    () => ({
      openCatalog: () => setCatalogOpen(true),
      openCommandPalette: () => setPaletteOpen(true),
      startTour,
    }),
    [startTour],
  );

  return (
    <TourContext.Provider value={context}>
      {children}
      {state.phase !== 'IDLE' && state.phase !== 'EXITED' ? (
        <TourOverlay
          state={state}
          located={located}
          target={target}
          onNext={advance}
          onBack={back}
          onPause={() => dispatch({ type: 'PAUSE' })}
          onResume={() => dispatch({ type: 'RESUME' })}
          onRetry={() => {
            setTarget(null);
            dispatch({ type: 'RETRY' });
          }}
          onTakeControl={() => leave('TAKE_CONTROL')}
          onExit={() => leave('EXIT')}
          onDone={reset}
          onOpenChapters={() => {
            reset();
            setCatalogOpen(true);
          }}
        />
      ) : null}
      {catalogOpen || paletteOpen || resumeProgress !== null || staleNotice ? (
        <TourDialogs
          catalogOpen={catalogOpen}
          paletteOpen={paletteOpen}
          resumeProgress={resumeProgress}
          staleNotice={staleNotice}
          onCloseCatalog={() => setCatalogOpen(false)}
          onClosePalette={() => setPaletteOpen(false)}
          onDismissResume={() => setResumeProgress(null)}
          onDismissStale={() => setStaleNotice(false)}
          onOpenCatalogFromPalette={() => {
            setPaletteOpen(false);
            setCatalogOpen(true);
          }}
          onResume={(progress) => {
            setResumeProgress(null);
            setTarget(null);
            dispatch({
              type: 'RESTORE',
              tourId: progress.tourId,
              stepId: progress.stepId,
              momentIndex: progress.momentIndex,
              paused: false,
            });
          }}
          onStartOver={(progress) => startTour(progress.tourId)}
          onStartTour={startTour}
        />
      ) : null}
    </TourContext.Provider>
  );
}
