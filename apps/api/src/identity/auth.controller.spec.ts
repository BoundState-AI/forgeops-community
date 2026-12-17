// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

import { ForgeOpsError } from '../common/http/forgeops-error';
import { AuthController } from './auth.controller';
import type { IdentityConfiguration } from './identity.config';
import type { IdentityService } from './identity.service';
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
const configuration: IdentityConfiguration = {
  organizationId: principal.organizationId,
  sessionTtlSeconds: 3600,
  credentialsEnabled: true,
  secureCookies: false,
  webOrigin: 'http://localhost:3000',
  entra: {
    enabled: true,
    tenantId: 'tenant',
    clientId: 'client',
    clientSecret: 'secret',
    redirectUri: 'http://localhost/callback',
  },
};

function dependencies() {
  const identity = {
    authenticateCredentials: vi.fn().mockResolvedValue({
      token: 'session-token',
      principal,
    }),
    beginEntra: vi.fn().mockResolvedValue({
      authorizationUrl: 'https://login.invalid',
    }),
    completeEntra: vi.fn().mockResolvedValue({
      token: 'session-token',
      principal,
      returnTo: '/directory',
    }),
  } as unknown as IdentityService;
  const sessions = {
    revoke: vi.fn().mockResolvedValue(true),
  } as unknown as SessionService;
  const response = {
    cookie: vi.fn(),
    redirect: vi.fn(),
    clearCookie: vi.fn(),
  } as unknown as Response;

  return { identity, sessions, response };
}

describe('authentication controller', () => {
  it('validates credentials, sets an HTTP-only cookie, and returns the principal', async () => {
    const deps = dependencies();
    const controller = new AuthController(deps.identity, deps.sessions, configuration);

    await expect(
      controller.credentialsLogin(
        {
          email: principal.email,
          password: 'synthetic-only-change-me',
        },
        deps.response,
      ),
    ).resolves.toBe(principal);
    expect(deps.response.cookie).toHaveBeenCalledWith(
      'forgeops_session',
      'session-token',
      expect.objectContaining({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
      }),
    );

    await expect(
      controller.credentialsLogin({ email: 'invalid' }, deps.response),
    ).rejects.toBeInstanceOf(ForgeOpsError);
  });

  it('redirects through Entra start and callback with a session cookie', async () => {
    const deps = dependencies();
    const controller = new AuthController(deps.identity, deps.sessions, configuration);

    await controller.entraStart(undefined, deps.response);
    expect(deps.identity.beginEntra).toHaveBeenCalledWith('/directory');
    expect(deps.response.redirect).toHaveBeenCalledWith(302, 'https://login.invalid');

    await controller.entraCallback(
      {
        code: 'code',
        state: 's'.repeat(43),
      },
      deps.response,
    );
    expect(deps.response.redirect).toHaveBeenLastCalledWith(302, 'http://localhost:3000/directory');
  });

  it('returns the current principal and revokes it on logout', async () => {
    const deps = dependencies();
    const controller = new AuthController(deps.identity, deps.sessions, configuration);

    expect(controller.me(principal)).toBe(principal);
    await controller.logout(principal, deps.response);

    expect(deps.sessions.revoke).toHaveBeenCalledWith(principal);
    expect(deps.response.clearCookie).toHaveBeenCalledWith(
      'forgeops_session',
      expect.objectContaining({
        httpOnly: true,
        path: '/',
      }),
    );
  });
});
