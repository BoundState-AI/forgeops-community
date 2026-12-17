// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  WORK_DASHBOARD_RECORD_LIMIT,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import { WorkService } from '../../src/work/work.service';

const describeM15a = process.env['DATABASE_URL'] ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const organizationId = SYNTHETIC_ORGANIZATION_ID;
const marker = `m15a-${randomUUID().replace(/-/g, '').slice(0, 12)}`;

const engineer: AuthenticatedPrincipal = {
  organizationId,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const technician: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId,
  displayName: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email,
  roleKeys: ['TECHNICIAN_OPERATOR'],
};

const programManager: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
  displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
};

const functionalManager: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
  displayName: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.email,
  roleKeys: ['FUNCTIONAL_MANAGER'],
};

const holderPersonId = SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId;

let prisma: PrismaService;
let service: WorkService;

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
  await prisma?.$disconnect();
}, 60_000);

async function createFixture(label: string, targetDate: string) {
  const created = await service.create(engineer, {
    title: `Synthetic M1.5a ${marker} ${label}`,
    description: 'Synthetic M1.5a dashboard fixture.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
    initialState: 'SUBMITTED',
  });

  return service.update(programManager, created.id, {
    expectedVersion: created.version,
    accountableOwnerPersonId: engineer.personId,
    approverPersonId: functionalManager.personId,
    priority: 'P3',
    targetDate,
    acceptanceCriteria: 'The synthetic dashboard fixture is accepted.',
  });
}

async function createPriorityConflictFixture() {
  const first = await service.create(engineer, {
    title: `Synthetic M1.5a conflict alpha ${marker}`,
    description: 'Synthetic M1.5a competing-priority fixture alpha.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P2',
    initialState: 'SUBMITTED',
  });
  const second = await service.create(technician, {
    title: `Synthetic M1.5a conflict beta ${marker}`,
    description: 'Synthetic M1.5a competing-priority fixture beta.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
    initialState: 'SUBMITTED',
  });

  const establishedFirst = await service.update(programManager, first.id, {
    expectedVersion: first.version,
    accountableOwnerPersonId: holderPersonId,
    priority: 'P2',
    acceptanceCriteria: 'Synthetic M1.5a conflict fixture accepted.',
  });
  await service.transition(programManager, first.id, {
    to: 'TRIAGED',
    expectedVersion: establishedFirst.version,
    idempotencyKey: `m15a-conflict-first-${first.id}`,
    rationale: 'Synthetic M1.5a conflict fixture triaged.',
  });

  const establishedSecond = await service.update(programManager, second.id, {
    expectedVersion: second.version,
    accountableOwnerPersonId: holderPersonId,
    priority: 'P3',
    acceptanceCriteria: 'Synthetic M1.5a conflict fixture accepted.',
  });
  await service.transition(programManager, second.id, {
    to: 'TRIAGED',
    expectedVersion: establishedSecond.version,
    idempotencyKey: `m15a-conflict-second-${second.id}`,
    rationale: 'Synthetic M1.5a conflict fixture triaged.',
  });

  return { first, second };
}

