// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

function canonicalize(value: unknown, ancestors = new Set<unknown>()): unknown {
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new TypeError('Cyclic JSON value.');
    ancestors.add(value);
    try {
      return value.map((child) => canonicalize(child, ancestors));
    } finally {
      ancestors.delete(value);
    }
  }
  if (typeof value === 'object' && value !== null) {
    if (ancestors.has(value)) throw new TypeError('Cyclic JSON value.');
    ancestors.add(value);
    try {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([left], [right]) => Buffer.from(left).compare(Buffer.from(right)))
          .map(([key, child]) => [key, canonicalize(child, ancestors)]),
      );
    } finally {
      ancestors.delete(value);
    }
  }
  return value;
}

export function canonicalJsonSha256(value: unknown): string {
  const serialized = JSON.stringify(canonicalize(value));
  if (serialized === undefined) throw new TypeError('The value is not canonical JSON.');
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}
