// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { canonicalJsonSha256 } from './ai-json';

describe('canonicalJsonSha256', () => {
  it('is stable across object key order and nested arrays', () => {
    expect(canonicalJsonSha256({ beta: [{ two: 2, one: 1 }], alpha: true })).toBe(
      canonicalJsonSha256({ alpha: true, beta: [{ one: 1, two: 2 }] }),
    );
  });

  it('rejects cyclic arrays and objects', () => {
    const cyclicArray: unknown[] = [];
    cyclicArray.push(cyclicArray);
    const cyclicObject: Record<string, unknown> = {};
    cyclicObject.self = cyclicObject;

    expect(() => canonicalJsonSha256(cyclicArray)).toThrow('Cyclic JSON value.');
    expect(() => canonicalJsonSha256(cyclicObject)).toThrow('Cyclic JSON value.');
  });

  it('rejects values that JSON cannot serialize', () => {
    expect(() => canonicalJsonSha256(undefined)).toThrow('not canonical JSON');
  });
});
