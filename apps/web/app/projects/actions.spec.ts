// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirectSignal = new Error('redirect');
const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  cookies: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('next/headers', () => ({ cookies: mocks.cookies }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('server-only', () => ({}));
vi.mock('../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../lib/forgeops-api');
  return { ...actual, apiRequest: mocks.apiRequest };
});

import { ForgeOpsApiError } from '../../lib/forgeops-api';
import { createProgramAction, createProjectAction, createProjectMembershipAction } from './actions';
import { INITIAL_PROJECT_SETUP_ACTION_STATE } from './project-setup-action-state';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const programId = '0190f000-0000-7000-8000-000000000080';
const projectId = '0190f000-0000-7000-8000-000000000090';
const personId = '0190f000-0000-7000-8000-000000000021';
const roleId = '0190f000-0000-7000-8000-000000000030';
const membershipId = '0190f000-0000-7000-8000-000000000091';
const now = '2026-08-30T12:00:00.000Z';

function form(entries: Record<string, string>): FormData {
  const value = new FormData();
  for (const [key, entry] of Object.entries(entries)) value.set(key, entry);
  return value;
}

describe('BUILD-01 project setup server actions', () => {
  beforeEach(() => {
    mocks.apiRequest.mockReset();
    mocks.cookies.mockReset();
    mocks.redirect.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.cookies.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: 'synthetic-session' }),
    });
    mocks.redirect.mockImplementation(() => {
      throw redirectSignal;
    });
  });

  it('creates a program without accepting browser-owned tenant or actor fields', async () => {
    mocks.apiRequest.mockResolvedValue({
      id: programId,
      organizationId,
      name: 'Synthetic program',
      description: 'Fictional setup.',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    await expect(
      createProgramAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          name: 'Synthetic program',
          description: 'Fictional setup.',
          idempotencyKey: 'build01-program-0001',
          organizationId: '0190f000-0000-7000-8000-000000000099',
        }),
      ),
    ).rejects.toBe(redirectSignal);

    expect(mocks.apiRequest).toHaveBeenCalledWith(
      '/programs',
      'synthetic-session',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'build01-program-0001',
        },
        body: JSON.stringify({ name: 'Synthetic program', description: 'Fictional setup.' }),
      }),
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/projects');
    expect(mocks.redirect).toHaveBeenCalledWith('/projects?updated=program');
  });

  it('creates a project with explicit null unknowns and restricted classification', async () => {
    mocks.apiRequest.mockResolvedValue({
      id: projectId,
      organizationId,
      programId,
      name: 'Synthetic project',
      description: 'Fictional setup.',
      status: 'ACTIVE',
      leadPersonId: null,
      customerReference: null,
      contractReference: null,
      governanceClassification: 'UNKNOWN',
      memberships: [],
      createdAt: now,
      updatedAt: now,
    });

    await expect(
      createProjectAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          programId,
          name: 'Synthetic project',
          description: 'Fictional setup.',
          leadPersonId: '',
          customerReference: '',
          contractReference: '',
          governanceClassification: 'UNKNOWN',
          idempotencyKey: 'build01-project-0001',
        }),
      ),
    ).rejects.toBe(redirectSignal);

    const init = mocks.apiRequest.mock.calls[0]?.[2] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      name: 'Synthetic project',
      description: 'Fictional setup.',
      leadPersonId: null,
      customerReference: null,
      contractReference: null,
      governanceClassification: 'UNKNOWN',
    });
    expect(mocks.apiRequest).toHaveBeenCalledWith(
      `/programs/${programId}/projects`,
      'synthetic-session',
      expect.any(Object),
    );
  });

  it('assigns a scoped membership using only project, person, and existing role ids', async () => {
    mocks.apiRequest.mockResolvedValue({
      id: membershipId,
      organizationId,
      projectId,
      personId,
      roleId,
      assignedByPersonId: personId,
      assignedAt: now,
    });

    await expect(
      createProjectMembershipAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          projectId,
          personId,
          roleId,
          idempotencyKey: 'build01-membership-0001',
        }),
      ),
    ).rejects.toBe(redirectSignal);

    const init = mocks.apiRequest.mock.calls[0]?.[2] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({ personId, roleId });
    expect(mocks.apiRequest).toHaveBeenCalledWith(
      `/programs/projects/${projectId}/memberships`,
      'synthetic-session',
      expect.any(Object),
    );
  });

  it('stops malformed forms and expired sessions before the API call', async () => {
    await expect(
      createProgramAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({ name: '', description: '', idempotencyKey: 'short' }),
      ),
    ).resolves.toMatchObject({ status: 'error' });

    await expect(
      createProjectAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({ programId, name: '', idempotencyKey: 'build01-project-0002' }),
      ),
    ).resolves.toMatchObject({ status: 'error' });
    await expect(
      createProjectMembershipAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({ projectId, personId: 'not-a-uuid', roleId, idempotencyKey: 'build01-member-0002' }),
      ),
    ).resolves.toMatchObject({ status: 'error' });

    mocks.cookies.mockResolvedValue({ get: vi.fn().mockReturnValue(undefined) });
    await expect(
      createProgramAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          name: 'Synthetic program',
          description: 'Fictional setup.',
          idempotencyKey: 'build01-program-0004',
        }),
      ),
    ).resolves.toEqual({ status: 'error', message: 'Your session has ended. Sign in again.' });
    await expect(
      createProjectAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          programId,
          name: 'Synthetic project',
          description: 'Fictional setup.',
          leadPersonId: '',
          customerReference: '',
          contractReference: '',
          governanceClassification: 'UNKNOWN',
          idempotencyKey: 'build01-project-0003',
        }),
      ),
    ).resolves.toEqual({ status: 'error', message: 'Your session has ended. Sign in again.' });
    await expect(
      createProjectMembershipAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({ projectId, personId, roleId, idempotencyKey: 'build01-membership-0002' }),
      ),
    ).resolves.toEqual({ status: 'error', message: 'Your session has ended. Sign in again.' });
    expect(mocks.apiRequest).not.toHaveBeenCalled();
  });

  it('renders policy and typed conflict failures without redirecting', async () => {
    mocks.apiRequest.mockRejectedValueOnce(new ForgeOpsApiError(403, 'Forbidden.', 'FORBIDDEN'));
    await expect(
      createProgramAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          name: 'Synthetic program',
          description: 'Fictional setup.',
          idempotencyKey: 'build01-program-0002',
        }),
      ),
    ).resolves.toEqual({
      status: 'error',
      message: 'Your current role cannot administer project setup.',
    });

    mocks.apiRequest.mockRejectedValueOnce(
      new ForgeOpsApiError(409, 'That name is already in use.', 'CONFLICT'),
    );
    await expect(
      createProgramAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          name: 'Synthetic program',
          description: 'Fictional setup.',
          idempotencyKey: 'build01-program-0003',
        }),
      ),
    ).resolves.toEqual({ status: 'error', message: 'That name is already in use.' });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('renders safe fallbacks and every client-action typed validation status', async () => {
    mocks.apiRequest.mockRejectedValueOnce(
      new Error('network detail must not cross the UI boundary'),
    );
    await expect(
      createProjectAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          programId,
          name: 'Synthetic project',
          description: 'Fictional setup.',
          leadPersonId: '',
          customerReference: '',
          contractReference: '',
          governanceClassification: 'UNKNOWN',
          idempotencyKey: 'build01-project-0004',
        }),
      ),
    ).resolves.toEqual({ status: 'error', message: 'The project could not be created.' });

    mocks.apiRequest.mockRejectedValueOnce(
      new ForgeOpsApiError(404, 'That scoped assignment is unavailable.', 'NOT_FOUND'),
    );
    await expect(
      createProjectMembershipAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({ projectId, personId, roleId, idempotencyKey: 'build01-membership-0003' }),
      ),
    ).resolves.toEqual({ status: 'error', message: 'That scoped assignment is unavailable.' });

    for (const status of [400, 422]) {
      mocks.apiRequest.mockRejectedValueOnce(
        new ForgeOpsApiError(status, `Typed ${status} response.`, 'VALIDATION'),
      );
      await expect(
        createProgramAction(
          INITIAL_PROJECT_SETUP_ACTION_STATE,
          form({
            name: 'Synthetic program',
            description: 'Fictional setup.',
            idempotencyKey: `build01-program-${status}`,
          }),
        ),
      ).resolves.toEqual({ status: 'error', message: `Typed ${status} response.` });
    }

    mocks.apiRequest.mockRejectedValueOnce(
      new ForgeOpsApiError(500, 'Private failure.', 'INTERNAL'),
    );
    await expect(
      createProjectMembershipAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({ projectId, personId, roleId, idempotencyKey: 'build01-membership-0004' }),
      ),
    ).resolves.toEqual({
      status: 'error',
      message: 'The project membership could not be assigned.',
    });

    mocks.apiRequest.mockRejectedValueOnce(
      new ForgeOpsApiError(401, 'Session invalid.', 'UNAUTHENTICATED'),
    );
    await expect(
      createProgramAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          name: 'Synthetic program',
          description: 'Fictional setup.',
          idempotencyKey: 'build01-program-4010',
        }),
      ),
    ).resolves.toEqual({ status: 'error', message: 'Your session has ended. Sign in again.' });

    mocks.apiRequest.mockRejectedValueOnce(
      new ForgeOpsApiError(503, 'Private dependency failure.', 'UNAVAILABLE'),
    );
    await expect(
      createProgramAction(
        INITIAL_PROJECT_SETUP_ACTION_STATE,
        form({
          name: 'Synthetic program',
          description: 'Fictional setup.',
          idempotencyKey: 'build01-program-5030',
        }),
      ),
    ).resolves.toEqual({
      status: 'error',
      message: 'Project setup is temporarily unavailable. Try again later.',
    });
  });
});
