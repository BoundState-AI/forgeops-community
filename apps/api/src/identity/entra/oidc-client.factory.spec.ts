// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { NotFoundException } from '@nestjs/common';
import { Issuer } from 'openid-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { IdentityConfiguration } from '../identity.config';
import { EntraOidcClientFactory } from './oidc-client.factory';

const configuration: IdentityConfiguration = {
  organizationId: '0190f000-0000-7000-8000-000000000001',
  sessionTtlSeconds: 3600,
  credentialsEnabled: false,
  secureCookies: false,
  webOrigin: 'http://localhost:3000',
  entra: {
    enabled: true,
    tenantId: 'synthetic tenant/value',
    clientId: 'client',
    clientSecret: 'secret',
    redirectUri: 'http://localhost:4000/api/v1/auth/entra/callback',
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Entra OIDC client factory', () => {
  it('hides the client when Entra is disabled', () => {
    const discover = vi.spyOn(Issuer, 'discover');
    const factory = new EntraOidcClientFactory({
      ...configuration,
      entra: {
        ...configuration.entra,
        enabled: false,
      },
    });

    expect(() => factory.client()).toThrow(NotFoundException);
    expect(discover).not.toHaveBeenCalled();
  });

  it('discovers, configures, and caches a confidential code client', async () => {
    const client = {
      authorizationUrl: vi.fn(),
      callback: vi.fn(),
    };
    const Client = vi.fn(function ClientStub() {
      return client;
    });
    const discover = vi
      .spyOn(Issuer, 'discover')
      .mockResolvedValue({ Client } as unknown as Awaited<ReturnType<typeof Issuer.discover>>);
    const factory = new EntraOidcClientFactory(configuration);

    await expect(factory.client()).resolves.toBe(client);
    await expect(factory.client()).resolves.toBe(client);

    expect(discover).toHaveBeenCalledTimes(1);
    expect(discover).toHaveBeenCalledWith(
      'https://login.microsoftonline.com/synthetic%20tenant%2Fvalue/v2.0',
    );
    expect(Client).toHaveBeenCalledWith({
      client_id: 'client',
      client_secret: 'secret',
      redirect_uris: ['http://localhost:4000/api/v1/auth/entra/callback'],
      response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_post',
      id_token_signed_response_alg: 'RS256',
    });
  });
});
