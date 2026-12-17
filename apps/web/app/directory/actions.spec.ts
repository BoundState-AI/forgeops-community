// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirectSignal = new Error('redirect to refreshed directory');

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  createRoleAssignment: vi.fn(),
  redirect: vi.fn(),
  revalidatePath: vi.fn(),
  revokeSession: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('next/headers', () => ({ cookies: mocks.cookies }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('server-only', () => ({}));
vi.mock('../../lib/forgeops-api', async () => {
  const actual = await vi.importActual('../../lib/forgeops-api');

  return {
    ...actual,
    createRoleAssignment: mocks.createRoleAssignment,
    revokeSession: mocks.revokeSession,
  };
});

import { ForgeOpsApiError } from '../../lib/forgeops-api';
import { assignRoleAction, type RoleAssignmentActionState } from './actions';

const personId = '0190f000-0000-7000-8000-000000000021';
const roleId = '0190f000-0000-7000-8000-000000000032';
const idle: RoleAssignmentActionState = { status: 'idle', message: '' };

function assignmentForm(): FormData {
  const form = new FormData();
  form.set('personId', personId);
  form.set('roleId', roleId);
  return form;
}

describe('directory role-assignment action', () => {
  beforeEach(() => {
    mocks.cookies.mockReset();
    mocks.createRoleAssignment.mockReset();
    mocks.redirect.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.revokeSession.mockReset();
    mocks.cookies.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: 'synthetic-session' }),
    });
    mocks.redirect.mockImplementation(() => {
      throw redirectSignal;
    });
  });

  it('redirects to a fresh authoritative directory snapshot after persisting a role assignment', async () => {
    mocks.createRoleAssignment.mockResolvedValue(undefined);

    await expect(assignRoleAction(idle, assignmentForm())).rejects.toBe(redirectSignal);

    expect(mocks.createRoleAssignment).toHaveBeenCalledWith('synthetic-session', personId, roleId);
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/directory');
    expect(mocks.redirect).toHaveBeenCalledWith('/directory?updated=role-assignment');
  });

  it('returns a visible error without redirecting when the assignment is refused', async () => {
    mocks.createRoleAssignment.mockRejectedValue(
      new ForgeOpsApiError(
        403,
        'An administrator cannot grant themselves a role.',
        'ASSIGNMENT_NOT_AUTHORIZED',
      ),
    );

    await expect(assignRoleAction(idle, assignmentForm())).resolves.toEqual({
      status: 'error',
      message: 'An administrator cannot grant themselves a role.',
    });

    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
