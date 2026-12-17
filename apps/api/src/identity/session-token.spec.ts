// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createSessionToken, hashBearerToken } from './session-token';

describe('opaque session tokens', () => {
  it('creates 256 bits of URL-safe entropy', () => {
    const token = createSessionToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('persists only a deterministic SHA-256 digest', () => {
    const token = 'synthetic-session-token';

    expect(hashBearerToken(token)).toBe(createHash('sha256').update(token, 'utf8').digest('hex'));
  });
});
