// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import { SYNTHETIC_PROJECT_ID, type ProgramPortfolio } from '@forgeops/shared';

import { StateChip, Tag } from './chip';
import { Panel, PanelHeader } from './panel';

export function TailoringProjectDirectory({ portfolio }: { readonly portfolio: ProgramPortfolio }) {
  const projects = portfolio.programs.flatMap((program) =>
    program.projects.map((project) => ({ program, project })),
  );

  return (
    <Panel>
      <PanelHeader
        title="AUTHORIZED PROJECTS"
        meta={`${projects.length} visible · explicit corpus selection required`}
      />
      {projects.length === 0 ? (
        <p style={{ margin: 0, padding: 16, color: 'var(--neutral)' }}>
          No projects are visible to this organization.
        </p>
      ) : (
        <div role="list">
          {projects.map(({ program, project }) => (
            <article
              key={project.id}
              role="listitem"
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(180px, 1fr) minmax(220px, 2fr) auto',
                alignItems: 'center',
                gap: 16,
                minHeight: 58,
                padding: '9px 12px',
                borderBottom: '1px solid var(--color-divider)',
              }}
            >
              <div>
                <Tag>{program.name}</Tag>
                <h2 style={{ margin: '6px 0 0', fontSize: 15 }}>{project.name}</h2>
              </div>
              <p style={{ margin: 0, color: 'var(--neutral)', lineHeight: 1.45 }}>
                {project.description}
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <StateChip label={project.status} size="sm" />
                <Link
                  className="fo-btn fo-btn-primary"
                  href={`/projects/${encodeURIComponent(project.id)}/tailoring`}
                  style={{ textDecoration: 'none' }}
                  data-forgeops-tour={
                    project.id === SYNTHETIC_PROJECT_ID
                      ? 'tailoring.synthetic-project-link'
                      : undefined
                  }
                >
                  Open requirement sets
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </Panel>
  );
}
