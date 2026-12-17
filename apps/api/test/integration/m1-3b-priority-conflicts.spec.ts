// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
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

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const marker = `m13b-${randomUUID().replace(/-/g, '').slice(0, 12)}`;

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
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.email,
  roleKeys: ['TECHNICIAN_OPERATOR'],
};

const programManager: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.personId,
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER.email,
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
};

const functionalManager: AuthenticatedPrincipal = {
  ...engineer,
  personId: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.personId,
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.FUNCTIONAL_MANAGER.email,
  roleKeys: ['FUNCTIONAL_MANAGER'],
};

const holderFunctionalManager: AuthenticatedPrincipal = {
  ...functionalManager,
  personId: SYNTHETIC_ROLE_PEOPLE.EXECUTIVE.personId,
  displayName: SYNTHETIC_ROLE_PEOPLE.EXECUTIVE.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.EXECUTIVE.email,
};

const holderPersonId = SYNTHETIC_ROLE_PEOPLE.EXECUTIVE.personId;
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
  // Conflict evidence is intentionally immutable and keeps work rows alive;
  // this suite therefore leaves its synthetic history in place rather than
  // bypassing the same delete guard it is proving.
  await prisma.$disconnect();
}, 60_000);

async function filePair(): Promise<
  readonly [{ id: string; version: number }, { id: string; version: number }]
> {
  await prisma.person.update({
    where: { id: holderPersonId },
    data: { managerPersonId: programManager.personId },
  });

  const first = await service.create(engineer, {
    title: `Synthetic M1.3b alpha ${marker}`,
    description: 'Synthetic competing-priority fixture alpha.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P2',
    initialState: 'SUBMITTED',
  });
  const second = await service.create(technician, {
    title: `Synthetic M1.3b beta ${marker}`,
    description: 'Synthetic competing-priority fixture beta.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
    initialState: 'SUBMITTED',
  });
  const establishedFirst = await service.update(programManager, first.id, {
    expectedVersion: first.version,
    accountableOwnerPersonId: holderPersonId,
    priority: 'P2',
    acceptanceCriteria: 'Synthetic fixture accepted.',
  });
  await service.transition(programManager, first.id, {
    to: 'TRIAGED',
    expectedVersion: establishedFirst.version,
    idempotencyKey: `m13b-first-${first.id}`,
    rationale: 'Synthetic fixture triaged.',
  });

  const establishedSecond = await service.update(programManager, second.id, {
    expectedVersion: second.version,
    accountableOwnerPersonId: holderPersonId,
    priority: 'P3',
    acceptanceCriteria: 'Synthetic fixture accepted.',
  });
  await service.transition(programManager, second.id, {
    to: 'TRIAGED',
    expectedVersion: establishedSecond.version,
    idempotencyKey: `m13b-second-${second.id}`,
    rationale: 'Synthetic fixture triaged.',
  });

  return [first, second];
}

