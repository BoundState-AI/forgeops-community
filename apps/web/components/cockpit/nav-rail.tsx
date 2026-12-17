// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import { Icon } from './icon';
import {
  applyNavOrder,
  DEFAULT_GROUP_ORDER,
  NAV_GROUPS,
  NAV_PINNED,
  navGroupsForRoles,
  type NavGroup,
} from './nav-model';

const ORDER_STORAGE_KEY = 'forgeops.cockpit.nav-order.v1';

interface StoredOrder {
  readonly groupOrder: readonly string[];
  readonly itemOrder: Readonly<Record<string, readonly string[]>>;
}

const EMPTY_ORDER: StoredOrder = { groupOrder: DEFAULT_GROUP_ORDER, itemOrder: {} };

/**
 * Reads the persisted rail order.
 *
 * In the prototype this is localStorage; in production it is a per-user
 * preference endpoint. Either way the read is defensive — a corrupt or
 * hand-edited value must not be able to take the navigation rail down, because
 * the rail is how an operator reaches every other screen including the one that
 * would let them fix it.
 */
function readStoredOrder(): StoredOrder {
  try {
    const raw = window.localStorage.getItem(ORDER_STORAGE_KEY);
    if (raw === null) {
      return EMPTY_ORDER;
    }

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return EMPTY_ORDER;
    }

    const candidate = parsed as Partial<StoredOrder>;
    const groupOrder = Array.isArray(candidate.groupOrder)
      ? candidate.groupOrder.filter((id): id is string => typeof id === 'string')
      : DEFAULT_GROUP_ORDER;

    const itemOrder: Record<string, readonly string[]> = {};
    if (typeof candidate.itemOrder === 'object' && candidate.itemOrder !== null) {
      for (const [groupId, ids] of Object.entries(candidate.itemOrder)) {
        if (Array.isArray(ids)) {
          itemOrder[groupId] = ids.filter((id): id is string => typeof id === 'string');
        }
      }
    }

    return { groupOrder, itemOrder };
  } catch {
    return EMPTY_ORDER;
  }
}

/*
 * The stored rail order is an external system, so it is read through
 * useSyncExternalStore rather than copied into state by an effect. That gives
 * three things an effect could not: a server snapshot that matches the first
 * client render (no hydration mismatch and no post-mount reorder flash), a
 * `storage` subscription so a reorder in one tab reaches the others, and no
 * cascading render on mount.
 *
 * The snapshot must be referentially stable or useSyncExternalStore re-renders
 * forever, hence the cache keyed on the raw string.
 */
let cachedRaw: string | null | undefined;
let cachedOrder: StoredOrder = EMPTY_ORDER;
const listeners = new Set<() => void>();

function subscribeToOrder(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  window.addEventListener('storage', onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener('storage', onStoreChange);
  };
}

function getOrderSnapshot(): StoredOrder {
  const raw = window.localStorage.getItem(ORDER_STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedOrder = readStoredOrder();
  }
  return cachedOrder;
}

/** The server has no stored preference, so it renders the canonical order. */
function getOrderServerSnapshot(): StoredOrder {
  return EMPTY_ORDER;
}

function writeOrder(next: StoredOrder): void {
  cachedRaw = undefined;
  cachedOrder = next;
  try {
    window.localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(next));
    cachedRaw = window.localStorage.getItem(ORDER_STORAGE_KEY);
  } catch {
    // A full or blocked storage quota must not cost the user the reorder they
    // just performed — it stays applied for this session and simply is not
    // remembered. cachedRaw stays undefined so the next read re-parses.
  }
  for (const listener of listeners) {
    listener();
  }
}

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) {
    next.splice(to, 0, moved);
  }
  return next;
}

type DragSubject =
  | { readonly kind: 'group'; readonly groupId: string }
  | {
      readonly kind: 'item';
      readonly groupId: string;
      readonly itemId: string;
    };

export interface NavRailProps {
  readonly collapsed: boolean;
  readonly currentPath: string;
  readonly inert?: boolean;
  readonly onNavigate: () => void;
  readonly roleKeys: readonly string[];
}

