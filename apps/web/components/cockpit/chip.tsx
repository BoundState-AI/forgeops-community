// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { CSSProperties, ReactNode } from 'react';

import { type Tone, toneForState, toneStyle } from './tone';

export interface StateChipProps {
  /** The state word shown to the operator, e.g. `BLOCKED`, `PASS`, `PENDING`. */
  readonly label: string;
  /**
   * Explicit tone. Omit to derive one from `label`. Pass it when the record
   * itself carries an authoritative tone — a derived tone is a display guess and
   * must never override what the server said about a governed state.
   */
  readonly tone?: Tone | undefined;
  readonly size?: 'sm' | 'md' | undefined;
  readonly style?: CSSProperties | undefined;
}

/**
 * A state chip: glyph + word + 1px border + tint. Never colour alone.
 *
 * The glyph is inside the same element as the word so that copying the chip text,
 * reading it through a screen reader, or losing the tint to a monochrome display
 * all still carry the state.
 */
export function StateChip({ label, tone, size = 'md', style }: StateChipProps) {
  const resolved = tone ?? toneForState(label);
  const s = toneStyle(resolved);

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        font: `600 ${size === 'sm' ? '8.5px' : '9.5px'} var(--mono)`,
        letterSpacing: '.04em',
        padding: size === 'sm' ? '1px 5px' : '2px 7px',
        border: `1px solid ${s.border}`,
        background: s.background,
        color: s.foreground,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      <span aria-hidden="true">{s.glyph}</span>
      {label}
    </span>
  );
}

export interface TagProps {
  readonly children: ReactNode;
  readonly style?: CSSProperties | undefined;
}

/** A classification tag — outlined, uppercase, monospace. Carries no tone. */
export function Tag({ children, style }: TagProps) {
  return (
    <span
      style={{
        font: '600 8.5px var(--mono)',
        letterSpacing: '.06em',
        color: 'color-mix(in srgb, var(--color-text) 58%, transparent)',
        border: '1px solid var(--color-divider)',
        padding: '1px 5px',
        justifySelf: 'start',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {children}
    </span>
  );
}

/**
 * A technical value: identifier, timestamp, digest, revision, measurement.
 * Everything the design calls "technical" renders monospace so an operator can
 * scan a column of digests without the proportional font hiding a changed char.
 */
export function Mono({
  children,
  style,
}: {
  readonly children: ReactNode;
  readonly style?: CSSProperties;
}) {
  return <span style={{ fontFamily: 'var(--mono)', ...style }}>{children}</span>;
}
