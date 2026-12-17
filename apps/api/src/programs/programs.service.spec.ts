// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { ForgeOpsError } from '../common/http/forgeops-error';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { ProgramsService } from './programs.service';
import type { ProgramsStore } from './programs.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: '0190f000-0000-7000-8000-000000000021',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Erin Engineer',
  email: 'erin.engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-07-24T13:00:00.000Z',
};

function makeStore(): ProgramsStore {
  return {
    portfolio: vi.fn().mockResolvedValue({
      programs: [],
    }),
    setupPortfolio: vi.fn().mockResolvedValue({ programs: [] }),
    createProgram: vi.fn(),
    createProject: vi.fn(),
    createProjectMembership: vi.fn(),
    projectMembershipHasAnyRole: vi.fn().mockResolvedValue(false),
    projectExistsInOrganization: vi.fn().mockResolvedValue(true),
  };
}

const allowAllPolicy = () => new PolicyService(() => ({ effect: 'ALLOW' }));

describe('M0.4: the program portfolio reads through policy and organization scope', () => {
  it('returns the portfolio for any authenticated organization member', async () => {
    const store = makeStore();
    const service = new ProgramsService(store, new PolicyService(DEFAULT_POLICY_ENGINE));

    await expect(service.portfolio(principal)).resolves.toEqual({ programs: [] });
    expect(store.portfolio).toHaveBeenCalledWith(organizationId);
  });

  it('returns the BUILD-01 setup projection through the same read policy and tenant scope', async () => {
    const store = makeStore();
    const service = new ProgramsService(store, new PolicyService(DEFAULT_POLICY_ENGINE));

    await expect(service.setupPortfolio(principal)).resolves.toEqual({ programs: [] });
    expect(store.setupPortfolio).toHaveBeenCalledWith(organizationId);
  });

  it('denies the portfolio when the policy service is down', async () => {
    const store = makeStore();
    const service = new ProgramsService(
      store,
      new PolicyService(() => {
        throw new Error('policy backend unreachable');
      }),
    );

    await expect(service.portfolio(principal)).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.portfolio).not.toHaveBeenCalled();
  });
});

describe('M1.1 (fix D-0014): organization-scoped project reference check', () => {
  const projectId = '0190f000-0000-7000-8000-000000000090';

  it('resolves when the project belongs to the organization', async () => {
    const store = makeStore();
    store.projectExistsInOrganization = vi.fn().mockResolvedValue(true);
    const service = new ProgramsService(store, new PolicyService(DEFAULT_POLICY_ENGINE));

    await expect(
      service.assertProjectInOrganization(organizationId, projectId),
    ).resolves.toBeUndefined();
    expect(store.projectExistsInOrganization).toHaveBeenCalledWith(organizationId, projectId);
  });

  it('rejects with NOT_FOUND when the project is missing or in another organization', async () => {
    const store = makeStore();
    store.projectExistsInOrganization = vi.fn().mockResolvedValue(false);
    const service = new ProgramsService(store, new PolicyService(DEFAULT_POLICY_ENGINE));

    const error = await service
      .assertProjectInOrganization(organizationId, projectId)
      .catch((e) => e);
    expect((error as ForgeOpsError).code).toBe('NOT_FOUND');
    expect((error as ForgeOpsError).message).toBe('The referenced project is unavailable.');
    expect((error as ForgeOpsError).details).toEqual({ projectId });
  });
});

