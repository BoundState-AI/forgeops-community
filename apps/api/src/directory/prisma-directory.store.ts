// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import {
  DirectorySnapshotSchema,
  RoleAssignmentSchema,
  RoleKeySchema,
  type DirectorySnapshot,
  type RoleAssignment,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../infrastructure/database/prisma.service';
import type { AssignRoleInput, DirectoryStore } from './directory.store';

type DirectoryPrisma = Pick<
  PrismaService,
  '$transaction' | 'person' | 'role' | 'roleAssignment' | 'site'
>;

@Injectable()
export class PrismaDirectoryStore implements DirectoryStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: DirectoryPrisma,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  async personIdsInOrganization(
    organizationId: string,
    personIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const rows = await this.prisma.person.findMany({
      where: { organizationId, id: { in: [...new Set(personIds)] } },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }

  async peopleByIds(
    organizationId: string,
    personIds: readonly string[],
  ): Promise<Array<{ id: string; displayName: string }>> {
    return this.prisma.person.findMany({
      where: { organizationId, id: { in: [...new Set(personIds)] } },
      select: { id: true, displayName: true },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
  }

  async snapshot(organizationId: string): Promise<DirectorySnapshot> {
    const [sites, people, roles] = await Promise.all([
      this.prisma.site.findMany({
        where: {
          organizationId,
        },
        orderBy: {
          name: 'asc',
        },
      }),
      this.prisma.person.findMany({
        where: {
          organizationId,
        },
        include: {
          roleAssignments: {
            where: {
              organizationId,
              role: {
                active: true,
              },
            },
            include: {
              role: true,
            },
          },
        },
        orderBy: {
          displayName: 'asc',
        },
      }),
      this.prisma.role.findMany({
        where: {
          organizationId,
        },
        orderBy: {
          name: 'asc',
        },
      }),
    ]);

    return DirectorySnapshotSchema.parse({
      sites: sites.map((site) => ({
        id: site.id,
        organizationId: site.organizationId,
        name: site.name,
        address: site.address,
        timezone: site.timezone,
        operatingCalendar: site.operatingCalendar,
        securityClassification: site.securityClassification,
        status: site.status,
        createdAt: site.createdAt.toISOString(),
        updatedAt: site.updatedAt.toISOString(),
      })),
      people: people.map((person) => ({
        id: person.id,
        organizationId: person.organizationId,
        displayName: person.displayName,
        email: person.email,
        title: person.title,
        department: person.department,
        managerPersonId: person.managerPersonId,
        siteId: person.siteId,
        status: person.status,
        skillsAndQualifications: person.skillsAndQualifications,
        availabilityRules: person.availabilityRules,
        exportControlEligibility: person.exportControlEligibility,
        roleKeys: RoleKeySchema.array().parse(person.roleAssignments.map(({ role }) => role.key)),
        createdAt: person.createdAt.toISOString(),
        updatedAt: person.updatedAt.toISOString(),
      })),
      roles: roles.map((role) => ({
        id: role.id,
        organizationId: role.organizationId,
        key: role.key,
        name: role.name,
        description: role.description,
        active: role.active,
        system: role.system,
        createdAt: role.createdAt.toISOString(),
        updatedAt: role.updatedAt.toISOString(),
      })),
    });
  }

  async assignRole(input: AssignRoleInput): Promise<RoleAssignment | null> {
    const [person, role] = await Promise.all([
      this.prisma.person.findFirst({
        where: {
          id: input.personId,
          organizationId: input.organizationId,
          status: 'ACTIVE',
        },
        select: {
          id: true,
        },
      }),
      this.prisma.role.findFirst({
        where: {
          id: input.roleId,
          organizationId: input.organizationId,
          active: true,
        },
        select: {
          id: true,
        },
      }),
    ]);

    if (!person || !role) {
      return null;
    }

    // Invariant 1: the permission change and its ActivityEvent commit or
    // roll back together.
    const assignment = await this.prisma.$transaction(async (transaction) => {
      const upserted = await transaction.roleAssignment.upsert({
        where: {
          organizationId_personId_roleId: {
            organizationId: input.organizationId,
            personId: person.id,
            roleId: role.id,
          },
        },
        create: {
          id: uuidv7(),
          organizationId: input.organizationId,
          personId: person.id,
          roleId: role.id,
          assignedByPersonId: input.assignedByPersonId,
        },
        update: {
          assignedByPersonId: input.assignedByPersonId,
        },
      });

      await this.audit.record(transaction, {
        organizationId: input.organizationId,
        actorPersonId: input.assignedByPersonId,
        actorSessionId: input.actorSessionId,
        action: 'directory.role_assignment.assign',
        objectType: 'RoleAssignment',
        objectId: upserted.id,
        summary: 'Role assignment recorded for a directory person.',
        details: {
          personId: upserted.personId,
          roleId: upserted.roleId,
          assignedByPersonId: upserted.assignedByPersonId,
        },
      });

      return upserted;
    });

    return RoleAssignmentSchema.parse({
      id: assignment.id,
      organizationId: assignment.organizationId,
      personId: assignment.personId,
      roleId: assignment.roleId,
      assignedByPersonId: assignment.assignedByPersonId,
      assignedAt: assignment.assignedAt.toISOString(),
    });
  }
}
