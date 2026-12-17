// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { OidcCallbackQuery } from '@forgeops/shared';
import { generators } from 'openid-client';
import { v7 as uuidv7 } from 'uuid';

import type {
  OidcAuthenticationResult,
  OidcAuthorizationStart,
  RedirectAuthenticationProvider,
} from '../auth-provider';
import { IDENTITY_CONFIGURATION, type IdentityConfiguration } from '../identity.config';
import { IDENTITY_STORE, type IdentityStore } from '../identity.store';
import { hashBearerToken } from '../session-token';
import { OIDC_CLIENT_FACTORY, type OidcClientFactory } from './oidc-client.factory';

const oidcChallengeLifetimeMilliseconds = 10 * 60 * 1000;
const safeReturnPath = /^\/(?!\/)[A-Za-z0-9/_?&=.%~-]*$/;

function normalizedClaim(claims: Record<string, unknown>, key: string): string | null {
  const value = claims[key];

  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

@Injectable()
export class EntraOidcAuthProvider implements RedirectAuthenticationProvider {
  readonly kind = 'ENTRA_OIDC' as const;

  constructor(
    @Inject(IDENTITY_STORE)
    private readonly store: IdentityStore,
    @Inject(IDENTITY_CONFIGURATION)
    private readonly configuration: IdentityConfiguration,
    @Inject(OIDC_CLIENT_FACTORY)
    private readonly clientFactory: OidcClientFactory,
  ) {}

  async begin(returnTo: string): Promise<OidcAuthorizationStart> {
    if (!this.configuration.entra.enabled) {
      throw new NotFoundException('Entra authentication is unavailable.');
    }

    if (!safeReturnPath.test(returnTo)) {
      throw new UnauthorizedException('Invalid authentication return path.');
    }

    const client = await this.clientFactory.client();
    const state = generators.state(32);
    const nonce = generators.nonce(32);
    const codeVerifier = generators.codeVerifier();
    const codeChallenge = generators.codeChallenge(codeVerifier);

    await this.store.createOidcChallenge({
      id: uuidv7(),
      organizationId: this.configuration.organizationId,
      provider: 'ENTRA_OIDC',
      stateHash: hashBearerToken(state),
      nonce,
      codeVerifier,
      returnTo,
      expiresAt: new Date(Date.now() + oidcChallengeLifetimeMilliseconds),
    });

    return {
      authorizationUrl: client.authorizationUrl({
        scope: 'openid profile email',
        response_type: 'code',
        redirect_uri: this.configuration.entra.redirectUri,
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      }),
    };
  }

  async complete(query: OidcCallbackQuery): Promise<OidcAuthenticationResult> {
    if (!this.configuration.entra.enabled) {
      throw new NotFoundException('Entra authentication is unavailable.');
    }

    const challenge = await this.store.consumeOidcChallenge(
      this.configuration.organizationId,
      'ENTRA_OIDC',
      hashBearerToken(query.state),
      new Date(),
    );

    if (!challenge) {
      throw new UnauthorizedException('Invalid or expired authentication challenge.');
    }

    try {
      const client = await this.clientFactory.client();
      const callbackParameters = {
        code: query.code,
        state: query.state,
        ...(query.session_state ? { session_state: query.session_state } : {}),
      };
      const tokenSet = await client.callback(
        this.configuration.entra.redirectUri,
        callbackParameters,
        {
          response_type: 'code',
          state: query.state,
          nonce: challenge.nonce,
          code_verifier: challenge.codeVerifier,
        },
      );
      const claims = tokenSet.claims();
      const tenantId = normalizedClaim(claims, 'tid');
      const subject = normalizedClaim(claims, 'oid') ?? normalizedClaim(claims, 'sub');
      const email =
        normalizedClaim(claims, 'preferred_username') ?? normalizedClaim(claims, 'email');
      const displayName = normalizedClaim(claims, 'name') ?? email;

      if (tenantId !== this.configuration.entra.tenantId || !subject || !email || !displayName) {
        throw new UnauthorizedException('Entra identity claims are incomplete.');
      }

      return {
        claims: {
          provider: 'ENTRA_OIDC',
          subject,
          email: email.toLowerCase(),
          displayName,
          tenantId,
        },
        returnTo: challenge.returnTo,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException('Entra authentication failed.');
    }
  }
}
