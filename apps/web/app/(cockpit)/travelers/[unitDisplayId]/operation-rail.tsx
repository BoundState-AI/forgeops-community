// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { usePathname, useRouter } from 'next/navigation';

import { StateChip } from '../../../../components/cockpit/chip';
import type { InspectorRecord } from '../../../../components/cockpit/inspector-record';
import { InspectorRecords } from '../../../../components/cockpit/selectable';
import { useCockpitShell } from '../../../../components/cockpit/shell-context';
import type { Tone } from '../../../../components/cockpit/tone';

export interface RailOperation {
  readonly displayId: string;
  readonly name: string;
  readonly state: string;
  readonly tone: Tone;
  readonly isRework: boolean;
}

/**
 * The operation rail. A click does two things at once, deliberately: it loads the
 * operation into the Inspector and it makes that operation the detail pane's
 * subject. Splitting those into separate affordances was the alternative, and it
 * makes the common floor action — "show me this operation" — a two-target
 * interaction on a screen often driven with gloves on.
 */
export function OperationRail({
  operations,
  selectedDisplayId,
  records,
}: {
  readonly operations: readonly RailOperation[];
  readonly selectedDisplayId: string;
  readonly records: Readonly<Record<string, InspectorRecord>>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { select } = useCockpitShell();

  return (
    <>
      <InspectorRecords records={records} />
      {operations.map((operation) => {
        const isSelected = operation.displayId === selectedDisplayId;
        const record = records[`op:${operation.displayId}`];

        return (
          <button
            key={operation.displayId}
            type="button"
            aria-current={isSelected ? 'true' : undefined}
            onClick={() => {
              if (record) {
                select(record);
              }
              router.push(`${pathname}?op=${encodeURIComponent(operation.displayId)}`, {
                scroll: false,
              });
            }}
            style={{
              display: 'block',
              width: '100%',
              textAlign: 'left',
              padding: '7px 10px 7px 12px',
              border: 0,
              borderLeft: `3px solid ${isSelected ? 'var(--color-accent)' : 'transparent'}`,
              borderBottom: '1px solid color-mix(in srgb, var(--color-text) 5%, transparent)',
              background: isSelected ? 'var(--color-accent-100)' : 'transparent',
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span
                style={{
                  font: '600 10.5px var(--mono)',
                  color: 'var(--color-accent-800)',
                  flex: 'none',
                }}
              >
                {operation.displayId}
              </span>
              {operation.isRework ? (
                <span
                  style={{
                    font: '600 7.5px var(--mono)',
                    letterSpacing: '.06em',
                    border: '1px solid var(--color-accent-400)',
                    color: 'var(--color-accent-700)',
                    padding: '0 4px',
                  }}
                >
                  RW
                </span>
              ) : null}
              <span style={{ marginLeft: 'auto' }}>
                <StateChip label={operation.state} tone={operation.tone} size="sm" />
              </span>
            </span>
            <span
              style={{
                display: 'block',
                fontSize: 11,
                color: 'color-mix(in srgb, var(--color-text) 72%, transparent)',
                marginTop: 2,
                lineHeight: 1.35,
              }}
            >
              {operation.name}
            </span>
          </button>
        );
      })}
    </>
  );
}
