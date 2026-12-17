// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  EnvironmentSourceIntakeAdmission,
  SOURCE_INTAKE_PRODUCTION_ENABLE_ENV,
} from './source-intake-admission';

describe('EnvironmentSourceIntakeAdmission', () => {
  it('fails closed in production when the explicit enable is absent', () => {
    const admission = new EnvironmentSourceIntakeAdmission({ NODE_ENV: 'production' });

    expect(admission.isAvailable()).toBe(false);
    expect(() => admission.assertAvailable()).toThrowError(
      expect.objectContaining({ code: 'SERVICE_UNAVAILABLE', statusCode: 503 }),
    );
  });

  it('requires an exact true value to enable production mutations', () => {
    const admission = new EnvironmentSourceIntakeAdmission({
      NODE_ENV: 'production',
      [SOURCE_INTAKE_PRODUCTION_ENABLE_ENV]: 'false',
    });

    expect(admission.isAvailable()).toBe(false);
    expect(() => admission.assertAvailable()).toThrowError(
      expect.objectContaining({ code: 'SERVICE_UNAVAILABLE' }),
    );
  });

  it('allows an explicitly enabled production environment', () => {
    const admission = new EnvironmentSourceIntakeAdmission({
      NODE_ENV: 'production',
      [SOURCE_INTAKE_PRODUCTION_ENABLE_ENV]: ' TRUE ',
    });

    expect(admission.isAvailable()).toBe(true);
    expect(() => admission.assertAvailable()).not.toThrow();
  });

  it('keeps synthetic nonproduction intake available without a production enable', () => {
    const admission = new EnvironmentSourceIntakeAdmission({ NODE_ENV: 'test' });

    expect(admission.isAvailable()).toBe(true);
    expect(() => admission.assertAvailable()).not.toThrow();
  });
});
