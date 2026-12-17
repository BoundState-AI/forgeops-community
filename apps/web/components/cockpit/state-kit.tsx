// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from 'react';

import { Icon, type IconName } from './icon';

/* ===================================================================== */
/* Shared frame                                                          */
/* ===================================================================== */

interface BannerStateProps {
  readonly icon: IconName;
  readonly heading: string;
  readonly headingColor: string;
  readonly borderColor: string;
  readonly headBorderColor: string;
  readonly headBackground: string;
  readonly detail: ReactNode;
  readonly children?: ReactNode | undefined;
  readonly footnote?: string | undefined;
  readonly tourFailure?: 'API_UNAVAILABLE' | undefined;
}

function BannerState({
  icon,
  heading,
  headingColor,
  borderColor,
  headBorderColor,
  headBackground,
  detail,
  children,
  footnote,
  tourFailure,
}: BannerStateProps) {
  return (
    <div
      data-forgeops-tour-failure={tourFailure}
      style={{ marginTop: 12, border: `1px solid ${borderColor}`, background: 'var(--color-bg)' }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '9px 14px',
          borderBottom: `1px solid ${headBorderColor}`,
          background: headBackground,
        }}
      >
        <Icon name={icon} size={14} style={{ color: headingColor }} />
        <span style={{ font: '600 10px var(--mono)', letterSpacing: '.12em', color: headingColor }}>
          {heading}
        </span>
      </div>
      <div style={{ padding: 14, fontSize: 12.5, lineHeight: 1.6, maxWidth: 640 }}>{detail}</div>
      {children ? (
        <div style={{ padding: '0 14px 14px', display: 'flex', gap: 8 }}>{children}</div>
      ) : null}
      {footnote ? (
        <div
          style={{
            padding: '0 14px 12px',
            font: '400 9.5px var(--mono)',
            color: 'color-mix(in srgb, var(--color-text) 48%, transparent)',
          }}
        >
          {footnote}
        </div>
      ) : null}
    </div>
  );
}

/* ===================================================================== */
/* 1 · Loading — skeleton matching the final layout                       */
/* ===================================================================== */

export interface LoadingStateProps {
  readonly detail: string;
  /** Widths of the text skeleton lines, as CSS percentages. */
  readonly lines?: readonly string[] | undefined;
  /** Height of the trailing block skeleton, matching the real content block. */
  readonly blockHeight?: number | undefined;
}

/**
 * Skeletons match the final layout so arrival causes no reflow. A skeleton that
 * does not match its content is worse than a spinner: it teaches the eye a shape
 * that then moves.
 */
export function LoadingState({
  detail,
  lines = ['64%', '82%', '47%'],
  blockHeight = 96,
}: LoadingStateProps) {
  return (
    <div
      style={{
        marginTop: 12,
        border: '1px solid var(--color-divider)',
        background: 'var(--color-bg)',
        padding: '16px 18px',
      }}
      aria-busy="true"
      aria-live="polite"
    >
      <div style={{ font: '500 10.5px var(--mono)', color: 'var(--color-accent-700)' }}>
        LOADING · {detail}
      </div>
      <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {lines.map((width, index) => (
          <div key={`${width}-${index}`} className="fo-shimmer" style={{ height: 12, width }} />
        ))}
        <div className="fo-shimmer" style={{ height: blockHeight }} />
      </div>
      <div
        style={{
          font: '400 9.5px var(--mono)',
          color: 'color-mix(in srgb, var(--color-text) 45%, transparent)',
          marginTop: 12,
        }}
      >
        skeletons match final layout — no reflow on arrival
      </div>
    </div>
  );
}

/* ===================================================================== */
/* 2 · Empty — with a stated reason and a way forward                     */
/* ===================================================================== */

export interface EmptyStateProps {
  readonly heading: string;
  readonly detail: string;
  readonly icon?: IconName | undefined;
  readonly action?: ReactNode | undefined;
}

export function EmptyState({ heading, detail, icon = 'branch', action }: EmptyStateProps) {
  return (
    <div
      style={{
        marginTop: 12,
        border: '1px solid var(--color-divider)',
        background: 'var(--color-bg)',
        padding: '44px 24px',
        textAlign: 'center',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'center', color: 'var(--color-neutral-400)' }}>
        <Icon name={icon} size={24} />
      </div>
      <div style={{ fontSize: 14, fontWeight: 600, marginTop: 10 }}>{heading}</div>
      <div
        style={{
          fontSize: 12,
          color: 'color-mix(in srgb, var(--color-text) 58%, transparent)',
          marginTop: 5,
          maxWidth: 480,
          marginLeft: 'auto',
          marginRight: 'auto',
          lineHeight: 1.55,
        }}
      >
        {detail}
      </div>
      {action ? <div style={{ marginTop: 14 }}>{action}</div> : null}
    </div>
  );
}

