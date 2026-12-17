// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES6 command view
 * Purpose: Presents the authenticated operational picture from live MES3-MES5
 * projections without turning an unavailable read into a false zero.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { MES0_DISPLAY } from '@forgeops/shared';

import { StateChip } from '../../../components/cockpit/chip';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { EmptyState } from '../../../components/cockpit/state-kit';
import { toneForState } from '../../../components/cockpit/tone';
import { TOUR_SCENARIO_ID } from '../../../components/tour/launch';
import {
  fetchMes2CompetencyMatrix,
  fetchMesExecution,
  fetchMesNcrAcceptance,
  fetchMesNcrs,
  fetchMesTravelerInstances,
  listMes2aAssets,
  listReceipts,
  supplierStatus,
} from '../../../lib/mes-api';
import {
  deriveMesCommandRollup,
  type MesCommandProjectRead,
} from '../../../lib/mes-command-rollup';
import { fetchProgramPortfolio, fetchWorkItemQueue } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';
import { CountTiles, type CountTile } from './count-tiles';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Command' };

type CommandRow = {
  readonly key: string;
  readonly className: string;
  readonly id: string;
  readonly title: string;
  readonly state: string;
  readonly href?: string;
};

function isOpenNcr(state: string): boolean {
  return state !== 'CLOSED' && state !== 'VOIDED';
}

function settled<T>(
  promise: Promise<T>,
): Promise<{ status: 'fulfilled'; value: T } | { status: 'rejected'; reason: unknown }> {
  return Promise.resolve(promise).then(
    (value) => ({ status: 'fulfilled' as const, value }),
    (reason: unknown) => ({ status: 'rejected' as const, reason }),
  );
}

