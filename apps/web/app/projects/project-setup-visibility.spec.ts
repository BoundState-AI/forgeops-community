// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  projectSetupVisibility,
  scopedPpmProjectOptions,
  sourceIntakeProjectVisibility,
} from './project-setup-visibility';

const principalPersonId = '0190f000-0000-7000-8000-000000000021';
const otherPersonId = '0190f000-0000-7000-8000-000000000022';
const ppmRoleId = '0190f000-0000-7000-8000-000000000030';
const inactivePpmRoleId = '0190f000-0000-7000-8000-000000000031';
const dcaRoleId = '0190f000-0000-7000-8000-000000000032';

describe('BUILD-01 project setup visibility', () => {
  it('shows program and project creation only for organization PPM', () => {
    expect(projectSetupVisibility(['PROGRAM_PROJECT_MANAGER'], 0)).toEqual({
      createProgram: true,
      createProject: true,
      assignMembership: false,
      any: true,
    });
    expect(projectSetupVisibility(['ENGINEER'], 0)).toEqual({
      createProgram: false,
      createProject: false,
      assignMembership: false,
      any: false,
    });
  });

  it('shows membership controls only for projects with the principal active scoped PPM role', () => {
    const portfolio = {
      programs: [
        {
          projects: [
            {
              id: 'scoped-project',
              name: 'Scoped project',
              status: 'ACTIVE',
              memberships: [{ personId: principalPersonId, roleId: ppmRoleId }],
            },
            {
              id: 'other-project',
              name: 'Other project',
              status: 'ACTIVE',
              memberships: [{ personId: otherPersonId, roleId: ppmRoleId }],
            },
            {
              id: 'inactive-role-project',
              name: 'Inactive role project',
              status: 'ACTIVE',
              memberships: [{ personId: principalPersonId, roleId: inactivePpmRoleId }],
            },
          ],
        },
      ],
    };
    const roles = [
      { id: ppmRoleId, key: 'PROGRAM_PROJECT_MANAGER', active: true },
      { id: inactivePpmRoleId, key: 'PROGRAM_PROJECT_MANAGER', active: false },
    ];

    const options = scopedPpmProjectOptions(portfolio, principalPersonId, roles);

    expect(options).toEqual([{ id: 'scoped-project', name: 'Scoped project' }]);
    expect(projectSetupVisibility(['ENGINEER'], options.length)).toMatchObject({
      createProgram: false,
      createProject: false,
      assignMembership: true,
      any: true,
    });
  });

  it('shows source intake only for an active principal role scoped to that project', () => {
    const project = {
      id: 'scoped-project',
      name: 'Scoped project',
      status: 'ACTIVE',
      memberships: [{ personId: principalPersonId, roleId: dcaRoleId }],
    };
    const roles = [
      { id: dcaRoleId, key: 'DOCUMENT_CONTROLLER_ADMIN', active: true },
      { id: ppmRoleId, key: 'PROGRAM_PROJECT_MANAGER', active: true },
    ];

    expect(
      sourceIntakeProjectVisibility(
        project,
        principalPersonId,
        ['DOCUMENT_CONTROLLER_ADMIN'],
        roles,
      ),
    ).toEqual({ read: true, mutate: true });
    expect(
      sourceIntakeProjectVisibility(project, otherPersonId, ['DOCUMENT_CONTROLLER_ADMIN'], roles),
    ).toEqual({ read: false, mutate: false });
    expect(sourceIntakeProjectVisibility(project, principalPersonId, ['ENGINEER'], roles)).toEqual({
      read: false,
      mutate: false,
    });
    expect(
      sourceIntakeProjectVisibility(
        { ...project, status: 'INACTIVE' },
        principalPersonId,
        ['DOCUMENT_CONTROLLER_ADMIN'],
        roles,
      ),
    ).toEqual({ read: false, mutate: false });
  });
});
