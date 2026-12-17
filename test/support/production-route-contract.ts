// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export interface RegisteredProductionRoute {
  readonly id: string;
  readonly label: string;
  readonly href: string;
}

export interface ProductionRouteObservation {
  readonly status: number;
  readonly finalPath: string;
  readonly mainText: string;
  readonly headingCount: number;
  readonly placeholderMarkerCount: number;
}

const ALWAYS_PLACEHOLDER_PATTERN =
  /\b(?:coming soon|placeholder-only|under construction|no cockpit surface)\b/iu;
const SHORT_PLACEHOLDER_PATTERN =
  /\b(?:not implemented|placeholder|not available in this build)\b/iu;

function normalizedPath(value: string): string {
  if (value === '/') return value;
  return value.replace(/\/+$/u, '');
}

function normalizedText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

export function productionRouteRegistrationViolations(
  routes: readonly RegisteredProductionRoute[],
): readonly string[] {
  const violations: string[] = [];
  const ids = new Set<string>();

  for (const route of routes) {
    if (route.id.trim().length === 0) violations.push('A production route has an empty id.');
    if (route.label.trim().length === 0) {
      violations.push(`Production route ${route.id || '<empty>'} has an empty label.`);
    }
    if (!route.href.startsWith('/') || route.href.startsWith('//')) {
      violations.push(`Production route ${route.id || '<empty>'} must use a local absolute href.`);
    }
    if (/\[[^\]]+\]/u.test(route.href)) {
      violations.push(
        `Production route ${route.id || '<empty>'} must register a concrete href, not a dynamic template.`,
      );
    }
    if (ids.has(route.id)) violations.push(`Production route id ${route.id} is duplicated.`);
    ids.add(route.id);
  }

  return violations;
}

export function productionRouteObservationViolations(
  route: RegisteredProductionRoute,
  observation: ProductionRouteObservation,
): readonly string[] {
  const violations: string[] = [];
  const text = normalizedText(observation.mainText);
  const wordCount = text.length === 0 ? 0 : text.split(' ').length;

  if (observation.status === 0) {
    violations.push('navigation produced no document response');
  } else if (observation.status === 404) {
    violations.push('route returned 404');
  } else if (observation.status >= 500) {
    violations.push(`route returned ${String(observation.status)}`);
  }

  if (normalizedPath(observation.finalPath) === '/login') {
    violations.push('authenticated navigation drifted to /login');
  }
  if (normalizedPath(observation.finalPath) === '/404') {
    violations.push('navigation resolved to the 404 surface');
  }
  if (text.length === 0) violations.push('route has no main content');
  if (observation.headingCount < 1) violations.push('route has no main heading');
  if (observation.placeholderMarkerCount > 0) {
    violations.push('route is explicitly marked as placeholder-only');
  } else if (
    ALWAYS_PLACEHOLDER_PATTERN.test(text) ||
    (wordCount <= 40 && SHORT_PLACEHOLDER_PATTERN.test(text))
  ) {
    violations.push('route is placeholder-only');
  }

  return violations.map((violation) => `${route.id} (${route.href}): ${violation}`);
}
