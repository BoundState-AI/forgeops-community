// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  Program,
  ProgramCreateRequest,
  ProgramPortfolio,
  ProgramSetupPortfolio,
  ProjectCreateRequest,
  ProjectMembership,
  ProjectMembershipCreateRequest,
  ProjectSetup,
} from '@forgeops/shared';

export const PROGRAMS_STORE = Symbol('PROGRAMS_STORE');

export interface ProgramsMutationContext {
  organizationId: string;
  actorPersonId: string;
  actorSessionId: string;
  idempotencyKey: string;
  requestFingerprint: string;
}

export interface CreateProgramInput extends ProgramsMutationContext {
  programId: string;
  request: ProgramCreateRequest;
}

export interface CreateProjectInput extends ProgramsMutationContext {
  programId: string;
  projectId: string;
  creatorMembershipId: string;
  request: ProjectCreateRequest;
}

export interface CreateProjectMembershipInput extends ProgramsMutationContext {
  projectId: string;
  membershipId: string;
  request: ProjectMembershipCreateRequest;
}

export interface ProgramsStore {
  portfolio(organizationId: string): Promise<ProgramPortfolio>;
  setupPortfolio(organizationId: string): Promise<ProgramSetupPortfolio>;
  createProgram(input: CreateProgramInput): Promise<Program>;
  createProject(input: CreateProjectInput): Promise<ProjectSetup | null>;
  createProjectMembership(input: CreateProjectMembershipInput): Promise<ProjectMembership | null>;
  projectMembershipHasAnyRole(
    organizationId: string,
    projectId: string,
    personId: string,
    roleKeys: readonly string[],
  ): Promise<boolean>;
  /**
   * Whether the given project belongs to this organization. Used to reject a
   * work item being attached to another tenant's project (invariant 5).
   */
  projectExistsInOrganization(organizationId: string, projectId: string): Promise<boolean>;
}
