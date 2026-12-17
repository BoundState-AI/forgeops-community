// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { UnauthorizedException } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import { AuthenticationFailure } from './authentication-failure';
import type { CredentialsAuthProvider } from './credentials/credentials-auth.provider';
import type { EntraOidcAuthProvider } from './entra/entra-oidc-auth.provider';
import type { IdentityConfiguration } from './identity.config';
import { IdentityService } from './identity.service';
import type { IdentityStore } from './identity.store';
import type { StoredIdentity } from './identity.types';
import type { SessionService } from './session.service';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const identity: StoredIdentity = {
  identityId: '0190f000-0000-7000-8000-000000000040',
  organizationId,
  personId: '0190f000-0000-7000-8000-000000000020',
  provider: 'CREDENTIALS',
  subject: 'alex.admin@synthetic.invalid',
  displayName: 'Alex Admin',
  email: 'alex.admin@synthetic.invalid',
  roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
};
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: identity.personId,
  sessionId: '0190f000-0000-7000-8000-000000000060',
  displayName: identity.displayName,
  email: identity.email,
  roleKeys: identity.roleKeys,
  expiresAt: '2026-07-24T13:00:00.000Z',
};
const configuration: IdentityConfiguration = {
  organizationId,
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
  const credentials = {
    authenticate: vi.fn().mockResolvedValue(identity),
  } as unknown as CredentialsAuthProvider;
  const entra = {
    begin: vi.fn().mockResolvedValue({ authorizationUrl: 'https://login.invalid' }),
    complete: vi.fn().mockResolvedValue({
      claims: {
        provider: 'ENTRA_OIDC',
        subject: 'object',
        email: identity.email,
        displayName: identity.displayName,
        tenantId: 'tenant',
      },
      returnTo: '/directory',
    }),
  } as unknown as EntraOidcAuthProvider;
  const sessions = {
    issue: vi.fn().mockResolvedValue({
      token: 'token',
      principal,
    }),
  } as unknown as SessionService;
  const store = {
    resolveExternalIdentity: vi.fn().mockResolvedValue(identity),
  } as unknown as IdentityStore;

  const activityEvent = { create: vi.fn() };
  const prisma = { activityEvent } as unknown as PrismaService;
  const audit = new AuditService(
    () => new Date('2026-07-26T12:00:00.000Z'),
    () => '0190f000-0000-7000-8000-0000000000e1',
  );

  return { credentials, entra, sessions, store, audit, prisma, activityEvent };
}

