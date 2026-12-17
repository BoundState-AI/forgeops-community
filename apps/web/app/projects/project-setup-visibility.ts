// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
const PROGRAM_PROJECT_MANAGER = 'PROGRAM_PROJECT_MANAGER';
const DOCUMENT_CONTROLLER_ADMIN = 'DOCUMENT_CONTROLLER_ADMIN';
const SOURCE_INTAKE_READ_ROLE_KEYS = new Set([
  'ENGINEER',
  'QUALITY_ENGINEER',
  DOCUMENT_CONTROLLER_ADMIN,
  PROGRAM_PROJECT_MANAGER,
]);

interface PortfolioForVisibility {
  programs: ReadonlyArray<{
    projects: ReadonlyArray<{
      id: string;
      name: string;
      status: string;
      memberships: ReadonlyArray<{ personId: string; roleId: string }>;
    }>;
  }>;
}

interface RoleForVisibility {
  id: string;
  key: string;
  active: boolean;
}

export interface ProjectSetupVisibility {
  createProgram: boolean;
  createProject: boolean;
  assignMembership: boolean;
  any: boolean;
}

export interface SourceIntakeProjectVisibility {
  read: boolean;
  mutate: boolean;
}

export function projectSetupVisibility(
  organizationRoleKeys: readonly string[],
  scopedProjectCount: number,
): ProjectSetupVisibility {
  const createsPortfolio = organizationRoleKeys.includes(PROGRAM_PROJECT_MANAGER);
  const assignsMembership = scopedProjectCount > 0;
  return {
    createProgram: createsPortfolio,
    createProject: createsPortfolio,
    assignMembership: assignsMembership,
    any: createsPortfolio || assignsMembership,
  };
}

export function scopedPpmProjectOptions(
  portfolio: PortfolioForVisibility,
  principalPersonId: string,
  roles: readonly RoleForVisibility[],
): Array<{ id: string; name: string }> {
  const activePpmRoleIds = new Set(
    roles
      .filter((role) => role.active && role.key === PROGRAM_PROJECT_MANAGER)
      .map((role) => role.id),
  );

  return portfolio.programs.flatMap((program) =>
    program.projects
      .filter((project) =>
        project.memberships.some(
          (membership) =>
            membership.personId === principalPersonId && activePpmRoleIds.has(membership.roleId),
        ),
      )
      .map(({ id, name }) => ({ id, name })),
  );
}

export function sourceIntakeProjectVisibility(
  project: PortfolioForVisibility['programs'][number]['projects'][number],
  principalPersonId: string,
  principalRoleKeys: readonly string[],
  roles: readonly RoleForVisibility[],
): SourceIntakeProjectVisibility {
  if (project.status !== 'ACTIVE') return { read: false, mutate: false };
  const principalRoles = new Set(principalRoleKeys);
  const activePrincipalRoleKeysById = new Map(
    roles
      .filter((role) => role.active && principalRoles.has(role.key))
      .map((role) => [role.id, role.key]),
  );
  const scopedRoleKeys = new Set(
    project.memberships
      .filter((membership) => membership.personId === principalPersonId)
      .map((membership) => activePrincipalRoleKeysById.get(membership.roleId))
      .filter((roleKey): roleKey is string => roleKey !== undefined),
  );

  return {
    read: [...scopedRoleKeys].some((roleKey) => SOURCE_INTAKE_READ_ROLE_KEYS.has(roleKey)),
    mutate: scopedRoleKeys.has(DOCUMENT_CONTROLLER_ADMIN),
  };
}
