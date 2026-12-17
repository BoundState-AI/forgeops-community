// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  ProgramPortfolioSchema,
  ProgramSchema,
  ProgramSetupPortfolioSchema,
  ProjectMembershipSchema,
  ProjectSetupSchema,
  type Program,
  type ProgramPortfolio,
  type ProgramSetupPortfolio,
  type ProjectMembership,
  type ProjectSetup,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { ForgeOpsError } from '../common/http/forgeops-error';
import { Prisma, PrismaService } from '../infrastructure/database/prisma.service';
import type {
  CreateProgramInput,
  CreateProjectInput,
  CreateProjectMembershipInput,
  ProgramsStore,
} from './programs.store';

type TransactionClient = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

interface ProjectContextRow {
  id: string;
  customerReference: string | null;
  contractReference: string | null;
  governanceClassification: 'SYNTHETIC' | 'UNKNOWN';
}

interface ProjectRow extends ProjectContextRow {
  organizationId: string;
  programId: string;
  name: string;
  description: string;
  status: 'ACTIVE' | 'INACTIVE';
  leadPersonId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MembershipRow {
  id: string;
  organizationId: string;
  projectId: string;
  personId: string;
  roleId: string;
  assignedByPersonId: string;
  assignedAt: Date;
}

interface MembershipAdministrationStateRow {
  projectExists: boolean;
  actorAuthorized: boolean;
}

interface IdempotentResult<T> {
  resultRef: string;
  value: T;
}

class UnavailableReferenceError extends Error {}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; meta?: { code?: unknown } };
  return (
    candidate.code === 'P2002' || candidate.code === '23505' || candidate.meta?.code === '23505'
  );
}

