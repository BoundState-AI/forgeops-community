// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Module: ForgeOps MES6 traveler command list
 * Purpose: Renders the authenticated, tenant-scoped traveler projection.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { MES0_DISPLAY } from '@forgeops/shared';

import { StateChip } from '../../../components/cockpit/chip';
import { EmptyState } from '../../../components/cockpit/state-kit';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { toneForState } from '../../../components/cockpit/tone';
import { fetchMesExecution, fetchMesTravelerInstances } from '../../../lib/mes-api';
import { fetchProgramPortfolio } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Travelers' };

const GRID = 'minmax(168px, 1.2fr) minmax(150px, 1fr) minmax(160px, 1fr) 132px 120px 110px';

export default async function TravelersPage() {
  const data = await withSession(async (sessionToken) => {
    const [instances, portfolio] = await Promise.all([
      fetchMesTravelerInstances(sessionToken),
      fetchProgramPortfolio(sessionToken),
    ]);
    const execution = await Promise.allSettled(
      instances.map(async (instance) => ({
        instanceId: instance.id,
        operations: await fetchMesExecution(sessionToken, instance.id),
      })),
    );
    return { instances, portfolio, execution };
  });

  const projectsById = new Map(
    data.portfolio.programs.flatMap((program) =>
      program.projects.map((project) => [project.id, project.name] as const),
    ),
  );
  const executionByInstance = new Map(
    data.execution.flatMap((result) =>
      result.status === 'fulfilled'
        ? [[result.value.instanceId, result.value.operations] as const]
        : [],
    ),
  );

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="TRAVELERS"
        meta="serialized unit projections · authenticated MES3 read · MES6 synthetic pilot"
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
            SYNTHETIC · READ/COMMAND API
          </span>
        }
      />

      <Panel scrollX>
        <PanelHeader
          title="SERIALIZED UNITS"
          meta={`${data.instances.length} readable ${data.instances.length === 1 ? 'unit' : 'units'}`}
          right={
            <Link
              href="/command"
              style={{
                font: '600 9px var(--mono)',
                color: 'var(--color-accent-700)',
                textDecoration: 'none',
              }}
            >
              COMMAND VIEW
            </Link>
          }
        />
        {data.instances.length === 0 ? (
          <EmptyState
            heading="No traveler instances in readable scope"
            detail="The authenticated API returned no serialized unit projection. This is not a claim that other organizations or projects are empty."
            icon="factory"
          />
        ) : (
          <>
            <div
              className="fo-row fo-row-head"
              style={{ gridTemplateColumns: GRID, gap: '0 12px' }}
            >
              <span>UNIT</span>
              <span>TRAVELER INSTANCE</span>
              <span>PROJECT</span>
              <span>STATE</span>
              <span>PROGRESS</span>
              <span>VISIBILITY</span>
            </div>
            {data.instances.map((instance) => {
              const operations = executionByInstance.get(instance.id);
              const complete = operations?.filter(
                (operation) => operation.operation.state === 'COMPLETE',
              ).length;
              const progress =
                operations === undefined
                  ? 'unavailable'
                  : `${complete ?? 0} / ${operations.length}`;
              return (
                <Link
                  key={instance.id}
                  href={`/travelers/${encodeURIComponent(instance.serializedUnitDisplayId)}${
                    instance.serializedUnitDisplayId === MES0_DISPLAY.unit
                      ? '?op=OP-SYN-HN-003'
                      : ''
                  }`}
                  className="fo-row"
                  data-forgeops-tour={
                    instance.serializedUnitDisplayId === MES0_DISPLAY.unit
                      ? 'travelers.synthetic-unit-link'
                      : undefined
                  }
                  style={{
                    gridTemplateColumns: GRID,
                    gap: '0 12px',
                    textDecoration: 'none',
                    color: 'inherit',
                  }}
                >
                  <span
                    style={{ font: '600 11.5px var(--mono)', color: 'var(--color-accent-800)' }}
                  >
                    {instance.serializedUnitDisplayId}
                  </span>
                  <span className="fo-truncate" style={{ font: '500 11.5px var(--mono)' }}>
                    {instance.displayId}
                  </span>
                  <span className="fo-truncate" style={{ fontSize: 12 }}>
                    {projectsById.get(instance.projectId) ?? instance.projectId}
                  </span>
                  <StateChip label={instance.state} tone={toneForState(instance.state)} />
                  <span
                    style={{
                      font: '400 10.5px var(--mono)',
                      color: 'color-mix(in srgb, var(--color-text) 60%, transparent)',
                    }}
                  >
                    {progress}
                  </span>
                  <span style={{ font: '500 9px var(--mono)', color: 'var(--color-accent-700)' }}>
                    {instance.visibility.labels.join(' · ')}
                  </span>
                </Link>
              );
            })}
          </>
        )}
      </Panel>

      <p
        style={{
          marginTop: 12,
          maxWidth: 820,
          fontSize: 11.5,
          lineHeight: 1.6,
          color: 'color-mix(in srgb, var(--color-text) 62%, transparent)',
        }}
      >
        Every row and progress value comes from the authenticated MES3/MES4A API. If the execution
        read is unavailable, progress is shown as unavailable rather than inferred as zero. ERP and
        SprayManager panels remain read-only observations.
      </p>
    </section>
  );
}
