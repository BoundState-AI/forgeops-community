// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { AuthenticationFailure } from '../authentication-failure';
import type { IdentityConfiguration } from '../identity.config';
import type { IdentityStore } from '../identity.store';
import type { StoredCredentialIdentity } from '../identity.types';
import { CredentialsAuthProvider } from './credentials-auth.provider';
import { hashPassword } from './password-hasher';

const configuration: IdentityConfiguration = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  sessionTtlSeconds: 3600,
  credentialsEnabled: true,
  secureCookies: false,
  webOrigin: 'http://localhost:3000',
  entra: {
    enabled: false,
    tenantId: '',
    clientId: '',
    clientSecret: '',
    redirectUri: '',
  },
};

function storeWith(identity: StoredCredentialIdentity | null): IdentityStore {
  return {
    findCredentialIdentity: vi.fn().mockResolvedValue(identity),
    resolveExternalIdentity: vi.fn(),
    createSession: vi.fn(),
    findSession: vi.fn(),
    revokeSession: vi.fn(),
    createOidcChallenge: vi.fn(),
    consumeOidcChallenge: vi.fn(),
  };
}

describe('credentials authentication provider', () => {
  it('authenticates an active pre-provisioned identity', async () => {
    const passwordHash = await hashPassword(
      'synthetic-only-change-me',
      Buffer.from('0123456789abcdef', 'utf8'),
    );
    const identity: StoredCredentialIdentity = {
      identityId: '0190f000-0000-7000-8000-000000000040',
      organizationId: configuration.organizationId,
      personId: '0190f000-0000-7000-8000-000000000020',
      provider: 'CREDENTIALS',
      subject: 'alex.admin@synthetic.invalid',
      displayName: 'Alex Admin',
      email: 'alex.admin@synthetic.invalid',
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      passwordHash,
      requiresReset: false,
    };
    const provider = new CredentialsAuthProvider(storeWith(identity), configuration);

    await expect(
      provider.authenticate({
        email: identity.email,
        password: 'synthetic-only-change-me',
      }),
    ).resolves.toEqual({
      identityId: identity.identityId,
      organizationId: identity.organizationId,
      personId: identity.personId,
      provider: 'CREDENTIALS',
      subject: identity.subject,
      displayName: identity.displayName,
      email: identity.email,
      roleKeys: identity.roleKeys,
    });
  });

  // D-0020 moved the *reason* into a typed failure so the audit trail can tell
  // guessing from a targeted attack. The outward guarantee is unchanged and is
  // asserted at the service layer, which collapses every reason below to one
  // `Invalid credentials.` — see 'D-0020: authentication attempts are audited'
  // in identity.service.spec.ts.
  it('reports every rejection as the same failure type, naming the reason only internally', async () => {
    const provider = new CredentialsAuthProvider(storeWith(null), configuration);

    const unknown = await provider
      .authenticate({
        email: 'missing@synthetic.invalid',
        password: 'synthetic-only-change-me',
      })
      .catch((error: unknown) => error);

    expect(unknown).toBeInstanceOf(AuthenticationFailure);
    expect((unknown as AuthenticationFailure).context).toEqual({
      reason: 'UNKNOWN_IDENTITY',
      identityId: null,
      email: null,
    });
    // Nothing about the attempted address is retained when it matched nothing.
    expect(JSON.stringify((unknown as AuthenticationFailure).context)).not.toContain(
      'missing@synthetic.invalid',
    );

    const passwordHash = await hashPassword(
      'synthetic-only-change-me',
      Buffer.from('0123456789abcdef', 'utf8'),
    );
    const resetProvider = new CredentialsAuthProvider(
      storeWith({
        identityId: '0190f000-0000-7000-8000-000000000040',
        organizationId: configuration.organizationId,
        personId: '0190f000-0000-7000-8000-000000000020',
        provider: 'CREDENTIALS',
        subject: 'alex.admin@synthetic.invalid',
        displayName: 'Alex Admin',
        email: 'alex.admin@synthetic.invalid',
        roleKeys: [],
        passwordHash,
        requiresReset: true,
      }),
      configuration,
    );

    const reset = await resetProvider
      .authenticate({
        email: 'alex.admin@synthetic.invalid',
        password: 'synthetic-only-change-me',
      })
      .catch((error: unknown) => error);

    expect(reset).toBeInstanceOf(AuthenticationFailure);
    expect((reset as AuthenticationFailure).context.reason).toBe('REQUIRES_RESET');
    // A resolved identity is named, because "who was targeted" is the whole
    // point of the trail; the caller still learns nothing.
    expect((reset as AuthenticationFailure).context.identityId).toBe(
      '0190f000-0000-7000-8000-000000000040',
    );
    // The failure never carries the secret material it was checked against.
    const serialised = JSON.stringify((reset as AuthenticationFailure).context);
    expect(serialised).not.toContain(passwordHash);
    expect(serialised).not.toContain('synthetic-only-change-me');
  });

  it('names a wrong password against a known identity, without echoing the attempt', async () => {
    const passwordHash = await hashPassword(
      'synthetic-only-change-me',
      Buffer.from('0123456789abcdef', 'utf8'),
    );
    const provider = new CredentialsAuthProvider(
      storeWith({
        identityId: '0190f000-0000-7000-8000-000000000040',
        organizationId: configuration.organizationId,
        personId: '0190f000-0000-7000-8000-000000000020',
        provider: 'CREDENTIALS',
        subject: 'alex.admin@synthetic.invalid',
        displayName: 'Alex Admin',
        email: 'alex.admin@synthetic.invalid',
        roleKeys: [],
        passwordHash,
        requiresReset: false,
      }),
      configuration,
    );

    const failure = await provider
      .authenticate({ email: 'alex.admin@synthetic.invalid', password: 'not-the-password' })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AuthenticationFailure);
    expect((failure as AuthenticationFailure).context).toEqual({
      reason: 'BAD_PASSWORD',
      identityId: '0190f000-0000-7000-8000-000000000040',
      email: 'alex.admin@synthetic.invalid',
    });
    // The failure carries no person: authentication did not succeed, so it
    // establishes a target, never an actor.
    expect((failure as AuthenticationFailure).context).not.toHaveProperty('personId');
    expect(JSON.stringify((failure as AuthenticationFailure).context)).not.toContain(
      'not-the-password',
    );
  });

  it('does not expose the credentials route when disabled', async () => {
    const provider = new CredentialsAuthProvider(storeWith(null), {
      ...configuration,
      credentialsEnabled: false,
    });

    await expect(
      provider.authenticate({
        email: 'alex.admin@synthetic.invalid',
        password: 'synthetic-only-change-me',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
