// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import Link from 'next/link';
import type { Project } from '@forgeops/shared';

import { fetchProgramPortfolio } from '../../lib/forgeops-api';
import { withSession } from '../../lib/session';
import { StateChip, Tag } from './chip';
import { PageHeading, Panel, PanelHeader } from './panel';

export async function ProjectModuleDirectory({
  title,
  meta,
  description,
  actionLabel,
  hrefForProject,
}: {
  readonly title: string;
  readonly meta: string;
  readonly description: string;
  readonly actionLabel: string;
  readonly hrefForProject: (project: Project) => string;
}) {
  const portfolio = await withSession(fetchProgramPortfolio);
  const projects = portfolio.programs.flatMap((program) =>
    program.projects.map((project) => ({ program, project })),
  );

  return (
    <section style={{ padding: '16px 20px 40px', maxWidth: 1320 }}>
      <PageHeading title={title} meta={meta} />
      <p
        style={{
          maxWidth: 820,
          margin: '0 0 14px',
          color: 'var(--neutral)',
          lineHeight: 1.55,
        }}
      >
        {description}
      </p>

      <Panel>
        <PanelHeader
          title="AUTHORIZED PROJECTS"
          meta={`${projects.length} visible · choose scope explicitly`}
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
                    href={hrefForProject(project)}
                    style={{ textDecoration: 'none' }}
                  >
                    {actionLabel}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </Panel>
    </section>
  );
}
