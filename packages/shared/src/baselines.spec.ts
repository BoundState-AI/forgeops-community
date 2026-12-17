// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  BaselineSnapshotV1Schema,
  baselineSnapshotCanonicalJson,
  type BaselineSnapshotV1,
} from './baselines';

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

describe('M2.4 configuration baseline canonical snapshots', () => {
  it('produce stable UTF-8 bytes independent of object insertion order', () => {
    fc.assert(
      fc.property(fc.uuid(), fc.uuid(), (projectId, requirementSetId) => {
        const snapshot = BaselineSnapshotV1Schema.parse({
          requirements: [],
          schemaVersion: '1',
          evidence: [],
          requirementSetId,
          actions: [],
          projectId,
        });
        const reordered = {
          projectId,
          actions: [],
          requirementSetId,
          evidence: [],
          schemaVersion: '1',
          requirements: [],
        } as BaselineSnapshotV1;

        expect(baselineSnapshotCanonicalJson(snapshot)).toBe(
          baselineSnapshotCanonicalJson(reordered),
        );
      }),
    );
  });

  it('baseline taken, records changed, baseline still reproduces the prior state exactly', () => {
    const captured = BaselineSnapshotV1Schema.parse({
      schemaVersion: '1',
      projectId: '0190f000-0000-7000-8000-000000000001',
      requirementSetId: '0190f000-0000-7000-8000-000000000002',
      requirements: [],
      actions: [],
      evidence: [],
    });
    const storedBytes = baselineSnapshotCanonicalJson(captured);
    const storedHash = sha256(storedBytes);
    const laterLiveState = {
      ...captured,
      actions: [
        {
          workItemId: '0190f000-0000-7000-8000-000000000003',
          workItemVersion: 2,
          state: 'IN_PROGRESS',
          implementsRelationshipIds: [],
        },
      ],
    };

    expect(baselineSnapshotCanonicalJson(laterLiveState)).not.toBe(storedBytes);
    expect(sha256(storedBytes)).toBe(storedHash);
    expect(JSON.parse(storedBytes)).toEqual(captured);
  });
});
