// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  isDependencyUnavailable,
  rethrowAsServiceUnavailable,
  toServiceUnavailableError,
} from './dependency-failure';
import { ForgeOpsError } from './forgeops-error';

describe('FC-01: unavailable dependencies map to SERVICE_UNAVAILABLE', () => {
  it('classifies Prisma connectivity codes and transport outages', () => {
    expect(isDependencyUnavailable({ code: 'P1001', message: 'unreachable' })).toBe(true);
    expect(
      isDependencyUnavailable(
        Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
          name: 'PrismaClientInitializationError',
        }),
      ),
    ).toBe(true);
    expect(isDependencyUnavailable(new Error('socket hang up'))).toBe(true);
  });

  it('does not treat application faults as dependency outages', () => {
    expect(isDependencyUnavailable(new Error('invariant violated'))).toBe(false);
    expect(isDependencyUnavailable({ code: 'P2002', message: 'unique' })).toBe(false);
    expect(isDependencyUnavailable(null)).toBe(false);
  });

  it('maps classified failures to a sanitized 503 ForgeOpsError', () => {
    const mapped = toServiceUnavailableError({ code: 'P1001' });
    expect(mapped).toBeInstanceOf(ForgeOpsError);
    expect(mapped).toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      statusCode: 503,
      message: 'A required dependency is temporarily unavailable.',
    });
    expect(JSON.stringify(mapped)).not.toContain('P1001');
  });

  it('rethrows classified outages as SERVICE_UNAVAILABLE and preserves other errors', () => {
    expect(() => rethrowAsServiceUnavailable({ code: 'P1017' })).toThrow(ForgeOpsError);
    expect(() => rethrowAsServiceUnavailable({ code: 'P1017' })).toThrow(/temporarily unavailable/);

    const applicationFault = new Error('row invariant broken');
    expect(() => rethrowAsServiceUnavailable(applicationFault)).toThrow(applicationFault);
  });
});
