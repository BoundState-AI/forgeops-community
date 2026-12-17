// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';

import { StateChip, Tag } from '../../../components/cockpit/chip';
import { PageHeading, Panel, PanelHeader } from '../../../components/cockpit/panel';
import { fetchProgramPortfolio, fetchTailoringRequirementSets } from '../../../lib/forgeops-api';
import { withSession } from '../../../lib/session';

export const dynamic = 'force-dynamic';

export default async function TraceabilityPage() {
  const projects = await withSession(async (sessionToken) => {
    const portfolio = await fetchProgramPortfolio(sessionToken);
    return Promise.all(
      portfolio.programs.flatMap((program) =>
        program.projects.map(async (project) => ({
          program,
          project,
          requirementSets: await fetchTailoringRequirementSets(sessionToken, project.id),
        })),
      ),
    );
  });
  const requirementSetCount = projects.reduce(
    (count, entry) => count + entry.requirementSets.length,
    0,
  );

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1320 }}>
      <PageHeading
        title="TRACEABILITY"
        meta="requirements → work → evidence → decisions · explicit corpus scope"
      />
      <Panel>
        <PanelHeader
          title="FROZEN REQUIREMENT SETS"
          meta={`${requirementSetCount} sets across ${projects.length} projects`}
        />
        {projects.map(({ program, project, requirementSets }) => (
          <section
            key={project.id}
            style={{ padding: 12, borderBottom: '1px solid var(--color-divider)' }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                marginBottom: requirementSets.length === 0 ? 0 : 9,
              }}
            >
              <Tag>{program.name}</Tag>
              <strong>{project.name}</strong>
              <StateChip label={project.status} size="sm" />
            </div>
            {requirementSets.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--neutral)' }}>
                No frozen requirement sets are available for this project.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 6 }}>
                {requirementSets.map((requirementSet) => (
                  <div
                    key={requirementSet.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(220px, 1fr) 130px auto',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <span className="fo-truncate" title={requirementSet.sourceFileName}>
                      {requirementSet.sourceFileName}
                    </span>
                    <span className="fo-mono fo-muted">
                      {requirementSet.requirementCount} requirements
                    </span>
                    <Link
                      className="fo-btn fo-btn-primary"
                      href={`/projects/${encodeURIComponent(project.id)}/tailoring/${encodeURIComponent(requirementSet.id)}/traceability`}
                      style={{ textDecoration: 'none' }}
                    >
                      Open traceability
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
        {projects.length === 0 ? (
          <p style={{ margin: 0, padding: 16, color: 'var(--neutral)' }}>
            No projects are visible to this organization.
          </p>
        ) : null}
      </Panel>
    </section>
  );
}
