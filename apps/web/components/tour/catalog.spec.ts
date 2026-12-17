// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { COCKPIT_SURFACES } from '../cockpit/surface-registry';
import { EXECUTIVE_TOUR_ID, TOUR_CATALOG, TOUR_COVERAGE } from './catalog';
import { TourCatalogSchema } from './contract';
import { reconcileTourCatalogCoverage } from './coverage';
import { TOUR_PREPARATION_TARGETS } from './target-registry';

function implementationSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return implementationSources(path);
    return /\.(?:ts|tsx)$/u.test(entry.name) ? [readFileSync(path, 'utf8')] : [];
  });
}

describe('UX-T01A guided-tour catalog', () => {
  it('is closed, Zod-validated, opaque, and deterministically ordered', () => {
    expect(TourCatalogSchema.parse(TOUR_CATALOG)).toEqual(TOUR_CATALOG);
    expect(TOUR_CATALOG.tours.map((tour) => tour.order)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(TOUR_CATALOG.tours.map((tour) => tour.id)).toEqual([
      EXECUTIVE_TOUR_ID,
      't_c4v8n2m6',
      't_f9r3k7p1',
      't_h2m6q9v3',
      't_k8p2t5x9',
      't_n3s7w1z5',
    ]);

    const stepIds = TOUR_CATALOG.tours.flatMap((tour) => tour.steps.map((step) => step.id));
    expect(new Set(stepIds).size).toBe(stepIds.length);
    for (const tour of TOUR_CATALOG.tours) {
      expect(tour.steps.map((step) => step.order)).toEqual(tour.steps.map((_, index) => index + 1));
      for (const step of tour.steps) {
        const targets = step.moments.map((moment) => moment.targetId);
        expect(new Set(targets).size).toBe(targets.length);
      }
    }

    const withUnknownProperty = {
      ...structuredClone(TOUR_CATALOG),
      routeAvailability: [],
    };
    expect(TourCatalogSchema.safeParse(withUnknownProperty).success).toBe(false);
  });

  it('contains the complete ten-step executive overlay story', () => {
    const executive = TOUR_CATALOG.tours.find((tour) => tour.id === EXECUTIVE_TOUR_ID);
    expect(executive?.kind).toBe('EXECUTIVE');
    expect(executive?.steps).toHaveLength(10);
    expect(executive?.steps.map((step) => step.title)).toEqual([
      'Scoped on entry',
      'Work has a boundary',
      'The standard, verbatim',
      'Status has a reason',
      'Nothing enters quietly',
      'Qualified hands only',
      'The released plan, pinned',
      'Problems get a record',
      'What actually happened',
      'Back to the picture',
    ]);
  });

  it('derives every canonical route obligation and alias directly from COCKPIT_SURFACES', () => {
    const canonicalOperational = COCKPIT_SURFACES.filter(
      (surface) => surface.state === 'operational' && surface.aliasOf === undefined,
    );
    const operationalAliases = COCKPIT_SURFACES.filter(
      (surface) => surface.state === 'operational' && surface.aliasOf !== undefined,
    );

    expect(canonicalOperational).toHaveLength(28);
    expect(TOUR_COVERAGE.violations).toEqual([]);
    expect(TOUR_COVERAGE.canonicalOperationalSurfaceIds).toEqual(
      canonicalOperational.map((surface) => surface.id),
    );
    expect(TOUR_COVERAGE.coveredSurfaceIds).toEqual(
      canonicalOperational.map((surface) => surface.id),
    );
    expect(TOUR_COVERAGE.coveredSurfaceIds).toHaveLength(28);
    expect(TOUR_COVERAGE.excludedSurfaceIds).toEqual([]);
    expect(
      new Set(TOUR_COVERAGE.routeObligations.map((obligation) => obligation.surfaceId)),
    ).toHaveLength(28);
    expect(TOUR_COVERAGE.aliases.map((alias) => alias.aliasId)).toEqual(
      operationalAliases.map((surface) => surface.id),
    );

    const registryRoutes = new Map(COCKPIT_SURFACES.map((surface) => [surface.id, surface.route]));
    for (const obligation of TOUR_COVERAGE.routeObligations) {
      expect(obligation.route).toBe(registryRoutes.get(obligation.surfaceId));
    }

    const equipmentObligation = TOUR_COVERAGE.routeObligations.find(
      (obligation) => obligation.surfaceId === 'equipment',
    );
    expect(equipmentObligation).toMatchObject({
      route: '/equipment',
      tourId: 't_n3s7w1z5',
      stepId: 's_6f7g8h9j',
    });

    const manufacturing = TOUR_CATALOG.tours.find((tour) => tour.chapter === 'MANUFACTURING');
    const equipmentStep = manufacturing?.steps.find(
      (step) => step.moments[0]?.surfaceId === 'equipment',
    );
    expect(equipmentStep?.moments[0]?.targetId).toBe('equipment.overview');

    const startBuildObligation = TOUR_COVERAGE.routeObligations.find(
      (obligation) => obligation.surfaceId === 'start-build',
    );
    expect(startBuildObligation).toMatchObject({
      route: '/projects/builds',
      tourId: 't_f9r3k7p1',
      stepId: 's_7j2k5m8p',
    });

    const engineering = TOUR_CATALOG.tours.find((tour) => tour.chapter === 'ENGINEERING');
    const startBuildStep = engineering?.steps.find(
      (step) => step.moments[0]?.surfaceId === 'start-build',
    );
    expect(startBuildStep?.moments[0]?.targetId).toBe('start-build.overview');
    expect(startBuildStep?.action).toMatchObject({ mode: 'READ_ONLY', kind: 'INSPECT' });
  });

  it('fails coverage when a canonical surface is duplicated or missing', () => {
    const duplicate = structuredClone(TOUR_CATALOG);
    duplicate.tours[1]!.steps[1]!.moments[0]!.surfaceId = 'command';
    const report = reconcileTourCatalogCoverage(TourCatalogSchema.parse(duplicate));

    expect(report.violations).toContain(
      'Operational canonical surface desk has no tour coverage or exclusion.',
    );
    expect(
      report.violations.some((violation) => violation.includes('command is covered 2 times')),
    ).toBe(true);
  });

  it('accepts only typed, unexpired exclusions for operational canonical surfaces', () => {
    const excluded = structuredClone(TOUR_CATALOG);
    excluded.tours[5]!.steps.pop();
    excluded.exclusions.push({
      surfaceId: 'qualification',
      reason: 'Temporary route evidence is owned by the UX-T01A implementation review.',
      expiresOn: '2026-09-15',
      owner: 'UX-T01A',
    });
    const parsed = TourCatalogSchema.parse(excluded);

    expect(reconcileTourCatalogCoverage(parsed, { asOf: '2026-08-30' }).violations).toEqual([]);
    expect(reconcileTourCatalogCoverage(parsed, { asOf: '2026-09-16' }).violations).toContain(
      'Exclusion for qualification expired on 2026-09-15.',
    );

    const invalidDate = structuredClone(excluded) as unknown as {
      exclusions: Array<{ expiresOn: string }>;
    };
    invalidDate.exclusions[0]!.expiresOn = '2026-99-99';
    expect(TourCatalogSchema.safeParse(invalidDate).success).toBe(false);
  });

  it('never admits disabled, removed, unknown, or explicitly covered alias surfaces', () => {
    const disabled = structuredClone(TOUR_CATALOG);
    const disabledQualification = disabled.tours[5]!.steps.find(
      (step) => step.moments[0]?.surfaceId === 'qualification',
    )!;
    disabledQualification.moments[0]!.surfaceId = 'knowledge';
    const disabledReport = reconcileTourCatalogCoverage(TourCatalogSchema.parse(disabled));
    expect(disabledReport.violations.some((violation) => violation.includes('knowledge'))).toBe(
      true,
    );

    const alias = structuredClone(TOUR_CATALOG);
    alias.tours[2]!.steps[1]!.moments[0]!.surfaceId = 'tailoring';
    const aliasReport = reconcileTourCatalogCoverage(TourCatalogSchema.parse(alias));
    expect(aliasReport.violations).toContain(
      'Alias tailoring must be accounted from COCKPIT_SURFACES, not covered as a second route.',
    );

    const unknown = structuredClone(TOUR_CATALOG);
    const unknownQualification = unknown.tours[5]!.steps.find(
      (step) => step.moments[0]?.surfaceId === 'qualification',
    )!;
    unknownQualification.moments[0]!.surfaceId = 'not-a-surface';
    const unknownReport = reconcileTourCatalogCoverage(TourCatalogSchema.parse(unknown));
    expect(unknownReport.violations).toContain(
      'Step s_5e6f7g8h references unknown surface not-a-surface.',
    );

    const invalid = structuredClone(TOUR_CATALOG);
    Object.assign(invalid.tours[5]!, { chapter: 'UNAVAILABLE_CHAPTER' });
    expect(TourCatalogSchema.safeParse(invalid).success).toBe(false);
  });

  it('proves every catalog action is read-only and refuses mutation-shaped actions', () => {
    const actions = TOUR_CATALOG.tours.flatMap((tour) => tour.steps.map((step) => step.action));
    expect(actions.every((action) => action.mode === 'READ_ONLY')).toBe(true);
    expect(
      actions.every((action) =>
        [
          'NAVIGATE',
          'SPOTLIGHT',
          'SELECT',
          'FILTER',
          'EXPAND',
          'INSPECT',
          'FOLLOW_RELATIONSHIP',
          'WAIT_FOR_STATE',
        ].includes(action.kind),
      ),
    ).toBe(true);

    const mutation = structuredClone(TOUR_CATALOG) as unknown as {
      tours: Array<{ steps: Array<{ action: { kind: string; mode: string } }> }>;
    };
    mutation.tours[0]!.steps[0]!.action = { kind: 'SUBMIT', mode: 'MUTATION' };
    expect(TourCatalogSchema.safeParse(mutation).success).toBe(false);
  });

  it('binds every explicit narrative and preparation target once in real product source', () => {
    const appRoot = fileURLToPath(new URL('../../app/', import.meta.url));
    const cockpitRoot = fileURLToPath(new URL('../cockpit/', import.meta.url));
    const sources = [...implementationSources(appRoot), ...implementationSources(cockpitRoot)];
    const executive = TOUR_CATALOG.tours.find((tour) => tour.id === EXECUTIVE_TOUR_ID)!;
    const explicitTargets = new Set([
      ...executive.steps.flatMap((step) => step.moments.map((moment) => moment.targetId)),
      ...Object.values(TOUR_PREPARATION_TARGETS).flat(),
    ]);

    for (const targetId of explicitTargets) {
      const occurrences = sources.reduce(
        (count, source) => count + source.split(targetId).length - 1,
        0,
      );
      expect(occurrences, `${targetId} must have one real source binding`).toBe(1);
    }

    const shell = readFileSync(
      fileURLToPath(new URL('../cockpit/shell.tsx', import.meta.url)),
      'utf8',
    );
    expect(shell).toContain('`${canonicalSurface.id}.overview`');
  });
});
