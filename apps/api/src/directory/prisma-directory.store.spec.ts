// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { PrismaService } from '../infrastructure/database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PrismaDirectoryStore } from './prisma-directory.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const siteId = '0190f000-0000-7000-8000-000000000010';
const personId = '0190f000-0000-7000-8000-000000000020';
const roleId = '0190f000-0000-7000-8000-000000000036';
const assignmentId = '0190f000-0000-7000-8000-000000000050';
const sessionId = '0190f000-0000-7000-8000-000000000060';
const eventId = '0190f000-0000-7000-8000-000000000070';
const timestamp = new Date('2026-07-24T12:00:00.000Z');

function makePrisma() {
  const site = {
    findMany: vi.fn(),
  };
  const person = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
  };
  const role = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
  };
  const transactionRoleAssignment = {
    upsert: vi.fn(),
  };
  const transactionActivityEvent = {
    create: vi.fn(),
  };
  const transaction = {
    roleAssignment: transactionRoleAssignment,
    activityEvent: transactionActivityEvent,
  };
  const $transaction = vi.fn(async (operation: (value: typeof transaction) => Promise<unknown>) =>
    operation(transaction),
  );

  return {
    prisma: {
      site,
      person,
      role,
      $transaction,
    } as unknown as PrismaService,
    site,
    person,
    role,
    transactionRoleAssignment,
    transactionActivityEvent,
    $transaction,
  };
}

function makeStore(database: ReturnType<typeof makePrisma>): PrismaDirectoryStore {
  return new PrismaDirectoryStore(
    database.prisma,
    new AuditService(
      () => timestamp,
      () => eventId,
    ),
  );
}

describe('Prisma directory store', () => {
  it('reads only requested people in organization scope', async () => {
    const database = makePrisma();
    const store = makeStore(database);
    database.person.findMany.mockResolvedValue([{ id: personId, displayName: 'Alex Admin' }]);

    await expect(store.peopleByIds(organizationId, [personId, personId])).resolves.toEqual([
      { id: personId, displayName: 'Alex Admin' },
    ]);
    expect(database.person.findMany).toHaveBeenCalledWith({
      where: { organizationId, id: { in: [personId] } },
      select: { id: true, displayName: true },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    });
  });

  it('maps an organization-scoped directory snapshot', async () => {
    const database = makePrisma();
    const store = makeStore(database);
    database.site.findMany.mockResolvedValue([
      {
        id: siteId,
        organizationId,
        name: 'Synthetic North Works',
        address: {
          country: 'US',
        },
        timezone: 'America/Chicago',
        operatingCalendar: {
          weekdays: [1, 2, 3, 4, 5],
        },
        securityClassification: null,
        status: 'ACTIVE',
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ]);
    database.person.findMany.mockResolvedValue([
      {
        id: personId,
        organizationId,
        displayName: 'Alex Admin',
        email: 'alex.admin@synthetic.invalid',
        title: 'Document controller',
        department: 'Operations',
        managerPersonId: null,
        siteId,
        status: 'ACTIVE',
        skillsAndQualifications: {
          skills: ['synthetic-review'],
        },
        availabilityRules: {},
        exportControlEligibility: null,
        roleAssignments: [
          {
            role: {
              key: 'DOCUMENT_CONTROLLER_ADMIN',
            },
          },
        ],
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ]);
    database.role.findMany.mockResolvedValue([
      {
        id: roleId,
        organizationId,
        key: 'DOCUMENT_CONTROLLER_ADMIN',
        name: 'Document controller or administrator',
        description: 'Administers directory permissions and controlled-record configuration.',
        active: true,
        system: true,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ]);

    await expect(store.snapshot(organizationId)).resolves.toEqual({
      sites: [
        expect.objectContaining({
          id: siteId,
          organizationId,
          createdAt: timestamp.toISOString(),
        }),
      ],
      people: [
        expect.objectContaining({
          id: personId,
          organizationId,
          roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
        }),
      ],
      roles: [
        expect.objectContaining({
          id: roleId,
          organizationId,
          key: 'DOCUMENT_CONTROLLER_ADMIN',
        }),
      ],
    });
  });

  it('rejects cross-scope or inactive assignment targets', async () => {
    const database = makePrisma();
    const store = makeStore(database);

    database.person.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: personId });
    database.role.findFirst.mockResolvedValueOnce({ id: roleId }).mockResolvedValueOnce(null);

    await expect(
      store.assignRole({
        organizationId,
        personId,
        roleId,
        assignedByPersonId: personId,
        actorSessionId: sessionId,
      }),
    ).resolves.toBeNull();
    await expect(
      store.assignRole({
        organizationId,
        personId,
        roleId,
        assignedByPersonId: personId,
        actorSessionId: sessionId,
      }),
    ).resolves.toBeNull();
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it('M0.2: role assignment works — upserts a valid assignment in organization scope', async () => {
    const database = makePrisma();
    const store = makeStore(database);
    database.person.findFirst.mockResolvedValue({ id: personId });
    database.role.findFirst.mockResolvedValue({ id: roleId });
    database.transactionRoleAssignment.upsert.mockResolvedValue({
      id: assignmentId,
      organizationId,
      personId,
      roleId,
      assignedByPersonId: personId,
      assignedAt: timestamp,
    });

    await expect(
      store.assignRole({
        organizationId,
        personId,
        roleId,
        assignedByPersonId: personId,
        actorSessionId: sessionId,
      }),
    ).resolves.toEqual({
      id: assignmentId,
      organizationId,
      personId,
      roleId,
      assignedByPersonId: personId,
      assignedAt: timestamp.toISOString(),
    });
    expect(database.transactionRoleAssignment.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_personId_roleId: {
            organizationId,
            personId,
            roleId,
          },
        },
        create: expect.objectContaining({
          organizationId,
          personId,
          roleId,
          assignedByPersonId: personId,
        }),
      }),
    );
  });

  it('M0.3: the permission change and its ActivityEvent share one transaction', async () => {
    const database = makePrisma();
    const store = makeStore(database);
    database.person.findFirst.mockResolvedValue({ id: personId });
    database.role.findFirst.mockResolvedValue({ id: roleId });
    database.transactionRoleAssignment.upsert.mockResolvedValue({
      id: assignmentId,
      organizationId,
      personId,
      roleId,
      assignedByPersonId: personId,
      assignedAt: timestamp,
    });

    await store.assignRole({
      organizationId,
      personId,
      roleId,
      assignedByPersonId: personId,
      actorSessionId: sessionId,
    });

    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(database.transactionActivityEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: eventId,
        organizationId,
        actorPersonId: personId,
        actorSessionId: sessionId,
        action: 'directory.role_assignment.assign',
        objectType: 'RoleAssignment',
        objectId: assignmentId,
        occurredAt: timestamp,
      }),
    });
  });
});