describe('identity service', () => {
  it('issues a session for valid credentials', async () => {
    const deps = dependencies();
    const service = new IdentityService(
      deps.credentials,
      deps.entra,
      deps.sessions,
      deps.store,
      configuration,
      deps.audit,
      deps.prisma,
    );
    const input = {
      email: identity.email,
      password: 'synthetic-only-change-me',
    };

    await expect(service.authenticateCredentials(input)).resolves.toEqual({
      token: 'token',
      principal,
    });
    expect(deps.credentials.authenticate).toHaveBeenCalledWith(input);
    expect(deps.sessions.issue).toHaveBeenCalledWith(identity);
  });

  it('delegates OIDC start and creates a session only for a provisioned person', async () => {
    const deps = dependencies();
    const service = new IdentityService(
      deps.credentials,
      deps.entra,
      deps.sessions,
      deps.store,
      configuration,
      deps.audit,
      deps.prisma,
    );

    await expect(service.beginEntra('/directory')).resolves.toEqual({
      authorizationUrl: 'https://login.invalid',
    });
    await expect(
      service.completeEntra({
        code: 'code',
        state: 's'.repeat(43),
      }),
    ).resolves.toEqual({
      token: 'token',
      principal,
      returnTo: '/directory',
    });
    expect(deps.store.resolveExternalIdentity).toHaveBeenCalledWith(
      organizationId,
      expect.objectContaining({
        provider: 'ENTRA_OIDC',
      }),
    );

    vi.mocked(deps.store.resolveExternalIdentity).mockResolvedValue(null);
    await expect(
      service.completeEntra({
        code: 'code',
        state: 't'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('D-0020: authentication attempts are audited', () => {
  function service(deps: ReturnType<typeof dependencies>): IdentityService {
    return new IdentityService(
      deps.credentials,
      deps.entra,
      deps.sessions,
      deps.store,
      configuration,
      deps.audit,
      deps.prisma,
    );
  }

  function failWith(
    deps: ReturnType<typeof dependencies>,
    context: ConstructorParameters<typeof AuthenticationFailure>[0],
  ) {
    vi.mocked(deps.credentials.authenticate).mockRejectedValue(new AuthenticationFailure(context));
  }

  const attempt = { email: identity.email, password: 'wrong-password' };

  it('records a failed attempt against the identity when the account resolved', async () => {
    const deps = dependencies();
    failWith(deps, {
      reason: 'BAD_PASSWORD',
      identityId: identity.identityId,
      email: identity.email,
    });

    await expect(service(deps).authenticateCredentials(attempt)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(deps.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'identity.authentication.failed',
          objectType: 'AuthIdentity',
          objectId: identity.identityId,
          // The targeted identity is the OBJECT; the actor stays null because a
          // rejected attempt never establishes who made it.
          actorPersonId: null,
          details: { reason: 'BAD_PASSWORD', email: identity.email },
        }),
      }),
    );
  });

  it('records an unknown-account attempt against the organization, storing no email', async () => {
    const deps = dependencies();
    failWith(deps, {
      reason: 'UNKNOWN_IDENTITY',
      identityId: null,
      email: null,
    });

    await expect(
      service(deps).authenticateCredentials({ email: 'ghost@synthetic.invalid', password: 'x' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const [[call]] = vi.mocked(deps.activityEvent.create).mock.calls as [
      [{ data: Record<string, unknown> }],
    ];
    expect(call.data).toMatchObject({
      objectType: 'Organization',
      objectId: organizationId,
      actorPersonId: null,
    });
    // An unmatched string never enters an append-only table: a password typed
    // into the email field could not be corrected afterwards.
    expect(call.data['details']).toEqual({ reason: 'UNKNOWN_IDENTITY' });
    expect(JSON.stringify(call.data)).not.toContain('ghost@synthetic.invalid');
  });

  it('returns the same rejection for every failure mode, disclosing no reason', async () => {
    const messages: string[] = [];

    for (const reason of ['UNKNOWN_IDENTITY', 'BAD_PASSWORD', 'REQUIRES_RESET'] as const) {
      const deps = dependencies();
      failWith(deps, { reason, identityId: null, email: null });
      const error: unknown = await service(deps)
        .authenticateCredentials(attempt)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(UnauthorizedException);
      const { message } = error as UnauthorizedException;
      messages.push(message);
      expect(message).not.toContain(reason);
    }

    expect(new Set(messages).size).toBe(1);
    expect(messages[0]).toBe('Invalid credentials.');
  });

  it('never lets an audit failure turn a rejected login into a server error', async () => {
    const deps = dependencies();
    failWith(deps, { reason: 'BAD_PASSWORD', identityId: null, email: null });
    deps.activityEvent.create.mockRejectedValue(new Error('audit backend unreachable'));

    await expect(service(deps).authenticateCredentials(attempt)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('records an unprovisioned Entra identity as a failed attempt', async () => {
    const deps = dependencies();
    vi.mocked(deps.store.resolveExternalIdentity).mockResolvedValue(null);

    await expect(
      service(deps).completeEntra({ code: 'code', state: 'u'.repeat(43) }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(deps.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'identity.authentication.failed',
          details: { reason: 'IDENTITY_NOT_PROVISIONED' },
        }),
      }),
    );
  });

  it('carries no credential or token into any authentication event', async () => {
    const deps = dependencies();
    failWith(deps, {
      reason: 'BAD_PASSWORD',
      identityId: identity.identityId,
      email: identity.email,
    });

    await expect(
      service(deps).authenticateCredentials({ email: identity.email, password: 'hunter2-secret' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const serialised = JSON.stringify(vi.mocked(deps.activityEvent.create).mock.calls);
    expect(serialised).not.toContain('hunter2-secret');
    expect(serialised).not.toContain('passwordHash');
    expect(serialised).not.toContain('tokenHash');
  });
});

describe('D-0020: auditing never changes non-authentication failure handling', () => {
  it('passes a non-authentication error through untouched and records nothing', async () => {
    const deps = dependencies();
    const boom = new Error('session backend unreachable');
    vi.mocked(deps.sessions.issue).mockRejectedValue(boom);

    await expect(
      new IdentityService(
        deps.credentials,
        deps.entra,
        deps.sessions,
        deps.store,
        configuration,
        deps.audit,
        deps.prisma,
      ).authenticateCredentials({ email: identity.email, password: 'synthetic-only-change-me' }),
    ).rejects.toBe(boom);

    // Only rejected *authentications* are recorded; an infrastructure fault is
    // not an authentication event and must not be dressed up as one.
    expect(deps.activityEvent.create).not.toHaveBeenCalled();
  });
});

describe('D-0020: hostile Entra callbacks and victim attribution (adversarial review of PR #9)', () => {
  function service(deps: ReturnType<typeof dependencies>): IdentityService {
    return new IdentityService(
      deps.credentials,
      deps.entra,
      deps.sessions,
      deps.store,
      configuration,
      deps.audit,
      deps.prisma,
    );
  }

  // P1: rejections from the provider exchange itself — a replayed or expired
  // state challenge, a bad nonce, a failed token exchange — happen before any
  // identity resolves, and previously produced no event at all. They are the
  // most hostile attempts the callback receives.
  it('records a rejected Entra exchange and rethrows the provider error unchanged', async () => {
    const deps = dependencies();
    const rejection = new Error('state challenge expired');
    vi.mocked(deps.entra.complete).mockRejectedValue(rejection);

    await expect(service(deps).completeEntra({ code: 'code', state: 'v'.repeat(43) })).rejects.toBe(
      rejection,
    );

    expect(deps.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'identity.authentication.failed',
          details: { reason: 'EXTERNAL_CHALLENGE_REJECTED' },
        }),
      }),
    );
    // The provider's message may quote a code or token; only the reason is kept.
    expect(JSON.stringify(vi.mocked(deps.activityEvent.create).mock.calls)).not.toContain(
      'state challenge expired',
    );
  });

  // P1: a rejected attempt establishes no actor. Recording the targeted
  // person as the actor would attribute the attack to its victim.
  it('never names an actor on a failed attempt, whatever the reason', async () => {
    for (const reason of [
      'UNKNOWN_IDENTITY',
      'BAD_PASSWORD',
      'REQUIRES_RESET',
      'IDENTITY_NOT_PROVISIONED',
      'EXTERNAL_CHALLENGE_REJECTED',
    ] as const) {
      const deps = dependencies();
      vi.mocked(deps.credentials.authenticate).mockRejectedValue(
        new AuthenticationFailure({ reason, identityId: identity.identityId, email: null }),
      );

      await expect(
        service(deps).authenticateCredentials({ email: identity.email, password: 'x' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      const [[call]] = vi.mocked(deps.activityEvent.create).mock.calls as [
        [{ data: Record<string, unknown> }],
      ];

      expect(call.data['actorPersonId'], `${reason} named an actor`).toBeNull();
      // The target is still recorded — as the object, which is what it is.
      expect(call.data['objectId'], `${reason} lost its target`).toBe(identity.identityId);
      expect(JSON.stringify(call.data), `${reason} leaked the victim as a person`).not.toContain(
        identity.personId,
      );
    }
  });
});