@Injectable()
export class PrismaProgramsStore implements ProgramsStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async portfolio(organizationId: string): Promise<ProgramPortfolio> {
    return this.readPortfolio(this.prisma, organizationId);
  }

  private async readPortfolio(
    reader: Pick<PrismaService, 'program'>,
    organizationId: string,
  ): Promise<ProgramPortfolio> {
    const programs = await reader.program.findMany({
      where: {
        organizationId,
      },
      include: {
        projects: {
          where: {
            organizationId,
          },
          orderBy: {
            name: 'asc',
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
    });

    return ProgramPortfolioSchema.parse({
      programs: programs.map((program) => ({
        id: program.id,
        organizationId: program.organizationId,
        name: program.name,
        description: program.description,
        status: program.status,
        createdAt: program.createdAt.toISOString(),
        updatedAt: program.updatedAt.toISOString(),
        projects: program.projects.map((project) => ({
          id: project.id,
          organizationId: project.organizationId,
          programId: project.programId,
          name: project.name,
          description: project.description,
          status: project.status,
          leadPersonId: project.leadPersonId,
          createdAt: project.createdAt.toISOString(),
          updatedAt: project.updatedAt.toISOString(),
        })),
      })),
    });
  }

  async projectExistsInOrganization(organizationId: string, projectId: string): Promise<boolean> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: { id: true },
    });

    return project !== null;
  }

  async setupPortfolio(organizationId: string): Promise<ProgramSetupPortfolio> {
    return this.prisma.$transaction(
      async (transaction) => {
        const [portfolio, contexts, membershipRows] = await Promise.all([
          this.readPortfolio(transaction, organizationId),
          transaction.$queryRaw<ProjectContextRow[]>(Prisma.sql`
        SELECT
          "project_id" AS "id",
          "customer_reference" AS "customerReference",
          "contract_reference" AS "contractReference",
          "governance_classification"::text AS "governanceClassification"
        FROM "projects"
        WHERE "organization_id" = ${organizationId}::uuid
          `),
          transaction.$queryRaw<MembershipRow[]>(Prisma.sql`
        SELECT
          "project_membership_id" AS "id",
          "organization_id" AS "organizationId",
          "project_id" AS "projectId",
          "person_id" AS "personId",
          "role_id" AS "roleId",
          "assigned_by_person_id" AS "assignedByPersonId",
          "assigned_at" AS "assignedAt"
        FROM "project_memberships"
        WHERE "organization_id" = ${organizationId}::uuid
        ORDER BY "assigned_at" ASC, "project_membership_id" ASC
          `),
        ]);

        const contextByProject = new Map(contexts.map((context) => [context.id, context]));
        const membershipsByProject = new Map<string, ProjectMembership[]>();
        for (const row of membershipRows) {
          const membership = mapMembership(row);
          const current = membershipsByProject.get(row.projectId) ?? [];
          current.push(membership);
          membershipsByProject.set(row.projectId, current);
        }

        return ProgramSetupPortfolioSchema.parse({
          programs: portfolio.programs.map((program) => ({
            ...program,
            projects: program.projects.map((project) => {
              const context = contextByProject.get(project.id);
              if (!context) {
                throw new ForgeOpsError(
                  'INTERNAL',
                  'A project is missing its BUILD-01 governance projection.',
                );
              }
              return {
                ...project,
                customerReference: context.customerReference,
                contractReference: context.contractReference,
                governanceClassification: context.governanceClassification,
                memberships: membershipsByProject.get(project.id) ?? [],
              };
            }),
          })),
        });
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async createProgram(input: CreateProgramInput): Promise<Program> {
    try {
      return await this.withIdempotency(
        input,
        'build.program.create',
        async (transaction) => {
          const row = await transaction.program.create({
            data: {
              id: input.programId,
              organizationId: input.organizationId,
              name: input.request.name,
              description: input.request.description,
              status: 'ACTIVE',
            },
          });

          await this.audit.record(transaction, {
            organizationId: input.organizationId,
            actorPersonId: input.actorPersonId,
            actorSessionId: input.actorSessionId,
            action: 'programs.program.create',
            objectType: 'Program',
            objectId: row.id,
            summary: 'Created a program.',
            details: { status: row.status },
          });

          return { resultRef: row.id, value: mapProgram(row) };
        },
        async (transaction, id) => {
          const row = await transaction.program.findFirst({
            where: { id, organizationId: input.organizationId },
          });
          return row ? mapProgram(row) : null;
        },
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ForgeOpsError('CONFLICT', 'A program with that name already exists.');
      }
      throw error;
    }
  }

  async createProject(input: CreateProjectInput): Promise<ProjectSetup | null> {
    try {
      return await this.withIdempotency(
        input,
        'build.project.create',
        async (transaction) => {
          const rows = await transaction.$queryRaw<ProjectRow[]>(Prisma.sql`
            INSERT INTO "projects" (
              "project_id",
              "organization_id",
              "program_id",
              "name",
              "description",
              "lead_person_id",
              "customer_reference",
              "contract_reference",
              "governance_classification",
              "updated_at"
            )
            SELECT
              ${input.projectId}::uuid,
              ${input.organizationId}::uuid,
              ${input.programId}::uuid,
              ${input.request.name},
              ${input.request.description},
              ${input.request.leadPersonId}::uuid,
              ${input.request.customerReference},
              ${input.request.contractReference},
              ${input.request.governanceClassification}::"project_governance_classification",
              CURRENT_TIMESTAMP
            FROM "programs" AS program
            WHERE program."organization_id" = ${input.organizationId}::uuid
              AND program."program_id" = ${input.programId}::uuid
              AND (
                ${input.request.leadPersonId}::uuid IS NULL
                OR EXISTS (
                  SELECT 1
                  FROM "people" AS person
                  WHERE person."organization_id" = ${input.organizationId}::uuid
                    AND person."person_id" = ${input.request.leadPersonId}::uuid
                    AND person."status" = 'ACTIVE'::"directory_record_status"
                )
              )
            RETURNING
              "project_id" AS "id",
              "organization_id" AS "organizationId",
              "program_id" AS "programId",
              "name",
              "description",
              "status"::text AS "status",
              "lead_person_id" AS "leadPersonId",
              "customer_reference" AS "customerReference",
              "contract_reference" AS "contractReference",
              "governance_classification"::text AS "governanceClassification",
              "created_at" AS "createdAt",
              "updated_at" AS "updatedAt"
          `);
          const row = rows[0];
          if (!row) throw new UnavailableReferenceError();

          // Bootstrap project-scoped authority from authority the creator
          // already holds at organization scope. A stale principal cannot
          // create a project and thereby preserve authority it has lost.
          const creatorMembershipRows = await transaction.$queryRaw<MembershipRow[]>(Prisma.sql`
            INSERT INTO "project_memberships" (
              "project_membership_id",
              "organization_id",
              "project_id",
              "person_id",
              "role_id",
              "assigned_by_person_id"
            )
            SELECT
              ${input.creatorMembershipId}::uuid,
              ${input.organizationId}::uuid,
              ${row.id}::uuid,
              ${input.actorPersonId}::uuid,
              role."role_id",
              ${input.actorPersonId}::uuid
            FROM "roles" AS role
            JOIN "role_assignments" AS organization_assignment
              ON organization_assignment."organization_id" = role."organization_id"
             AND organization_assignment."role_id" = role."role_id"
             AND organization_assignment."person_id" = ${input.actorPersonId}::uuid
            JOIN "people" AS creator
              ON creator."organization_id" = role."organization_id"
             AND creator."person_id" = organization_assignment."person_id"
             AND creator."status" = 'ACTIVE'::"directory_record_status"
            WHERE role."organization_id" = ${input.organizationId}::uuid
              AND role."key" = 'PROGRAM_PROJECT_MANAGER'
              AND role."active" = true
            RETURNING
              "project_membership_id" AS "id",
              "organization_id" AS "organizationId",
              "project_id" AS "projectId",
              "person_id" AS "personId",
              "role_id" AS "roleId",
              "assigned_by_person_id" AS "assignedByPersonId",
              "assigned_at" AS "assignedAt"
          `);
          const creatorMembership = creatorMembershipRows[0];
          if (!creatorMembership) {
            throw new ForgeOpsError(
              'ASSIGNMENT_NOT_AUTHORIZED',
              'The creating principal no longer holds the program or project manager role.',
            );
          }

          await this.audit.record(transaction, {
            organizationId: input.organizationId,
            actorPersonId: input.actorPersonId,
            actorSessionId: input.actorSessionId,
            action: 'programs.project.create',
            objectType: 'Project',
            objectId: row.id,
            summary: 'Created a project with initial governance context.',
            details: {
              programId: row.programId,
              leadPersonId: row.leadPersonId,
              governanceClassification: row.governanceClassification,
              customerReferencePresent: row.customerReference !== null,
              contractReferencePresent: row.contractReference !== null,
            },
          });

          await this.audit.record(transaction, {
            organizationId: input.organizationId,
            actorPersonId: input.actorPersonId,
            actorSessionId: input.actorSessionId,
            action: 'programs.project_membership.assign',
            objectType: 'ProjectMembership',
            objectId: creatorMembership.id,
            summary: 'Scoped the creating program or project manager to the new project.',
            details: {
              projectId: creatorMembership.projectId,
              personId: creatorMembership.personId,
              roleId: creatorMembership.roleId,
              bootstrap: true,
            },
          });

          return {
            resultRef: row.id,
            value: mapProject(row, [mapMembership(creatorMembership)]),
          };
        },
        (transaction, id) => this.loadProject(transaction, input.organizationId, id),
      );
    } catch (error) {
      if (error instanceof UnavailableReferenceError) return null;
      if (isUniqueViolation(error)) {
        throw new ForgeOpsError(
          'CONFLICT',
          'A project with that name already exists in the selected program.',
        );
      }
      throw error;
    }
  }

  async createProjectMembership(
    input: CreateProjectMembershipInput,
  ): Promise<ProjectMembership | null> {
    try {
      return await this.withIdempotency(
        input,
        'build.project_membership.assign',
        async (transaction) => {
          const rows = await transaction.$queryRaw<MembershipRow[]>(Prisma.sql`
            INSERT INTO "project_memberships" (
              "project_membership_id",
              "organization_id",
              "project_id",
              "person_id",
              "role_id",
              "assigned_by_person_id"
            )
            SELECT
              ${input.membershipId}::uuid,
              ${input.organizationId}::uuid,
              project."project_id",
              person."person_id",
              role."role_id",
              ${input.actorPersonId}::uuid
            FROM "projects" AS project
            JOIN "people" AS person
              ON person."organization_id" = project."organization_id"
             AND person."person_id" = ${input.request.personId}::uuid
             AND person."status" = 'ACTIVE'::"directory_record_status"
            JOIN "roles" AS role
              ON role."organization_id" = project."organization_id"
             AND role."role_id" = ${input.request.roleId}::uuid
             AND role."active" = true
            JOIN "role_assignments" AS organization_assignment
              ON organization_assignment."organization_id" = project."organization_id"
             AND organization_assignment."person_id" = person."person_id"
             AND organization_assignment."role_id" = role."role_id"
            WHERE project."organization_id" = ${input.organizationId}::uuid
              AND project."project_id" = ${input.projectId}::uuid
            RETURNING
              "project_membership_id" AS "id",
              "organization_id" AS "organizationId",
              "project_id" AS "projectId",
              "person_id" AS "personId",
              "role_id" AS "roleId",
              "assigned_by_person_id" AS "assignedByPersonId",
              "assigned_at" AS "assignedAt"
          `);

          const row = rows[0];
          if (!row) throw new UnavailableReferenceError();

          await this.audit.record(transaction, {
            organizationId: input.organizationId,
            actorPersonId: input.actorPersonId,
            actorSessionId: input.actorSessionId,
            action: 'programs.project_membership.assign',
            objectType: 'ProjectMembership',
            objectId: row.id,
            summary: 'Scoped an existing organization role to a project member.',
            details: {
              projectId: row.projectId,
              personId: row.personId,
              roleId: row.roleId,
            },
          });

          return { resultRef: row.id, value: mapMembership(row) };
        },
        async (transaction, id) => {
          const row = await this.loadMembershipById(transaction, input.organizationId, id);
          return row ? mapMembership(row) : null;
        },
        async (transaction) => {
          const administrationState = await this.loadMembershipAdministrationState(
            transaction,
            input.organizationId,
            input.projectId,
            input.actorPersonId,
          );
          if (!administrationState.projectExists || !administrationState.actorAuthorized) {
            throw new UnavailableReferenceError();
          }
        },
      );
    } catch (error) {
      if (error instanceof UnavailableReferenceError) return null;
      if (isUniqueViolation(error)) {
        throw new ForgeOpsError('CONFLICT', 'That project membership already exists.');
      }
      throw error;
    }
  }

  async projectMembershipHasAnyRole(
    organizationId: string,
    projectId: string,
    personId: string,
    roleKeys: readonly string[],
  ): Promise<boolean> {
    if (roleKeys.length === 0) return false;
    const rows = await this.prisma.$queryRaw<Array<{ present: boolean }>>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM "project_memberships" AS membership
        JOIN "people" AS person
          ON person."organization_id" = membership."organization_id"
         AND person."person_id" = membership."person_id"
         AND person."status" = 'ACTIVE'::"directory_record_status"
        JOIN "role_assignments" AS organization_assignment
          ON organization_assignment."organization_id" = membership."organization_id"
         AND organization_assignment."person_id" = membership."person_id"
         AND organization_assignment."role_id" = membership."role_id"
        JOIN "roles" AS role
          ON role."organization_id" = membership."organization_id"
         AND role."role_id" = membership."role_id"
         AND role."active" = true
        WHERE membership."organization_id" = ${organizationId}::uuid
          AND membership."project_id" = ${projectId}::uuid
          AND membership."person_id" = ${personId}::uuid
          AND role."key" IN (${Prisma.join(roleKeys)})
      ) AS "present"
    `);
    return rows[0]?.present === true;
  }

  private async withIdempotency<T>(
    input: {
      organizationId: string;
      idempotencyKey: string;
      requestFingerprint: string;
    },
    scope: string,
    execute: (transaction: TransactionClient) => Promise<IdempotentResult<T>>,
    load: (transaction: TransactionClient, resultRef: string) => Promise<T | null>,
    guard?: (transaction: TransactionClient) => Promise<void>,
  ): Promise<T> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.organizationId}:${scope}:${input.idempotencyKey}`}, 0))`,
      );
      await guard?.(transaction);
      const existing = await transaction.idempotencyRecord.findFirst({
        where: {
          organizationId: input.organizationId,
          scope,
          key: input.idempotencyKey,
        },
      });

      if (existing) {
        if (existing.requestFingerprint !== input.requestFingerprint) {
          throw new ForgeOpsError(
            'IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was already used for a different BUILD-01 command.',
          );
        }
        if (existing.status !== 'COMPLETED' || !existing.resultRef) {
          throw new ForgeOpsError(
            'VERSION_CONFLICT',
            'The idempotent BUILD-01 command is incomplete.',
          );
        }
        const replay = await load(transaction, existing.resultRef);
        if (!replay) {
          throw new ForgeOpsError(
            'INTERNAL',
            'The idempotency record no longer resolves to its original result.',
          );
        }
        return replay;
      }

      await transaction.idempotencyRecord.create({
        data: {
          id: uuidv7(),
          organizationId: input.organizationId,
          scope,
          key: input.idempotencyKey,
          requestFingerprint: input.requestFingerprint,
          status: 'IN_FLIGHT',
        },
      });
      const result = await execute(transaction);
      await transaction.idempotencyRecord.update({
        where: {
          organizationId_scope_key: {
            organizationId: input.organizationId,
            scope,
            key: input.idempotencyKey,
          },
        },
        data: {
          status: 'COMPLETED',
          resultRef: result.resultRef,
          completedAt: new Date(),
        },
      });
      return result.value;
    });
  }

  private async loadProject(
    transaction: TransactionClient,
    organizationId: string,
    projectId: string,
  ): Promise<ProjectSetup | null> {
    const rows = await transaction.$queryRaw<ProjectRow[]>(Prisma.sql`
      SELECT
        "project_id" AS "id",
        "organization_id" AS "organizationId",
        "program_id" AS "programId",
        "name",
        "description",
        "status"::text AS "status",
        "lead_person_id" AS "leadPersonId",
        "customer_reference" AS "customerReference",
        "contract_reference" AS "contractReference",
        "governance_classification"::text AS "governanceClassification",
        "created_at" AS "createdAt",
        "updated_at" AS "updatedAt"
      FROM "projects"
      WHERE "organization_id" = ${organizationId}::uuid
        AND "project_id" = ${projectId}::uuid
    `);
    const row = rows[0];
    if (!row) return null;
    const memberships = await transaction.$queryRaw<MembershipRow[]>(Prisma.sql`
      SELECT
        "project_membership_id" AS "id",
        "organization_id" AS "organizationId",
        "project_id" AS "projectId",
        "person_id" AS "personId",
        "role_id" AS "roleId",
        "assigned_by_person_id" AS "assignedByPersonId",
        "assigned_at" AS "assignedAt"
      FROM "project_memberships"
      WHERE "organization_id" = ${organizationId}::uuid
        AND "project_id" = ${projectId}::uuid
      ORDER BY "assigned_at" ASC, "project_membership_id" ASC
    `);
    return mapProject(row, memberships.map(mapMembership));
  }

  private async loadMembershipAdministrationState(
    transaction: TransactionClient,
    organizationId: string,
    projectId: string,
    actorPersonId: string,
  ): Promise<MembershipAdministrationStateRow> {
    const rows = await transaction.$queryRaw<MembershipAdministrationStateRow[]>(Prisma.sql`
      SELECT
        EXISTS (
          SELECT 1
          FROM "projects" AS project
          WHERE project."organization_id" = ${organizationId}::uuid
            AND project."project_id" = ${projectId}::uuid
        ) AS "projectExists",
        EXISTS (
          SELECT 1
          FROM "project_memberships" AS membership
          JOIN "people" AS actor
            ON actor."organization_id" = membership."organization_id"
           AND actor."person_id" = membership."person_id"
           AND actor."status" = 'ACTIVE'::"directory_record_status"
          JOIN "role_assignments" AS organization_assignment
            ON organization_assignment."organization_id" = membership."organization_id"
           AND organization_assignment."person_id" = membership."person_id"
           AND organization_assignment."role_id" = membership."role_id"
          JOIN "roles" AS role
            ON role."organization_id" = membership."organization_id"
           AND role."role_id" = membership."role_id"
           AND role."active" = true
          WHERE membership."organization_id" = ${organizationId}::uuid
            AND membership."project_id" = ${projectId}::uuid
            AND membership."person_id" = ${actorPersonId}::uuid
            AND role."key" = 'PROGRAM_PROJECT_MANAGER'
        ) AS "actorAuthorized"
    `);
    return rows[0] ?? { projectExists: false, actorAuthorized: false };
  }

  private async loadMembershipById(
    transaction: TransactionClient,
    organizationId: string,
    membershipId: string,
  ): Promise<MembershipRow | null> {
    const rows = await transaction.$queryRaw<MembershipRow[]>(Prisma.sql`
      SELECT
        "project_membership_id" AS "id",
        "organization_id" AS "organizationId",
        "project_id" AS "projectId",
        "person_id" AS "personId",
        "role_id" AS "roleId",
        "assigned_by_person_id" AS "assignedByPersonId",
        "assigned_at" AS "assignedAt"
      FROM "project_memberships"
      WHERE "organization_id" = ${organizationId}::uuid
        AND "project_membership_id" = ${membershipId}::uuid
    `);
    return rows[0] ?? null;
  }
}

function mapProgram(row: {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: Date;
  updatedAt: Date;
}): Program {
  return ProgramSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function mapProject(row: ProjectRow, memberships: ProjectMembership[]): ProjectSetup {
  return ProjectSetupSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    memberships,
  });
}

function mapMembership(row: MembershipRow): ProjectMembership {
  return ProjectMembershipSchema.parse({
    ...row,
    assignedAt: row.assignedAt.toISOString(),
  });
}
