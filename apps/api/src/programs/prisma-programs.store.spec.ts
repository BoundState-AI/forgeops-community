// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { PrismaProgramsStore } from './prisma-programs.store';
import type {
  CreateProgramInput,
  CreateProjectInput,
  CreateProjectMembershipInput,
} from './programs.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const actorPersonId = '0190f000-0000-7000-8000-000000000026';
const actorSessionId = '0190f000-0000-7000-8000-000000000060';
const programId = '0190f000-0000-7000-8000-000000000080';
const projectId = '0190f000-0000-7000-8000-000000000090';
const membershipId = '0190f000-0000-7000-8000-000000000091';
const personId = '0190f000-0000-7000-8000-000000000021';
const roleId = '0190f000-0000-7000-8000-000000000030';
const now = new Date('2026-08-30T12:00:00.000Z');

const programRow = {
  id: programId,
  organizationId,
  name: 'Synthetic program',
  description: 'Fictional setup.',
  status: 'ACTIVE' as const,
  createdAt: now,
  updatedAt: now,
};

const projectRow = {
  id: projectId,
  organizationId,
  programId,
  name: 'Synthetic project',
  description: 'Fictional setup.',
  status: 'ACTIVE' as const,
  leadPersonId: null,
  customerReference: null,
  contractReference: null,
  governanceClassification: 'UNKNOWN' as const,
  createdAt: now,
  updatedAt: now,
};

const membershipRow = {
  id: membershipId,
  organizationId,
  projectId,
  personId,
  roleId,
  assignedByPersonId: actorPersonId,
  assignedAt: now,
};
const creatorMembershipRow = {
  ...membershipRow,
  personId: actorPersonId,
  roleId: '0190f000-0000-7000-8000-000000000035',
};

function programInput(): CreateProgramInput {
  return {
    organizationId,
    actorPersonId,
    actorSessionId,
    programId,
    idempotencyKey: 'build01:program:0001',
    requestFingerprint: 'a'.repeat(64),
    request: { name: programRow.name, description: programRow.description },
  };
}

function projectInput(): CreateProjectInput {
  return {
    organizationId,
    actorPersonId,
    actorSessionId,
    programId,
    projectId,
    creatorMembershipId: membershipId,
    idempotencyKey: 'build01:project:0001',
    requestFingerprint: 'b'.repeat(64),
    request: {
      name: projectRow.name,
      description: projectRow.description,
      leadPersonId: null,
      customerReference: null,
      contractReference: null,
      governanceClassification: 'UNKNOWN',
    },
  };
}

function membershipInput(): CreateProjectMembershipInput {
  return {
    organizationId,
    actorPersonId,
    actorSessionId,
    projectId,
    membershipId,
    idempotencyKey: 'build01:membership:0001',
    requestFingerprint: 'c'.repeat(64),
    request: { personId, roleId },
  };
}

function commandHarness(options?: { existing?: unknown; queryRows?: unknown[][] }) {
  const transaction = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn(),
    activityEvent: { create: vi.fn() },
    idempotencyRecord: {
      findFirst: vi.fn().mockResolvedValue(options?.existing ?? null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    program: {
      create: vi.fn().mockResolvedValue(programRow),
      findFirst: vi.fn().mockResolvedValue(programRow),
    },
  };
  for (const rows of options?.queryRows ?? []) transaction.$queryRaw.mockResolvedValueOnce(rows);
  const prisma = {
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
    ),
  } as unknown as PrismaService;
  const audit = { record: vi.fn().mockResolvedValue({}) } as unknown as AuditService;
  return { store: new PrismaProgramsStore(prisma, audit), prisma, transaction, audit };
}