describe('BUILD-01: authenticated program and project setup commands', () => {
  const programId = '0190f000-0000-7000-8000-000000000080';
  const projectId = '0190f000-0000-7000-8000-000000000090';
  const personId = '0190f000-0000-7000-8000-000000000021';
  const roleId = '0190f000-0000-7000-8000-000000000030';

  it('derives organization and actor context from the authenticated principal', async () => {
    const store = makeStore();
    store.createProgram = vi.fn().mockImplementation(async (input) => ({
      id: input.programId,
      organizationId: input.organizationId,
      name: input.request.name,
      description: input.request.description,
      status: 'ACTIVE',
      createdAt: '2026-08-30T12:00:00.000Z',
      updatedAt: '2026-08-30T12:00:00.000Z',
    }));
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProgram(
        principal,
        { name: '  Synthetic program  ', description: '  Fictional setup.  ' },
        'build01:program:0001',
      ),
    ).resolves.toMatchObject({ name: 'Synthetic program', organizationId });

    expect(store.createProgram).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        actorPersonId: principal.personId,
        actorSessionId: principal.sessionId,
        idempotencyKey: 'build01:program:0001',
        requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
        request: { name: 'Synthetic program', description: 'Fictional setup.' },
      }),
    );
  });

  it('rejects browser-owned tenant fields and malformed idempotency before persistence', async () => {
    const store = makeStore();
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProgram(
        principal,
        {
          name: 'Synthetic program',
          description: 'Fictional setup.',
          organizationId: '0190f000-0000-7000-8000-000000000099',
        },
        'build01:program:0002',
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      service.createProgram(
        principal,
        { name: 'Synthetic program', description: 'Fictional setup.' },
        'short',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });
    expect(store.createProgram).not.toHaveBeenCalled();
  });

  it('keeps project context explicit and conceals unavailable program or lead references', async () => {
    const store = makeStore();
    store.createProject = vi.fn().mockResolvedValue(null);
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProject(
        principal,
        programId,
        {
          name: 'Synthetic project',
          description: 'Fictional setup.',
          leadPersonId: null,
          customerReference: null,
          contractReference: null,
          governanceClassification: 'UNKNOWN',
        },
        'build01:project:0001',
      ),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The program or selected project lead is unavailable.',
    });
    expect(store.createProject).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        programId,
        request: expect.objectContaining({ governanceClassification: 'UNKNOWN' }),
      }),
    );
  });

  it('returns a created project with its creator bootstrap membership', async () => {
    const store = makeStore();
    store.createProject = vi.fn().mockImplementation(async (input) => ({
      id: input.projectId,
      organizationId,
      programId,
      name: input.request.name,
      description: input.request.description,
      status: 'ACTIVE',
      leadPersonId: null,
      customerReference: 'SYN-CUSTOMER-01',
      contractReference: null,
      governanceClassification: 'SYNTHETIC',
      memberships: [
        {
          id: input.creatorMembershipId,
          organizationId,
          projectId: input.projectId,
          personId: principal.personId,
          roleId,
          assignedByPersonId: principal.personId,
          assignedAt: '2026-08-30T12:00:00.000Z',
        },
      ],
      createdAt: '2026-08-30T12:00:00.000Z',
      updatedAt: '2026-08-30T12:00:00.000Z',
    }));
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProject(
        principal,
        programId,
        {
          name: 'Synthetic project',
          description: 'Fictional setup.',
          leadPersonId: null,
          customerReference: 'SYN-CUSTOMER-01',
          contractReference: null,
          governanceClassification: 'SYNTHETIC',
        },
        'build01:project:0002',
      ),
    ).resolves.toMatchObject({
      organizationId,
      programId,
      governanceClassification: 'SYNTHETIC',
      memberships: [{ personId: principal.personId }],
    });
  });

  it('rejects malformed route identifiers before a scoped mutation', async () => {
    const store = makeStore();
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProject(
        principal,
        'not-a-uuid',
        {
          name: 'Synthetic project',
          description: 'Fictional setup.',
          leadPersonId: null,
          customerReference: null,
          contractReference: null,
          governanceClassification: 'UNKNOWN',
        },
        'build01:project:0003',
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'Program must be a UUID.' });
    expect(store.createProject).not.toHaveBeenCalled();
  });

  it('assigns only person and role identifiers within a server-scoped project', async () => {
    const store = makeStore();
    store.projectMembershipHasAnyRole = vi.fn().mockResolvedValue(true);
    store.createProjectMembership = vi.fn().mockResolvedValue({
      id: '0190f000-0000-7000-8000-000000000091',
      organizationId,
      projectId,
      personId,
      roleId,
      assignedByPersonId: principal.personId,
      assignedAt: '2026-08-30T12:00:00.000Z',
    });
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProjectMembership(
        principal,
        projectId,
        { personId, roleId },
        'build01:membership:0001',
      ),
    ).resolves.toMatchObject({ projectId, personId, roleId });
    expect(store.createProjectMembership).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId,
        actorPersonId: principal.personId,
        projectId,
        request: { personId, roleId },
      }),
    );
  });

  it('conceals a foreign project before project-membership authority evaluation', async () => {
    const store = makeStore();
    store.projectExistsInOrganization = vi.fn().mockResolvedValue(false);
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProjectMembership(
        principal,
        projectId,
        { personId, roleId },
        'build01:membership:0002',
      ),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The project membership target is unavailable.',
    });
    expect(store.projectMembershipHasAnyRole).not.toHaveBeenCalled();
    expect(store.createProjectMembership).not.toHaveBeenCalled();
  });

  it('conceals a same-tenant project from an actor without project-scoped PPM authority', async () => {
    const store = makeStore();
    store.projectMembershipHasAnyRole = vi.fn().mockResolvedValue(false);
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProjectMembership(
        principal,
        projectId,
        { personId, roleId },
        'build01:membership:0003',
      ),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The project membership target is unavailable.',
    });
    expect(store.createProjectMembership).not.toHaveBeenCalled();
  });

  it('conceals a target assignment that becomes unavailable inside persistence', async () => {
    const store = makeStore();
    store.projectMembershipHasAnyRole = vi.fn().mockResolvedValue(true);
    store.createProjectMembership = vi.fn().mockResolvedValue(null);
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.createProjectMembership(
        principal,
        projectId,
        { personId, roleId },
        'build01:membership:0004',
      ),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The project, person, or existing organization role assignment is unavailable.',
    });
  });

  it('fails closed when mutation policy is unavailable', async () => {
    const store = makeStore();
    const service = new ProgramsService(
      store,
      new PolicyService(() => {
        throw new Error('unavailable');
      }),
    );

    await expect(
      service.createProgram(
        principal,
        { name: 'Synthetic program', description: 'Fictional setup.' },
        'build01:program:0003',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.createProgram).not.toHaveBeenCalled();
  });

  it('offers a false-only non-enumerating membership role probe to downstream services', async () => {
    const store = makeStore();
    store.projectMembershipHasAnyRole = vi.fn().mockResolvedValue(false);
    const service = new ProgramsService(store, allowAllPolicy());

    await expect(
      service.projectMembershipHasAnyRole(organizationId, projectId, personId, ['ENGINEER']),
    ).resolves.toBe(false);
    await expect(
      service.projectMembershipHasAnyRole(organizationId, projectId, personId, []),
    ).resolves.toBe(false);
    expect(store.projectMembershipHasAnyRole).toHaveBeenCalledOnce();
  });
});
