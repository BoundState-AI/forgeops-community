// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Mes1QualityReceipt, Mes1SupplierStatusRow } from '@forgeops/shared';

import { deriveMes1PowderReleaseCue } from './mes1-release-cue';
import { flattenMes2aAssetRoster, summarizeMes2aAdapterHealth } from './mes2a-roster';

export type MesCommandSettled<T> =
  | { readonly status: 'fulfilled'; readonly value: T }
  | { readonly status: 'rejected'; readonly reason: unknown };

type CompetencyMatrix = {
  readonly rows: readonly {
    readonly personId: string;
    readonly scopeRevisionId: string;
    readonly status: string;
    readonly blocked: boolean;
    readonly blockReason: string | null;
  }[];
};

type RosterAsset = {
  readonly id: string;
  readonly displayId: string;
  readonly name: string;
  readonly lifecycleState: string;
  readonly visibility: { readonly labels: readonly string[] };
};

type EquipmentRoster = {
  readonly equipment: readonly RosterAsset[];
  readonly guns: readonly RosterAsset[];
  readonly nozzles: readonly RosterAsset[];
  readonly fixtures: readonly RosterAsset[];
  readonly tooling: readonly RosterAsset[];
  readonly metrology: readonly RosterAsset[];
  readonly methods: readonly {
    readonly id: string;
    readonly displayId: string;
    readonly state: string;
  }[];
  readonly openHolds: readonly {
    readonly id: string;
    readonly assetId: string;
    readonly assetDisplayId: string;
    readonly state: string;
    readonly reason: string;
  }[];
  readonly adapterObservations: readonly {
    readonly id: string;
    readonly adapterKind: string;
    readonly externalId: string;
    readonly sourceShape: string;
    readonly status: string;
    readonly fallbackMode: string;
    readonly observedAt: string;
  }[];
};

export type MesCommandProjectRead = {
  readonly projectId: string;
  readonly projectLabel: string;
  readonly supplierStatus: MesCommandSettled<readonly Mes1SupplierStatusRow[]>;
  readonly receipts: MesCommandSettled<readonly Mes1QualityReceipt[]>;
  readonly competency: MesCommandSettled<CompetencyMatrix>;
  readonly equipment: MesCommandSettled<EquipmentRoster>;
};

export type MesCommandPackKey = 'supplier' | 'competency' | 'equipment';
export type MesCommandPackState = 'READY' | 'BLOCKED' | 'DEGRADED' | 'UNAVAILABLE' | 'NO_SCOPE';

export type MesCommandPackMetric = {
  readonly key: MesCommandPackKey;
  readonly label: string;
  readonly count: number | null;
  readonly state: MesCommandPackState;
  readonly detail: string;
  readonly href: string;
  readonly unavailableReason?: string;
};

export type MesCommandPackAttention = {
  readonly key: string;
  readonly pack: MesCommandPackKey;
  readonly className: string;
  readonly id: string;
  readonly title: string;
  readonly state: string;
  readonly href: string;
};

export type MesCommandRollup = {
  readonly projectCount: number;
  readonly metrics: readonly MesCommandPackMetric[];
  readonly attention: readonly MesCommandPackAttention[];
};

function projectHref(path: string, projectId: string): string {
  return `${path}?projectId=${encodeURIComponent(projectId)}`;
}

function unavailableMetric(
  key: MesCommandPackKey,
  label: string,
  href: string,
  failedProjects: number,
  totalProjects: number,
): MesCommandPackMetric {
  const detail = `${failedProjects} of ${totalProjects} project reads did not complete; the aggregate is withheld.`;
  return {
    key,
    label,
    count: null,
    state: 'UNAVAILABLE',
    detail,
    href,
    unavailableReason: detail,
  };
}

function noScopeMetric(key: MesCommandPackKey, label: string, href: string): MesCommandPackMetric {
  return {
    key,
    label,
    count: 0,
    state: 'NO_SCOPE',
    detail: 'No active traveler project is in the authenticated command scope.',
    href,
  };
}

function latestAdapterObservations(
  observations: EquipmentRoster['adapterObservations'],
): EquipmentRoster['adapterObservations'] {
  const latest = new Map<string, EquipmentRoster['adapterObservations'][number]>();
  for (const observation of observations) {
    const existing = latest.get(observation.adapterKind);
    if (
      existing === undefined ||
      observation.observedAt > existing.observedAt ||
      (observation.observedAt === existing.observedAt && observation.id > existing.id)
    ) {
      latest.set(observation.adapterKind, observation);
    }
  }
  return [...latest.values()].sort((left, right) =>
    left.adapterKind.localeCompare(right.adapterKind),
  );
}

