// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { NAV_GROUPS, navGroupsForRoles } from './nav-model';

function visibleItemIds(roleKeys: readonly string[]): string[] {
  return navGroupsForRoles(NAV_GROUPS, roleKeys).flatMap((group) =>
    group.items.map((item) => item.id),
  );
}

describe('BUILD-02 cockpit navigation', () => {
  it('shows Start Build to a program/project manager', () => {
    expect(visibleItemIds(['PROGRAM_PROJECT_MANAGER'])).toContain('start-build');
  });

  it('does not advertise Start Build to an engineer without PPM authority', () => {
    const visible = visibleItemIds(['ENGINEER']);
    expect(visible).not.toContain('start-build');
    expect(visible).toContain('portfolio');
  });
});
