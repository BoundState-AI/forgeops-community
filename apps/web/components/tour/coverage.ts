// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { COCKPIT_SURFACES, type CockpitSurfaceDefinition } from '../cockpit/surface-registry';
import type { TourCatalog } from './contract';

export interface TourRouteObligation {
  readonly surfaceId: string;
  readonly route: `/${string}`;
  readonly tourId: string;
  readonly stepId: string;
}

export interface TourAliasAccounting {
  readonly aliasId: string;
  readonly canonicalSurfaceId: string;
  readonly route: `/${string}`;
}

export interface TourCoverageReport {
  readonly canonicalOperationalSurfaceIds: readonly string[];
  readonly coveredSurfaceIds: readonly string[];
  readonly excludedSurfaceIds: readonly string[];
  readonly aliases: readonly TourAliasAccounting[];
  readonly routeObligations: readonly TourRouteObligation[];
  readonly violations: readonly string[];
}

function resolveCanonicalSurface(
  surface: CockpitSurfaceDefinition,
  surfacesById: ReadonlyMap<string, CockpitSurfaceDefinition>,
): CockpitSurfaceDefinition | undefined {
  let current = surface;
  const visited = new Set<string>();

  while (current.aliasOf !== undefined) {
    if (visited.has(current.id)) return undefined;
    visited.add(current.id);
    const next = surfacesById.get(current.aliasOf);
    if (next === undefined) return undefined;
    current = next;
  }

  return current;
}

