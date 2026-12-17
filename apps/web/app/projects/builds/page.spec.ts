// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchPrincipal: vi.fn(),
  fetchPrograms: vi.fn(),
  fetchDrafts: vi.fn(),
  withSession: vi.fn(),
}));

vi.mock('../../../lib/build-initiations-api', () => ({
  fetchBuildInitiationPrincipal: mocks.fetchPrincipal,
  fetchBuildInitiationPrograms: mocks.fetchPrograms,
  fetchBuildInitiations: mocks.fetchDrafts,
}));
vi.mock('../../../lib/session', () => ({ withSession: mocks.withSession }));
vi.mock('./build-initiation-start-form', () => ({
  BuildInitiationStartForm: ({
    programs,
    principalOrganizationId,
    principalPersonId,
  }: {
    programs: Array<{ name: string }>;
    principalOrganizationId: string;
    principalPersonId: string;
  }) =>
    createElement(
      'div',
      {
        'data-organization-id': principalOrganizationId,
        'data-person-id': principalPersonId,
        'data-testid': 'start-form',
      },
      programs.map(({ name }) => name).join(','),
    ),
}));

import BuildInitiationsPage from './page';

const programId = '0190f000-0000-7000-8000-000000000080';
const draftId = '0190f000-0000-7000-8000-000000000180';
const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000026';

describe('BUILD-02 draft list page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.withSession.mockImplementation((callback: (sessionToken: string) => Promise<unknown>) =>
      callback('synthetic-session'),
    );
    mocks.fetchPrograms.mockResolvedValue({
      programs: [
        { id: programId, name: 'Active synthetic program', status: 'ACTIVE', projects: [] },
        {
          id: '0190f000-0000-7000-8000-000000000081',
          name: 'Inactive program',
          status: 'INACTIVE',
          projects: [],
        },
      ],
    });
    mocks.fetchDrafts.mockResolvedValue({
      drafts: [
        {
          id: draftId,
          state: 'DRAFT',
          currentStep: 'PRODUCT',
          version: 2,
          sections: { scope: { projectName: 'Synthetic nozzle build' } },
        },
      ],
    });
  });

  it('loads strict organization drafts for PPM and renders an active-program start form', async () => {
    mocks.fetchPrincipal.mockResolvedValue({
      roleKeys: ['PROGRAM_PROJECT_MANAGER'],
      displayName: 'Pat Program Manager',
      organizationId,
      personId,
    });

    const html = renderToStaticMarkup(await BuildInitiationsPage());

    expect(mocks.fetchDrafts).toHaveBeenCalledWith('synthetic-session', organizationId);
    expect(mocks.fetchPrograms).toHaveBeenCalledWith('synthetic-session', organizationId);
    expect(html).toContain('data-testid="start-form"');
    expect(html).toContain(`data-organization-id="${organizationId}"`);
    expect(html).toContain(`data-person-id="${personId}"`);
    expect(html).toContain('Active synthetic program');
    expect(html).not.toContain('Inactive program');
    expect(html).toContain('Synthetic nozzle build');
    expect(html).toContain(`/projects/builds/${draftId}`);
    expect(html).toContain('controlled atomic release');
  });

  it('does not load or expose draft contents/start controls to a non-PPM principal', async () => {
    mocks.fetchPrincipal.mockResolvedValue({
      roleKeys: ['ENGINEER'],
      displayName: 'Erin Engineer',
      organizationId,
      personId,
    });

    const html = renderToStaticMarkup(await BuildInitiationsPage());

    expect(mocks.fetchDrafts).not.toHaveBeenCalled();
    expect(mocks.fetchPrograms).not.toHaveBeenCalled();
    expect(html).toContain('Program manager authority required');
    expect(html).not.toContain('data-testid="start-form"');
    expect(html).not.toContain('Synthetic nozzle build');
  });

  it('renders deliberate empty and unnamed-draft states for an authorized PPM', async () => {
    mocks.fetchPrincipal.mockResolvedValue({
      roleKeys: ['PROGRAM_PROJECT_MANAGER'],
      displayName: 'Pat Program Manager',
      organizationId,
      personId,
    });
    mocks.fetchDrafts.mockResolvedValueOnce({ drafts: [] });
    expect(renderToStaticMarkup(await BuildInitiationsPage())).toContain(
      'No BUILD-02 drafts are visible in this organization.',
    );

    mocks.fetchDrafts.mockResolvedValueOnce({
      drafts: [
        {
          id: draftId,
          state: 'DRAFT',
          currentStep: 'SCOPE',
          version: 1,
          sections: { scope: { projectName: null } },
        },
      ],
    });
    expect(renderToStaticMarkup(await BuildInitiationsPage())).toContain(
      'Unnamed build initiation',
    );
  });
});
