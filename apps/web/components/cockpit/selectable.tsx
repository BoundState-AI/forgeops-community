// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { type CSSProperties, type ReactNode, useEffect } from 'react';

import type { InspectorRecord } from './inspector-record';
import { useCockpitShell } from './shell-context';

/**
 * Publishes this route's Inspector-addressable records to the shell.
 *
 * Renders nothing; it exists so a server-rendered page can hand a plain data map
 * across the client boundary without the page itself becoming a client component.
 */
export function InspectorRecords({
  records,
}: {
  readonly records: Readonly<Record<string, InspectorRecord>>;
}) {
  const { registerRecords } = useCockpitShell();

  useEffect(() => {
    registerRecords(records);
  }, [records, registerRecords]);

  return null;
}

export interface SelectableProps {
  readonly record: InspectorRecord;
  readonly children: ReactNode;
  readonly style?: CSSProperties | undefined;
  readonly className?: string | undefined;
  /** Rendered as a plain block rather than a grid row. */
  readonly block?: boolean | undefined;
}

/**
 * Any row, tile, chip, or citation that loads a record into the Inspector.
 *
 * A real `<button>` rather than a click-handled `<div>`: these are the primary
 * way an operator moves through the cockpit, and a div would drop keyboard
 * access, focus order, and the ability to reach a blocked operation without a
 * mouse — on a shop floor, gloves and a keyboard are the common case.
 */
export function Selectable({ record, children, style, className, block = false }: SelectableProps) {
  const { select, selectedKey } = useCockpitShell();
  const isSelected = selectedKey === record.key;

  return (
    <button
      type="button"
      className={className ?? 'fo-row'}
      aria-pressed={isSelected}
      onClick={() => select(record)}
      style={{
        ...(block ? { display: 'block', width: '100%', textAlign: 'left' } : {}),
        ...(isSelected ? { background: 'var(--color-accent-100)' } : {}),
        ...style,
      }}
    >
      {children}
    </button>
  );
}
