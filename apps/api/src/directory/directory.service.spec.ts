// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthenticatedPrincipal, RoleAssignment } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import { DirectoryService } from './directory.service';
import type { DirectoryStore } from './directory.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: '0190f000-0000-7000-8000-000000000020',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Alex Admin',
  email: 'alex.admin@synthetic.invalid',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
  expiresAt: '2026-07-24T13:00:00.000Z',
};
const request = {
  personId: '0190f000-0000-7000-8000-000000000021',
  roleId: '0190f000-0000-7000-8000-000000000030',
};

function makeStore(): DirectoryStore {
  return {
    snapshot: vi.fn().mockResolvedValue({
      sites: [],
      people: [],
      roles: [],
    }),
    peopleByIds: vi.fn().mockResolvedValue([]),
    assignRole: vi.fn(),
    personIdsInOrganization: vi.fn().mockResolvedValue(new Set<string>()),
  };
}

function makeService(store: DirectoryStore): DirectoryService {
  return new DirectoryService(store, new PolicyService(DEFAULT_POLICY_ENGINE));
}

describe('M0.2: role assignment works', () => {
  it('passes organization, actor, and session scope to the directory store', async () => {
    const store = makeStore();
    const assignment: RoleAssignment = {
      id: '0190f000-0000-7000-8000-000000000050',
      organizationId,
      personId: request.personId,
      roleId: request.roleId,
      assignedByPersonId: principal.personId,
      assignedAt: '2026-07-24T00:00:00.000Z',
    };
    vi.mocked(store.assignRole).mockResolvedValue(assignment);
    const service = makeService(store);

    await expect(service.assignRole(principal, request)).resolves.toEqual(assignment);
    expect(store.assignRole).toHaveBeenCalledWith({
      organizationId,
      assignedByPersonId: principal.personId,
      actorSessionId: principal.sessionId,
      ...request,
    });
  });

  it('audit remediation: refuses to grant a directory role to the granting administrator', async () => {
    // The endpoint check says this principal may assign roles. It cannot see who
    // receives one, and a directory role is durable authority over every object
    // in the organization — so granting one to oneself mints approval,
    // verification or closure authority at will, and the separation of duties on
    // work items would be reading roles that were self-issued. This is D-0028
    // one layer up, and worse: a party slot is one item, a role is all of them.
    const store = makeStore();
    const service = makeService(store);

    const rejection = await service
      .assignRole(principal, { ...request, personId: principal.personId })
      .catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(ForgeOpsError);
    expect((rejection as ForgeOpsError).code).toBe('ASSIGNMENT_NOT_AUTHORIZED');
    expect((rejection as ForgeOpsError).details?.['reason']).toBe('role-self-assignment');
    // Refused before the write, not after it.
    expect(store.assignRole).not.toHaveBeenCalled();
  });

  it('fails closed when either scoped directory record is unavailable', async () => {
    const store = makeStore();
    vi.mocked(store.assignRole).mockResolvedValue(null);
    const service = makeService(store);

    await expect(service.assignRole(principal, request)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reads only the authenticated organization snapshot', async () => {
    const store = makeStore();
    const service = makeService(store);

    await expect(service.snapshot(principal)).resolves.toEqual({
      sites: [],
      people: [],
      roles: [],
    });
    expect(store.snapshot).toHaveBeenCalledWith(organizationId);
  });
});

describe('M0.3: service-layer authorization goes through the policy service', () => {
  it('denies an assignment without the administering role before touching the store', async () => {
    const store = makeStore();
    const service = makeService(store);

    await expect(
      service.assignRole({ ...principal, roleKeys: ['ENGINEER'] }, request),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.assignRole).not.toHaveBeenCalled();
  });

  it('denies every directory operation when the policy service is down', async () => {
    const store = makeStore();
    const service = new DirectoryService(
      store,
      new PolicyService(() => {
        throw new Error('policy backend unreachable');
      }),
    );

    await expect(service.snapshot(principal)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.assignRole(principal, request)).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.snapshot).not.toHaveBeenCalled();
    expect(store.assignRole).not.toHaveBeenCalled();
  });
});

describe('M1.1 (fix D-0014): organization-scoped person reference checks', () => {
  const a = '0190f000-0000-7000-8000-0000000000a1';
  const b = '0190f000-0000-7000-8000-0000000000a2';

  it('resolves when every referenced person belongs to the organization', async () => {
    const store = makeStore();
    store.personIdsInOrganization = vi.fn().mockResolvedValue(new Set([a, b]));
    const service = makeService(store);

    await expect(
      service.assertPeopleInOrganization(organizationId, [a, b]),
    ).resolves.toBeUndefined();
    expect(store.personIdsInOrganization).toHaveBeenCalledWith(organizationId, [a, b]);
  });

  it('rejects with NOT_FOUND when any referenced person is missing or foreign', async () => {
    const store = makeStore();
    store.personIdsInOrganization = vi.fn().mockResolvedValue(new Set([a]));
    const service = makeService(store);

    const error = await service.assertPeopleInOrganization(organizationId, [a, b]).catch((e) => e);
    expect((error as ForgeOpsError).code).toBe('NOT_FOUND');
    expect((error as ForgeOpsError).details).toMatchObject({ missing: [b] });
  });

  it('short-circuits an empty reference set without touching the store', async () => {
    const store = makeStore();
    store.personIdsInOrganization = vi.fn();
    const service = makeService(store);

    await expect(service.assertPeopleInOrganization(organizationId, [])).resolves.toBeUndefined();
    expect(store.personIdsInOrganization).not.toHaveBeenCalled();
  });
});

describe('M2.5: bounded directory trace reads', () => {
  it('deduplicates person IDs before the organization-scoped store read', async () => {
    const store = makeStore();
    vi.mocked(store.peopleByIds).mockResolvedValue([
      { id: principal.personId, displayName: principal.displayName },
    ]);
    const service = makeService(store);

    await expect(
      service.peopleByIds(principal, [principal.personId, principal.personId]),
    ).resolves.toEqual([{ id: principal.personId, displayName: principal.displayName }]);
    expect(store.peopleByIds).toHaveBeenCalledWith(organizationId, [principal.personId]);
  });

  it('rejects more than 500 person IDs before reading the directory', async () => {
    const store = makeStore();
    const service = makeService(store);

    await expect(
      service.peopleByIds(
        principal,
        Array.from({ length: 501 }, (_, index) => `person-${index}`),
      ),
    ).rejects.toMatchObject({ code: 'TRACE_LIMIT_EXCEEDED' });
    expect(store.peopleByIds).not.toHaveBeenCalled();
  });
});
