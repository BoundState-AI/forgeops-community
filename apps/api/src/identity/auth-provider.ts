// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { CredentialsLoginRequest, OidcCallbackQuery } from '@forgeops/shared';

import type { ExternalIdentityClaims, StoredIdentity } from './identity.types';

export interface AuthProvider {
  readonly kind: 'CREDENTIALS' | 'ENTRA_OIDC';
}

export interface CredentialsAuthenticationProvider extends AuthProvider {
  readonly kind: 'CREDENTIALS';
  authenticate(input: CredentialsLoginRequest): Promise<StoredIdentity>;
}

export interface OidcAuthorizationStart {
  authorizationUrl: string;
}

export interface OidcAuthenticationResult {
  claims: ExternalIdentityClaims;
  returnTo: string;
}

export interface RedirectAuthenticationProvider extends AuthProvider {
  readonly kind: 'ENTRA_OIDC';
  begin(returnTo: string): Promise<OidcAuthorizationStart>;
  complete(query: OidcCallbackQuery): Promise<OidcAuthenticationResult>;
}