describeM15a('M1.5a: dashboards are bounded, tenant-scoped, and drillable', () => {
  it('M1.5a: personal dashboard numbers have record drill-downs', async () => {
    const fixture = await createFixture('drilldown', '2026-08-12T00:00:00.000Z');
    const dashboard = await service.personalDashboard(engineer);
    const assigned = dashboard.metrics.find((metric) => metric.key === 'ASSIGNED_WORK');

    expect(assigned?.records.some((record) => record.id === fixture.id)).toBe(true);
    expect(assigned?.records.every((record) => record.organizationId === organizationId)).toBe(
      true,
    );
  });

  it('M1.5a: manager dashboard refuses a non-manager principal', async () => {
    await expect(service.managerDashboard(engineer)).rejects.toThrow();
  });

  it('M1.5a: manager dashboard preserves priority-conflict visibility boundaries', async () => {
    const previousManager = await prisma.person.findUniqueOrThrow({
      where: { id: holderPersonId },
      select: { managerPersonId: true },
    });
    await prisma.person.update({
      where: { id: holderPersonId },
      data: { managerPersonId: functionalManager.personId },
    });

    try {
      const { first, second } = await createPriorityConflictFixture();
      const [programManagerDashboard, functionalManagerDashboard] = await Promise.all([
        service.managerDashboard(programManager),
        service.managerDashboard(functionalManager),
      ]);
      const containsFixture = (dashboard: typeof functionalManagerDashboard) =>
        dashboard.priorityConflicts.some((conflict) =>
          [first.id, second.id].every((workItemId) =>
            conflict.items.some((item) => item.workItemId === workItemId),
          ),
        );

      expect(containsFixture(programManagerDashboard)).toBe(false);
      expect(containsFixture(functionalManagerDashboard)).toBe(true);
    } finally {
      await prisma.person.update({
        where: { id: holderPersonId },
        data: { managerPersonId: previousManager.managerPersonId },
      });
    }
  });

  it('M1.5a: dashboard queries remain organization-scoped', async () => {
    const otherOrganization = {
      ...engineer,
      organizationId: '0190f000-0000-7000-8000-000000000002',
    };
    const dashboard = await service.personalDashboard(otherOrganization);

    expect(dashboard.organizationId).toBe(otherOrganization.organizationId);
    expect(dashboard.metrics.every((metric) => metric.records.length === 0)).toBe(true);
    expect(dashboard.priorityConflicts).toEqual([]);
  });

  it('M1.5a: overdue, stalled, and blocked metrics use authoritative fields', async () => {
    const overdue = await createFixture('overdue', '2020-01-01T00:00:00.000Z');
    const planned = await createFixture('blocked', '2030-01-01T00:00:00.000Z');
    const triaged = await service.transition(programManager, planned.id, {
      to: 'TRIAGED',
      expectedVersion: planned.version,
      idempotencyKey: `m15a-triage-${planned.id}`,
    });
    const approved = await service.transition(functionalManager, planned.id, {
      to: 'APPROVED',
      expectedVersion: triaged.version,
      idempotencyKey: `m15a-approve-${planned.id}`,
    });
    const ready = await service.transition(programManager, planned.id, {
      to: 'PLANNED',
      expectedVersion: approved.version,
      idempotencyKey: `m15a-plan-${planned.id}`,
    });
    const blocked = await service.transition(programManager, planned.id, {
      to: 'BLOCKED',
      expectedVersion: ready.version,
      idempotencyKey: `m15a-block-${planned.id}`,
      blocker: {
        blockerDescription: 'Synthetic dashboard blocker.',
        blockerOwnerPersonId: engineer.personId,
        expectedResolutionDate: '2030-02-01T00:00:00.000Z',
        blockerImpact: 'Synthetic dashboard impact.',
        escalationState: 'ESCALATED',
      },
    });
    await prisma.workItem.update({
      where: { id: overdue.id },
      data: { updatedAt: new Date('2020-01-02T00:00:00.000Z') },
    });

    const dashboard = await service.managerDashboard(programManager);
    const metric = (key: string) => dashboard.metrics.find((entry) => entry.key === key);

    expect(metric('OVERDUE_WORK')?.records.some((record) => record.id === overdue.id)).toBe(true);
    expect(metric('STALLED_WORK')?.records.some((record) => record.id === overdue.id)).toBe(true);
    expect(
      dashboard.blockedByCause
        .flatMap((group) => group.records)
        .some((record) => record.id === blocked.id && record.escalationState === 'ESCALATED'),
    ).toBe(true);
  });

  it('M1.5a: dashboard responses stay within the bounded record limit', async () => {
    const dashboard = await service.managerDashboard(programManager);

    for (const metric of dashboard.metrics) {
      expect(metric.records.length).toBeLessThanOrEqual(WORK_DASHBOARD_RECORD_LIMIT);
    }
    for (const group of [
      ...dashboard.workload,
      ...dashboard.priorityDistribution,
      ...dashboard.blockedByCause,
    ]) {
      expect(group.records.length).toBeLessThanOrEqual(WORK_DASHBOARD_RECORD_LIMIT);
    }
  });

  it('M1.5a: group overflow and nullable buckets remain explicit', async () => {
    for (let index = 0; index <= WORK_DASHBOARD_RECORD_LIMIT; index += 1) {
      await service.create(engineer, {
        title: `Synthetic M1.5a overflow ${marker} ${index}`,
        description: 'Synthetic M1.5a overflow fixture.',
        type: 'TASK',
        projectId: SYNTHETIC_PROJECT_ID,
        requesterUrgency: 'P3',
        initialState: 'SUBMITTED',
      });
    }

    const dashboard = await service.managerDashboard(programManager);
    const unassigned = dashboard.workload.find((group) => group.key === 'owner:unassigned');
    const noPriority = dashboard.priorityDistribution.find(
      (group) => group.key === 'priority:unassigned',
    );

    expect(unassigned?.count).toBeGreaterThanOrEqual(WORK_DASHBOARD_RECORD_LIMIT + 1);
    expect(unassigned?.records).toHaveLength(WORK_DASHBOARD_RECORD_LIMIT);
    expect(unassigned?.hasMore).toBe(true);
    expect(noPriority?.count).toBeGreaterThanOrEqual(WORK_DASHBOARD_RECORD_LIMIT + 1);
    expect(noPriority?.hasMore).toBe(true);
  });
});
