// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, AuthProviderKind, RoleKey } from '@forgeops/shared';

export interface StoredIdentity {
  identityId: string;
  organizationId: string;
  personId: string;
  provider: AuthProviderKind;
  subject: string;
  displayName: string;
  email: string;
  roleKeys: RoleKey[];
}

export interface StoredCredentialIdentity extends StoredIdentity {
  passwordHash: string;
  requiresReset: boolean;
}

export interface StoredSession extends StoredIdentity {
  sessionId: string;
  expiresAt: Date;
}

export interface IssuedSession {
  token: string;
  principal: AuthenticatedPrincipal;
}

export interface StoredOidcChallenge {
  id: string;
  organizationId: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  expiresAt: Date;
}

export interface ExternalIdentityClaims {
  provider: 'ENTRA_OIDC';
  subject: string;
  email: string;
  displayName: string;
  tenantId: string;
}
