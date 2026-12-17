// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { CredentialsLoginRequest } from '@forgeops/shared';

import { AuthenticationFailure } from '../authentication-failure';
import type { AuthProvider, CredentialsAuthenticationProvider } from '../auth-provider';
import { IDENTITY_CONFIGURATION, type IdentityConfiguration } from '../identity.config';
import { IDENTITY_STORE, type IdentityStore } from '../identity.store';
import type { StoredIdentity } from '../identity.types';
import { verifyPassword } from './password-hasher';

const dummyPasswordHash =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$z89B3WFqfR2gHfnf-BQhQb5aQIsCnmihMRj9J4OajdoHDo_yrjh-2Gv5j18PJvGX2D0cTxnCoDZVQ6ICp3_vqQ';

@Injectable()
export class CredentialsAuthProvider implements AuthProvider, CredentialsAuthenticationProvider {
  readonly kind = 'CREDENTIALS' as const;

  constructor(
    @Inject(IDENTITY_STORE)
    private readonly store: IdentityStore,
    @Inject(IDENTITY_CONFIGURATION)
    private readonly configuration: IdentityConfiguration,
  ) {}

  async authenticate(input: CredentialsLoginRequest): Promise<StoredIdentity> {
    if (!this.configuration.credentialsEnabled) {
      throw new NotFoundException('Credentials authentication is unavailable.');
    }

    const identity = await this.store.findCredentialIdentity(
      this.configuration.organizationId,
      input.email,
    );
    // The dummy hash keeps the work constant when the email is unknown, so
    // response timing does not disclose whether the account exists.
    const matches = await verifyPassword(
      input.password,
      identity?.passwordHash ?? dummyPasswordHash,
    );

    // D-0020: report *why* for the audit trail. The identity service converts
    // every one of these to the same `Invalid credentials.` for the caller.
    if (!identity) {
      throw new AuthenticationFailure({
        reason: 'UNKNOWN_IDENTITY',
        identityId: null,
        email: null,
      });
    }

    if (!matches || identity.requiresReset) {
      throw new AuthenticationFailure({
        reason: matches ? 'REQUIRES_RESET' : 'BAD_PASSWORD',
        identityId: identity.identityId,
        email: identity.email,
      });
    }

    return {
      identityId: identity.identityId,
      organizationId: identity.organizationId,
      personId: identity.personId,
      provider: identity.provider,
      subject: identity.subject,
      displayName: identity.displayName,
      email: identity.email,
      roleKeys: identity.roleKeys,
    };
  }
}
