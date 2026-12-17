// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthProviderKind } from '@forgeops/shared';

import type {
  ExternalIdentityClaims,
  StoredCredentialIdentity,
  StoredIdentity,
  StoredOidcChallenge,
  StoredSession,
} from './identity.types';

export const IDENTITY_STORE = Symbol('IDENTITY_STORE');

export interface CreateSessionInput {
  id: string;
  organizationId: string;
  personId: string;
  identityId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface CreateOidcChallengeInput {
  id: string;
  organizationId: string;
  provider: Extract<AuthProviderKind, 'ENTRA_OIDC'>;
  stateHash: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  expiresAt: Date;
}

export interface IdentityStore {
  findCredentialIdentity(
    organizationId: string,
    normalizedEmail: string,
  ): Promise<StoredCredentialIdentity | null>;
  resolveExternalIdentity(
    organizationId: string,
    claims: ExternalIdentityClaims,
  ): Promise<StoredIdentity | null>;
  createSession(input: CreateSessionInput): Promise<void>;
  findSession(organizationId: string, tokenHash: string, now: Date): Promise<StoredSession | null>;
  revokeSession(organizationId: string, sessionId: string, revokedAt: Date): Promise<boolean>;
  createOidcChallenge(input: CreateOidcChallengeInput): Promise<void>;
  consumeOidcChallenge(
    organizationId: string,
    provider: Extract<AuthProviderKind, 'ENTRA_OIDC'>,
    stateHash: string,
    now: Date,
  ): Promise<StoredOidcChallenge | null>;
}
