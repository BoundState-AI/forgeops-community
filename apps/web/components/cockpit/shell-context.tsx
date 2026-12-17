// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { createContext, useContext } from 'react';

import type { InspectorRecord } from './inspector-record';

export interface CockpitShellContextValue {
  readonly selectedKey: string | null;
  /** Loads a record into the Inspector, opening it if it is closed. */
  readonly select: (record: InspectorRecord) => void;
  readonly clearSelection: () => void;
  /**
   * Publishes the records a route makes addressable, so Inspector relationship
   * links can resolve to them. The shell lives in the layout and the records
   * belong to the page, so the page hands them up rather than the layout
   * guessing what the current route contains.
   */
  readonly registerRecords: (records: Readonly<Record<string, InspectorRecord>>) => void;
}

const CockpitShellContext = createContext<CockpitShellContextValue | null>(null);

export const CockpitShellProvider = CockpitShellContext.Provider;

/**
 * Reads the shell context.
 *
 * Throws rather than returning a no-op fallback. A selectable row rendered
 * outside the shell would otherwise look fine and silently do nothing when
 * clicked, which is the hardest class of UI bug to notice in review — the
 * failure is visible only to whoever clicks it in production.
 */
export function useCockpitShell(): CockpitShellContextValue {
  const value = useContext(CockpitShellContext);

  if (value === null) {
    throw new Error('useCockpitShell must be used inside <CockpitShell>.');
  }

  return value;
}