/**
 * Composes independently settled optional-pack reads. A failed read withholds
 * only its own pack aggregate, while known blockers in other packs remain
 * visible. Empty competency/equipment scope is a blocker, never implicit green.
 */
export function deriveMesCommandRollup(
  projectReads: readonly MesCommandProjectRead[],
): MesCommandRollup {
  if (projectReads.length === 0) {
    return {
      projectCount: 0,
      metrics: [
        noScopeMetric('supplier', 'Supplier quality', '/receiving'),
        noScopeMetric('competency', 'Competency', '/competency'),
        noScopeMetric('equipment', 'Equipment / tooling', '/equipment'),
      ],
      attention: [],
    };
  }

  const attention: MesCommandPackAttention[] = [];

  let supplierBlocked = 0;
  let supplierFailed = 0;
  for (const project of projectReads) {
    if (project.supplierStatus.status === 'rejected' || project.receipts.status === 'rejected') {
      supplierFailed += 1;
      attention.push({
        key: `supplier-unavailable:${project.projectId}`,
        pack: 'supplier',
        className: 'SUPPLIER',
        id: project.projectLabel,
        title: 'Supplier-status or receipt projection is unavailable; admission is not inferred.',
        state: 'UNAVAILABLE',
        href: projectHref('/receiving', project.projectId),
      });
      continue;
    }

    const cue = deriveMes1PowderReleaseCue({
      statusRows: project.supplierStatus.value,
      receipts: project.receipts.value,
    });
    if (cue.tone !== 'ok') {
      supplierBlocked += 1;
      attention.push({
        key: `supplier:${project.projectId}`,
        pack: 'supplier',
        className: 'SUPPLIER',
        id: cue.receiptDisplayId ?? cue.supplierDisplayId ?? project.projectLabel,
        title: cue.detail,
        state: cue.label,
        href: projectHref('/receiving', project.projectId),
      });
    }
  }

  let competencyBlocked = 0;
  let competencyFailed = 0;
  for (const project of projectReads) {
    if (project.competency.status === 'rejected') {
      competencyFailed += 1;
      attention.push({
        key: `competency-unavailable:${project.projectId}`,
        pack: 'competency',
        className: 'COMPETENCY',
        id: project.projectLabel,
        title: 'Competency matrix is unavailable; assignment authority is not inferred.',
        state: 'UNAVAILABLE',
        href: projectHref('/competency', project.projectId),
      });
      continue;
    }

    if (project.competency.value.rows.length === 0) {
      competencyBlocked += 1;
      attention.push({
        key: `competency-empty:${project.projectId}`,
        pack: 'competency',
        className: 'COMPETENCY',
        id: project.projectLabel,
        title: 'No qualification rows are readable for this active traveler project.',
        state: 'NO QUALIFICATION SCOPE',
        href: projectHref('/competency', project.projectId),
      });
      continue;
    }

    for (const row of project.competency.value.rows.filter((candidate) => candidate.blocked)) {
      competencyBlocked += 1;
      attention.push({
        key: `competency:${project.projectId}:${row.personId}:${row.scopeRevisionId}`,
        pack: 'competency',
        className: 'COMPETENCY',
        id: row.personId,
        title: `${project.projectLabel} · ${row.blockReason ?? row.status}`,
        state: row.blockReason ?? row.status,
        href: projectHref('/competency', project.projectId),
      });
    }
  }

  let equipmentHardBlocked = 0;
  let equipmentDegraded = 0;
  let equipmentFailed = 0;
  for (const project of projectReads) {
    if (project.equipment.status === 'rejected') {
      equipmentFailed += 1;
      attention.push({
        key: `equipment-unavailable:${project.projectId}`,
        pack: 'equipment',
        className: 'EQUIPMENT',
        id: project.projectLabel,
        title: 'Equipment roster is unavailable; operation readiness is not inferred.',
        state: 'UNAVAILABLE',
        href: projectHref('/equipment', project.projectId),
      });
      continue;
    }

    const roster = project.equipment.value;
    const assets = flattenMes2aAssetRoster(roster);
    if (assets.length === 0) {
      equipmentHardBlocked += 1;
      attention.push({
        key: `equipment-empty:${project.projectId}`,
        pack: 'equipment',
        className: 'EQUIPMENT',
        id: project.projectLabel,
        title: 'No governed equipment, tooling, fixture, or metrology asset is readable.',
        state: 'NO ASSET SCOPE',
        href: projectHref('/equipment', project.projectId),
      });
    }

    for (const asset of assets.filter(
      (candidate) => !['APPROVED', 'IN_SERVICE'].includes(candidate.lifecycleState),
    )) {
      equipmentHardBlocked += 1;
      attention.push({
        key: `equipment-asset:${project.projectId}:${asset.id}`,
        pack: 'equipment',
        className: asset.kind,
        id: asset.displayId,
        title: `${asset.name} is outside an approved/in-service lifecycle state.`,
        state: asset.lifecycleState,
        href: projectHref('/equipment', project.projectId),
      });
    }

    for (const hold of roster.openHolds.filter((candidate) => candidate.state === 'OPEN')) {
      equipmentHardBlocked += 1;
      attention.push({
        key: `equipment-hold:${project.projectId}:${hold.id}`,
        pack: 'equipment',
        className: 'EQUIPMENT HOLD',
        id: hold.assetDisplayId,
        title: hold.reason,
        state: 'OPEN HOLD',
        href: projectHref('/equipment', project.projectId),
      });
    }

    if (!roster.methods.some((method) => method.state === 'RELEASED')) {
      equipmentHardBlocked += 1;
      attention.push({
        key: `equipment-method:${project.projectId}`,
        pack: 'equipment',
        className: 'METHOD',
        id: project.projectLabel,
        title: 'No released metrology method revision is readable.',
        state: 'METHOD UNRELEASED',
        href: projectHref('/equipment', project.projectId),
      });
    }

    const currentAdapterObservations = latestAdapterObservations(roster.adapterObservations);
    const adapterHealth = summarizeMes2aAdapterHealth({
      ...roster,
      adapterObservations: currentAdapterObservations,
    });
    if (adapterHealth.total === 0) {
      equipmentDegraded += 1;
      attention.push({
        key: `equipment-adapter-empty:${project.projectId}`,
        pack: 'equipment',
        className: 'ADAPTER',
        id: project.projectLabel,
        title: 'No Epicor/SprayManager-shaped adapter health observation is readable.',
        state: 'HEALTH UNOBSERVED',
        href: projectHref('/equipment', project.projectId),
      });
    } else {
      for (const observation of currentAdapterObservations.filter(
        (candidate) => candidate.status !== 'OK' || candidate.fallbackMode !== 'NONE',
      )) {
        equipmentDegraded += 1;
        attention.push({
          key: `equipment-adapter:${project.projectId}:${observation.id}`,
          pack: 'equipment',
          className: 'ADAPTER',
          id: observation.externalId,
          title: `${observation.sourceShape} health is ${observation.status}; fallback ${observation.fallbackMode}.`,
          state:
            observation.fallbackMode === 'NONE' ? observation.status : observation.fallbackMode,
          href: projectHref('/equipment', project.projectId),
        });
      }
    }
  }

  const totalProjects = projectReads.length;
  const supplierMetric =
    supplierFailed > 0
      ? unavailableMetric(
          'supplier',
          'Supplier quality',
          '/receiving',
          supplierFailed,
          totalProjects,
        )
      : {
          key: 'supplier' as const,
          label: 'Supplier quality',
          count: supplierBlocked,
          state: supplierBlocked === 0 ? ('READY' as const) : ('BLOCKED' as const),
          detail:
            supplierBlocked === 0
              ? `Powder admission is released for all ${totalProjects} active traveler projects.`
              : `${supplierBlocked} active traveler projects have a supplier/receipt admission blocker.`,
          href: '/receiving',
        };
  const competencyMetric =
    competencyFailed > 0
      ? unavailableMetric(
          'competency',
          'Competency',
          '/competency',
          competencyFailed,
          totalProjects,
        )
      : {
          key: 'competency' as const,
          label: 'Competency',
          count: competencyBlocked,
          state: competencyBlocked === 0 ? ('READY' as const) : ('BLOCKED' as const),
          detail:
            competencyBlocked === 0
              ? `No blocked qualifications are present across ${totalProjects} active traveler projects.`
              : `${competencyBlocked} qualification or project-scope blockers require attention.`,
          href: '/competency',
        };
  const equipmentCount = equipmentHardBlocked + equipmentDegraded;
  const equipmentMetric =
    equipmentFailed > 0
      ? unavailableMetric(
          'equipment',
          'Equipment / tooling',
          '/equipment',
          equipmentFailed,
          totalProjects,
        )
      : {
          key: 'equipment' as const,
          label: 'Equipment / tooling',
          count: equipmentCount,
          state:
            equipmentHardBlocked > 0
              ? ('BLOCKED' as const)
              : equipmentDegraded > 0
                ? ('DEGRADED' as const)
                : ('READY' as const),
          detail:
            equipmentCount === 0
              ? `Asset lifecycle, released methods, holds, and adapter health are clear across ${totalProjects} active traveler projects.`
              : `${equipmentHardBlocked} readiness blockers and ${equipmentDegraded} adapter-health warnings require attention.`,
          href: '/equipment',
        };

  return {
    projectCount: totalProjects,
    metrics: [supplierMetric, competencyMetric, equipmentMetric],
    attention,
  };
}
