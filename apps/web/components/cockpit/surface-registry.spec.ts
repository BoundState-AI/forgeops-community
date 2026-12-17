// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { COCKPIT_SURFACES, LEGACY_MODULE_ROUTES, NAVIGATION_SURFACES } from './surface-registry';

function pageCandidates(route: string): readonly string[] {
  const segments = route.split('/').filter((segment) => segment.length > 0);
  return [
    join(process.cwd(), 'apps', 'web', 'app', '(cockpit)', ...segments, 'page.tsx'),
    join(process.cwd(), 'apps', 'web', 'app', ...segments, 'page.tsx'),
  ];
}

describe('FC-00: cockpit surface registry', () => {
  it('declares complete operational metadata for every visible route', () => {
    expect(NAVIGATION_SURFACES.length).toBeGreaterThan(0);

    for (const surface of NAVIGATION_SURFACES) {
      expect(surface.state).toBe('operational');
      expect(surface.apiDependencies.length).toBeGreaterThan(0);
      expect(surface.requiredRoles === 'ANY_MEMBER' || surface.requiredRoles.length > 0).toBe(true);
      expect(surface.owningSlice.length).toBeGreaterThan(0);
    }
    expect(NAVIGATION_SURFACES.filter((surface) => surface.pinned === true)).toHaveLength(1);
  });

  it('keeps identifiers and legacy slugs unique', () => {
    const ids = COCKPIT_SURFACES.map((surface) => surface.id);
    const slugs = NAVIGATION_SURFACES.flatMap((surface) => surface.legacySlugs ?? []);

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(Object.keys(LEGACY_MODULE_ROUTES)).toHaveLength(slugs.length);
    for (const destination of Object.values(LEGACY_MODULE_ROUTES)) {
      expect(
        NAVIGATION_SURFACES.some((surface) => surface.route === destination),
        `${destination} must remain operational while its legacy redirect is exposed`,
      ).toBe(true);
    }
  });

  it('marks every intentional duplicate route as an alias of its canonical surface', () => {
    for (const surface of NAVIGATION_SURFACES) {
      if (surface.aliasOf === undefined) continue;
      const canonical = NAVIGATION_SURFACES.find((candidate) => candidate.id === surface.aliasOf);
      expect(
        canonical,
        `${surface.id} must reference an operational canonical surface`,
      ).toBeDefined();
      expect(surface.route).toBe(canonical?.route);
    }

    for (const route of new Set(NAVIGATION_SURFACES.map((surface) => surface.route))) {
      const matching = NAVIGATION_SURFACES.filter((surface) => surface.route === route);
      expect(matching.filter((surface) => surface.aliasOf === undefined)).toHaveLength(1);
    }
  });

  it('fails when a visible operational route lacks a page or is placeholder-only', () => {
    for (const surface of NAVIGATION_SURFACES) {
      const page = pageCandidates(surface.route).find((candidate) => existsSync(candidate));
      expect(page, `${surface.route} must resolve to a Next.js page`).toBeDefined();

      const source = readFileSync(page!, 'utf8');
      expect(source, `${surface.route} must not be a placeholder-only page`).not.toMatch(
        /no cockpit surface yet|coming soon|this module is not implemented/iu,
      );
    }
  });
});
