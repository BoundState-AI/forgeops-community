// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
type RosterAsset = {
  readonly id: string;
  readonly displayId: string;
  readonly name: string;
  readonly lifecycleState: string;
  readonly visibility: { readonly labels: readonly string[] };
};

type RosterObservation = {
  readonly status: string;
  readonly fallbackMode: string;
};

export type Mes2aRosterProjection = {
  readonly equipment: readonly RosterAsset[];
  readonly guns: readonly RosterAsset[];
  readonly nozzles: readonly RosterAsset[];
  readonly fixtures: readonly RosterAsset[];
  readonly tooling: readonly RosterAsset[];
  readonly metrology: readonly RosterAsset[];
  readonly adapterObservations: readonly RosterObservation[];
};

export type Mes2aRosterRowKind =
  'EQUIPMENT' | 'GUN' | 'NOZZLE' | 'FIXTURE' | 'TOOLING' | 'METROLOGY';

export type Mes2aRosterRow = {
  readonly kind: Mes2aRosterRowKind;
  readonly id: string;
  readonly displayId: string;
  readonly name: string;
  readonly lifecycleState: string;
  readonly visibilityLabels: readonly string[];
};

/**
 * Projects the structured MES2A roster into stable cockpit rows. Methods,
 * holds, and adapter observations stay on their own panels — they are not
 * assets and must not be rendered as if they were.
 */
export function flattenMes2aAssetRoster(roster: Mes2aRosterProjection): readonly Mes2aRosterRow[] {
  return [
    ...roster.equipment.map((asset) => ({
      kind: 'EQUIPMENT' as const,
      id: asset.id,
      displayId: asset.displayId,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      visibilityLabels: asset.visibility.labels,
    })),
    ...roster.guns.map((asset) => ({
      kind: 'GUN' as const,
      id: asset.id,
      displayId: asset.displayId,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      visibilityLabels: asset.visibility.labels,
    })),
    ...roster.nozzles.map((asset) => ({
      kind: 'NOZZLE' as const,
      id: asset.id,
      displayId: asset.displayId,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      visibilityLabels: asset.visibility.labels,
    })),
    ...roster.fixtures.map((asset) => ({
      kind: 'FIXTURE' as const,
      id: asset.id,
      displayId: asset.displayId,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      visibilityLabels: asset.visibility.labels,
    })),
    ...roster.tooling.map((asset) => ({
      kind: 'TOOLING' as const,
      id: asset.id,
      displayId: asset.displayId,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      visibilityLabels: asset.visibility.labels,
    })),
    ...roster.metrology.map((asset) => ({
      kind: 'METROLOGY' as const,
      id: asset.id,
      displayId: asset.displayId,
      name: asset.name,
      lifecycleState: asset.lifecycleState,
      visibilityLabels: asset.visibility.labels,
    })),
  ];
}

export function findMes2aRosterRowByDisplayId(
  roster: Mes2aRosterProjection,
  displayId: string,
): Mes2aRosterRow | null {
  return flattenMes2aAssetRoster(roster).find((row) => row.displayId === displayId) ?? null;
}

export function summarizeMes2aAdapterHealth(roster: Mes2aRosterProjection): {
  readonly total: number;
  readonly ok: number;
  readonly nonAuthoritative: number;
} {
  const total = roster.adapterObservations.length;
  const ok = roster.adapterObservations.filter(
    (observation) => observation.status === 'OK' && observation.fallbackMode === 'NONE',
  ).length;
  const nonAuthoritative = roster.adapterObservations.filter(
    (observation) => observation.fallbackMode !== 'NONE',
  ).length;
  return { total, ok, nonAuthoritative };
}
