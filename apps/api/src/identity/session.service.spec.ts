// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

import type { IdentityConfiguration } from './identity.config';
import type { IdentityStore } from './identity.store';
import type { StoredIdentity, StoredSession } from './identity.types';
import { SessionService } from './session.service';
import { hashBearerToken } from './session-token';

const now = new Date('2026-07-24T12:00:00.000Z');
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
const configuration: IdentityConfiguration = {
  organizationId,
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

describe('session service', () => {
  it('issues an opaque persisted session with the configured lifetime', async () => {
    const store = makeStore();
    const service = new SessionService(
      store,
      configuration,
      () => now,
      () => '0190f000-0000-7000-8000-000000000060',
      () => 'opaque-token',
    );

    const result = await service.issue(identity);

    expect(result.token).toBe('opaque-token');
    expect(result.principal.expiresAt).toBe('2026-07-24T13:00:00.000Z');
    expect(store.createSession).toHaveBeenCalledWith({
      id: result.principal.sessionId,
      organizationId,
      personId: identity.personId,
      identityId: identity.identityId,
      tokenHash: hashBearerToken('opaque-token'),
      expiresAt: new Date('2026-07-24T13:00:00.000Z'),
    });
  });

  it('uses secure default token and UUIDv7 factories', async () => {
    const store = makeStore();
    const service = new SessionService(store, configuration, () => now);

    const result = await service.issue(identity);

    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.principal.sessionId.at(14)).toBe('7');
  });

  it('uses the current time when no clock override is supplied', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const store = makeStore();
    const service = new SessionService(store, configuration);

    const result = await service.issue(identity);

    expect(result.principal.expiresAt).toBe('2026-07-24T13:00:00.000Z');
    vi.useRealTimers();
  });

  it('resolves a valid stored session and rejects an unknown token', async () => {
    const store = makeStore();
    const storedSession: StoredSession = {
      ...identity,
      sessionId: '0190f000-0000-7000-8000-000000000060',
      expiresAt: new Date('2026-07-24T13:00:00.000Z'),
    };
    vi.mocked(store.findSession).mockResolvedValueOnce(storedSession).mockResolvedValueOnce(null);
    const service = new SessionService(store, configuration, () => now);

    await expect(service.resolve('valid-token')).resolves.toMatchObject({
      personId: identity.personId,
      expiresAt: '2026-07-24T13:00:00.000Z',
    });
    await expect(service.resolve('unknown-token')).resolves.toBeNull();
  });

  it('revokes the authenticated session in its organization scope', async () => {
    const store = makeStore();
    vi.mocked(store.revokeSession).mockResolvedValue(true);
    const service = new SessionService(store, configuration, () => now);

    await expect(
      service.revoke({
        organizationId,
        personId: identity.personId,
        sessionId: '0190f000-0000-7000-8000-000000000060',
        displayName: identity.displayName,
        email: identity.email,
        roleKeys: identity.roleKeys,
        expiresAt: '2026-07-24T13:00:00.000Z',
      }),
    ).resolves.toBe(true);
    expect(store.revokeSession).toHaveBeenCalledWith(
      organizationId,
      '0190f000-0000-7000-8000-000000000060',
      now,
    );
  });
});