describe('BUILD-01 Prisma programs store', () => {
  it('commits program, audit, and idempotency completion through one transaction', async () => {
    const { store, transaction, audit } = commandHarness();

    await expect(store.createProgram(programInput())).resolves.toMatchObject({
      id: programId,
      organizationId,
      name: programRow.name,
    });

    expect(transaction.program.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ id: programId, organizationId, status: 'ACTIVE' }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        organizationId,
        actorPersonId,
        actorSessionId,
        action: 'programs.program.create',
        objectId: programId,
      }),
    );
    expect(transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }),
    );
  });

  it('replays the original result without a second mutation or audit', async () => {
    const { store, transaction, audit } = commandHarness({
      existing: {
        requestFingerprint: 'a'.repeat(64),
        status: 'COMPLETED',
        resultRef: programId,
      },
    });

    await expect(store.createProgram(programInput())).resolves.toMatchObject({ id: programId });
    expect(transaction.program.findFirst).toHaveBeenCalledWith({
      where: { id: programId, organizationId },
    });
    expect(transaction.program.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('fails closed for incomplete or orphaned idempotency records', async () => {
    const incomplete = commandHarness({
      existing: {
        requestFingerprint: 'a'.repeat(64),
        status: 'IN_FLIGHT',
        resultRef: null,
      },
    });
    await expect(incomplete.store.createProgram(programInput())).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });

    const orphaned = commandHarness({
      existing: {
        requestFingerprint: 'a'.repeat(64),
        status: 'COMPLETED',
        resultRef: programId,
      },
    });
    orphaned.transaction.program.findFirst.mockResolvedValueOnce(null);
    await expect(orphaned.store.createProgram(programInput())).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('refuses an idempotency key reused with another fingerprint', async () => {
    const { store, transaction } = commandHarness({
      existing: {
        requestFingerprint: 'different',
        status: 'COMPLETED',
        resultRef: programId,
      },
    });

    await expect(store.createProgram(programInput())).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    expect(transaction.program.create).not.toHaveBeenCalled();
  });

  it('maps a unique program-name collision to a typed conflict', async () => {
    const { store, transaction } = commandHarness();
    transaction.program.create.mockRejectedValueOnce({ code: 'P2002' });

    await expect(store.createProgram(programInput())).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A program with that name already exists.',
    });
  });

  it('does not relabel an unrelated persistence failure as a uniqueness conflict', async () => {
    const { store, transaction } = commandHarness();
    const failure = new Error('database unavailable');
    transaction.program.create.mockRejectedValueOnce(failure);

    await expect(store.createProgram(programInput())).rejects.toBe(failure);
  });

  it('creates project context and audit atomically without exposing reference values in audit', async () => {
    const { store, transaction, audit } = commandHarness({
      queryRows: [[projectRow], [creatorMembershipRow]],
    });

    await expect(store.createProject(projectInput())).resolves.toMatchObject({
      id: projectId,
      customerReference: null,
      contractReference: null,
      governanceClassification: 'UNKNOWN',
      memberships: [{ id: membershipId, personId: actorPersonId }],
    });
    const projectInsertSql = transaction.$queryRaw.mock.calls[0]?.[0] as { strings: string[] };
    expect(projectInsertSql.strings.join('')).toContain('"updated_at"');
    expect(projectInsertSql.strings.join('')).toContain('CURRENT_TIMESTAMP');
    expect(projectInsertSql.strings.join('')).toContain('::"project_governance_classification"');
    expect(projectInsertSql.strings.join('')).toContain('::"directory_record_status"');
    expect(audit.record).toHaveBeenNthCalledWith(
      1,
      transaction,
      expect.objectContaining({
        action: 'programs.project.create',
        details: expect.objectContaining({
          customerReferencePresent: false,
          contractReferencePresent: false,
        }),
      }),
    );
    const details = vi.mocked(audit.record).mock.calls[0]?.[1]?.details;
    expect(details).not.toHaveProperty('customerReference');
    expect(details).not.toHaveProperty('contractReference');
    expect(audit.record).toHaveBeenNthCalledWith(
      2,
      transaction,
      expect.objectContaining({
        action: 'programs.project_membership.assign',
        objectId: membershipId,
        details: expect.objectContaining({ bootstrap: true }),
      }),
    );
    const bootstrapSql = transaction.$queryRaw.mock.calls[1]?.[0] as { strings: string[] };
    expect(bootstrapSql.strings.join('')).toContain('JOIN "people" AS creator');
    expect(bootstrapSql.strings.join('')).toContain('creator."status" = \'ACTIVE\'');
    expect(bootstrapSql.strings.join('')).toContain('::"directory_record_status"');
  });

  it('conceals a missing or cross-tenant program or lead as one unavailable result', async () => {
    const { store, transaction, audit } = commandHarness({ queryRows: [[]] });

    await expect(store.createProject(projectInput())).resolves.toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('rolls back creation when the creator no longer holds organization PPM authority', async () => {
    const { store, transaction, audit } = commandHarness({ queryRows: [[projectRow], []] });

    await expect(store.createProject(projectInput())).rejects.toMatchObject({
      code: 'ASSIGNMENT_NOT_AUTHORIZED',
    });
    expect(audit.record).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('replays a project with its original governance context and memberships', async () => {
    const { store, transaction, audit } = commandHarness({
      existing: {
        requestFingerprint: 'b'.repeat(64),
        status: 'COMPLETED',
        resultRef: projectId,
      },
      queryRows: [[projectRow], [creatorMembershipRow]],
    });

    await expect(store.createProject(projectInput())).resolves.toMatchObject({
      id: projectId,
      governanceClassification: 'UNKNOWN',
      memberships: [{ id: membershipId, personId: actorPersonId }],
    });
    expect(transaction.idempotencyRecord.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();

    const orphaned = commandHarness({
      existing: {
        requestFingerprint: 'b'.repeat(64),
        status: 'COMPLETED',
        resultRef: projectId,
      },
      queryRows: [[]],
    });
    await expect(orphaned.store.createProject(projectInput())).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('maps a unique project-name collision to a typed conflict', async () => {
    const { store, transaction } = commandHarness();
    transaction.$queryRaw.mockRejectedValueOnce({ meta: { code: '23505' } });

    await expect(store.createProject(projectInput())).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A project with that name already exists in the selected program.',
    });
  });

  it('scopes only an existing role assignment and audits only a newly inserted membership', async () => {
    const { store, transaction, audit } = commandHarness({
      queryRows: [[{ projectExists: true, actorAuthorized: true }], [membershipRow]],
    });

    await expect(store.createProjectMembership(membershipInput())).resolves.toMatchObject({
      id: membershipId,
      projectId,
      personId,
      roleId,
    });
    expect(audit.record).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        action: 'programs.project_membership.assign',
        details: { projectId, personId, roleId },
      }),
    );
    const administrationSql = transaction.$queryRaw.mock.calls[0]?.[0] as { strings: string[] };
    expect(administrationSql.strings.join('')).toContain('JOIN "people" AS actor');
    expect(administrationSql.strings.join('')).toContain('actor."status" = \'ACTIVE\'');
    expect(administrationSql.strings.join('')).toContain(
      'JOIN "role_assignments" AS organization_assignment',
    );
  });

  it('conceals revoked project-scoped PPM authority inside the mutation transaction', async () => {
    const { store, transaction, audit } = commandHarness({
      queryRows: [[{ projectExists: true, actorAuthorized: false }]],
    });

    await expect(store.createProjectMembership(membershipInput())).resolves.toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('conceals a project removed between service authorization and the transaction', async () => {
    const { store, transaction, audit } = commandHarness({
      queryRows: [[]],
    });

    await expect(store.createProjectMembership(membershipInput())).resolves.toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('returns conflict for a natural duplicate submitted under a different idempotency key', async () => {
    const { store, transaction, audit } = commandHarness({
      queryRows: [[{ projectExists: true, actorAuthorized: true }]],
    });
    transaction.$queryRaw.mockRejectedValueOnce({ code: '23505' });

    await expect(store.createProjectMembership(membershipInput())).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'That project membership already exists.',
    });
    expect(audit.record).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('conceals an unavailable target person, role, or organization assignment', async () => {
    const { store, transaction, audit } = commandHarness({
      queryRows: [[{ projectExists: true, actorAuthorized: true }], []],
    });

    await expect(store.createProjectMembership(membershipInput())).resolves.toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
    expect(transaction.idempotencyRecord.update).not.toHaveBeenCalled();
  });

  it('replays a membership by tenant-scoped result id without reauthorizing or auditing', async () => {
    const { store, transaction, audit } = commandHarness({
      existing: {
        requestFingerprint: 'c'.repeat(64),
        status: 'COMPLETED',
        resultRef: membershipId,
      },
      queryRows: [[{ projectExists: true, actorAuthorized: true }], [membershipRow]],
    });

    await expect(store.createProjectMembership(membershipInput())).resolves.toMatchObject({
      id: membershipId,
      projectId,
    });
    expect(transaction.$queryRaw).toHaveBeenCalledTimes(2);
    expect(audit.record).not.toHaveBeenCalled();

    const orphaned = commandHarness({
      existing: {
        requestFingerprint: 'c'.repeat(64),
        status: 'COMPLETED',
        resultRef: membershipId,
      },
      queryRows: [[{ projectExists: true, actorAuthorized: true }], []],
    });
    await expect(orphaned.store.createProjectMembership(membershipInput())).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    const revoked = commandHarness({
      existing: {
        requestFingerprint: 'c'.repeat(64),
        status: 'COMPLETED',
        resultRef: membershipId,
      },
      queryRows: [[{ projectExists: true, actorAuthorized: false }]],
    });
    await expect(revoked.store.createProjectMembership(membershipInput())).resolves.toBeNull();
    expect(revoked.transaction.idempotencyRecord.findFirst).not.toHaveBeenCalled();
  });

  it('returns false without enumeration from the downstream membership role probe', async () => {
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ present: true }])
        .mockResolvedValueOnce([{ present: false }])
        .mockResolvedValueOnce([]),
    } as unknown as PrismaService;
    const store = new PrismaProgramsStore(prisma, { record: vi.fn() } as unknown as AuditService);

    await expect(
      store.projectMembershipHasAnyRole(organizationId, projectId, personId, ['ENGINEER']),
    ).resolves.toBe(true);
    await expect(
      store.projectMembershipHasAnyRole(organizationId, projectId, personId, ['QUALITY']),
    ).resolves.toBe(false);
    await expect(
      store.projectMembershipHasAnyRole(organizationId, projectId, personId, ['PLANNER']),
    ).resolves.toBe(false);
    await expect(
      store.projectMembershipHasAnyRole(organizationId, projectId, personId, []),
    ).resolves.toBe(false);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
    const roleProbeSql = vi.mocked(prisma.$queryRaw).mock.calls[0]?.[0] as { strings: string[] };
    expect(roleProbeSql.strings.join('')).toContain('JOIN "people" AS person');
    expect(roleProbeSql.strings.join('')).toContain('person."status" = \'ACTIVE\'');
    expect(roleProbeSql.strings.join('')).toContain(
      'JOIN "role_assignments" AS organization_assignment',
    );
  });

  it('reads the legacy portfolio and checks project ownership through tenant-scoped Prisma queries', async () => {
    const prisma = {
      program: {
        findMany: vi.fn().mockResolvedValue([{ ...programRow, projects: [{ ...projectRow }] }]),
      },
      project: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: projectId }).mockResolvedValueOnce(null),
      },
    } as unknown as PrismaService;
    const store = new PrismaProgramsStore(prisma, { record: vi.fn() } as unknown as AuditService);

    await expect(store.portfolio(organizationId)).resolves.toMatchObject({
      programs: [{ id: programId, projects: [{ id: projectId }] }],
    });
    await expect(store.projectExistsInOrganization(organizationId, projectId)).resolves.toBe(true);
    await expect(store.projectExistsInOrganization(organizationId, projectId)).resolves.toBe(false);
  });

  it('builds the setup portfolio from tenant-scoped project context and memberships', async () => {
    const transaction = {
      program: {
        findMany: vi.fn().mockResolvedValue([{ ...programRow, projects: [{ ...projectRow }] }]),
      },
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: projectId,
            customerReference: null,
            contractReference: null,
            governanceClassification: 'UNKNOWN',
          },
        ])
        .mockResolvedValueOnce([membershipRow]),
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    } as unknown as PrismaService;
    const store = new PrismaProgramsStore(prisma, { record: vi.fn() } as unknown as AuditService);

    await expect(store.setupPortfolio(organizationId)).resolves.toMatchObject({
      programs: [
        {
          id: programId,
          projects: [
            {
              id: projectId,
              governanceClassification: 'UNKNOWN',
              memberships: [{ id: membershipId, personId, roleId }],
            },
          ],
        },
      ],
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
  });

  it('supports existing projects with no invented memberships and fails closed on a missing context', async () => {
    const transaction = {
      program: {
        findMany: vi.fn().mockResolvedValue([{ ...programRow, projects: [{ ...projectRow }] }]),
      },
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: projectId,
            customerReference: null,
            contractReference: null,
            governanceClassification: 'UNKNOWN',
          },
        ])
        .mockResolvedValueOnce([]),
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    } as unknown as PrismaService;
    const store = new PrismaProgramsStore(prisma, { record: vi.fn() } as unknown as AuditService);

    await expect(store.setupPortfolio(organizationId)).resolves.toMatchObject({
      programs: [{ projects: [{ id: projectId, memberships: [] }] }],
    });

    transaction.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(store.setupPortfolio(organizationId)).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});