export function reconcileTourCatalogCoverage(
  catalog: TourCatalog,
  options: {
    readonly surfaces?: readonly CockpitSurfaceDefinition[];
    readonly asOf?: string;
  } = {},
): TourCoverageReport {
  const surfaces = options.surfaces ?? COCKPIT_SURFACES;
  const asOf = options.asOf ?? new Date().toISOString().slice(0, 10);
  const surfacesById = new Map(surfaces.map((surface) => [surface.id, surface]));
  const violations: string[] = [];

  const canonicalOperationalSurfaces = surfaces.filter(
    (surface) => surface.state === 'operational' && surface.aliasOf === undefined,
  );
  const canonicalOrder = new Map(
    canonicalOperationalSurfaces.map((surface, index) => [surface.id, index]),
  );

  const requiredChapters = [
    'EXECUTIVE',
    'MY_WORK',
    'ENGINEERING',
    'GOVERNANCE',
    'EVIDENCE',
    'MANUFACTURING',
  ] as const;
  for (const chapter of requiredChapters) {
    const count = catalog.tours.filter((tour) => tour.chapter === chapter).length;
    if (count !== 1) {
      violations.push(`Guided-tour catalog must contain exactly one ${chapter} chapter.`);
    }
  }

  const aliases: TourAliasAccounting[] = [];
  for (const surface of surfaces.filter((candidate) => candidate.aliasOf !== undefined)) {
    const canonical = resolveCanonicalSurface(surface, surfacesById);
    if (canonical === undefined) {
      violations.push(`Surface alias ${surface.id} does not resolve to one canonical surface.`);
      continue;
    }
    if (surface.state === 'operational' && canonical.state !== 'operational') {
      violations.push(
        `Operational alias ${surface.id} resolves to non-operational surface ${canonical.id}.`,
      );
      continue;
    }
    if (surface.state === 'operational') {
      aliases.push({
        aliasId: surface.id,
        canonicalSurfaceId: canonical.id,
        route: canonical.route,
      });
    }
  }

  const coverageOwners = new Map<string, string[]>();
  const routeObligations: TourRouteObligation[] = [];

  for (const tour of catalog.tours) {
    for (const step of tour.steps) {
      const stepSurfaces = new Set<string>();

      for (const moment of step.moments) {
        const surface = surfacesById.get(moment.surfaceId);
        if (surface === undefined) {
          violations.push(`Step ${step.id} references unknown surface ${moment.surfaceId}.`);
          continue;
        }
        if (surface.state !== 'operational') {
          violations.push(
            `Step ${step.id} references ${surface.state} surface ${surface.id}; only operational surfaces may appear.`,
          );
          continue;
        }

        const canonical = resolveCanonicalSurface(surface, surfacesById);
        if (canonical === undefined) {
          violations.push(`Step ${step.id} surface ${surface.id} has an unresolved alias.`);
          continue;
        }

        routeObligations.push({
          surfaceId: canonical.id,
          route: canonical.route,
          tourId: tour.id,
          stepId: step.id,
        });
        stepSurfaces.add(surface.id);
      }

      if (step.coverage !== 'CANONICAL') continue;
      if (tour.kind !== 'FUNCTIONAL') {
        violations.push(`Canonical coverage step ${step.id} must belong to a functional chapter.`);
      }
      if (step.moments.length !== 1) {
        violations.push(
          `Canonical coverage step ${step.id} must contain exactly one route moment.`,
        );
      } else {
        const coverageMoment = step.moments[0];
        if (
          coverageMoment !== undefined &&
          coverageMoment.targetId !== `${coverageMoment.surfaceId}.overview`
        ) {
          violations.push(
            `Canonical coverage step ${step.id} must target ${coverageMoment.surfaceId}.overview.`,
          );
        }
      }

      for (const surfaceId of stepSurfaces) {
        const surface = surfacesById.get(surfaceId);
        if (surface?.aliasOf !== undefined) {
          violations.push(
            `Alias ${surface.id} must be accounted from COCKPIT_SURFACES, not covered as a second route.`,
          );
          continue;
        }
        const owners = coverageOwners.get(surfaceId) ?? [];
        owners.push(`${tour.id}/${step.id}`);
        coverageOwners.set(surfaceId, owners);
      }
    }
  }

  const excludedSurfaceIds = new Set<string>();
  for (const exclusion of catalog.exclusions) {
    const surface = surfacesById.get(exclusion.surfaceId);
    if (surface === undefined) {
      violations.push(`Exclusion references unknown surface ${exclusion.surfaceId}.`);
      continue;
    }
    if (surface.state !== 'operational') {
      violations.push(
        `Exclusion ${surface.id} is ${surface.state}; exclusions are only for operational obligations.`,
      );
      continue;
    }
    if (surface.aliasOf !== undefined) {
      violations.push(
        `Alias ${surface.id} cannot be excluded independently of its canonical surface.`,
      );
      continue;
    }
    if (exclusion.expiresOn < asOf) {
      violations.push(`Exclusion for ${surface.id} expired on ${exclusion.expiresOn}.`);
      continue;
    }
    excludedSurfaceIds.add(surface.id);
  }

  for (const surface of canonicalOperationalSurfaces) {
    const owners = coverageOwners.get(surface.id) ?? [];
    const excluded = excludedSurfaceIds.has(surface.id);
    if (owners.length === 0 && !excluded) {
      violations.push(
        `Operational canonical surface ${surface.id} has no tour coverage or exclusion.`,
      );
    }
    if (owners.length > 1) {
      violations.push(
        `Operational canonical surface ${surface.id} is covered ${String(owners.length)} times: ${owners.join(', ')}.`,
      );
    }
    if (owners.length > 0 && excluded) {
      violations.push(`Operational canonical surface ${surface.id} is both covered and excluded.`);
    }
  }

  const inCanonicalOrder = (left: string, right: string) =>
    (canonicalOrder.get(left) ?? Number.MAX_SAFE_INTEGER) -
    (canonicalOrder.get(right) ?? Number.MAX_SAFE_INTEGER);

  return {
    canonicalOperationalSurfaceIds: canonicalOperationalSurfaces.map((surface) => surface.id),
    coveredSurfaceIds: [...coverageOwners.keys()].sort(inCanonicalOrder),
    excludedSurfaceIds: [...excludedSurfaceIds].sort(inCanonicalOrder),
    aliases,
    routeObligations,
    violations,
  };
}

export function assertTourCatalogCoverage(
  catalog: TourCatalog,
  options: {
    readonly surfaces?: readonly CockpitSurfaceDefinition[];
    readonly asOf?: string;
  } = {},
): TourCoverageReport {
  const report = reconcileTourCatalogCoverage(catalog, options);
  if (report.violations.length > 0) {
    throw new Error(`Invalid guided-tour coverage:\n${report.violations.join('\n')}`);
  }
  return report;
}
