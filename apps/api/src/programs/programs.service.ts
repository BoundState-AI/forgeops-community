// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { PolicyAction } from '@forgeops/policy';
import {
  ProgramCreateRequestSchema,
  ProgramMutationIdempotencyKeySchema,
  ProjectCreateRequestSchema,
  ProjectMembershipCreateRequestSchema,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type Program,
  type ProgramPortfolio,
  type ProgramSetupPortfolio,
  type ProjectMembership,
  type ProjectSetup,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { parseRequest } from '../common/http/request-validation';
import { PolicyService } from '../policy/policy.service';
import { PROGRAMS_STORE, type ProgramsStore } from './programs.store';

const PROGRAM_CREATE_ACTION: PolicyAction = 'programs.program.create';
const PROJECT_CREATE_ACTION: PolicyAction = 'programs.project.create';
const PROJECT_MEMBERSHIP_ASSIGN_ACTION: PolicyAction = 'programs.project_membership.assign';

@Injectable()
export class ProgramsService {
  constructor(
    @Inject(PROGRAMS_STORE)
    private readonly store: ProgramsStore,
    @Inject(PolicyService)
    private readonly policy: PolicyService,
  ) {}

  async portfolio(principal: AuthenticatedPrincipal): Promise<ProgramPortfolio> {
    this.policy.authorize({
      principal,
      action: 'programs.portfolio.read',
      resource: {
        organizationId: principal.organizationId,
      },
    });

    return this.store.portfolio(principal.organizationId);
  }

  async setupPortfolio(principal: AuthenticatedPrincipal): Promise<ProgramSetupPortfolio> {
    this.policy.authorize({
      principal,
      action: 'programs.portfolio.read',
      resource: { organizationId: principal.organizationId },
    });

    return this.store.setupPortfolio(principal.organizationId);
  }

  async createProgram(
    principal: AuthenticatedPrincipal,
    request: unknown,
    idempotencyKey: string,
  ): Promise<Program> {
    this.authorizeMutation(principal, PROGRAM_CREATE_ACTION);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const parsed = parseRequest(ProgramCreateRequestSchema, request);

    return this.store.createProgram({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      programId: uuidv7(),
      idempotencyKey: key,
      requestFingerprint: hashCanonicalJson({ request: parsed }),
      request: parsed,
    });
  }

  async createProject(
    principal: AuthenticatedPrincipal,
    programId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<ProjectSetup> {
    this.authorizeMutation(principal, PROJECT_CREATE_ACTION);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const scopedProgramId = this.requireUuid(programId, 'Program');
    const parsed = parseRequest(ProjectCreateRequestSchema, request);
    const project = await this.store.createProject({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      programId: scopedProgramId,
      projectId: uuidv7(),
      creatorMembershipId: uuidv7(),
      idempotencyKey: key,
      requestFingerprint: hashCanonicalJson({ programId: scopedProgramId, request: parsed }),
      request: parsed,
    });

    if (!project) {
      throw new ForgeOpsError('NOT_FOUND', 'The program or selected project lead is unavailable.');
    }

    return project;
  }

  async createProjectMembership(
    principal: AuthenticatedPrincipal,
    projectId: string,
    request: unknown,
    idempotencyKey: string,
  ): Promise<ProjectMembership> {
    this.authorizeMutation(principal, PROJECT_MEMBERSHIP_ASSIGN_ACTION);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const scopedProjectId = this.requireUuid(projectId, 'Project');
    const parsed = parseRequest(ProjectMembershipCreateRequestSchema, request);
    const projectExists = await this.store.projectExistsInOrganization(
      principal.organizationId,
      scopedProjectId,
    );
    if (!projectExists) {
      throw new ForgeOpsError('NOT_FOUND', 'The project membership target is unavailable.');
    }
    const actorOwnsProjectMembership = await this.store.projectMembershipHasAnyRole(
      principal.organizationId,
      scopedProjectId,
      principal.personId,
      ['PROGRAM_PROJECT_MANAGER'],
    );
    if (!actorOwnsProjectMembership) {
      throw new ForgeOpsError('NOT_FOUND', 'The project membership target is unavailable.');
    }
    const membership = await this.store.createProjectMembership({
      organizationId: principal.organizationId,
      actorPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      projectId: scopedProjectId,
      membershipId: uuidv7(),
      idempotencyKey: key,
      requestFingerprint: hashCanonicalJson({ projectId: scopedProjectId, request: parsed }),
      request: parsed,
    });

    if (!membership) {
      throw new ForgeOpsError(
        'NOT_FOUND',
        'The project, person, or existing organization role assignment is unavailable.',
      );
    }

    return membership;
  }

  /**
   * Referential integrity check for callers in other modules (e.g. the work
   * service validating a work item's project). Rejects if the project does
   * not belong to the organization, so a work item can never be attached to
   * another tenant's project (invariant 5). Tenant-safe and policy-free for
   * the same reasons as {@link DirectoryService.assertPeopleInOrganization}.
   */
  async assertProjectInOrganization(organizationId: string, projectId: string): Promise<void> {
    const exists = await this.store.projectExistsInOrganization(organizationId, projectId);

    if (!exists) {
      throw new ForgeOpsError('NOT_FOUND', 'The referenced project is unavailable.', {
        projectId,
      });
    }
  }

  /**
   * Fine-grained downstream authorization helper. It returns a boolean only:
   * foreign, missing, and unassigned identifiers are indistinguishable.
   */
  async projectMembershipHasAnyRole(
    organizationId: string,
    projectId: string,
    personId: string,
    roleKeys: readonly string[],
  ): Promise<boolean> {
    if (roleKeys.length === 0) return false;
    return this.store.projectMembershipHasAnyRole(organizationId, projectId, personId, roleKeys);
  }

  private authorizeMutation(principal: AuthenticatedPrincipal, action: PolicyAction): void {
    this.policy.authorize({
      principal,
      action,
      resource: { organizationId: principal.organizationId },
    });
  }

  private requireIdempotencyKey(key: string): string {
    const parsed = ProgramMutationIdempotencyKeySchema.safeParse(key);
    if (!parsed.success) {
      throw new ForgeOpsError(
        'MISSING_REQUIRED_INPUT',
        'BUILD-01 mutations require an Idempotency-Key between 8 and 200 safe characters.',
      );
    }
    return parsed.data;
  }

  private requireUuid(value: string, label: string): string {
    const parsed = ProjectMembershipCreateRequestSchema.shape.personId.safeParse(value);
    if (!parsed.success) {
      throw new ForgeOpsError('BAD_REQUEST', `${label} must be a UUID.`);
    }
    return parsed.data;
  }
}
