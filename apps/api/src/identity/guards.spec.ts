// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';

import { currentPrincipalFactory } from './current-principal.decorator';
import { SessionAuthGuard } from './session-auth.guard';
import type { SessionService } from './session.service';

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

describe('M0.2: unauthenticated API access is denied', () => {
  it('allows only routes explicitly marked public', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(true),
    } as unknown as Reflector;
    const sessions = {
      resolve: vi.fn(),
    } as unknown as SessionService;
    const guard = new SessionAuthGuard(reflector, sessions);

    await expect(guard.canActivate(makeContext({ headers: {} }))).resolves.toBe(true);
    expect(sessions.resolve).not.toHaveBeenCalled();
  });

  it('denies missing and invalid session cookies', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const sessions = {
      resolve: vi.fn().mockResolvedValue(null),
    } as unknown as SessionService;
    const guard = new SessionAuthGuard(reflector, sessions);

    await expect(guard.canActivate(makeContext({ headers: {} }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      guard.canActivate(
        makeContext({
          headers: {
            cookie: 'forgeops_session=invalid',
          },
        }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('attaches a resolved principal to the protected request', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const sessions = {
      resolve: vi.fn().mockResolvedValue(principal),
    } as unknown as SessionService;
    const request = {
      headers: {
        cookie: 'forgeops_session=valid',
      },
    };
    const guard = new SessionAuthGuard(reflector, sessions);

    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request).toHaveProperty('principal', principal);
  });
});

describe('M0.2: the authenticated principal decorator', () => {
  it('extracts only an attached authenticated principal', () => {
    expect(currentPrincipalFactory(undefined, makeContext({ principal }))).toBe(principal);
    expect(() => currentPrincipalFactory(undefined, makeContext({}))).toThrow(
      UnauthorizedException,
    );
    expect(() => currentPrincipalFactory(undefined, makeContext({}))).toThrow(
      'Authentication required.',
    );
  });
});