export default async function CommandPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = (await searchParams) ?? {};
  const rawTile = Array.isArray(params['tile']) ? params['tile'][0] : params['tile'];
  const data = await withSession(async (sessionToken) => {
    const [instances, ncrs, portfolio, workQueue] = await Promise.all([
      fetchMesTravelerInstances(sessionToken),
      fetchMesNcrs(sessionToken),
      fetchProgramPortfolio(sessionToken),
      fetchWorkItemQueue(sessionToken, { limit: 100 }),
    ]);
    const [execution, acceptance] = await Promise.all([
      Promise.allSettled(
        instances.map(async (instance) => ({
          instance,
          operations: await fetchMesExecution(sessionToken, instance.id),
        })),
      ),
      Promise.allSettled(
        instances.map(async (instance) => ({
          instance,
          result: await fetchMesNcrAcceptance(sessionToken, instance.id),
        })),
      ),
    ]);
    const projects = portfolio.programs.flatMap((program) => program.projects);
    const projectNames = new Map(projects.map((project) => [project.id, project.name] as const));
    const projectIds = [...new Set(instances.map((instance) => instance.projectId))];
    const optionalPackReads = await Promise.all(
      projectIds.map(async (projectId): Promise<MesCommandProjectRead> => {
        const [supplierRead, receiptRead, competencyRead, equipmentRead] = await Promise.all([
          settled(
            supplierStatus(sessionToken, projectId, {
              commodity: 'POWDER_FEEDSTOCK',
              processFamily: 'COLD_SPRAY',
            }),
          ),
          settled(listReceipts(sessionToken, projectId)),
          settled(fetchMes2CompetencyMatrix(sessionToken, projectId)),
          settled(listMes2aAssets(sessionToken, projectId)),
        ]);
        return {
          projectId,
          projectLabel: projectNames.get(projectId) ?? projectId,
          supplierStatus: supplierRead,
          receipts: receiptRead,
          competency: competencyRead,
          equipment: equipmentRead,
        };
      }),
    );
    return {
      instances,
      ncrs,
      portfolio,
      workQueue,
      execution,
      acceptance,
      optionalPackReads,
    };
  });

  const executions = data.execution.flatMap((result) =>
    result.status === 'fulfilled' ? [result.value] : [],
  );
  const executionReadComplete = executions.length === data.instances.length;
  const ncrGateReadComplete =
    data.acceptance.length === 0 ||
    data.acceptance.every((result) => result.status === 'fulfilled');
  const activeUnits = data.instances.filter(
    (instance) => !['COMPLETE', 'SCRAPPED'].includes(instance.state),
  ).length;
  const travelerHolds = data.instances.filter((instance) => instance.state === 'HELD').length;
  const blockedOperations = executions.flatMap(({ operations }) =>
    operations.filter((operation) => ['HELD', 'STOPPED'].includes(operation.operation.state)),
  ).length;
  const pendingBuyoffs = executions.flatMap(({ operations }) =>
    operations.filter((operation) => {
      const required = operation.executionContract.requiredBuyoffRoles;
      const recorded = new Set(operation.buyoffs.map((buyoff) => buyoff.role));
      return (
        operation.operation.state !== 'COMPLETE' && required.some((role) => !recorded.has(role))
      );
    }),
  ).length;
  const ncrGateBlocked = ncrGateReadComplete
    ? data.acceptance.filter(
        (result) => result.status === 'fulfilled' && !result.value.result.accepted,
      ).length
    : null;
  const openNcrCount = data.ncrs.filter((ncr) => isOpenNcr(ncr.state)).length;
  const openReworkCount = data.ncrs.filter(
    (ncr) =>
      isOpenNcr(ncr.state) &&
      ncr.disposition !== null &&
      ['REWORK', 'REPAIR'].includes(ncr.disposition),
  ).length;
  const queueBlocked = data.workQueue.items.filter((item) => item.state === 'BLOCKED').length;
  const queueTriage = data.workQueue.items.filter((item) =>
    ['DRAFT', 'SUBMITTED'].includes(item.state),
  ).length;
  const optionalPackRollup = deriveMesCommandRollup(data.optionalPackReads);
  const optionalPackMetrics = new Map(
    optionalPackRollup.metrics.map((metric) => [metric.key, metric] as const),
  );
  const supplierMetric = optionalPackMetrics.get('supplier')!;
  const competencyMetric = optionalPackMetrics.get('competency')!;
  const equipmentMetric = optionalPackMetrics.get('equipment')!;

  const tiles: readonly CountTile[] = [
    { key: 'active', label: 'Active units', count: activeUnits, icon: 'factory' },
    { key: 'hold', label: 'Traveler holds', count: travelerHolds, icon: 'pause' },
    {
      key: 'blocked-op',
      label: 'Blocked operations',
      count: executionReadComplete ? blockedOperations : null,
      icon: 'ban',
      unavailableReason: 'At least one execution read did not return; the aggregate is withheld.',
    },
    {
      key: 'buyoff',
      label: 'Pending buyoffs',
      count: executionReadComplete ? pendingBuyoffs : null,
      icon: 'eye',
      unavailableReason: 'At least one execution read did not return; the aggregate is withheld.',
    },
    { key: 'ncr', label: 'Open NCRs', count: openNcrCount, icon: 'shield' },
    { key: 'rework', label: 'Open rework / repair', count: openReworkCount, icon: 'retry' },
    {
      key: 'acceptance',
      label: 'NCR gate blocked',
      count: ncrGateBlocked,
      icon: 'check',
      unavailableReason: 'NCR gate reads are incomplete; no organization-wide zero is claimed.',
    },
    { key: 'triage', label: 'Work awaiting triage', count: queueTriage, icon: 'inbox' },
    { key: 'work-blocked', label: 'Blocked work', count: queueBlocked, icon: 'alert' },
    {
      key: 'supplier',
      label: 'Supplier quality blocks',
      count: supplierMetric.count,
      icon: 'inbox',
      ...(supplierMetric.unavailableReason
        ? { unavailableReason: supplierMetric.unavailableReason }
        : {}),
    },
    {
      key: 'competency',
      label: 'Competency blocks',
      count: competencyMetric.count,
      icon: 'users',
      ...(competencyMetric.unavailableReason
        ? { unavailableReason: competencyMetric.unavailableReason }
        : {}),
    },
    {
      key: 'equipment',
      label: 'Equipment / adapter attention',
      count: equipmentMetric.count,
      icon: 'gauge',
      ...(equipmentMetric.unavailableReason
        ? { unavailableReason: equipmentMetric.unavailableReason }
        : {}),
    },
  ];
  const activeTile = tiles.find((tile) => tile.key === rawTile && tile.count !== null)?.key ?? null;

  const instanceById = new Map(data.instances.map((instance) => [instance.id, instance]));
  const rows: CommandRow[] = [];
  if (activeTile === null || activeTile === 'active') {
    rows.push(
      ...data.instances
        .filter(
          (instance) =>
            activeTile !== 'active' || !['COMPLETE', 'SCRAPPED'].includes(instance.state),
        )
        .map((instance) => ({
          key: `unit:${instance.id}`,
          className: 'UNIT',
          id: instance.serializedUnitDisplayId,
          title: instance.displayId,
          state: instance.state,
          href: `/travelers/${encodeURIComponent(instance.serializedUnitDisplayId)}`,
        })),
    );
  }
  if (activeTile === 'blocked-op' || activeTile === 'buyoff' || activeTile === 'acceptance') {
    for (const { instance, operations } of executions) {
      for (const operation of operations) {
        const isBlocked = ['HELD', 'STOPPED'].includes(operation.operation.state);
        const required = operation.executionContract.requiredBuyoffRoles;
        const recorded = new Set(operation.buyoffs.map((buyoff) => buyoff.role));
        const isPendingBuyoff =
          operation.operation.state !== 'COMPLETE' && required.some((role) => !recorded.has(role));
        if (
          (activeTile === 'blocked-op' && isBlocked) ||
          (activeTile === 'buyoff' && isPendingBuyoff)
        ) {
          rows.push({
            key: `op:${operation.operation.id}`,
            className: 'OPERATION',
            id: operation.operation.displayId,
            title: `${instance.serializedUnitDisplayId} · sequence ${operation.operation.sequence}`,
            state: operation.operation.state,
            href: `/travelers/${encodeURIComponent(instance.serializedUnitDisplayId)}?op=${encodeURIComponent(operation.operation.displayId)}`,
          });
        }
      }
    }
  }
  if (activeTile === 'ncr') {
    rows.push(
      ...data.ncrs
        .filter((ncr) => isOpenNcr(ncr.state))
        .map((ncr) => {
          const instance = instanceById.get(ncr.sourceTravelerInstanceId);
          const row = {
            key: `ncr:${ncr.id}`,
            className: 'NCR',
            id: ncr.displayId,
            title: `${ncr.exceptionCode} · ${instance?.serializedUnitDisplayId ?? 'scoped unit'}`,
            state: ncr.state,
          };
          return instance
            ? {
                ...row,
                href: `/travelers/${encodeURIComponent(instance.serializedUnitDisplayId)}?ncr=${encodeURIComponent(ncr.id)}`,
              }
            : row;
        }),
    );
  }
  if (activeTile === 'rework') {
    rows.push(
      ...data.ncrs
        .filter(
          (ncr) =>
            isOpenNcr(ncr.state) &&
            ncr.disposition !== null &&
            ['REWORK', 'REPAIR'].includes(ncr.disposition),
        )
        .map((ncr) => {
          const instance = instanceById.get(ncr.sourceTravelerInstanceId);
          const row = {
            key: `rework:${ncr.id}`,
            className: 'REWORK',
            id: ncr.displayId,
            title: `${ncr.disposition ?? 'REWORK'} · ${instance?.serializedUnitDisplayId ?? 'scoped unit'}`,
            state: ncr.state,
          };
          return instance
            ? {
                ...row,
                href: `/travelers/${encodeURIComponent(instance.serializedUnitDisplayId)}?ncr=${encodeURIComponent(ncr.id)}`,
              }
            : row;
        }),
    );
  }
  if (activeTile === 'acceptance') {
    rows.push(
      ...data.acceptance.flatMap((result) => {
        if (result.status !== 'fulfilled' || result.value.result.accepted) return [];
        return [
          {
            key: `acceptance:${result.value.instance.id}`,
            className: 'ACCEPTANCE',
            id: result.value.instance.serializedUnitDisplayId,
            title: result.value.result.message,
            state: 'BLOCKED',
            href: `/travelers/${encodeURIComponent(result.value.instance.serializedUnitDisplayId)}?tab=acceptance`,
          },
        ];
      }),
    );
  }

  if (
    activeTile === null ||
    activeTile === 'supplier' ||
    activeTile === 'competency' ||
    activeTile === 'equipment'
  ) {
    rows.push(
      ...optionalPackRollup.attention
        .filter((row) => activeTile === null || row.pack === activeTile)
        .map((row) => ({
          key: row.key,
          className: row.className,
          id: row.id,
          title: row.title,
          state: row.state,
          href: row.href,
        })),
    );
  }

  const projects = data.portfolio.programs.flatMap((program) => program.projects);
  const syntheticCommandRollupReady = data.acceptance.some(
    (result) =>
      result.status === 'fulfilled' &&
      result.value.instance.serializedUnitDisplayId === MES0_DISPLAY.unit &&
      result.value.result.accepted,
  );

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="COMMAND"
        meta="live MES1–MES6 operational picture · server-authorized reads"
        right={
          <span
            style={{
              font: '600 9.5px var(--mono)',
              letterSpacing: '.08em',
              color: 'var(--warn-text)',
              border: '1px solid rgba(168,107,0,.5)',
              padding: '2px 8px',
            }}
          >
            SYNTHETIC · NO LIVE ERP WRITES
          </span>
        }
      />
      <CountTiles tiles={tiles} activeTile={activeTile} />

      <div
        className="mes6-command-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.6fr) minmax(260px, .8fr)',
          gap: 14,
          alignItems: 'start',
        }}
      >
        <Panel scrollX>
          <PanelHeader
            title="REQUIRES ATTENTION"
            meta={activeTile ? `filter · ${activeTile}` : 'active units and governed exceptions'}
          />
          {rows.length === 0 ? (
            <EmptyState
              heading="Nothing in this filter"
              detail="A zero here describes the authenticated reads that completed for this filter. Other scope is not implied."
              icon="check"
            />
          ) : (
            <>
              <div
                className="fo-row fo-row-head"
                style={{
                  gridTemplateColumns: '100px 180px minmax(180px,1fr) 132px',
                  gap: '0 12px',
                }}
              >
                <span>CLASS</span>
                <span>ID</span>
                <span>ITEM</span>
                <span>STATE</span>
              </div>
              {rows.map((row) => {
                const tourAttributes =
                  syntheticCommandRollupReady &&
                  row.className === 'UNIT' &&
                  row.id === MES0_DISPLAY.unit
                    ? {
                        'data-forgeops-tour': 'command.exception-row',
                        'data-forgeops-tour-scenario': TOUR_SCENARIO_ID,
                        'data-forgeops-tour-state': 'SYNTHETIC_COMMAND_ROLLUP_READY',
                      }
                    : {};
                const content = (
                  <>
                    <span style={{ font: '600 9px var(--mono)', color: 'var(--color-accent-700)' }}>
                      {row.className}
                    </span>
                    <span
                      style={{ font: '500 11px var(--mono)', color: 'var(--color-accent-700)' }}
                    >
                      {row.id}
                    </span>
                    <span className="fo-truncate" style={{ fontSize: 12 }}>
                      {row.title}
                    </span>
                    <StateChip label={row.state} tone={toneForState(row.state)} />
                  </>
                );
                return row.href ? (
                  <Link
                    key={row.key}
                    {...tourAttributes}
                    href={row.href}
                    className="fo-row"
                    style={{
                      gridTemplateColumns: '100px 180px minmax(180px,1fr) 132px',
                      gap: '0 12px',
                      textDecoration: 'none',
                      color: 'inherit',
                    }}
                  >
                    {content}
                  </Link>
                ) : (
                  <div
                    key={row.key}
                    {...tourAttributes}
                    className="fo-row"
                    style={{
                      gridTemplateColumns: '100px 180px minmax(180px,1fr) 132px',
                      gap: '0 12px',
                    }}
                  >
                    {content}
                  </div>
                );
              })}
            </>
          )}
        </Panel>

        <div style={{ display: 'grid', gap: 14 }}>
          <Panel>
            <PanelHeader title="OPTIONAL MES PACKS" meta="traveler-project scope" />
            <div style={{ display: 'grid' }}>
              {optionalPackRollup.metrics.map((metric) => (
                <Link
                  key={metric.key}
                  href={metric.href}
                  style={{
                    padding: '10px 12px',
                    borderBottom: '1px solid var(--color-divider)',
                    color: 'inherit',
                    textDecoration: 'none',
                    display: 'grid',
                    gap: 5,
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <strong
                      style={{
                        font: '600 10px var(--mono)',
                        letterSpacing: '.05em',
                        textTransform: 'uppercase',
                      }}
                    >
                      {metric.label}
                    </strong>
                    <span style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                      <span style={{ font: '600 11px var(--mono)' }}>
                        {metric.count === null ? '—' : metric.count}
                      </span>
                      <StateChip label={metric.state} tone={toneForState(metric.state)} />
                    </span>
                  </span>
                  <span
                    style={{
                      fontSize: 10.5,
                      lineHeight: 1.45,
                      color: 'color-mix(in srgb, var(--color-text) 60%, transparent)',
                    }}
                  >
                    {metric.detail}
                  </span>
                </Link>
              ))}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="READ SCOPE" meta="server-resolved" />
            <div style={{ padding: '10px 12px', display: 'grid', gap: 8 }}>
              <ScopeLine label="Traveler instances" value={String(data.instances.length)} />
              <ScopeLine label="Projects visible" value={String(projects.length)} />
              <ScopeLine
                label="Traveler projects composed"
                value={String(optionalPackRollup.projectCount)}
              />
              <ScopeLine label="NCR projection" value={`${data.ncrs.length} records`} />
              <ScopeLine
                label="Execution reads"
                value={executionReadComplete ? 'complete' : 'partial · withheld aggregates'}
              />
              <ScopeLine
                label="NCR gate reads"
                value={ncrGateReadComplete ? 'complete' : 'partial · fail closed'}
              />
            </div>
            <div
              style={{
                padding: '0 12px 12px',
                fontSize: 11.5,
                lineHeight: 1.55,
                color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
              }}
            >
              Counts are projections of authorized records. Identity, organization, project, role,
              and lifecycle gates stay server-side; this page has no client authorization switch.
            </div>
          </Panel>
        </div>
      </div>
    </section>
  );
}

function ScopeLine({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        borderBottom: '1px solid color-mix(in srgb, var(--color-text) 7%, transparent)',
        paddingBottom: 7,
        fontSize: 11.5,
      }}
    >
      <span>{label}</span>
      <span
        style={{
          font: '500 10px var(--mono)',
          color: 'var(--color-accent-700)',
          textAlign: 'right',
        }}
      >
        {value}
      </span>
    </div>
  );
}
