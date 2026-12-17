// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { MES2_PUMP_COVER_IDS } from '@forgeops/shared';

import { StateChip } from '../../../components/cockpit/chip';
import { AdapterOfflineState, EmptyState } from '../../../components/cockpit/state-kit';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { toneForState } from '../../../components/cockpit/tone';
import { TOUR_SCENARIO_ID } from '../../../components/tour/launch';
import { fetchDirectory, fetchProgramPortfolio } from '../../../lib/forgeops-api';
import {
  fetchMes2CompetencyMatrix,
  listMes2Certifications,
  listMes2Skills,
  type Mes2CompetencyMatrix,
} from '../../../lib/mes-api';
import { withSession } from '../../../lib/session';
import { CompetencyCommandPanel } from './competency-command-panel';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Competency' };

function settled<T>(
  promise: Promise<T>,
): Promise<{ status: 'fulfilled'; value: T } | { status: 'rejected'; reason: unknown }> {
  return Promise.resolve(promise).then(
    (value) => ({ status: 'fulfilled' as const, value }),
    (reason: unknown) => ({ status: 'rejected' as const, reason }),
  );
}

function queryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CompetencyPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const requestedProjectId = queryValue(((await searchParams) ?? {})['projectId']);
  const data = await withSession(async (sessionToken) => {
    const [portfolio, directory, skills, certifications] = await Promise.all([
      settled(fetchProgramPortfolio(sessionToken)),
      settled(fetchDirectory(sessionToken)),
      settled(listMes2Skills(sessionToken)),
      settled(listMes2Certifications(sessionToken)),
    ]);

    const projects =
      portfolio.status === 'fulfilled'
        ? portfolio.value.programs.flatMap((program) =>
            program.projects.map((project) => ({
              ...project,
              programName: program.name,
            })),
          )
        : [];
    const selectedProject = requestedProjectId
      ? projects.find((project) => project.id === requestedProjectId)
      : (projects.find((project) => project.status === 'ACTIVE') ?? projects[0]);
    const matrix = selectedProject
      ? await settled(fetchMes2CompetencyMatrix(sessionToken, selectedProject.id))
      : null;

    return { portfolio, directory, projects, selectedProject, matrix, skills, certifications };
  }, '/competency');

  const matrix: Mes2CompetencyMatrix | null =
    data.matrix?.status === 'fulfilled' ? data.matrix.value : null;
  const blockedRows = matrix?.rows.filter((row) => row.blocked) ?? [];
  const skills = data.skills.status === 'fulfilled' ? data.skills.value : [];
  const certifications =
    data.certifications.status === 'fulfilled' ? data.certifications.value : [];
  const peopleById = new Map(
    data.directory.status === 'fulfilled'
      ? data.directory.value.people.map((person) => [person.id, person.displayName] as const)
      : [],
  );
  const personLabel = (personId: string) => peopleById.get(personId) ?? personId;
  const invalidRequestedScope =
    requestedProjectId !== undefined && data.selectedProject === undefined;

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1560 }}>
      <PageHeading
        title="COMPETENCY"
        meta="MES2 TRN matrix · authenticated project scope"
        right={
          <span
            style={{
              font: '600 9.5px var(--mono)',
              color: 'var(--warn-text)',
              border: '1px solid rgba(168,107,0,.5)',
              padding: '2px 8px',
            }}
          >
            SYNTHETIC · NOT AUTHORIZED FOR PRODUCTION
          </span>
        }
      />

      <Panel style={{ marginBottom: 14 }}>
        <PanelHeader
          title="AUTHENTICATED PROJECT SCOPE"
          meta={data.selectedProject ? data.selectedProject.name : 'no readable project selected'}
        />
        {data.portfolio.status === 'rejected' ? (
          <AdapterOfflineState detail="The authenticated program portfolio could not be read. No project was inferred for the competency matrix." />
        ) : data.selectedProject === undefined ? (
          <EmptyState
            heading={
              invalidRequestedScope
                ? 'Requested project is not readable'
                : 'No project in readable scope'
            }
            detail="MES2 commands and matrix reads remain unavailable until the authenticated portfolio supplies an explicit project scope."
            icon="shield"
          />
        ) : (
          <>
            <div
              style={{
                padding: '12px 14px',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 10,
                fontSize: 12,
              }}
            >
              <ScopeCell label="PROJECT" value={data.selectedProject.name} />
              <ScopeCell label="PROJECT UUID" value={data.selectedProject.id} />
              <ScopeCell label="PROGRAM" value={data.selectedProject.programName} />
              <ScopeCell label="PROJECT STATUS" value={data.selectedProject.status} />
              <ScopeCell
                label="MATRIX ROWS"
                value={matrix ? String(matrix.rows.length) : 'UNAVAILABLE'}
              />
              <ScopeCell
                label="CATALOG RECORDS"
                value={`${skills.length} skills / ${certifications.length} certifications`}
              />
            </div>
            {data.projects.length > 1 ? (
              <nav
                aria-label="Competency project scope"
                style={{ padding: '0 14px 12px', display: 'flex', flexWrap: 'wrap', gap: 8 }}
              >
                {data.projects.map((project) => (
                  <Link
                    key={project.id}
                    href={`/competency?projectId=${encodeURIComponent(project.id)}`}
                    aria-current={project.id === data.selectedProject?.id ? 'page' : undefined}
                    style={{ font: '600 10px var(--mono)', color: 'var(--color-accent-800)' }}
                  >
                    {project.name}
                  </Link>
                ))}
              </nav>
            ) : null}
          </>
        )}
      </Panel>

      {data.selectedProject ? (
        <CompetencyCommandPanel
          projectId={data.selectedProject.id}
          projectLabel={data.selectedProject.name}
        />
      ) : null}

      {data.matrix?.status === 'rejected' ? (
        <AdapterOfflineState detail="MES2 competency matrix read failed for the authenticated project scope. Blocked-work counts are withheld; an unavailable matrix is not treated as an empty clear board." />
      ) : null}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.4fr) minmax(280px, .75fr)',
          gap: 14,
          alignItems: 'start',
          marginBottom: 14,
        }}
      >
        <Panel scrollX>
          <PanelHeader
            title="COMPETENCY MATRIX"
            meta={
              matrix
                ? `${matrix.rows.length} qualification row${matrix.rows.length === 1 ? '' : 's'} · asOf ${matrix.asOf}`
                : 'matrix unavailable'
            }
          />
          {!matrix ? (
            <EmptyState
              heading="Matrix projection unavailable"
              detail="The supervisor matrix is a derived TRN-05 view over controlled MES2 records. No clear-board claim is made while the read is offline."
              icon="users"
            />
          ) : matrix.rows.length === 0 ? (
            <EmptyState
              heading="No qualification rows in project scope"
              detail="An empty matrix is a statement about authenticated project attainments, not a global competency claim."
              icon="users"
            />
          ) : (
            <>
              <div
                className="fo-row fo-row-head"
                style={{
                  gridTemplateColumns: 'minmax(160px,1.1fr) minmax(140px,1fr) 110px 150px 120px',
                  gap: '0 12px',
                }}
              >
                <span>PERSON</span>
                <span>SCOPE REVISION</span>
                <span>STATUS</span>
                <span>EXPIRES</span>
                <span>BLOCK</span>
              </div>
              {matrix.rows.map((row) => {
                const isTourOperator =
                  row.personId === MES2_PUMP_COVER_IDS.operatorPersonId &&
                  row.scopeRevisionId === MES2_PUMP_COVER_IDS.sprayScopeRevision;
                const tourState =
                  isTourOperator && !row.blocked ? 'SYNTHETIC_COMPETENCY_READY' : undefined;
                return (
                  <Link
                    key={`${row.personId}:${row.scopeRevisionId}`}
                    href={`/competency/people/${encodeURIComponent(row.personId)}`}
                    className="fo-row"
                    data-forgeops-tour={isTourOperator ? 'competency.person-row' : undefined}
                    data-forgeops-tour-scenario={isTourOperator ? TOUR_SCENARIO_ID : undefined}
                    data-forgeops-tour-state={tourState}
                    style={{
                      gridTemplateColumns:
                        'minmax(160px,1.1fr) minmax(140px,1fr) 110px 150px 120px',
                      gap: '0 12px',
                      textDecoration: 'none',
                      color: 'inherit',
                    }}
                  >
                    <span
                      style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}
                    >
                      {personLabel(row.personId)}
                    </span>
                    <span className="fo-truncate" style={{ font: '500 10px var(--mono)' }}>
                      {row.scopeRevisionId}
                    </span>
                    <span
                      data-forgeops-tour={
                        isTourOperator ? 'competency.qualification-status' : undefined
                      }
                      data-forgeops-tour-scenario={isTourOperator ? TOUR_SCENARIO_ID : undefined}
                      data-forgeops-tour-state={tourState}
                    >
                      <StateChip label={row.status} tone={toneForState(row.status)} />
                    </span>
                    <span style={{ font: '500 10px var(--mono)' }}>
                      {row.expiresAt ?? 'NO EXPIRY'}
                    </span>
                    <span style={{ font: '600 10px var(--mono)' }}>
                      {row.blocked ? (row.blockReason ?? 'BLOCKED') : 'CLEAR'}
                    </span>
                  </Link>
                );
              })}
            </>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title="BLOCKED WORK ALERTS"
            meta={`${blockedRows.length} blocked row${blockedRows.length === 1 ? '' : 's'}`}
          />
          {matrix === null ? (
            <div style={{ padding: 14, fontSize: 12.5, lineHeight: 1.55 }}>
              Blocked-work alerts stay withheld until the competency matrix read succeeds.
            </div>
          ) : blockedRows.length === 0 ? (
            <EmptyState
              heading="No blocked qualifications"
              detail="Clear matrix rows do not authorize execution by themselves; traveler start and buyoff re-evaluate TRN-03 at the governed boundary."
              icon="check"
            />
          ) : (
            <div style={{ display: 'grid', gap: 8, padding: '10px 12px' }}>
              {blockedRows.map((row) => (
                <div
                  key={`blocked:${row.personId}:${row.scopeRevisionId}`}
                  style={{
                    border: '1px solid rgba(168,107,0,.45)',
                    padding: '10px 12px',
                    background: 'color-mix(in srgb, var(--warn-text) 6%, transparent)',
                  }}
                >
                  <div style={{ font: '600 11px var(--mono)', color: 'var(--warn-text)' }}>
                    BLOCKED WORK · {row.blockReason ?? 'NOT_AUTHORIZED'}
                  </div>
                  <div style={{ marginTop: 4, fontSize: 12 }}>
                    {personLabel(row.personId)} cannot satisfy scope revision{' '}
                    <code style={{ fontSize: 10 }}>{row.scopeRevisionId}</code> at matrix asOf.
                  </div>
                  <Link
                    href={`/competency/people/${encodeURIComponent(row.personId)}`}
                    style={{
                      display: 'inline-block',
                      marginTop: 8,
                      font: '600 10px var(--mono)',
                      color: 'var(--color-accent-800)',
                    }}
                  >
                    Open person competency
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
          gap: 14,
        }}
      >
        <CatalogPanel
          title="SKILLS CATALOG"
          offline={data.skills.status === 'rejected'}
          emptyHeading="No skills in readable scope"
          rows={skills.map((skill) => ({
            id: skill.id,
            displayId: skill.displayId,
            detail: skill.name,
          }))}
        />
        <CatalogPanel
          title="CERTIFICATIONS CATALOG"
          offline={data.certifications.status === 'rejected'}
          emptyHeading="No certifications in readable scope"
          rows={certifications.map((certification) => ({
            id: certification.id,
            displayId: certification.displayId,
            detail: certification.name,
          }))}
        />
      </div>
    </section>
  );
}

function ScopeCell({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div>
      <div
        style={{
          font: '600 9px var(--mono)',
          letterSpacing: '.08em',
          color: 'color-mix(in srgb, var(--color-text) 55%, transparent)',
        }}
      >
        {label}
      </div>
      <div style={{ marginTop: 3, font: '500 11px var(--mono)' }}>{value}</div>
    </div>
  );
}

function CatalogPanel({
  title,
  offline,
  emptyHeading,
  rows,
}: {
  readonly title: string;
  readonly offline: boolean;
  readonly emptyHeading: string;
  readonly rows: readonly { id: string; displayId: string; detail: string }[];
}) {
  return (
    <Panel>
      <PanelHeader title={title} meta={`${rows.length} record${rows.length === 1 ? '' : 's'}`} />
      {offline ? (
        <AdapterOfflineState detail={`${title} read failed. Catalog emptiness is not inferred.`} />
      ) : rows.length === 0 ? (
        <EmptyState
          heading={emptyHeading}
          detail="Catalog masters remain org-scoped MES2 records."
          icon="box"
        />
      ) : (
        <div style={{ display: 'grid', gap: 0 }}>
          {rows.map((row) => (
            <div
              key={row.id}
              className="fo-row"
              style={{ gridTemplateColumns: 'minmax(160px, .9fr) minmax(0, 1.2fr)', gap: '0 12px' }}
            >
              <span style={{ font: '600 11px var(--mono)', color: 'var(--color-accent-800)' }}>
                {row.displayId}
              </span>
              <span className="fo-truncate" style={{ fontSize: 12 }}>
                {row.detail}
              </span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
