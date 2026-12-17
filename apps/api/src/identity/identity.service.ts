// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { CredentialsLoginRequest, OidcCallbackQuery } from '@forgeops/shared';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { AuthenticationFailure, type AuthenticationFailureContext } from './authentication-failure';
import { CredentialsAuthProvider } from './credentials/credentials-auth.provider';
import { EntraOidcAuthProvider } from './entra/entra-oidc-auth.provider';
import { IDENTITY_CONFIGURATION, type IdentityConfiguration } from './identity.config';
import { IDENTITY_STORE, type IdentityStore } from './identity.store';
import type { IssuedSession } from './identity.types';
import { SessionService } from './session.service';

export interface CompletedOidcSession extends IssuedSession {
  returnTo: string;
}

@Injectable()
export class IdentityService {
  constructor(
    @Inject(CredentialsAuthProvider)
    private readonly credentials: CredentialsAuthProvider,
    @Inject(EntraOidcAuthProvider)
    private readonly entra: EntraOidcAuthProvider,
    @Inject(SessionService)
    private readonly sessions: SessionService,
    @Inject(IDENTITY_STORE)
    private readonly store: IdentityStore,
    @Inject(IDENTITY_CONFIGURATION)
    private readonly configuration: IdentityConfiguration,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(PrismaService)
    private readonly prisma: Pick<PrismaService, 'activityEvent'>,
  ) {}

  async authenticateCredentials(input: CredentialsLoginRequest): Promise<IssuedSession> {
    try {
      return await this.sessions.issue(await this.credentials.authenticate(input));
    } catch (error) {
      await this.recordFailure(error);

      // The reason stays in the trail; the caller gets one uniform rejection
      // for every failure mode, so the response cannot enumerate accounts.
      if (error instanceof AuthenticationFailure) {
        throw new UnauthorizedException('Invalid credentials.');
      }

      throw error;
    }
  }

  beginEntra(returnTo: string) {
    return this.entra.begin(returnTo);
  }

  async completeEntra(query: OidcCallbackQuery): Promise<CompletedOidcSession> {
    let result: Awaited<ReturnType<EntraOidcAuthProvider['complete']>>;

    try {
      result = await this.entra.complete(query);
    } catch (error) {
      // A replayed or expired state challenge, a bad nonce, a failed token
      // exchange, or claims that will not validate are rejected here, before
      // any identity is resolved. They are also the most hostile attempts the
      // callback receives, so they are recorded rather than passing silently.
      // The provider's error is rethrown unchanged; only the reason is stored,
      // never its message, which could carry a code or token.
      await this.recordFailure(
        new AuthenticationFailure({
          reason: 'EXTERNAL_CHALLENGE_REJECTED',
          identityId: null,
          email: null,
        }),
      );
      throw error;
    }

    const identity = await this.store.resolveExternalIdentity(
      this.configuration.organizationId,
      result.claims,
    );

    if (!identity) {
      await this.recordFailure(
        new AuthenticationFailure({
          reason: 'IDENTITY_NOT_PROVISIONED',
          identityId: null,
          email: null,
        }),
      );
      throw new UnauthorizedException('The Entra identity is not provisioned.');
    }

    return {
      ...(await this.sessions.issue(identity)),
      returnTo: result.returnTo,
    };
  }

  /**
   * D-0020: a rejected attempt is recorded before it is converted to the
   * uniform HTTP rejection, so the trail can distinguish random guessing from
   * a targeted attack while the response still discloses nothing. A failure
   * mutates no row, so there is no transaction to join.
   *
   * Auditing must never turn a rejected login into a 500: if the append
   * itself fails, the original authentication error still wins.
   */
  private async recordFailure(error: unknown): Promise<void> {
    if (!(error instanceof AuthenticationFailure)) {
      return;
    }

    const { reason, identityId, email }: AuthenticationFailureContext = error.context;

    try {
      await this.audit.record(this.prisma, {
        organizationId: this.configuration.organizationId,
        // Always null: a rejected attempt establishes no actor. The person who
        // owns the targeted identity is the victim, not the author of the
        // request, and recording them here would attribute the attempt to them
        // in every actor-based query. The target is the object, below.
        actorPersonId: null,
        actorSessionId: null,
        action: 'identity.authentication.failed',
        // With no resolved identity there is no identity-shaped object to
        // name, so the attempt is recorded against the organization it was
        // made against — a real tenant key either way.
        objectType: identityId ? 'AuthIdentity' : 'Organization',
        objectId: identityId ?? this.configuration.organizationId,
        summary: 'An authentication attempt was rejected.',
        details: { reason, ...(email ? { email } : {}) },
      });
    } catch {
      // Swallowed deliberately; the caller rethrows the authentication error.
    }
  }
}
