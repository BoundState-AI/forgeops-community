// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * The five tones. Every status in the cockpit resolves to exactly one of these,
 * and every rendering of a tone pairs a glyph with a word.
 *
 * Colour is never the only carrier: a red/green colour-blind operator reading a
 * traveler must still be able to tell a passed entry condition from a failed one,
 * and on a shop-floor screen in daylight the tint may be the first thing lost.
 * `glyph` is therefore not decoration — it is the accessible channel, and the
 * chip components below always render it.
 */
export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

export interface ToneStyle {
  readonly glyph: string;
  readonly border: string;
  readonly background: string;
  readonly foreground: string;
  /** Solid colour for dots, rules, and left-edge markers. */
  readonly solid: string;
}

const TONE_STYLES: Readonly<Record<Tone, ToneStyle>> = Object.freeze({
  ok: Object.freeze({
    glyph: '✓',
    border: 'rgba(33,133,87,.45)',
    background: 'rgba(33,133,87,.07)',
    foreground: 'var(--ok-text)',
    solid: 'var(--ok)',
  }),
  warn: Object.freeze({
    glyph: '!',
    border: 'rgba(168,107,0,.45)',
    background: 'rgba(168,107,0,.07)',
    foreground: 'var(--warn-text)',
    solid: 'var(--warn)',
  }),
  danger: Object.freeze({
    glyph: '✕',
    border: 'rgba(194,59,59,.45)',
    background: 'rgba(194,59,59,.06)',
    foreground: 'var(--danger-text)',
    solid: 'var(--danger)',
  }),
  info: Object.freeze({
    glyph: '›',
    border: 'var(--color-accent-300)',
    background: 'var(--info-bg)',
    foreground: 'var(--info)',
    solid: 'var(--color-accent)',
  }),
  neutral: Object.freeze({
    glyph: '·',
    border: 'var(--color-divider)',
    background: 'transparent',
    foreground: 'var(--neutral)',
    solid: 'var(--neutral)',
  }),
});

export function toneStyle(tone: Tone): ToneStyle {
  return TONE_STYLES[tone];
}

/**
 * Maps a free-text state word onto a tone.
 *
 * Deliberately fail-safe rather than fail-pretty: an unrecognised state resolves
 * to `neutral`, never to `ok`. A state this function has not been taught is an
 * unknown state, and showing an unknown state in the same green as a verified
 * pass is how an operator reads "fine" off a screen that does not know what it
 * is looking at. Neutral reads as "no claim made", which is the truth.
 */
export function toneForState(state: string): Tone {
  const s = state.trim().toUpperCase();

  if (s.length === 0) {
    return 'neutral';
  }

  // Negations are resolved before anything else. "NOT STARTED" contains the word
  // STARTED and "NOT REQUIRED" contains REQUIRED; without this branch both would
  // fall through to a positive tone and an unstarted buyoff would render as
  // in-progress. NOT AUTHORIZED is the one negation that is genuinely a refusal.
  if (/\bNOT AUTHORI[SZ]ED\b/.test(s)) {
    return 'danger';
  }

  if (/\bNO(T)?\b/.test(s)) {
    return 'neutral';
  }

  // Order matters: VOID/NCR/BLOCKED must beat the substring checks below them.
  if (/\b(NCR|VOID|BLOCKED|FAIL|FAILED|REJECTED|OVERDUE|SCRAP|DENIED)\b/.test(s)) {
    return 'danger';
  }

  if (/\b(HOLD|HELD|PENDING|WAITING|STALE|REQUIRED|TRIAGE|IN REVIEW|DRAFT)\b/.test(s)) {
    return 'warn';
  }

  if (/\b(RUNNING|IN PROGRESS|ACTIVE|READY|STARTED|OPEN)\b/.test(s)) {
    return 'info';
  }

  if (/\b(COMPLETE|DONE|PASS|PASSED|SEALED|RELEASED|QUALIFIED|CLEARED|APPROVED|OK)\b/.test(s)) {
    return 'ok';
  }

  return 'neutral';
}
