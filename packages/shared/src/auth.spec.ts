// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  AuthenticatedPrincipalSchema,
  CredentialsLoginRequestSchema,
  OidcCallbackQuerySchema,
} from './auth';
import { ApiErrorSchema } from './errors';
import { SYNTHETIC_ADMIN_PERSON_ID } from './directory';
import { SYNTHETIC_ORGANIZATION_ID } from './organization';

describe('authentication contracts', () => {
  it('normalizes a valid credentials request', () => {
    const input = CredentialsLoginRequestSchema.parse({
      email: 'Alex.Admin@Synthetic.Invalid',
      password: 'synthetic-only-change-me',
    });

    expect(input.email).toBe('alex.admin@synthetic.invalid');
  });

  it('rejects short passwords and incomplete OIDC callbacks', () => {
    expect(
      CredentialsLoginRequestSchema.safeParse({
        email: 'alex.admin@synthetic.invalid',
        password: 'short',
      }).success,
    ).toBe(false);
    expect(OidcCallbackQuerySchema.safeParse({ state: 'x'.repeat(32) }).success).toBe(false);
  });

  it('accepts an authenticated synthetic principal', () => {
    const principal = AuthenticatedPrincipalSchema.parse({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      personId: SYNTHETIC_ADMIN_PERSON_ID,
      sessionId: '0190f000-0000-7000-8000-000000000040',
      displayName: 'Alex Admin',
      email: 'alex.admin@synthetic.invalid',
      roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      expiresAt: '2026-07-25T00:00:00.000Z',
    });

    expect(principal.roleKeys).toEqual(['DOCUMENT_CONTROLLER_ADMIN']);
  });

  it('rejects error payloads outside the HTTP error range', () => {
    expect(
      ApiErrorSchema.safeParse({
        statusCode: 200,
        code: 'NOT_AN_ERROR',
        message: 'Invalid',
        correlationId: null,
      }).success,
    ).toBe(false);
  });
});
