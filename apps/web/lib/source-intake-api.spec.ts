// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { sourceIntakeApiOrigin, sourceIntakePublicApiOrigin } from './source-intake-api';

describe('source intake server origins', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('accepts exact HTTPS origins and removes only the canonical root slash', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'https://api.forgeops.invalid');
    vi.stubEnv('SOURCE_INTAKE_PUBLIC_API_ORIGIN', 'https://uploads.forgeops.invalid');

    expect(sourceIntakeApiOrigin()).toBe('https://api.forgeops.invalid');
    expect(sourceIntakePublicApiOrigin()).toBe('https://uploads.forgeops.invalid');
  });

  it('rejects insecure, credentialed, and path-bearing production origins', () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const value of [
      'http://api.forgeops.invalid',
      'https://user:secret@api.forgeops.invalid',
      'https://api.forgeops.invalid/proxy',
    ]) {
      vi.stubEnv('FORGEOPS_API_ORIGIN', value);
      expect(() => sourceIntakeApiOrigin()).toThrow('exact HTTPS origin');
    }
  });

  it('admits only explicitly enabled loopback HTTP origins for local verification', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FORGEOPS_ALLOW_LOCAL_HTTP_ORIGINS', 'true');
    vi.stubEnv('FORGEOPS_API_ORIGIN', 'http://localhost:4101');
    vi.stubEnv('SOURCE_INTAKE_PUBLIC_API_ORIGIN', 'http://127.0.0.1:4101');

    expect(sourceIntakeApiOrigin()).toBe('http://localhost:4101');
    expect(sourceIntakePublicApiOrigin()).toBe('http://127.0.0.1:4101');

    vi.stubEnv('FORGEOPS_API_ORIGIN', 'http://api.forgeops.invalid');
    expect(() => sourceIntakeApiOrigin()).toThrow('exact HTTPS origin');
  });
});
