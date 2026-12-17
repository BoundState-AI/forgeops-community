// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { IdentityConfiguration } from '../identity.config';
import type { IdentityStore } from '../identity.store';
import { hashBearerToken } from '../session-token';
import { EntraOidcAuthProvider } from './entra-oidc-auth.provider';
import type { OidcClient, OidcClientFactory } from './oidc-client.factory';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const configuration: IdentityConfiguration = {
  organizationId,
  sessionTtlSeconds: 3600,
  credentialsEnabled: false,
  secureCookies: false,
  webOrigin: 'http://localhost:3000',
  entra: {
    enabled: true,
    tenantId: '11111111-1111-4111-8111-111111111111',
    clientId: '22222222-2222-4222-8222-222222222222',
    clientSecret: 'synthetic-secret',
    redirectUri: 'http://localhost:4000/api/v1/auth/entra/callback',
  },
};

function makeStore(): IdentityStore {
  return {
    findCredentialIdentity: vi.fn(),
    resolveExternalIdentity: vi.fn(),
    createSession: vi.fn(),
    findSession: vi.fn(),
    revokeSession: vi.fn(),
    createOidcChallenge: vi.fn(),
    consumeOidcChallenge: vi.fn(),
  };
}

function makeClient(claims: Record<string, unknown>): OidcClient {
  return {
    authorizationUrl: vi.fn().mockReturnValue('https://login.microsoftonline.test/authorize'),
    callback: vi.fn().mockResolvedValue({
      claims: () => claims,
    }),
  };
}

function makeFactory(client: OidcClient): OidcClientFactory {
  return {
    client: vi.fn().mockResolvedValue(client),
  };
}

describe('Entra OIDC authentication provider', () => {
  it('creates a one-time state, nonce, and PKCE authorization challenge', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T12:00:00.000Z'));
    const store = makeStore();
    const client = makeClient({});
    const provider = new EntraOidcAuthProvider(store, configuration, makeFactory(client));

    await expect(provider.begin('/directory')).resolves.toEqual({
      authorizationUrl: 'https://login.microsoftonline.test/authorize',
    });

    const stored = vi.mocked(store.createOidcChallenge).mock.calls[0]?.[0];
    const authorizationParameters = vi.mocked(client.authorizationUrl).mock.calls[0]?.[0];

    expect(stored).toMatchObject({
      organizationId,
      provider: 'ENTRA_OIDC',
      returnTo: '/directory',
      expiresAt: new Date('2026-07-24T12:10:00.000Z'),
    });
    expect(stored?.id.at(14)).toBe('7');
    expect(authorizationParameters).toMatchObject({
      response_type: 'code',
      redirect_uri: configuration.entra.redirectUri,
      code_challenge_method: 'S256',
    });
    expect(stored?.stateHash).toBe(hashBearerToken(String(authorizationParameters?.state)));
    expect(stored?.nonce).toBe(authorizationParameters?.nonce);

    vi.useRealTimers();
  });

  it('completes a validated callback and normalizes Entra claims', async () => {
    const store = makeStore();
    vi.mocked(store.consumeOidcChallenge).mockResolvedValue({
      id: '0190f000-0000-7000-8000-000000000070',
      organizationId,
      nonce: 'synthetic-nonce',
      codeVerifier: 'synthetic-code-verifier',
      returnTo: '/directory',
      expiresAt: new Date('2026-07-24T12:10:00.000Z'),
    });
    const client = makeClient({
      tid: configuration.entra.tenantId,
      oid: 'entra-object-id',
      sub: 'entra-subject',
      preferred_username: 'Alex.Admin@Synthetic.Invalid',
      name: 'Alex Admin',
    });
    const provider = new EntraOidcAuthProvider(store, configuration, makeFactory(client));
    const query = {
      code: 'synthetic-code',
      state: 's'.repeat(43),
      session_state: 'synthetic-session-state',
    };

    await expect(provider.complete(query)).resolves.toEqual({
      claims: {
        provider: 'ENTRA_OIDC',
        subject: 'entra-object-id',
        email: 'alex.admin@synthetic.invalid',
        displayName: 'Alex Admin',
        tenantId: configuration.entra.tenantId,
      },
      returnTo: '/directory',
    });
    expect(store.consumeOidcChallenge).toHaveBeenCalledWith(
      organizationId,
      'ENTRA_OIDC',
      hashBearerToken(query.state),
      expect.any(Date),
    );
    expect(client.callback).toHaveBeenCalledWith(configuration.entra.redirectUri, query, {
      response_type: 'code',
      state: query.state,
      nonce: 'synthetic-nonce',
      code_verifier: 'synthetic-code-verifier',
    });
  });

  it('rejects invalid return paths, consumed challenges, and bad claims', async () => {
    const store = makeStore();
    const client = makeClient({
      tid: 'wrong-tenant',
      sub: 'subject',
      email: 'alex.admin@synthetic.invalid',
    });
    const provider = new EntraOidcAuthProvider(store, configuration, makeFactory(client));

    await expect(provider.begin('//attacker.invalid')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    vi.mocked(store.consumeOidcChallenge).mockResolvedValueOnce(null);
    await expect(
      provider.complete({
        code: 'synthetic-code',
        state: 's'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    vi.mocked(store.consumeOidcChallenge).mockResolvedValueOnce({
      id: '0190f000-0000-7000-8000-000000000070',
      organizationId,
      nonce: 'nonce',
      codeVerifier: 'verifier',
      returnTo: '/',
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(
      provider.complete({
        code: 'synthetic-code',
        state: 't'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('maps provider errors to a generic authentication failure', async () => {
    const store = makeStore();
    vi.mocked(store.consumeOidcChallenge).mockResolvedValue({
      id: '0190f000-0000-7000-8000-000000000070',
      organizationId,
      nonce: 'nonce',
      codeVerifier: 'verifier',
      returnTo: '/',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const client = makeClient({});
    vi.mocked(client.callback).mockRejectedValue(new Error('provider detail'));
    const provider = new EntraOidcAuthProvider(store, configuration, makeFactory(client));

    await expect(
      provider.complete({
        code: 'synthetic-code',
        state: 's'.repeat(43),
      }),
    ).rejects.toThrow('Entra authentication failed.');
  });

  it('does not expose either flow when Entra is disabled', async () => {
    const provider = new EntraOidcAuthProvider(
      makeStore(),
      {
        ...configuration,
        entra: {
          ...configuration.entra,
          enabled: false,
        },
      },
      makeFactory(makeClient({})),
    );

    await expect(provider.begin('/')).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      provider.complete({
        code: 'synthetic-code',
        state: 's'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
