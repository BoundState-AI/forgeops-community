// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { TourShellControls } from '../tour/shell-controls';
import { Icon } from './icon';
import type { InspectorRecord } from './inspector-record';
import { COCKPIT_INSPECTOR_ID, Inspector } from './inspector';
import { NavRail } from './nav-rail';
import { CockpitShellProvider } from './shell-context';
import { COCKPIT_SURFACES } from './surface-registry';

/** The subject the shell renders in its account menu. */
export interface ShellPrincipal {
  readonly displayName: string;
  /** Role keys held by the session, rendered as the acting seat context. */
  readonly roleKeys: readonly string[];
}

function initialsOf(displayName: string): string {
  const parts = displayName
    .split(/[\s.]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return '—';
  }

  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

/**
 * A live UTC clock.
 *
 * Rendered as a placeholder until the first client tick rather than from a
 * server timestamp. Server-rendering a wall clock guarantees a hydration
 * mismatch — the two renders happen at different instants by construction —
 * and the value is operational context, not a governed record, so it has no
 * business being in the server HTML at all.
 */
function useUtcClock(): string | null {
  const [now, setNow] = useState<string | null>(null);

  useEffect(() => {
    const tick = () => setNow(`${new Date().toISOString().slice(11, 19)}Z`);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  return now;
}

const NARROW_QUERY = '(max-width: 1160px)';

function subscribeToNarrow(onStoreChange: () => void): () => void {
  const list = window.matchMedia(NARROW_QUERY);
  list.addEventListener('change', onStoreChange);
  return () => list.removeEventListener('change', onStoreChange);
}

/**
 * Whether the viewport is narrow enough that the Inspector becomes an overlay.
 *
 * Subscribed rather than sampled once on mount: a tablet rotated from landscape
 * to portrait crosses this boundary, and an Inspector that was docked a moment
 * ago must not stay latched open on top of the content it is now covering. The
 * server snapshot is `false` so the desktop layout is what gets server-rendered.
 */
function useIsNarrowViewport(): boolean {
  return useSyncExternalStore(
    subscribeToNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    // The server cannot know the viewport. Defaulting to narrow keeps the
    // fixed overlay closed until hydration can prove that it is safe to dock.
    // The previous desktop snapshot rendered a 100vw Inspector over mobile
    // content before hydration (and permanently when client JavaScript failed).
    () => true,
  );
}

export function resolveCockpitInspectorOpen(
  preference: boolean | null,
  isNarrow: boolean,
): boolean {
  return preference ?? !isNarrow;
}

export function isCockpitInspectorModal(isNarrow: boolean, inspectorOpen: boolean): boolean {
  return isNarrow && inspectorOpen;
}

export function shouldRestoreCockpitInspectorTrigger(
  wasOpen: boolean,
  inspectorOpen: boolean,
  isNarrow: boolean,
): boolean {
  return wasOpen && !inspectorOpen && isNarrow;
}

export interface CockpitShellProps {
  readonly principal: ShellPrincipal;
  readonly notificationCount?: number | undefined;
  readonly deployment: {
    readonly webCommitId: string | null;
    readonly apiCommitId: string | null;
  };
  readonly children: ReactNode;
}

function shortCommit(commitId: string | null): string {
  return commitId === null ? 'unknown' : commitId.slice(0, 8);
}

export function CockpitShell({
  principal,
  notificationCount,
  deployment,
  children,
}: CockpitShellProps) {
  const pathname = usePathname() ?? '/';
  const clock = useUtcClock();
  const routeSurface = COCKPIT_SURFACES.find(
    (surface) => surface.route === pathname && surface.state === 'operational',
  );
  const canonicalSurface =
    routeSurface?.aliasOf === undefined
      ? routeSurface
      : COCKPIT_SURFACES.find((surface) => surface.id === routeSurface.aliasOf);
  const pageTourTarget =
    canonicalSurface === undefined ? undefined : `${canonicalSurface.id}.overview`;

  const isNarrow = useIsNarrowViewport();

  const [railCollapsed, setRailCollapsed] = useState(false);
  // `null` means the operator has not expressed a preference yet, so the default
  // follows the viewport: docked on wide screens, closed where it would overlay
  // the content. Once toggled, the explicit choice wins and the shell stops
  // second-guessing it.
  const [inspectorPreference, setInspectorPreference] = useState<boolean | null>(null);
  const inspectorOpen = resolveCockpitInspectorOpen(inspectorPreference, isNarrow);
  const inspectorModal = isCockpitInspectorModal(isNarrow, inspectorOpen);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [selected, setSelected] = useState<InspectorRecord | null>(null);
  const [records, setRecords] = useState<Readonly<Record<string, InspectorRecord>>>({});
  const inspectorToggle = useRef<HTMLButtonElement | null>(null);
  const inspectorWasOpen = useRef(inspectorOpen);

  // Clearing the selection when the route changes, done during render rather than
  // in an effect. Leaving it mounted across navigation would leave the Inspector
  // showing an operation from a traveler the operator has already left, with its
  // authority block still asserting who may act — read on the new screen, that is
  // a false statement about the new screen.
  const [renderedPath, setRenderedPath] = useState(pathname);
  if (renderedPath !== pathname) {
    setRenderedPath(pathname);
    setSelected(null);
  }

  const select = useCallback((record: InspectorRecord) => {
    setSelected(record);
    setInspectorPreference(true);
    setMobileNavOpen(false);
  }, []);

  const closeInspector = useCallback(() => setInspectorPreference(false), []);

  useEffect(() => {
    const shouldRestore = shouldRestoreCockpitInspectorTrigger(
      inspectorWasOpen.current,
      inspectorOpen,
      isNarrow,
    );
    inspectorWasOpen.current = inspectorOpen;
    if (shouldRestore) inspectorToggle.current?.focus();
  }, [inspectorOpen, isNarrow]);

  const clearSelection = useCallback(() => setSelected(null), []);

  const registerRecords = useCallback(
    (next: Readonly<Record<string, InspectorRecord>>) => setRecords(next),
    [],
  );

  const selectByKey = useCallback(
    (key: string) => {
      const record = records[key];
      if (record) {
        select(record);
      }
    },
    [records, select],
  );

  const contextValue = useMemo(
    () => ({ selectedKey: selected?.key ?? null, select, clearSelection, registerRecords }),
    [selected, select, clearSelection, registerRecords],
  );

  return (
    <CockpitShellProvider value={contextValue}>
      <div
        className="fo-cockpit fo-shell"
        data-rail={railCollapsed ? 'min' : 'full'}
        data-inspector={inspectorOpen ? 'on' : 'off'}
        data-mobile-nav={mobileNavOpen ? 'on' : 'off'}
      >
        <div
          className="fo-topstrip"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 16px',
            background: 'var(--color-bg)',
            borderBottom: '1px solid var(--color-divider)',
          }}
        >
          <span
            className="fo-hide-mobile"
            title={`Frontend ${deployment.webCommitId ?? 'unknown'}; API ${deployment.apiCommitId ?? 'unknown'}`}
            style={{
              font: '500 9px var(--mono)',
              letterSpacing: '.08em',
              color: 'color-mix(in srgb, var(--color-text) 58%, transparent)',
            }}
          >
            WEB {shortCommit(deployment.webCommitId)} · API {shortCommit(deployment.apiCommitId)}
          </span>
          <Link href="/" className="font-mono text-xs font-semibold tracking-widest">
            FORGEOPS / COMMUNITY
          </Link>
        </div>

        <div
          className="fo-banner"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '0 14px',
            background: 'var(--color-accent-900)',
            overflow: 'hidden',
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              font: '600 9.5px var(--mono)',
              letterSpacing: '.14em',
              color: '#e0a33e',
            }}
          >
            SYNTHETIC / DEVELOPMENT TEST — ALL RECORDS FICTITIOUS
          </span>
          <span
            className="fo-hide-mobile"
            style={{
              font: '400 9.5px var(--mono)',
              letterSpacing: '.1em',
              color: 'var(--color-accent-300)',
            }}
          >
            PILOT · NOT PRODUCTION RELEASE · AUTHORIZATION FAIL-CLOSED · AUDIT APPEND-ONLY
          </span>
        </div>

        <header
          className="fo-header"
          inert={inspectorModal ? true : undefined}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '0 12px',
            borderBottom: '1px solid var(--color-divider)',
            background: 'var(--color-bg)',
          }}
        >
          <button
            type="button"
            className="fo-btn fo-btn-icon fo-menu-btn"
            aria-label="Menu"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <Icon name="menu" size={16} />
          </button>

          <div style={{ padding: '2px 12px 4px', flex: 'none' }} className="fo-blueprint">
            <i className="fo-corner tl" />
            <i className="fo-corner tr" />
            <i className="fo-corner bl" />
            <i className="fo-corner br" />
            <span
              style={{
                fontFamily: 'var(--font-heading)',
                fontWeight: 600,
                fontSize: 16,
                letterSpacing: '.2em',
              }}
            >
              FORGEOPS
            </span>
          </div>

          <span
            className="fo-hide-mobile"
            style={{
              font: '600 9px var(--mono)',
              letterSpacing: '.1em',
              color: 'var(--color-accent-700)',
              border: '1px solid var(--color-accent-300)',
              background: 'var(--color-accent-100)',
              padding: '2px 7px',
            }}
          >
            GOVERNED OPS / MES
          </span>

          <div style={{ flex: 1 }} />

          <span
            className="fo-hide-mobile"
            style={{
              font: '600 9px var(--mono)',
              letterSpacing: '.1em',
              color: 'var(--warn)',
              border: '1px solid rgba(168,107,0,.5)',
              padding: '2px 7px',
              background: 'rgba(168,107,0,.06)',
            }}
          >
            SYNTHETIC DATA
          </span>

          <span
            className="fo-hide-mobile"
            style={{
              font: '500 10.5px var(--mono)',
              color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
              minWidth: 78,
              textAlign: 'right',
            }}
          >
            {clock === null ? '——:——:——' : `T₀ ${clock}`}
          </span>

          <TourShellControls />

          <a
            href="/notifications"
            aria-label="Notifications"
            className="fo-btn fo-btn-icon"
            style={{ position: 'relative', textDecoration: 'none' }}
          >
            <Icon name="bell" size={15} />
            {notificationCount !== undefined && notificationCount > 0 ? (
              <span
                style={{
                  position: 'absolute',
                  top: -5,
                  right: -5,
                  font: '600 8.5px var(--mono)',
                  background: 'var(--color-accent)',
                  color: 'var(--color-bg)',
                  padding: '1px 4px',
                }}
              >
                {notificationCount}
              </span>
            ) : null}
          </a>

          <a
            href="/directory"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              padding: '3px 8px 3px 4px',
              border: '1px solid var(--color-divider)',
              textDecoration: 'none',
              color: 'var(--color-text)',
            }}
          >
            <span
              style={{
                width: 24,
                height: 24,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--color-accent-800)',
                color: 'var(--color-accent-100)',
                font: '600 10px var(--mono)',
              }}
            >
              {initialsOf(principal.displayName)}
            </span>
            <span className="fo-hide-mobile" style={{ textAlign: 'left', lineHeight: 1.05 }}>
              <span style={{ display: 'block', fontSize: 11.5, fontWeight: 500 }}>
                {principal.displayName}
              </span>
              <span
                style={{
                  display: 'block',
                  font: '400 9px var(--mono)',
                  color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
                }}
              >
                {principal.roleKeys.length > 0 ? principal.roleKeys.join(' · ') : 'no role grants'}
              </span>
            </span>
          </a>

          <button
            type="button"
            className="fo-btn fo-btn-icon"
            aria-controls={COCKPIT_INSPECTOR_ID}
            aria-expanded={inspectorOpen}
            aria-label="Toggle inspector"
            onClick={() => {
              const nextOpen = !inspectorOpen;
              setInspectorPreference(nextOpen);
              if (nextOpen) setMobileNavOpen(false);
            }}
            ref={inspectorToggle}
          >
            <Icon name="columns" size={15} />
          </button>

          <button
            type="button"
            className="fo-btn fo-btn-icon fo-hide-mobile"
            aria-label="Toggle navigation rail"
            aria-pressed={railCollapsed}
            onClick={() => setRailCollapsed((collapsed) => !collapsed)}
          >
            <Icon name={railCollapsed ? 'chr' : 'chl'} size={15} />
          </button>
        </header>

        <NavRail
          collapsed={railCollapsed}
          currentPath={pathname}
          inert={inspectorModal}
          onNavigate={() => setMobileNavOpen(false)}
          roleKeys={principal.roleKeys}
        />

        <main
          className="fo-main"
          data-forgeops-tour={pageTourTarget}
          inert={inspectorModal ? true : undefined}
        >
          {children}
        </main>

        <Inspector
          modal={inspectorModal}
          open={inspectorOpen}
          record={selected}
          onSelectRelated={selectByKey}
          onClose={closeInspector}
        />
      </div>
    </CockpitShellProvider>
  );
}
