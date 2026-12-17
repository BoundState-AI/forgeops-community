// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  Issuer,
  type AuthorizationParameters,
  type CallbackParamsType,
  type Client,
  type OpenIDCallbackChecks,
  type TokenSet,
} from 'openid-client';

import { IDENTITY_CONFIGURATION, type IdentityConfiguration } from '../identity.config';

export interface OidcClient {
  authorizationUrl(parameters: AuthorizationParameters): string;
  callback(
    redirectUri: string,
    parameters: CallbackParamsType,
    checks: OpenIDCallbackChecks,
  ): Promise<TokenSet>;
}

export interface OidcClientFactory {
  client(): Promise<OidcClient>;
}

export const OIDC_CLIENT_FACTORY = Symbol('OIDC_CLIENT_FACTORY');

@Injectable()
export class EntraOidcClientFactory implements OidcClientFactory {
  private clientPromise: Promise<Client> | undefined;

  constructor(
    @Inject(IDENTITY_CONFIGURATION)
    private readonly configuration: IdentityConfiguration,
  ) {}

  client(): Promise<Client> {
    if (!this.configuration.entra.enabled) {
      throw new NotFoundException('Entra authentication is unavailable.');
    }

    this.clientPromise ??= Issuer.discover(
      `https://login.microsoftonline.com/${encodeURIComponent(
        this.configuration.entra.tenantId,
      )}/v2.0`,
    ).then(
      (issuer) =>
        new issuer.Client({
          client_id: this.configuration.entra.clientId,
          client_secret: this.configuration.entra.clientSecret,
          redirect_uris: [this.configuration.entra.redirectUri],
          response_types: ['code'],
          token_endpoint_auth_method: 'client_secret_post',
          id_token_signed_response_alg: 'RS256',
        }),
    );

    return this.clientPromise;
  }
}
