// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  productionRouteObservationViolations,
  productionRouteRegistrationViolations,
  type ProductionRouteObservation,
  type RegisteredProductionRoute,
} from '../support/production-route-contract';

const route: RegisteredProductionRoute = {
  id: 'work',
  label: 'Work queue',
  href: '/work',
};

function observation(
  overrides: Partial<ProductionRouteObservation> = {},
): ProductionRouteObservation {
  return {
    status: 200,
    finalPath: '/work',
    mainText: 'Work queue Review, triage, and assign organization-scoped work items.',
    headingCount: 1,
    placeholderMarkerCount: 0,
    ...overrides,
  };
}

describe('production route registration', () => {
  it('accepts unique concrete local routes', () => {
    expect(
      productionRouteRegistrationViolations([
        route,
        { id: 'project', label: 'Project', href: '/projects/project-1' },
      ]),
    ).toEqual([]);
  });

  it('rejects external, dynamic-template, and duplicate registrations', () => {
    const violations = productionRouteRegistrationViolations([
      route,
      { ...route, href: 'https://example.invalid/work' },
      { id: 'project', label: 'Project', href: '/projects/[projectId]' },
    ]);

    expect(violations).toContain('Production route work must use a local absolute href.');
    expect(violations).toContain('Production route id work is duplicated.');
    expect(violations).toContain(
      'Production route project must register a concrete href, not a dynamic template.',
    );
  });
});

describe('production route observations', () => {
  it('accepts a rendered operational surface', () => {
    expect(productionRouteObservationViolations(route, observation())).toEqual([]);
  });

  it.each([
    [0, 'navigation produced no document response'],
    [404, 'route returned 404'],
    [503, 'route returned 503'],
  ])('rejects an invalid document response status %s', (status, expected) => {
    expect(productionRouteObservationViolations(route, observation({ status }))).toContain(
      `work (/work): ${expected}`,
    );
  });

  it('rejects authentication drift, empty content, and missing headings', () => {
    expect(
      productionRouteObservationViolations(
        route,
        observation({ finalPath: '/login', mainText: '', headingCount: 0 }),
      ),
    ).toEqual([
      'work (/work): authenticated navigation drifted to /login',
      'work (/work): route has no main content',
      'work (/work): route has no main heading',
    ]);
  });

  it('rejects marked and short placeholder-only surfaces', () => {
    expect(
      productionRouteObservationViolations(route, observation({ placeholderMarkerCount: 1 })),
    ).toContain('work (/work): route is explicitly marked as placeholder-only');
    expect(
      productionRouteObservationViolations(
        route,
        observation({ mainText: 'Work queue Coming soon.' }),
      ),
    ).toContain('work (/work): route is placeholder-only');
    expect(
      productionRouteObservationViolations(
        route,
        observation({
          mainText:
            'Work queue No cockpit surface yet. This verbose holding page includes many explanatory words but offers no operational action, data, or workflow to the operator who followed production navigation.',
        }),
      ),
    ).toContain('work (/work): route is placeholder-only');
  });

  it('allows a full operational surface to describe an unavailable downstream capability', () => {
    const mainText = [
      'Command center',
      'This operational surface reports live readiness, owners, work state, and evidence links.',
      'The paid provider operation is not implemented in this build and remains disabled.',
      'Operators can still inspect every available record and take the next authorized action.',
      'Audit and health details remain visible.',
    ].join(' ');

    expect(productionRouteObservationViolations(route, observation({ mainText }))).toEqual([]);
  });
});
