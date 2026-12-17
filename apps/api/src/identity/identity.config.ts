// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { SYNTHETIC_ORGANIZATION_ID } from '@forgeops/shared';

export interface EntraOidcConfiguration {
  enabled: boolean;
  tenantId: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface IdentityConfiguration {
  organizationId: string;
  sessionTtlSeconds: number;
  credentialsEnabled: boolean;
  secureCookies: boolean;
  webOrigin: string;
  entra: EntraOidcConfiguration;
}

export const IDENTITY_CONFIGURATION = Symbol('IDENTITY_CONFIGURATION');

function enabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

function requiredWhenEnabled(isEnabled: boolean, name: string, value: string | undefined): string {
  const normalized = value?.trim() ?? '';

  if (isEnabled && normalized.length === 0) {
    throw new Error(`${name} is required when Entra OIDC is enabled.`);
  }

  return normalized;
}

export function loadIdentityConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
): IdentityConfiguration {
  const ttl = Number.parseInt(environment['FORGEOPS_SESSION_TTL_SECONDS'] ?? '28800', 10);

  if (!Number.isSafeInteger(ttl) || ttl < 300 || ttl > 86_400) {
    throw new Error('FORGEOPS_SESSION_TTL_SECONDS must be between 300 and 86400.');
  }

  const entraEnabled = enabled(environment['FORGEOPS_ENTRA_ENABLED']);
  const tenantId = requiredWhenEnabled(
    entraEnabled,
    'FORGEOPS_ENTRA_TENANT_ID',
    environment['FORGEOPS_ENTRA_TENANT_ID'],
  );
  const clientId = requiredWhenEnabled(
    entraEnabled,
    'FORGEOPS_ENTRA_CLIENT_ID',
    environment['FORGEOPS_ENTRA_CLIENT_ID'],
  );
  const clientSecret = requiredWhenEnabled(
    entraEnabled,
    'FORGEOPS_ENTRA_CLIENT_SECRET',
    environment['FORGEOPS_ENTRA_CLIENT_SECRET'],
  );
  const redirectUri = requiredWhenEnabled(
    entraEnabled,
    'FORGEOPS_ENTRA_REDIRECT_URI',
    environment['FORGEOPS_ENTRA_REDIRECT_URI'],
  );

  const webOrigin = environment['WEB_ORIGIN']?.trim() || 'http://localhost:3000';
  // Derived from the origin the browser will actually use, not from NODE_ENV.
  //
  // `NODE_ENV === 'production'` is a convention nothing validates: unset it, or
  // spell it "prod", and the session cookie silently loses `Secure` — issued in
  // clear over a link that may not be TLS. Nothing asserted the value at boot,
  // so the failure is silent and the symptom appears nowhere near the cause.
  //
  // What determines whether `Secure` is correct is whether the site is served
  // over TLS, and WEB_ORIGIN already carries that. It also has to be right for
  // CORS and the OIDC redirect to work at all, so it cannot quietly be wrong.
  const secureCookies = webOrigin.startsWith('https:');

  // The one contradiction worth refusing to start on: a production deployment
  // serving the browser over plain HTTP. Either the origin is wrong or the
  // deployment is, and issuing non-Secure session cookies while believing
  // otherwise is the worse of the two outcomes.
  if (environment['NODE_ENV'] === 'production' && !secureCookies) {
    throw new Error(
      `WEB_ORIGIN must be an https origin in production so session cookies can be marked Secure; received "${webOrigin}".`,
    );
  }

  return {
    organizationId: environment['FORGEOPS_ORGANIZATION_ID']?.trim() || SYNTHETIC_ORGANIZATION_ID,
    sessionTtlSeconds: ttl,
    credentialsEnabled: enabled(environment['FORGEOPS_CREDENTIALS_ENABLED']),
    secureCookies,
    webOrigin,
    entra: {
      enabled: entraEnabled,
      tenantId,
      clientId,
      clientSecret,
      redirectUri,
    },
  };
}
