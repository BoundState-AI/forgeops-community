// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
  type PriorityClass,
} from '@forgeops/shared';
import { ForbiddenException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { ForgeOpsError } from '../../src/common/http/forgeops-error';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import { WorkService } from '../../src/work/work.service';
import { deleteWorkItemsForTest } from './work-item-test-cleanup';

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const marker = `m13a-${randomUUID().replace(/-/g, '').slice(0, 12)}`;
const createdWorkItemIds: string[] = [];

const engineer: AuthenticatedPrincipal = {
  organizationId,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000000d3',
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const functionalManager: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000000d4',
  displayName: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.email,
  roleKeys: ['FUNCTIONAL_MANAGER'],
};

let prisma: PrismaService;
let service: WorkService;
let sequence = 0;

async function file(requesterUrgency: PriorityClass): Promise<{ id: string; version: number }> {
  sequence += 1;
  const created = await service.create(engineer, {
    title: `Synthetic M1.3a priority fixture ${marker} ${String(sequence)}`,
    description: 'Synthetic M1.3a priority and authority fixture.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency,
    initialState: 'SUBMITTED',
  });

  createdWorkItemIds.push(created.id);

  return created;
}

beforeAll(() => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  service = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
  );
}, 60_000);

afterAll(async () => {
  if (createdWorkItemIds.length > 0) {
    await deleteWorkItemsForTest(prisma, {
      organizationId,
      id: { in: createdWorkItemIds },
    });
  }

  await prisma.$disconnect();
}, 60_000);

describe('M1.3a: requester urgency is a separate, immutable intake fact', () => {
  it('persists a P1 requester statement while approved priority stays unset', async () => {
    const created = await file('P1');
    const row = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });

    expect(row.requesterUrgency).toBe('P1');
    expect(row.priority).toBeNull();

    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: created.id,
        action: 'work.item.create',
      },
      select: { details: true },
    });
    if (!event) {
      throw new Error('The create audit event was not recorded.');
    }

    expect((event.details as Record<string, unknown>)['requesterUrgency']).toBe('P1');
  });

  it('rejects direct Prisma and raw-SQL rewrites, including a non-null to null change', async () => {
    const created = await file('P2');

    await expect(
      prisma.workItem.update({
        where: { id: created.id },
        data: { requesterUrgency: 'P0' },
      }),
    ).rejects.toThrow(/Requester urgency is immutable/i);

    await expect(
      prisma.$executeRaw`
        UPDATE "work_items"
        SET "requester_urgency" = NULL
        WHERE "work_item_id" = ${created.id}::uuid
      `,
    ).rejects.toThrow(/Requester urgency is immutable/i);

    const unchanged = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });
    expect(unchanged.requesterUrgency).toBe('P2');
  });

  it('rejects direct truncation before historical requester urgency can be removed', async () => {
    const created = await file('P1');

    await expect(prisma.$executeRaw`TRUNCATE TABLE "work_items" CASCADE`).rejects.toThrow(
      /Requester urgency is immutable/i,
    );

    const unchanged = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });
    expect(unchanged.requesterUrgency).toBe('P1');
  });

  it('allows a direct priority-only database write without mutating the requester statement', async () => {
    const created = await file('P1');

    await prisma.$executeRaw`
      UPDATE "work_items"
      SET "priority" = ${'P2'}::"priority_class"
      WHERE "work_item_id" = ${created.id}::uuid
    `;

    const row = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.priority).toBe('P2');
    expect(row.requesterUrgency).toBe('P1');
  });
});

describe('M1.3a: P0/P1 changes are tenant-scoped and manager-authorized', () => {
  it('leaves the row and audit history unchanged when an Engineer tries to assign P1', async () => {
    const created = await file('P3');
    const ordinary = await service.update(engineer, created.id, {
      expectedVersion: created.version,
      priority: 'P2',
    });
    const before = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });
    const auditCount = await prisma.activityEvent.count({
      where: { organizationId, objectType: 'WorkItem', objectId: created.id },
    });

    await expect(
      service.update(engineer, created.id, { expectedVersion: ordinary.version, priority: 'P1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const after = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });
    expect(after.priority).toBe('P2');
    expect(after.version).toBe(before.version);
    await expect(
      prisma.activityEvent.count({
        where: { organizationId, objectType: 'WorkItem', objectId: created.id },
      }),
    ).resolves.toBe(auditCount);
  });

  it('lets a Functional Manager assign P1 and records the actor, before/after, and authority facts', async () => {
    const created = await file('P3');
    const ordinary = await service.update(engineer, created.id, {
      expectedVersion: created.version,
      priority: 'P2',
    });

    const updated = await service.update(functionalManager, created.id, {
      expectedVersion: ordinary.version,
      priority: 'P1',
    });

    expect(updated.priority).toBe('P1');
    const event = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: created.id,
        action: 'work.item.update',
      },
      orderBy: { occurredAt: 'desc' },
    });
    if (!event) {
      throw new Error('The priority update audit event was not recorded.');
    }

    expect(event.actorPersonId).toBe(functionalManager.personId);
    expect((event.details as Record<string, unknown>)['priority']).toEqual({
      from: 'P2',
      to: 'P1',
      criticalAuthorization: {
        action: 'work.priority.assign_critical',
        roleKeysAtDecision: ['FUNCTIONAL_MANAGER'],
      },
    });
  });

  it('does not reveal or mutate a work item through a foreign tenant principal', async () => {
    const created = await file('P3');
    const foreignPrincipal: AuthenticatedPrincipal = {
      ...engineer,
      organizationId: randomUUID(),
    };

    const rejection = await service
      .update(foreignPrincipal, created.id, { expectedVersion: created.version, priority: 'P1' })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('NOT_FOUND');

    const row = await prisma.workItem.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.priority).toBeNull();
    expect(row.version).toBe(created.version);
  });
});
