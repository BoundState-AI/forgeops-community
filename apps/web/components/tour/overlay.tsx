// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { createPortal } from 'react-dom';
import {
  type CSSProperties,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { LocatedTourStep } from './contract';
import type { TourFailure, TourRuntimeState } from './state-machine';

interface TargetRect {
  readonly top: number;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

const FAILURE_COPY: Readonly<Record<TourFailure['class'], string>> = Object.freeze({
  AUTH_PERMISSION_MISSING:
    'Your session does not hold the permission this step needs. The tour stops rather than borrowing authority it should not have.',
  ROUTE_UNRESOLVED:
    'The destination route did not resolve. The tour does not substitute a picture of the screen for the screen.',
  API_UNAVAILABLE:
    'A live read this step depends on is unavailable. Nothing here is canned, so there is nothing to show until it answers.',
  SCENARIO_MISMATCH:
    'The demonstration scenario does not match this tour version. Rather than narrate the wrong records, the tour stops.',
  TARGET_INVALID:
    'The control this step spotlights is not uniquely present on the page ({targetId}). The tour points at real things or not at all.',
  EXPECTED_STATE_TIMEOUT:
    'The expected result did not appear in time. The tour waits for truth; it does not claim it.',
  FORBIDDEN_ACTION:
    'The system declined this action, exactly as it would for anyone. That refusal is the demonstration.',
});

function measure(target: HTMLElement | null): TargetRect | null {
  if (target === null) return null;
  const rect = target.getBoundingClientRect();
  const pad = 8;
  return {
    top: Math.max(8, rect.top - pad),
    left: Math.max(8, rect.left - pad),
    right: Math.min(window.innerWidth - 8, rect.right + pad),
    bottom: Math.min(window.innerHeight - 8, rect.bottom + pad),
    width: Math.max(24, rect.width + pad * 2),
    height: Math.max(24, rect.height + pad * 2),
  };
}

function useTargetRect(target: HTMLElement | null) {
  const [rect, setRect] = useState<TargetRect | null>(null);
  useLayoutEffect(() => {
    let frame = 0;
    const update = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => setRect(measure(target)));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [target]);
  return rect;
}

function failureBody(failure: TourFailure): string {
  return FAILURE_COPY[failure.class].replace('{targetId}', failure.targetId ?? 'unknown target');
}

export interface TourOverlayProps {
  readonly state: TourRuntimeState;
  readonly located: LocatedTourStep | null;
  readonly target: HTMLElement | null;
  readonly onNext: () => void;
  readonly onBack: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onRetry: () => void;
  readonly onTakeControl: () => void;
  readonly onExit: () => void;
  readonly onDone: () => void;
  readonly onOpenChapters: () => void;
}

export function TourOverlay({
  state,
  located,
  target,
  onNext,
  onBack,
  onPause,
  onResume,
  onRetry,
  onTakeControl,
  onExit,
  onDone,
  onOpenChapters,
}: TourOverlayProps) {
  const titleId = useId();
  const popup = useRef<HTMLDivElement | null>(null);
  const rect = useTargetRect(target);
  const root = typeof document === 'undefined' ? null : document.querySelector('.fo-cockpit');
  const step = located?.step;
  const moment = step?.moments[state.momentIndex];
  const isFirst = located?.stepIndex === 0 && state.momentIndex === 0;
  const momentKey = `${state.stepId ?? 'none'}-${String(state.momentIndex)}`;

  const progress = useMemo(() => {
    if (located === null) return '';
    if (located.tour.kind === 'EXECUTIVE') {
      return `EXECUTIVE TOUR · ${String(located.stepIndex + 2)} OF ${String(located.tour.steps.length + 1)}`;
    }
    return `${located.tour.title.toUpperCase()} · ${String(located.stepIndex + 1)} OF ${String(located.tour.steps.length)}`;
  }, [located]);

  const popupStyle = useMemo(() => {
    if (rect === null) return undefined;
    const width = Math.min(370, window.innerWidth - 48);
    const height = Math.min(330, window.innerHeight - 48);
    const targetX = rect.left + rect.width / 2;
    const left =
      targetX < window.innerWidth / 2
        ? Math.min(rect.right + 24, window.innerWidth - width - 24)
        : Math.max(24, rect.left - width - 24);
    const availableAbove = rect.top - 24;
    const availableBelow = window.innerHeight - rect.bottom - 24;
    const top =
      availableBelow >= height || availableBelow >= availableAbove
        ? Math.min(rect.bottom + 24, window.innerHeight - height - 24)
        : Math.max(24, rect.top - height - 24);
    return {
      '--fo-tour-popup-left': `${String(left)}px`,
      '--fo-tour-popup-top': `${String(top)}px`,
    } as CSSProperties;
  }, [rect]);

  useEffect(() => {
    if (state.phase === 'RUNNING' || state.phase === 'PAUSED' || state.phase === 'FAILED') {
      popup.current?.focus();
    }
  }, [state.momentIndex, state.phase, state.stepId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (event.key === 'Tab' && popup.current !== null) {
        const focusable = Array.from(
          popup.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])',
          ),
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (first === undefined || last === undefined) return;
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === popup.current)
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last || document.activeElement === popup.current)
        ) {
          event.preventDefault();
          first.focus();
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onExit();
      } else if (event.key === 'ArrowRight' && state.phase === 'RUNNING') {
        event.preventDefault();
        onNext();
      } else if (event.key === 'ArrowLeft' && !isFirst) {
        event.preventDefault();
        onBack();
      } else if (event.key === ' ') {
        event.preventDefault();
        if (state.phase === 'PAUSED') onResume();
        else if (state.phase === 'RUNNING') onPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFirst, onBack, onExit, onNext, onPause, onResume, state.phase]);

  if (root === null) return null;

  const announcement =
    located === null || step === undefined
      ? 'Guided tour state changed.'
      : `Step ${String(located.stepIndex + 1)} of ${String(located.tour.steps.length)}. ${moment?.surfaceId ?? 'ForgeOps'}. ${step.title}. ${step.body}.${step.evidence === undefined ? '' : ` ${step.evidence}.`}`;

  return createPortal(
    <div className="fo-tour" data-phase={state.phase} data-forgeops-tour-ui="overlay">
      {rect === null ? null : (
        <>
          <div
            className="fo-tour-spotlight"
            aria-hidden="true"
            style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
          >
            <i className="fo-tour-survey tl" />
            <i className="fo-tour-survey tr" />
            <i className="fo-tour-survey bl" />
            <i className="fo-tour-survey br" />
          </div>
          <div
            className="fo-tour-reticle"
            aria-hidden="true"
            style={{ left: rect.left + rect.width / 2, top: rect.top + rect.height / 2 }}
          >
            <i key={momentKey} className="fo-tour-reticle-core" />
          </div>
        </>
      )}

      <div className="fo-sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <div
        ref={popup}
        className={`fo-tour-popup${rect === null ? ' is-centered' : ''}`}
        style={popupStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-phase={state.phase}
        data-forgeops-tour-ui="popup"
      >
        <i className="fo-tour-popup-corner tl" aria-hidden="true" />
        <i className="fo-tour-popup-corner tr" aria-hidden="true" />
        <i className="fo-tour-popup-corner bl" aria-hidden="true" />
        <i className="fo-tour-popup-corner br" aria-hidden="true" />
        {state.phase === 'FAILED' && state.failure !== null ? (
          <>
            <div className="fo-tour-kicker">TOUR STOPPED · FAIL-CLOSED</div>
            <h2 id={titleId}>This step cannot be proven</h2>
            <p>{failureBody(state.failure)}</p>
            {state.failure.detail === undefined ? null : (
              <div className="fo-tour-evidence">▸ {state.failure.detail}</div>
            )}
            <div className="fo-tour-controls">
              <button type="button" className="fo-btn fo-btn-primary" onClick={onRetry}>
                Retry step
              </button>
              <button type="button" className="fo-btn" disabled={isFirst} onClick={onBack}>
                Back
              </button>
              <button
                type="button"
                className="fo-btn fo-tour-secondary-control"
                onClick={onTakeControl}
              >
                Take control
              </button>
              <button type="button" className="fo-btn fo-tour-secondary-control" onClick={onExit}>
                Exit tour
              </button>
              <MobileMore onTakeControl={onTakeControl} onExit={onExit} />
            </div>
          </>
        ) : state.phase === 'COMPLETE' ? (
          <>
            <div className="fo-tour-kicker">
              {located?.tour.kind === 'EXECUTIVE'
                ? 'EXECUTIVE TOUR · COMPLETE'
                : `${located?.tour.title.toUpperCase() ?? 'TOUR'} · COMPLETE`}
            </div>
            <h2 id={titleId}>
              {located?.tour.kind === 'EXECUTIVE'
                ? 'That is the loop'
                : `${located?.tour.title ?? 'Tour'} complete`}
            </h2>
            <p>
              {located?.tour.kind === 'EXECUTIVE'
                ? 'Intake to controlled execution to as-built evidence, one boundary the whole way. Chapters below go deeper on any part of it.'
                : 'This chapter inspected the live application without changing governed records. Open the catalog to continue elsewhere.'}
            </p>
            <div className="fo-tour-controls">
              <button type="button" className="fo-btn fo-btn-primary" onClick={onOpenChapters}>
                Open chapters
              </button>
              <button type="button" className="fo-btn" onClick={onTakeControl}>
                Take control
              </button>
              <button type="button" className="fo-btn" onClick={onDone}>
                Done
              </button>
            </div>
          </>
        ) : state.phase === 'TAKE_CONTROL' ? (
          <>
            <div className="fo-tour-kicker">TOUR STOPPED · YOUR CONTROL</div>
            <h2 id={titleId}>You have the controls</h2>
            <p>
              Automation has stopped and will not restart itself. Your normal permissions apply —
              the tour never had any others.
            </p>
            <div className="fo-tour-controls">
              <button type="button" className="fo-btn fo-btn-primary" onClick={onDone}>
                Done
              </button>
            </div>
          </>
        ) : step === undefined ? null : (
          <>
            <div className="fo-tour-kicker">
              {progress}
              {state.phase === 'PAUSED' ? ' · PAUSED' : ''}
            </div>
            <h2 id={titleId}>{step.title}</h2>
            <p>{step.body}</p>
            {step.evidence === undefined ? null : (
              <div className="fo-tour-evidence">▸ {step.evidence}</div>
            )}
            {step.inspectionNotice === undefined ? null : (
              <div className="fo-tour-inspection">{step.inspectionNotice}</div>
            )}
            {state.phase === 'PREFLIGHT' || state.phase === 'WAITING_FOR_RESULT' ? (
              <div className="fo-tour-evidence fo-tour-waiting" aria-label="Waiting for live state">
                <span className="fo-tour-waiting-shimmer fo-shimmer" aria-hidden="true" />
                <span className="fo-tour-waiting-static">WAITING…</span>
              </div>
            ) : null}
            {state.phase === 'PAUSED' ? (
              <div className="fo-tour-toast">Paused — the screen is yours. Resume when ready.</div>
            ) : null}
            <div className="fo-tour-controls">
              <button type="button" className="fo-btn" disabled={isFirst} onClick={onBack}>
                Back
              </button>
              <button
                type="button"
                className="fo-btn fo-btn-primary"
                disabled={state.phase !== 'RUNNING'}
                onClick={onNext}
              >
                Next
              </button>
              <button
                type="button"
                className="fo-btn"
                onClick={state.phase === 'PAUSED' ? onResume : onPause}
              >
                {state.phase === 'PAUSED' ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                className="fo-btn fo-tour-secondary-control"
                onClick={onTakeControl}
              >
                Take control
              </button>
              <button type="button" className="fo-btn fo-tour-secondary-control" onClick={onExit}>
                Exit tour
              </button>
              <MobileMore onTakeControl={onTakeControl} onExit={onExit} />
            </div>
            <div className="fo-tour-shortcuts">← → STEP · SPACE PAUSE · ESC EXIT</div>
          </>
        )}
      </div>
    </div>,
    root,
  );
}

function MobileMore({
  onTakeControl,
  onExit,
}: {
  readonly onTakeControl: () => void;
  readonly onExit: () => void;
}) {
  return (
    <details className="fo-tour-more">
      <summary className="fo-btn" aria-label="More tour controls">
        ⋯
      </summary>
      <div className="fo-tour-more-menu">
        <button type="button" className="fo-btn" onClick={onTakeControl}>
          Take control
        </button>
        <button type="button" className="fo-btn" onClick={onExit}>
          Exit tour
        </button>
      </div>
    </details>
  );
}