export function NavRail({ collapsed, currentPath, inert, onNavigate, roleKeys }: NavRailProps) {
  const order = useSyncExternalStore(subscribeToOrder, getOrderSnapshot, getOrderServerSnapshot);
  const [dragging, setDragging] = useState<DragSubject | null>(null);

  const persist = useCallback((next: StoredOrder) => {
    writeOrder(next);
  }, []);

  const groups = useMemo(
    () => applyNavOrder(navGroupsForRoles(NAV_GROUPS, roleKeys), order.groupOrder, order.itemOrder),
    [order, roleKeys],
  );

  const handleDropOnGroup = useCallback(
    (targetGroupId: string) => {
      if (dragging === null || dragging.kind !== 'group' || dragging.groupId === targetGroupId) {
        return;
      }

      const ids = groups.map((group) => group.id);
      const from = ids.indexOf(dragging.groupId);
      const to = ids.indexOf(targetGroupId);
      if (from < 0 || to < 0) {
        return;
      }

      persist({ ...order, groupOrder: move(ids, from, to) });
    },
    [dragging, groups, order, persist],
  );

  const handleDropOnItem = useCallback(
    (group: NavGroup, targetItemId: string) => {
      // Items cannot cross groups — groups are fixed authority domains. A drag
      // that started in another group is dropped on the floor rather than
      // silently relocating the item.
      if (dragging === null || dragging.kind !== 'item' || dragging.groupId !== group.id) {
        return;
      }

      const ids = group.items.map((item) => item.id);
      const from = ids.indexOf(dragging.itemId);
      const to = ids.indexOf(targetItemId);
      if (from < 0 || to < 0 || from === to) {
        return;
      }

      persist({
        ...order,
        itemOrder: { ...order.itemOrder, [group.id]: move(ids, from, to) },
      });
    },
    [dragging, order, persist],
  );

  const isActive = (href: string) =>
    currentPath === href || (href !== '/' && currentPath.startsWith(`${href}/`));

  const renderItem = (group: NavGroup, item: NavGroup['items'][number]) => {
    const active = isActive(item.href);

    return (
      <div
        key={item.id}
        draggable
        onDragStart={() => setDragging({ kind: 'item', groupId: group.id, itemId: item.id })}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          handleDropOnItem(group, item.id);
        }}
        onDragEnd={() => setDragging(null)}
      >
        <Link
          href={item.href}
          onClick={onNavigate}
          title={collapsed ? item.label : undefined}
          aria-current={active ? 'page' : undefined}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: collapsed ? '7px 0' : '5px 12px 5px 14px',
            justifyContent: collapsed ? 'center' : 'flex-start',
            textDecoration: 'none',
            fontSize: 12.5,
            color: active ? 'var(--color-accent-800)' : 'var(--color-text)',
            background: active ? 'var(--color-accent-100)' : 'transparent',
            borderLeft: `3px solid ${active ? 'var(--color-accent)' : 'transparent'}`,
          }}
        >
          <Icon name={item.icon} size={14} style={{ color: 'var(--color-accent-700)' }} />
          {collapsed ? null : (
            <span className="fo-truncate" style={{ fontWeight: active ? 600 : 400 }}>
              {item.label}
            </span>
          )}
        </Link>
      </div>
    );
  };

  return (
    <nav
      className="fo-rail"
      aria-label="Primary"
      inert={inert ? true : undefined}
      style={{
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--color-bg)',
        borderRight: '1px solid var(--color-divider)',
        overflowY: 'auto',
        overflowX: 'hidden',
      }}
    >
      <div style={{ flex: 1, padding: '8px 0 10px' }}>
        <div
          style={{
            paddingBottom: 6,
            borderBottom: '1px solid var(--color-divider)',
            marginBottom: 6,
          }}
        >
          <Link
            href={NAV_PINNED.href}
            onClick={onNavigate}
            title={collapsed ? NAV_PINNED.label : undefined}
            aria-current={isActive(NAV_PINNED.href) ? 'page' : undefined}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: collapsed ? '7px 0' : '6px 12px 6px 14px',
              justifyContent: collapsed ? 'center' : 'flex-start',
              textDecoration: 'none',
              fontSize: 12.5,
              fontWeight: 600,
              color: isActive(NAV_PINNED.href) ? 'var(--color-accent-800)' : 'var(--color-text)',
              background: isActive(NAV_PINNED.href) ? 'var(--color-accent-100)' : 'transparent',
              borderLeft: `3px solid ${isActive(NAV_PINNED.href) ? 'var(--color-accent)' : 'transparent'}`,
            }}
          >
            <Icon name={NAV_PINNED.icon} size={14} style={{ color: 'var(--color-accent-700)' }} />
            {collapsed ? null : <span>{NAV_PINNED.label}</span>}
          </Link>
        </div>

        {groups.map((group) => (
          <div
            key={group.id}
            draggable
            onDragStart={() => setDragging({ kind: 'group', groupId: group.id })}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              handleDropOnGroup(group.id);
            }}
            onDragEnd={() => setDragging(null)}
            style={{
              padding: '2px 0',
              borderTop: `2px solid ${
                dragging?.kind === 'group' && dragging.groupId === group.id
                  ? 'var(--color-accent)'
                  : 'transparent'
              }`,
            }}
          >
            {collapsed ? (
              <div
                aria-hidden="true"
                style={{
                  height: 1,
                  margin: '6px 12px',
                  background: 'var(--color-divider)',
                }}
              />
            ) : (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px 3px 14px',
                  cursor: 'grab',
                }}
              >
                <Icon
                  name="grip"
                  size={11}
                  style={{ color: 'color-mix(in srgb, var(--color-text) 30%, transparent)' }}
                />
                <span
                  style={{
                    font: '600 8.5px var(--mono)',
                    letterSpacing: '.14em',
                    color: 'color-mix(in srgb, var(--color-text) 48%, transparent)',
                  }}
                >
                  {group.label}
                </span>
              </div>
            )}
            {group.items.map((item) => renderItem(group, item))}
          </div>
        ))}
      </div>
    </nav>
  );
}