describe('M1.3b: competing priorities are detected and routed', () => {
  it('captures both work facts, routes to the holder manager, and audits detection', async () => {
    const [first, second] = await filePair();
    const conflicts = await service.listPriorityConflicts(programManager, {});
    const conflict = conflicts.find((candidate) =>
      [first.id, second.id].every((workItemId) =>
        candidate.items.some((item) => item.workItemId === workItemId),
      ),
    );

    expect(conflict).toBeDefined();
    expect(conflict?.managerPersonId).toBe(programManager.personId);
    expect(conflict?.executionHolderPersonId).toBe(holderPersonId);
    expect(conflict?.items.map((item) => item.workItemId).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    expect(conflict?.items.map((item) => item.priority).sort()).toEqual(['P2', 'P3']);
    expect(conflict?.items.every((item) => item.workItemTitle.startsWith('Synthetic M1.3b'))).toBe(
      true,
    );

    const detection = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        action: 'work.priority_conflict.detect',
        objectId: conflict?.id,
      },
    });
    expect(detection).toBeDefined();
  });

  it('allows only the recorded manager or a Functional Manager to resolve, with versioning', async () => {
    const conflicts = await service.listPriorityConflicts(functionalManager, {});
    const conflict = conflicts.find((candidate) =>
      candidate.items.some((item) => item.workItemTitle.includes(marker)),
    );
    if (!conflict) {
      throw new Error('The conflict fixture was not detected.');
    }

    await expect(
      service.resolvePriorityConflict(engineer, conflict.id, {
        expectedVersion: conflict.version,
        state: 'RESOLVED',
        resolutionCode: 'RESEQUENCED',
        resolutionSummary: 'Synthetic unauthorized resolution attempt.',
      }),
    ).rejects.toMatchObject<Partial<ForgeOpsError>>({ code: 'FORBIDDEN' });

    await expect(
      service.resolvePriorityConflict(holderFunctionalManager, conflict.id, {
        expectedVersion: conflict.version,
        state: 'RESOLVED',
        resolutionCode: 'RESEQUENCED',
        resolutionSummary: 'Synthetic holder self-resolution attempt.',
      }),
    ).rejects.toMatchObject<Partial<ForgeOpsError>>({ code: 'FORBIDDEN' });

    const acknowledged = await service.resolvePriorityConflict(programManager, conflict.id, {
      expectedVersion: conflict.version,
      state: 'ACKNOWLEDGED',
    });
    expect(acknowledged.state).toBe('ACKNOWLEDGED');

    await expect(
      service.resolvePriorityConflict(functionalManager, conflict.id, {
        expectedVersion: conflict.version,
        state: 'RESOLVED',
        resolutionCode: 'RESEQUENCED',
        resolutionSummary: 'Stale synthetic resolution attempt.',
      }),
    ).rejects.toMatchObject<Partial<ForgeOpsError>>({ code: 'VERSION_CONFLICT' });

    const resolved = await service.resolvePriorityConflict(functionalManager, conflict.id, {
      expectedVersion: acknowledged.version,
      state: 'RESOLVED',
      resolutionCode: 'RESEQUENCED',
      resolutionSummary: 'Synthetic manager decision recorded.',
    });
    expect(resolved.state).toBe('RESOLVED');
    expect(resolved.resolvedByPersonId).toBe(functionalManager.personId);

    const resolvedItem = await service.detail(programManager, conflict.items[0].workItemId);
    await service.update(programManager, resolvedItem.workItem.id, {
      expectedVersion: resolvedItem.workItem.version,
      description: 'Synthetic unrelated edit after manager decision.',
    });

    const activeAfterUnrelatedEdit = await service.listPriorityConflicts(functionalManager, {});
    expect(
      activeAfterUnrelatedEdit.some((candidate) =>
        conflict.items.every((item) =>
          candidate.items.some((candidateItem) => candidateItem.workItemId === item.workItemId),
        ),
      ),
    ).toBe(false);
  });

  it('does not expose an unrelated organization member to the conflict', async () => {
    await filePair();
    const conflicts = await service.listPriorityConflicts(functionalManager, {});
    const conflict = conflicts.find((candidate) =>
      candidate.items.some((item) => item.workItemTitle.includes(marker)),
    );
    if (!conflict) {
      throw new Error('The conflict fixture was not detected.');
    }

    const visibleToUnrelatedEngineer = await service.listPriorityConflicts(engineer, {});
    expect(visibleToUnrelatedEngineer.some((candidate) => candidate.id === conflict.id)).toBe(
      false,
    );
  });

  it('auto-clears an active conflict when the competing priority condition disappears', async () => {
    const [, second] = await filePair();
    const before = await service.listPriorityConflicts(functionalManager, {});
    const conflict = before.find((candidate) =>
      candidate.items.some((item) => item.workItemId === second.id),
    );
    if (!conflict) {
      throw new Error('The conflict fixture was not detected.');
    }

    const current = await service.detail(programManager, second.id);
    await service.update(programManager, second.id, {
      expectedVersion: current.workItem.version,
      priority: 'P2',
    });

    const row = await prisma.workPriorityConflict.findUniqueOrThrow({
      where: { id: conflict.id },
    });
    expect(row.state).toBe('AUTO_CLEARED');
    expect(row.resolutionCode).toBe('CONDITION_CLEARED');
  });

  it('refreshes the immutable snapshot when competing evidence changes', async () => {
    const [first, second] = await filePair();
    const before = await service.listPriorityConflicts(functionalManager, {});
    const conflict = before.find((candidate) =>
      [first.id, second.id].every((workItemId) =>
        candidate.items.some((item) => item.workItemId === workItemId),
      ),
    );
    if (!conflict) {
      throw new Error('The conflict fixture was not detected.');
    }

    const current = await service.detail(programManager, second.id);
    await service.update(programManager, second.id, {
      expectedVersion: current.workItem.version,
      priority: 'P4',
      targetDate: '2026-10-01T00:00:00.000Z',
      estimatedEffortHours: 12,
      remainingEffortHours: 8,
    });

    const previous = await prisma.workPriorityConflict.findUniqueOrThrow({
      where: { id: conflict.id },
    });
    expect(previous.state).toBe('AUTO_CLEARED');

    const refreshed = (await service.listPriorityConflicts(functionalManager, {})).find(
      (candidate) =>
        [first.id, second.id].every((workItemId) =>
          candidate.items.some((item) => item.workItemId === workItemId),
        ),
    );
    expect(refreshed).toBeDefined();
    expect(refreshed?.id).not.toBe(conflict.id);
    expect(refreshed?.items.map((item) => item.priority).sort()).toEqual(['P2', 'P4']);
    expect(refreshed?.items.find((item) => item.workItemId === second.id)?.targetDate).toBe(
      '2026-10-01T00:00:00.000Z',
    );
    expect(
      refreshed?.items.find((item) => item.workItemId === second.id)?.estimatedEffortHours,
    ).toBe(12);
    expect(
      refreshed?.items.find((item) => item.workItemId === second.id)?.remainingEffortHours,
    ).toBe(8);
  });

  it('rejects direct conflict lifecycle writes without authority, versioning, and audit', async () => {
    const [first, second] = await filePair();
    const conflicts = await prisma.workPriorityConflict.findMany({
      where: {
        organizationId,
        state: 'OPEN',
        firstWorkItemId: { in: [first.id, second.id] },
        secondWorkItemId: { in: [first.id, second.id] },
      },
    });
    const conflict = conflicts.find(
      (candidate) =>
        [candidate.firstWorkItemId, candidate.secondWorkItemId].sort().join(':') ===
        [first.id, second.id].sort().join(':'),
    );
    if (!conflict) {
      throw new Error('The conflict fixture was not detected.');
    }

    const resolutionData = {
      state: 'RESOLVED' as const,
      resolutionCode: 'RESEQUENCED' as const,
      resolutionSummary: 'Synthetic direct-write attempt.',
      resolvedByPersonId: functionalManager.personId,
      resolvedAt: new Date(),
      acknowledgedAt: new Date(),
      version: conflict.version + 1,
    };

    await expect(
      prisma.workPriorityConflict.update({
        where: { id: conflict.id },
        data: resolutionData,
      }),
    ).rejects.toThrow(/ActivityEvent|same transaction/i);

    await expect(
      prisma.workPriorityConflict.update({
        where: { id: conflict.id },
        data: { ...resolutionData, resolvedByPersonId: holderPersonId },
      }),
    ).rejects.toThrow(/recorded manager|Functional Manager|resolve/i);

    await expect(
      prisma.workPriorityConflict.update({
        where: { id: conflict.id },
        data: { state: 'ACKNOWLEDGED', acknowledgedAt: new Date(), version: conflict.version },
      }),
    ).rejects.toThrow(/version must increment/i);
  });

  it('rejects direct evidence rewrite and parent deletion', async () => {
    const conflicts = await prisma.workPriorityConflict.findMany({
      where: { organizationId, state: 'RESOLVED' },
      include: { items: true },
      take: 1,
    });
    const conflict = conflicts[0];
    const item = conflict?.items[0];
    if (!conflict || !item) {
      throw new Error('The resolved conflict fixture was not found.');
    }

    await expect(
      prisma.workPriorityConflictItem.update({
        where: { id: item.id },
        data: { workItemTitle: 'tampered' },
      }),
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.workPriorityConflictItem.create({
        data: {
          id: randomUUID(),
          organizationId,
          conflictId: conflict.id,
          workItemId: item.workItemId,
          workItemDisplayId: item.workItemDisplayId,
          workItemTitle: item.workItemTitle,
          requesterPersonId: item.requesterPersonId,
          priority: item.priority,
          targetDate: item.targetDate,
          estimatedEffortHours: item.estimatedEffortHours,
          remainingEffortHours: item.remainingEffortHours,
        },
      }),
    ).rejects.toThrow(/exactly two|evidence/i);

    const unrelated = await service.create(engineer, {
      title: `Synthetic M1.3b unrelated ${marker}`,
      description: 'Synthetic unrelated evidence fixture.',
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P4',
      initialState: 'DRAFT',
    });
    await expect(
      prisma.workPriorityConflictItem.create({
        data: {
          id: randomUUID(),
          organizationId,
          conflictId: conflict.id,
          workItemId: unrelated.id,
          workItemDisplayId: unrelated.displayId,
          workItemTitle: unrelated.title,
          requesterPersonId: unrelated.requesterPersonId,
          priority: 'P4',
          targetDate: null,
          estimatedEffortHours: null,
          remainingEffortHours: null,
        },
      }),
    ).rejects.toThrow(/parent pair|evidence/i);

    await expect(
      prisma.workPriorityConflict.delete({ where: { id: conflict.id } }),
    ).rejects.toThrow(/cannot be deleted|restrict/i);
  });
});
