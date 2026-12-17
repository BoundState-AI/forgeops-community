// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { IconName } from './icon';
import { NAVIGATION_SURFACES, PINNED_SURFACE, SURFACE_GROUPS } from './surface-registry';

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly icon: IconName;
  readonly requiredRoles: 'ANY_MEMBER' | readonly string[];
}

export interface NavGroup {
  readonly id: string;
  readonly label: string;
  readonly items: readonly NavItem[];
}

/**
 * The pinned entry. It sits above the groups and does not participate in
 * reordering — an operator who has dragged their rail into an unfamiliar shape
 * still needs one fixed way back to the operational picture.
 */
export const NAV_PINNED: NavItem = {
  id: PINNED_SURFACE.id,
  label: PINNED_SURFACE.label,
  href: PINNED_SURFACE.route,
  icon: PINNED_SURFACE.icon,
  requiredRoles: PINNED_SURFACE.requiredRoles,
};

/**
 * Groups are fixed authority domains, not folders.
 *
 * Items reorder within a group and groups reorder as blocks, but an item can
 * never move between groups. That constraint is the point: "GOVERNANCE" and
 * "MANUFACTURING" describe who holds authority over what sits inside them, so a
 * rail where a user has dragged Decisions under MANUFACTURING would misrepresent
 * the authority model to the next person reading over their shoulder.
 *
 * Every href resolves to an implemented cockpit entry surface. Project- and
 * pilot-scoped modules first make that scope explicit; they never guess which
 * project or corpus the operator intended.
 */
export const NAV_GROUPS: readonly NavGroup[] = Object.freeze(
  SURFACE_GROUPS.map((group) => ({
    ...group,
    items: NAVIGATION_SURFACES.filter((surface) => surface.groupId === group.id).map((surface) => ({
      id: surface.id,
      label: surface.label,
      href: surface.route,
      icon: surface.icon,
      requiredRoles: surface.requiredRoles,
    })),
  })),
);

/**
 * Navigation is a discoverability boundary, not an authorization boundary,
 * but it must not advertise governed operations to a session that cannot use
 * them. The API remains authoritative and independently enforces the action.
 */
export function navGroupsForRoles(
  groups: readonly NavGroup[],
  roleKeys: readonly string[],
): readonly NavGroup[] {
  const held = new Set(roleKeys);
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          item.requiredRoles === 'ANY_MEMBER' ||
          item.requiredRoles.some((requiredRole) => held.has(requiredRole)),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

/** Every group id, in declaration order — the default group ordering. */
export const DEFAULT_GROUP_ORDER: readonly string[] = Object.freeze(NAV_GROUPS.map((g) => g.id));

/**
 * Applies a persisted ordering to the canonical model.
 *
 * Persisted order is treated as a hint, never as the source of truth for
 * membership: unknown ids are dropped and missing ids are appended in canonical
 * order. A stored preference from an older build therefore degrades to "some
 * things moved back" rather than to a rail with a module silently missing from it.
 */
export function applyNavOrder(
  groups: readonly NavGroup[],
  groupOrder: readonly string[],
  itemOrder: Readonly<Record<string, readonly string[]>>,
): readonly NavGroup[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const ordered: NavGroup[] = [];

  for (const id of groupOrder) {
    const group = byId.get(id);
    if (group) {
      ordered.push(group);
      byId.delete(id);
    }
  }

  for (const group of groups) {
    if (byId.has(group.id)) {
      ordered.push(group);
    }
  }

  return ordered.map((group) => {
    const desired = itemOrder[group.id];
    if (!desired) {
      return group;
    }

    const items = new Map(group.items.map((item) => [item.id, item]));
    const sorted: NavItem[] = [];

    for (const id of desired) {
      const item = items.get(id);
      if (item) {
        sorted.push(item);
        items.delete(id);
      }
    }

    for (const item of group.items) {
      if (items.has(item.id)) {
        sorted.push(item);
      }
    }

    return { ...group, items: sorted };
  });
}
