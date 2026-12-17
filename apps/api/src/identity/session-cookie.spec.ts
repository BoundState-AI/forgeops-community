// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { readSessionCookie } from './session-cookie';
import { hashBearerToken } from './session-token';

describe('session bearer handling', () => {
  it('extracts the ForgeOps session cookie among unrelated cookies', () => {
    expect(readSessionCookie('theme=dark; forgeops_session=abc123; other=value')).toBe('abc123');
  });

  it('rejects absent, malformed, and blank session cookies', () => {
    expect(readSessionCookie(undefined)).toBeNull();
    expect(readSessionCookie('malformed; theme=dark')).toBeNull();
    expect(readSessionCookie('forgeops_session=')).toBeNull();
    expect(readSessionCookie('forgeops_sessionX')).toBeNull();
  });

  it('skips a blank cookie name without masking a later session cookie', () => {
    expect(readSessionCookie('=discarded; forgeops_session=abc123')).toBe('abc123');
  });

  it('trims surrounding whitespace from the extracted bearer value', () => {
    expect(readSessionCookie('forgeops_session=  abc123  ')).toBe('abc123');
  });

  it('hashes bearer tokens deterministically without preserving the secret', () => {
    const digest = hashBearerToken('synthetic-session-token');

    expect(digest).toHaveLength(64);
    expect(digest).toBe(hashBearerToken('synthetic-session-token'));
    expect(digest).not.toContain('synthetic-session-token');
  });
});
