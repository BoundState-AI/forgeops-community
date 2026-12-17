// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { CredentialsLoginRequestSchema } from '@forgeops/shared';
import { describe, expect, it } from 'vitest';

import { ForgeOpsError } from './forgeops-error';
import { parseRequest } from './request-validation';

describe('FC-01: request validation fails closed before service logic', () => {
  it('returns parsed and normalized request data', () => {
    expect(
      parseRequest(CredentialsLoginRequestSchema, {
        email: 'Alex.Admin@Synthetic.Invalid',
        password: 'synthetic-only-change-me',
      }),
    ).toMatchObject({
      email: 'alex.admin@synthetic.invalid',
    });
  });

  it('maps schema failures to HTTP 422 VALIDATION without reaching callers', () => {
    expect(() => parseRequest(CredentialsLoginRequestSchema, 'invalid')).toThrow(ForgeOpsError);
    try {
      parseRequest(CredentialsLoginRequestSchema, 'invalid');
      expect.unreachable('parseRequest must reject invalid input');
    } catch (error) {
      expect(error).toMatchObject({
        code: 'VALIDATION',
        statusCode: 422,
        message: 'Invalid request.',
      });
    }
  });

  it('rejects unknown authority-bearing fields when the schema is strict', () => {
    expect(() =>
      parseRequest(CredentialsLoginRequestSchema, {
        email: 'alex.admin@synthetic.invalid',
        password: 'synthetic-only-change-me',
        organizationId: '0190f000-0000-7000-8000-000000000099',
        roleKeys: ['DOCUMENT_CONTROLLER_ADMIN'],
      }),
    ).toThrow(ForgeOpsError);
  });
});
