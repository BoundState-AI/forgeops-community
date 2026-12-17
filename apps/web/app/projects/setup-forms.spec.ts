// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./actions', () => ({
  createProgramAction: vi.fn(),
  createProjectAction: vi.fn(),
  createProjectMembershipAction: vi.fn(),
}));

import { ProjectSetupForms } from './setup-forms';

const commonProps = {
  idempotencyKeys: {
    program: 'build01-program-0190f000-0000-7000-8000-000000000001',
    project: 'build01-project-0190f000-0000-7000-8000-000000000002',
    membership: 'build01-membership-0190f000-0000-7000-8000-000000000003',
  },
  people: [],
  programs: [{ id: '0190f000-0000-7000-8000-000000000010', name: 'Synthetic program' }],
  roles: [],
};

describe('BUILD-01 project setup forms', () => {
  it('renders no administrative form for an unscoped non-PPM member', () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectSetupForms, {
        ...commonProps,
        canCreateProgramsAndProjects: false,
        projects: [],
      }),
    );

    expect(markup).toBe('');
  });

  it('renders program and project creation only for organization PPM', () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectSetupForms, {
        ...commonProps,
        canCreateProgramsAndProjects: true,
        projects: [],
      }),
    );

    expect(markup).toContain('Create program');
    expect(markup).toContain('Create project');
    expect(markup).not.toContain('Assign scoped role');
  });

  it('renders membership controls only with a prefiltered scoped project option', () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectSetupForms, {
        ...commonProps,
        canCreateProgramsAndProjects: false,
        projects: [{ id: '0190f000-0000-7000-8000-000000000020', name: 'Scoped project' }],
      }),
    );

    expect(markup).not.toContain('Create program');
    expect(markup).not.toContain('Create project');
    expect(markup).toContain('Assign scoped role');
    expect(markup).toContain('Scoped project');
  });

  it('constrains native control widths even when a scoped option has a long name', () => {
    const markup = renderToStaticMarkup(
      createElement(ProjectSetupForms, {
        ...commonProps,
        canCreateProgramsAndProjects: true,
        projects: [
          { id: '0190f000-0000-7000-8000-000000000020', name: 'Synthetic project '.repeat(10) },
        ],
      }),
    );
    const controls = [...markup.matchAll(/<(?:input|select)\b[^>]*class="([^"]+)"/gu)];
    expect(controls.length).toBeGreaterThan(5);
    for (const control of controls) {
      const classes = control[1]!.split(' ');
      expect(classes).toContain('min-w-0');
      expect(classes).toContain('w-full');
    }
    const cards = [...markup.matchAll(/<article\b[^>]*class="([^"]+)"/gu)];
    expect(cards).toHaveLength(3);
    for (const card of cards) expect(card[1]!.split(' ')).toContain('min-w-0');
  });
});
