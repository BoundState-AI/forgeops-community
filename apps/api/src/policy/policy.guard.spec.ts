// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_POLICY_ENGINE, PolicyService } from './policy.service';
import { PolicyGuard } from './policy.guard';

const principal: AuthenticatedPrincipal = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  personId: '0190f000-0000-7000-8000-000000000020',
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: 'Alex Admin',
  email: 'alex.admin@synthetic.invalid',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
  expiresAt: '2026-07-24T13:00:00.000Z',
};

function makeContext(request: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () =>
      class Controller {
        readonly kind = 'test';
      },
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: vi.fn(),
      getNext: vi.fn(),
    }),
  } as unknown as ExecutionContext;
}

function makeGuard(metadata: Record<string, unknown>, service?: PolicyService): PolicyGuard {
  // Metadata resolves only when the guard asks for both the handler and the
  // class target, matching the real reflector contract.
  const reflector = {
    getAllAndOverride: vi.fn((key: string, targets: unknown[]) =>
      Array.isArray(targets) && targets.length === 2 ? metadata[key] : undefined,
    ),
  } as unknown as Reflector;

  return new PolicyGuard(reflector, service ?? new PolicyService(DEFAULT_POLICY_ENGINE));
}

describe('M0.3: role guards are wired through the policy service', () => {
  it('skips public routes without consulting policy', () => {
    const guard = makeGuard({ 'forgeops:public-route': true });

    expect(guard.canActivate(makeContext({}))).toBe(true);
  });

  it('denies any non-public route that declares no policy action', () => {
    const guard = makeGuard({});

    expect(() => guard.canActivate(makeContext({ principal }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeContext({ principal }))).toThrow(
      'The requested action is not permitted.',
    );
  });

  it('denies a missing principal even when an action is declared', () => {
    const guard = makeGuard({ 'forgeops:required-action': 'directory.snapshot.read' });

    expect(() => guard.canActivate(makeContext({}))).toThrow(ForbiddenException);
  });

  it('allows and denies according to the central decision', () => {
    const allowGuard = makeGuard({
      'forgeops:required-action': 'directory.role_assignment.assign',
    });

    expect(allowGuard.canActivate(makeContext({ principal }))).toBe(true);
    expect(() =>
      allowGuard.canActivate(
        makeContext({
          principal: {
            ...principal,
            roleKeys: ['ENGINEER'],
          },
        }),
      ),
    ).toThrow('The requested action is not permitted.');
  });

  it('denies when the policy service itself is down', () => {
    const guard = makeGuard(
      { 'forgeops:required-action': 'directory.snapshot.read' },
      new PolicyService(() => {
        throw new Error('down');
      }),
    );

    expect(() => guard.canActivate(makeContext({ principal }))).toThrow(ForbiddenException);
  });
});
