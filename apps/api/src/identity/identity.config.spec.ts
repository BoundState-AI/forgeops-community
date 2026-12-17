// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { loadIdentityConfiguration } from './identity.config';

describe('identity configuration', () => {
  it('loads safe synthetic defaults with providers disabled', () => {
    const result = loadIdentityConfiguration({});

    expect(result.credentialsEnabled).toBe(false);
    expect(result.entra.enabled).toBe(false);
    expect(result.sessionTtlSeconds).toBe(28_800);
    expect(result.secureCookies).toBe(false);
  });

  it('loads a complete production Entra configuration', () => {
    const result = loadIdentityConfiguration({
      NODE_ENV: 'production',
      FORGEOPS_CREDENTIALS_ENABLED: 'TRUE',
      FORGEOPS_ENTRA_ENABLED: 'true',
      FORGEOPS_ENTRA_TENANT_ID: 'tenant',
      FORGEOPS_ENTRA_CLIENT_ID: 'client',
      FORGEOPS_ENTRA_CLIENT_SECRET: 'secret',
      FORGEOPS_ENTRA_REDIRECT_URI: 'https://forgeops.invalid/api/v1/auth/entra/callback',
      FORGEOPS_SESSION_TTL_SECONDS: '3600',
      WEB_ORIGIN: 'https://forgeops.invalid',
    });

    expect(result.credentialsEnabled).toBe(true);
    expect(result.secureCookies).toBe(true);
    expect(result.entra).toMatchObject({
      enabled: true,
      tenantId: 'tenant',
      clientId: 'client',
    });
  });

  it('rejects invalid session lifetimes', () => {
    expect(() =>
      loadIdentityConfiguration({
        FORGEOPS_SESSION_TTL_SECONDS: '1',
      }),
    ).toThrow('FORGEOPS_SESSION_TTL_SECONDS');
  });

  it('rejects incomplete enabled Entra configuration', () => {
    expect(() =>
      loadIdentityConfiguration({
        FORGEOPS_ENTRA_ENABLED: 'true',
      }),
    ).toThrow('FORGEOPS_ENTRA_TENANT_ID');
  });
});

describe('audit remediation: the Secure cookie flag follows the browser origin', () => {
  it('marks cookies Secure for an https web origin', () => {
    expect(
      loadIdentityConfiguration({ WEB_ORIGIN: 'https://forgeops.invalid' }).secureCookies,
    ).toBe(true);
  });

  it('does not for a plain-http origin, which could not honour the flag', () => {
    expect(loadIdentityConfiguration({ WEB_ORIGIN: 'http://localhost:3000' }).secureCookies).toBe(
      false,
    );
    expect(loadIdentityConfiguration({}).secureCookies).toBe(false);
  });

  it('no longer depends on NODE_ENV, which nothing validated', () => {
    // The old rule was NODE_ENV === 'production'. Unset it, or spell it "prod",
    // and the session cookie silently lost Secure. Neither spelling changes the
    // answer now — the origin does.
    for (const nodeEnv of ['production', 'prod', 'Production', 'development', undefined]) {
      expect(
        loadIdentityConfiguration({
          WEB_ORIGIN: 'https://forgeops.invalid',
          ...(nodeEnv === undefined ? {} : { NODE_ENV: nodeEnv }),
        }).secureCookies,
        String(nodeEnv),
      ).toBe(true);
    }
  });

  it('refuses to start a production deployment served over plain http', () => {
    // The one contradiction worth failing on: either the origin is wrong or the
    // deployment is, and issuing non-Secure session cookies while believing
    // otherwise is the worse outcome.
    expect(() =>
      loadIdentityConfiguration({ NODE_ENV: 'production', WEB_ORIGIN: 'http://forgeops.invalid' }),
    ).toThrow(/https origin in production/i);
  });
});
