// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_ORGANIZATION_ID,
  WorkItemTransitionRequestSchema,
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

const describeM14 = process.env['DATABASE_URL'] ? describe : describe.skip;
const organizationId = SYNTHETIC_ORGANIZATION_ID;
const marker = `m14-${randomUUID().replace(/-/g, '').slice(0, 12)}`;

const engineer: AuthenticatedPrincipal = {
  organizationId,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: randomUUID(),
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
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
  if (prisma) {
    await prisma.$disconnect();
  }
}, 60_000);

async function createSubmitted(label: string) {
  return service.create(engineer, {
    title: `Synthetic M1.4 ${marker} ${label}`,
    description: 'Synthetic M1.4 dependency fixture.',
    type: 'TASK',
    projectId: SYNTHETIC_PROJECT_ID,
    requesterUrgency: 'P3',
    initialState: 'SUBMITTED',
  });
}

async function createPlanned(label: string) {
  const created = await createSubmitted(label);
  const established = await service.update(programManager, created.id, {
    expectedVersion: created.version,
    accountableOwnerPersonId: engineer.personId,
    approverPersonId: functionalManager.personId,
    priority: 'P3',
    targetDate: '2026-10-01T00:00:00.000Z',
    acceptanceCriteria: 'The synthetic dependency fixture is accepted.',
  });
  const triaged = await service.transition(programManager, created.id, {
    to: 'TRIAGED',
    expectedVersion: established.version,
    idempotencyKey: `m14-triage-${created.id}`,
    rationale: 'Synthetic M1.4 fixture triaged.',
  });
  const approved = await service.transition(functionalManager, created.id, {
    to: 'APPROVED',
    expectedVersion: triaged.version,
    idempotencyKey: `m14-approve-${created.id}`,
  });
  return service.transition(programManager, created.id, {
    to: 'PLANNED',
    expectedVersion: approved.version,
    idempotencyKey: `m14-plan-${created.id}`,
  });
}

describeM14('M1.4: typed dependencies reject cycles and gate ready work', () => {
  it('M1.4: cycle insertion is rejected', async () => {
    const first = await createSubmitted('cycle-a');
    const second = await createSubmitted('cycle-b');
    const third = await createSubmitted('cycle-c');

    await service.createDependency(programManager, second.id, {
      predecessorWorkItemId: first.id,
      type: 'FINISH_TO_START',
    });
    await service.createDependency(programManager, third.id, {
      predecessorWorkItemId: second.id,
      type: 'FINISH_TO_START',
    });

    await expect(
      service.createDependency(programManager, first.id, {
        predecessorWorkItemId: third.id,
        type: 'FINISH_TO_START',
      }),
    ).rejects.toMatchObject<Partial<ForgeOpsError>>({ code: 'CONFLICT' });
  });

  it('M1.4: an open predecessor prevents Ready', async () => {
    const predecessor = await createPlanned('open-predecessor');
    const successor = await createPlanned('blocked-successor');

    await service.createDependency(programManager, successor.id, {
      predecessorWorkItemId: predecessor.id,
      type: 'FINISH_TO_START',
    });

    await expect(
      service.transition(programManager, successor.id, {
        to: 'READY',
        expectedVersion: successor.version,
        idempotencyKey: `m14-ready-open-${successor.id}`,
      }),
    ).rejects.toMatchObject<Partial<ForgeOpsError>>({ code: 'TRANSITION_GUARD_FAILED' });
  });

  it('M1.4: a satisfied predecessor permits Ready', async () => {
    const predecessor = await createPlanned('approved-predecessor');
    const successor = await createPlanned('ready-successor');

    const approved = await service.transition(programManager, predecessor.id, {
      to: 'READY',
      expectedVersion: predecessor.version,
      idempotencyKey: `m14-predecessor-ready-${predecessor.id}`,
    });
    expect(approved.state).toBe('READY');

    await service.createDependency(programManager, successor.id, {
      predecessorWorkItemId: predecessor.id,
      type: 'APPROVAL',
    });

    const ready = await service.transition(programManager, successor.id, {
      to: 'READY',
      expectedVersion: successor.version,
      idempotencyKey: `m14-ready-satisfied-${successor.id}`,
    });
    expect(ready.state).toBe('READY');
  });

  it('M1.4: blocked work without a blocker owner is rejected', () => {
    expect(
      WorkItemTransitionRequestSchema.safeParse({
        to: 'BLOCKED',
        expectedVersion: 1,
        idempotencyKey: 'm14-block-without-owner',
        blocker: {
          blockerDescription: 'Synthetic blocker description.',
          expectedResolutionDate: '2026-10-01T00:00:00.000Z',
          blockerImpact: 'Synthetic blocker impact.',
          escalationState: 'NONE',
        },
      }).success,
    ).toBe(false);
  });

  it('M1.4: duplicate and superseded cancellation records a reference', async () => {
    const duplicate = await createSubmitted('duplicate');
    const reference = await createSubmitted('duplicate-reference');

    await service.transition(engineer, duplicate.id, {
      to: 'CANCELLED',
      expectedVersion: duplicate.version,
      idempotencyKey: `m14-cancel-${duplicate.id}`,
      cancellationReason: 'DUPLICATE',
      cancellationReferenceWorkItemId: reference.id,
      rationale: 'Synthetic duplicate cancellation with a recorded reference.',
    });

    const detail = await service.detail(programManager, duplicate.id);
    expect(detail.transitions.at(-1)?.cancellationReferenceWorkItemId).toBe(reference.id);
    const transitionAudit = await prisma.activityEvent.findFirst({
      where: {
        organizationId,
        objectType: 'WorkItem',
        objectId: duplicate.id,
        action: 'work.item.transition',
      },
      orderBy: { occurredAt: 'desc' },
    });
    expect(transitionAudit?.details).toMatchObject({
      cancellationReferenceWorkItemId: reference.id,
    });
  });
});
