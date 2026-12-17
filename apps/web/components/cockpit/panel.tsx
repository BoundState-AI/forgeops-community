// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { CSSProperties, ReactNode } from 'react';

import { TOUR_SCENARIO_ID } from '../tour/launch';

interface TourTargetProps {
  readonly tourTarget?: string | undefined;
  readonly tourState?: string | undefined;
}

export function Panel({
  children,
  style,
  scrollX = false,
  tourTarget,
  tourState,
}: {
  readonly children: ReactNode;
  readonly style?: CSSProperties | undefined;
  readonly scrollX?: boolean | undefined;
} & TourTargetProps) {
  return (
    <div
      className={scrollX ? 'fo-panel fo-table-wrap' : 'fo-panel'}
      style={style}
      data-forgeops-tour={tourTarget}
      data-forgeops-tour-scenario={tourState === undefined ? undefined : TOUR_SCENARIO_ID}
      data-forgeops-tour-state={tourState}
    >
      {children}
    </div>
  );
}

export function PanelHeader({
  title,
  meta,
  right,
  icon,
}: {
  readonly title: string;
  readonly meta?: ReactNode | undefined;
  readonly right?: ReactNode | undefined;
  readonly icon?: ReactNode | undefined;
}) {
  return (
    <div className="fo-panel-head">
      {icon}
      <span className="fo-panel-title">{title}</span>
      {meta ? (
        <span
          style={{
            font: '400 10px var(--mono)',
            color: 'color-mix(in srgb, var(--color-text) 50%, transparent)',
          }}
        >
          {meta}
        </span>
      ) : null}
      {right ? <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>{right}</span> : null}
    </div>
  );
}

/** The blueprint frame: hairline border plus four corner ticks. Emphasis only. */
export function Blueprint({
  children,
  style,
  className,
}: {
  readonly children: ReactNode;
  readonly style?: CSSProperties | undefined;
  readonly className?: string | undefined;
}) {
  return (
    <div className={className ? `fo-blueprint ${className}` : 'fo-blueprint'} style={style}>
      <i className="fo-corner tl" />
      <i className="fo-corner tr" />
      <i className="fo-corner bl" />
      <i className="fo-corner br" />
      {children}
    </div>
  );
}

export function PageHeading({
  title,
  meta,
  right,
  tourTarget,
  tourState,
}: {
  readonly title: string;
  readonly meta?: ReactNode | undefined;
  readonly right?: ReactNode | undefined;
} & TourTargetProps) {
  return (
    <div
      data-forgeops-tour={tourTarget}
      data-forgeops-tour-scenario={tourState === undefined ? undefined : TOUR_SCENARIO_ID}
      data-forgeops-tour-state={tourState}
      style={{
        display: 'flex',
        alignItems: 'baseline',
        gap: 12,
        flexWrap: 'wrap',
        marginBottom: 12,
      }}
    >
      <h1 className="fo-h1">{title}</h1>
      {meta ? (
        <span
          style={{
            font: '400 10px var(--mono)',
            color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
          }}
        >
          {meta}
        </span>
      ) : null}
      {right ? <span style={{ marginLeft: 'auto' }}>{right}</span> : null}
    </div>
  );
}

/** A labelled key/value pair in the identity strip along the top of a record. */
export function IdentityCell({
  label,
  children,
  sub,
  grow = false,
  tourTarget,
  tourState,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly sub?: ReactNode | undefined;
  readonly grow?: boolean | undefined;
} & TourTargetProps) {
  return (
    <div
      data-forgeops-tour={tourTarget}
      data-forgeops-tour-scenario={tourState === undefined ? undefined : TOUR_SCENARIO_ID}
      data-forgeops-tour-state={tourState}
      style={{
        padding: '10px 16px',
        borderRight: '1px solid var(--color-divider)',
        ...(grow ? { flex: 1, minWidth: 260, borderRight: 'none' } : {}),
      }}
    >
      <span
        style={{
          display: 'block',
          font: '600 8.5px var(--mono)',
          letterSpacing: '.1em',
          color: 'color-mix(in srgb, var(--color-text) 48%, transparent)',
        }}
      >
        {label}
      </span>
      {children}
      {sub ? (
        <span
          style={{
            display: 'block',
            font: '400 8.5px var(--mono)',
            color: 'color-mix(in srgb, var(--color-text) 42%, transparent)',
            marginTop: 1,
          }}
        >
          {sub}
        </span>
      ) : null}
    </div>
  );
}
