// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { runSearchLeakParity } from './m32-leak-parity';
import { M42_LEAK_QUERY, M42_RESTRICTED_ID } from './synthetic-search-corpus';

describe('M4.2: in-memory search store leak parity', () => {
  it('returns identical in-memory viewer pages whether a hidden restricted match exists or not', async () => {
    const { withRestricted, withoutRestricted } = await runSearchLeakParity();

    expect(withRestricted).toEqual(withoutRestricted);
    expect(JSON.stringify(withRestricted)).not.toContain(M42_LEAK_QUERY);
    expect(JSON.stringify(withRestricted)).not.toContain(M42_RESTRICTED_ID);
    expect(withRestricted.items).toEqual([]);
    expect(withRestricted.total).toBe(0);
  });
});
