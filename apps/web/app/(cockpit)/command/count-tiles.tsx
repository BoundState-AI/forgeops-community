// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';

import { Icon, type IconName } from '../../../components/cockpit/icon';

export interface CountTile {
  readonly key: string;
  readonly label: string;
  /** `null` means the count could not be established — never render it as zero. */
  readonly count: number | null;
  readonly icon: IconName;
  /** Why the count is unavailable. Required whenever `count` is null. */
  readonly unavailableReason?: string;
}

/**
 * The eight count tiles, which double as filters for the table below.
 *
 * A tile with no count is not clickable and does not show a number. The
 * distinction between "zero open NCRs" and "this build cannot tell you about
 * NCRs" is the whole point of the screen; collapsing the second into the first
 * would put a confident 0 in front of an operator on a governed manufacturing
 * floor, and that is precisely the failure this product exists to prevent.
 */
export function CountTiles({
  tiles,
  activeTile,
}: {
  readonly tiles: readonly CountTile[];
  readonly activeTile: string | null;
}) {
  return (
    <div
      data-forgeops-tour="command.count-tiles"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))',
        gap: 8,
        marginBottom: 16,
      }}
    >
      {tiles.map((tile) => {
        const unavailable = tile.count === null;
        const isActive = activeTile === tile.key;

        const body = (
          <>
            <span
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <span
                style={{
                  fontFamily: 'var(--font-heading)',
                  fontWeight: 600,
                  fontSize: 27,
                  lineHeight: 1,
                  color: unavailable
                    ? 'color-mix(in srgb, var(--color-text) 30%, transparent)'
                    : 'var(--color-text)',
                }}
              >
                {unavailable ? '—' : tile.count}
              </span>
              <Icon
                name={tile.icon}
                size={14}
                style={{ color: 'color-mix(in srgb, var(--color-text) 40%, transparent)' }}
              />
            </span>
            <span
              style={{
                display: 'block',
                marginTop: 5,
                font: '500 10px var(--mono)',
                letterSpacing: '.05em',
                color: 'color-mix(in srgb, var(--color-text) 66%, transparent)',
                textTransform: 'uppercase',
              }}
            >
              {tile.label}
            </span>
            {unavailable ? (
              <span
                style={{
                  display: 'block',
                  marginTop: 4,
                  font: '400 8.5px var(--mono)',
                  lineHeight: 1.4,
                  color: 'color-mix(in srgb, var(--color-text) 45%, transparent)',
                }}
              >
                NOT AVAILABLE
              </span>
            ) : null}
          </>
        );

        const style = {
          textAlign: 'left' as const,
          padding: '9px 11px 8px',
          border: `1px solid ${isActive ? 'var(--color-accent)' : 'var(--color-divider)'}`,
          background: isActive ? 'var(--color-accent-100)' : 'var(--color-bg)',
          textDecoration: 'none',
          color: 'var(--color-text)',
          display: 'block',
        };

        if (unavailable) {
          return (
            <div key={tile.key} style={{ ...style, opacity: 0.75 }} title={tile.unavailableReason}>
              {body}
            </div>
          );
        }

        return (
          <Link
            key={tile.key}
            href={isActive ? '/command' : `/command?tile=${tile.key}`}
            aria-current={isActive ? 'true' : undefined}
            style={style}
          >
            {body}
          </Link>
        );
      })}
    </div>
  );
}
