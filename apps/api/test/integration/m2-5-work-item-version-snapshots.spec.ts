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
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import type { EvidenceGatePort } from '../../src/work/evidence-gate.port';
import { WorkService } from '../../src/work/work.service';
import { deleteWorkItemsForTest } from './work-item-test-cleanup';

let prisma: PrismaService;
let work: WorkService;
let createdWorkItemId: string | null = null;

const engineer = SYNTHETIC_ROLE_PEOPLE.ENGINEER;
const principal: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: engineer.personId,
  sessionId: randomUUID(),
  displayName: engineer.displayName,
  email: engineer.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

beforeAll(() => {
  prisma = new PrismaService();
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  work = new WorkService(
    new PrismaWorkStore(prisma, audit),
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
    {
      snapshot: async () => ({
        requiredEvidenceAndPassingVerification: false,
        verificationRetractable: false,
      }),
    } satisfies EvidenceGatePort,
  );
});

afterAll(async () => {
  if (createdWorkItemId) {
    await deleteWorkItemsForTest(prisma, { id: createdWorkItemId });
  }
  await prisma.$disconnect();
});

describe('M2.5 follow-up: WorkItem version snapshot authority', () => {
  it('captures every committed version and blocks same-version historical rewrites', async () => {
    const originalTitle = `Snapshot authority ${randomUUID().slice(0, 8)}`;
    const created = await work.create(principal, {
      title: originalTitle,
      description: 'Synthetic historical snapshot contract.',
      type: 'TASK',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterUrgency: 'P3',
    });
    createdWorkItemId = created.id;
    const updated = await work.update(principal, created.id, {
      expectedVersion: created.version,
      title: `${originalTitle} revised`,
    });

    await expect(
      prisma.workItemVersionSnapshot.findMany({
        where: { organizationId: principal.organizationId, workItemId: created.id },
        orderBy: { version: 'asc' },
        select: { version: true, title: true },
      }),
    ).resolves.toEqual([
      { version: created.version, title: originalTitle },
      { version: updated.version, title: `${originalTitle} revised` },
    ]);

    await expect(
      prisma.workItem.update({
        where: { id: created.id },
        data: { title: 'Forbidden same-version rewrite' },
      }),
    ).rejects.toThrow(/cannot be reused with different traceability content/i);

    await expect(
      prisma.$executeRaw`
        UPDATE "work_item_version_snapshots"
           SET "title" = 'Forbidden snapshot rewrite'
         WHERE "organization_id" = ${principal.organizationId}::uuid
           AND "work_item_id" = ${created.id}::uuid
           AND "version" = ${created.version}
      `,
    ).rejects.toThrow(/append-only/i);
  });
});
