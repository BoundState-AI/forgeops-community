// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedPrincipal } from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import { IDENTITY_CONFIGURATION, type IdentityConfiguration } from './identity.config';
import { IDENTITY_STORE, type IdentityStore } from './identity.store';
import type { IssuedSession, StoredIdentity, StoredSession } from './identity.types';
import { createSessionToken, hashBearerToken } from './session-token';

export type Clock = () => Date;
export type IdFactory = () => string;
export type TokenFactory = () => string;

export const SESSION_CLOCK = Symbol('SESSION_CLOCK');
export const SESSION_ID_FACTORY = Symbol('SESSION_ID_FACTORY');
export const SESSION_TOKEN_FACTORY = Symbol('SESSION_TOKEN_FACTORY');

export const SYSTEM_CLOCK: Clock = () => new Date();
export const UUID_V7_ID_FACTORY: IdFactory = uuidv7;
export const SECURE_SESSION_TOKEN_FACTORY: TokenFactory = createSessionToken;

function toPrincipal(session: StoredSession): AuthenticatedPrincipal {
  return {
    organizationId: session.organizationId,
    personId: session.personId,
    sessionId: session.sessionId,
    displayName: session.displayName,
    email: session.email,
    roleKeys: session.roleKeys,
    expiresAt: session.expiresAt.toISOString(),
  };
}

@Injectable()
export class SessionService {
  constructor(
    @Inject(IDENTITY_STORE)
    private readonly store: IdentityStore,
    @Inject(IDENTITY_CONFIGURATION)
    private readonly configuration: IdentityConfiguration,
    @Inject(SESSION_CLOCK)
    private readonly clock: Clock = SYSTEM_CLOCK,
    @Inject(SESSION_ID_FACTORY)
    private readonly idFactory: IdFactory = UUID_V7_ID_FACTORY,
    @Inject(SESSION_TOKEN_FACTORY)
    private readonly tokenFactory: TokenFactory = SECURE_SESSION_TOKEN_FACTORY,
  ) {}

  async issue(identity: StoredIdentity): Promise<IssuedSession> {
    const now = this.clock();
    const expiresAt = new Date(now.getTime() + this.configuration.sessionTtlSeconds * 1000);
    const id = this.idFactory();
    const token = this.tokenFactory();

    await this.store.createSession({
      id,
      organizationId: identity.organizationId,
      personId: identity.personId,
      identityId: identity.identityId,
      tokenHash: hashBearerToken(token),
      expiresAt,
    });

    return {
      token,
      principal: toPrincipal({
        ...identity,
        sessionId: id,
        expiresAt,
      }),
    };
  }

  async resolve(token: string): Promise<AuthenticatedPrincipal | null> {
    const session = await this.store.findSession(
      this.configuration.organizationId,
      hashBearerToken(token),
      this.clock(),
    );

    return session ? toPrincipal(session) : null;
  }

  revoke(principal: AuthenticatedPrincipal): Promise<boolean> {
    return this.store.revokeSession(principal.organizationId, principal.sessionId, this.clock());
  }
}