/* ===================================================================== */
/* 3 · Access denied — 403, fail-closed                                   */
/* ===================================================================== */

export interface AccessDeniedStateProps {
  /** What is missing: the seat, grant, or scope the caller does not hold. */
  readonly detail: string;
  readonly action?: ReactNode | undefined;
}

/**
 * Fail-closed by construction. The copy states which grant is missing and never
 * leaks what the record contains — a denial that describes its subject is a read.
 */
export function AccessDeniedState({ detail, action }: AccessDeniedStateProps) {
  return (
    <div
      style={{
        marginTop: 12,
        border: '1px solid rgba(194,59,59,.4)',
        background: 'var(--color-bg)',
        padding: '36px 24px',
        textAlign: 'center',
      }}
      role="alert"
    >
      <div style={{ display: 'flex', justifyContent: 'center', color: '#b02f2f' }}>
        <Icon name="lock" size={24} />
      </div>
      <div
        style={{
          font: '600 10px var(--mono)',
          letterSpacing: '.12em',
          color: '#8f2727',
          marginTop: 10,
        }}
      >
        403 · NOT AUTHORIZED — FAIL-CLOSED
      </div>
      <div
        style={{
          fontSize: 12.5,
          marginTop: 8,
          maxWidth: 520,
          marginLeft: 'auto',
          marginRight: 'auto',
          lineHeight: 1.6,
        }}
      >
        {detail}
      </div>
      {action ? <div style={{ marginTop: 14 }}>{action}</div> : null}
    </div>
  );
}

/* ===================================================================== */
/* 4 · Stale — a pinned revision has been superseded                      */
/* ===================================================================== */

export function StaleState({
  detail,
  children,
}: {
  readonly detail: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <BannerState
      icon="clock"
      heading="STALE PIN DETECTED"
      headingColor="#8a5800"
      borderColor="rgba(168,107,0,.5)"
      headBorderColor="rgba(168,107,0,.3)"
      headBackground="rgba(168,107,0,.05)"
      detail={detail}
    >
      {children}
    </BannerState>
  );
}

/* ===================================================================== */
/* 5 · Conflict — 409 concurrent edit, draft preserved                    */
/* ===================================================================== */

export function ConflictState({
  detail,
  children,
}: {
  readonly detail: ReactNode;
  readonly children?: ReactNode | undefined;
}) {
  return (
    <BannerState
      icon="branch"
      heading="409 · CONCURRENT REVISION"
      headingColor="#8a5800"
      borderColor="rgba(168,107,0,.5)"
      headBorderColor="rgba(168,107,0,.3)"
      headBackground="rgba(168,107,0,.05)"
      detail={detail}
      footnote="retry keys stay stable for the same intent — no double-submit"
    >
      {children}
    </BannerState>
  );
}

/* ===================================================================== */
/* 6 · Adapter offline — read-only cached snapshot                        */
/* ===================================================================== */

export function AdapterOfflineState({
  detail,
  children,
}: {
  readonly detail: ReactNode;
  readonly children?: ReactNode | undefined;
}) {
  return (
    <BannerState
      icon="wifioff"
      heading="ADAPTER OFFLINE — READ-ONLY CACHE"
      headingColor="color-mix(in srgb, var(--color-text) 60%, transparent)"
      borderColor="var(--color-divider)"
      headBorderColor="var(--color-divider)"
      headBackground="var(--color-neutral-100)"
      detail={detail}
      tourFailure="API_UNAVAILABLE"
    >
      {children}
    </BannerState>
  );
}

/* ===================================================================== */
/* 7 · Evaluation error — 500 with an incident id                         */
/* ===================================================================== */

export interface EvaluationErrorStateProps {
  readonly detail: ReactNode;
  /**
   * The incident id an operator quotes when reporting this. Required, not
   * optional: an error screen with nothing to cite is an error screen nobody can
   * act on.
   */
  readonly incidentId: string;
  readonly children?: ReactNode | undefined;
}

export function EvaluationErrorState({ detail, incidentId, children }: EvaluationErrorStateProps) {
  return (
    <BannerState
      icon="alert"
      heading={`EVALUATION FAILED · HTTP 500 · ${incidentId}`}
      headingColor="#8f2727"
      borderColor="rgba(194,59,59,.4)"
      headBorderColor="rgba(194,59,59,.25)"
      headBackground="rgba(194,59,59,.04)"
      detail={detail}
    >
      {children}
    </BannerState>
  );
}
