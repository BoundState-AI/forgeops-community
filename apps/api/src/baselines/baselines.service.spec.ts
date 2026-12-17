// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';

import {
  baselineSnapshotCanonicalJson,
  type AuthenticatedPrincipal,
  type BaselineSnapshotV1,
  type ConfigurationBaseline,
  type RelationshipListItem,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { EvidenceService } from '../evidence/evidence.service';
import type { PolicyService } from '../policy/policy.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import type { TailoringService } from '../tailoring/tailoring.service';
import type { WorkService } from '../work/work.service';
import { BaselinesService, buildImpactEvaluation } from './baselines.service';
import type { BaselinesStore } from './baselines.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000002';
const projectId = '0190f000-0000-7000-8000-000000000003';
const requirementSetId = '0190f000-0000-7000-8000-000000000004';
const bundleId = '0190f000-0000-7000-8000-000000000005';
const bundleRevisionId = '0190f000-0000-7000-8000-000000000006';
const workItemId = '0190f000-0000-7000-8000-000000000007';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId: '0190f000-0000-7000-8000-00000000000f',
  displayName: 'Baseline Owner',
  email: 'baseline.owner@synthetic.invalid',
  roleKeys: ['PROGRAM_PROJECT_MANAGER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

function snapshot(): BaselineSnapshotV1 {
  return {
    schemaVersion: '1',
    projectId,
    requirementSetId,
    requirements: [],
    actions: [],
    evidence: [
      {
        evidenceObjectType: 'EvidenceBundle',
        evidenceObjectId: bundleId,
        bundleRevisionId,
        contentSha256: 'a'.repeat(64),
        completeness: 'COMPLETE',
        latestVerificationEventId: null,
        latestVerificationOutcome: 'VERIFIED',
        linkedRequirementId: null,
        linkedWorkItemId: workItemId,
        memberPins: [
          {
            objectType: 'WorkItem',
            objectId: workItemId,
            pinnedRevision: { kind: 'WORK_ITEM_VERSION', version: 4 },
          },
        ],
      },
    ],
  };
}

function relationship(
  id: string,
  source: { objectType: 'WorkItem' | 'EvidenceRecord' | 'EvidenceBundle'; objectId: string },
  target: { objectType: 'WorkItem' | 'EvidenceRecord' | 'EvidenceBundle'; objectId: string },
): RelationshipListItem {
  return {
    id,
    organizationId,
    type: 'AFFECTS',
    source: { ...source, revision: null },
    target: { ...target, revision: null },
    createdByPersonId: personId,
    createdAt: '2026-08-15T00:00:00.000Z',
    validFrom: '2026-08-15T00:00:00.000Z',
    validTo: null,
    confidence: null,
    sourceRationale: null,
    effectiveState: 'ACTIVE',
  };
}

describe('M2.4: baseline live comparison and bounded impact', () => {
  it('keeps stored reproduction bytes exact while a captured member pin becomes stale', async () => {
    const storedSnapshot = snapshot();
    const snapshotCanonicalJson = baselineSnapshotCanonicalJson(storedSnapshot);
    const baseline: ConfigurationBaseline = {
      id: '0190f000-0000-7000-8000-000000000008',
      organizationId,
      purpose: 'VERIFICATION',
      schemaVersion: '1',
      capturedAt: '2026-08-15T00:00:00.000Z',
      capturedByPersonId: personId,
      projectId,
      requirementSetId,
      snapshot: storedSnapshot,
      snapshotSha256: createHash('sha256').update(snapshotCanonicalJson).digest('hex'),
    };
    const store = {
      load: vi.fn().mockResolvedValue({ baseline, snapshotCanonicalJson }),
    } as unknown as BaselinesStore;
    const relationships = {
      endpointPinIsCurrent: vi.fn().mockResolvedValue(false),
    } as unknown as RelationshipsService;
    const service = new BaselinesService(
      store,
      { decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }) } as unknown as PolicyService,
      {} as TailoringService,
      {} as WorkService,
      {} as EvidenceService,
      relationships,
    );
    Object.defineProperty(service, 'collectCanonicalSnapshot', {
      value: vi.fn().mockResolvedValue(storedSnapshot),
    });

    const result = await service.reproduce(principal, baseline.id);

    expect(result.storedSnapshot).toEqual(storedSnapshot);
    expect(result.storedSha256).toBe(baseline.snapshotSha256);
    expect(result.storedSnapshotHashValid).toBe(true);
    expect(result.matchesCurrent).toBe(false);
    expect(result.delta).toEqual([
      expect.objectContaining({
        objectType: 'EvidenceBundle',
        objectId: bundleId,
        reason: expect.stringContaining(`WorkItem ${workItemId}`),
      }),
    ]);
  });

  it('traverses active relationships to maxDepth deterministically without cycling', () => {
    const recordId = '0190f000-0000-7000-8000-000000000009';
    const impactedBundleId = '0190f000-0000-7000-8000-00000000000a';
    const edges = [
      relationship(
        '0190f000-0000-7000-8000-00000000000c',
        { objectType: 'EvidenceRecord', objectId: recordId },
        { objectType: 'EvidenceBundle', objectId: impactedBundleId },
      ),
      relationship(
        '0190f000-0000-7000-8000-00000000000b',
        { objectType: 'WorkItem', objectId: workItemId },
        { objectType: 'EvidenceRecord', objectId: recordId },
      ),
    ];
    const delta = [{ objectType: 'WorkItem' as const, objectId: workItemId, reason: 'Moved.' }];

    expect(buildImpactEvaluation(delta, edges, 1).items).toHaveLength(1);
    const result = buildImpactEvaluation(delta, edges, 3);
    const reversed = buildImpactEvaluation(delta, [...edges].reverse(), 3);

    expect(result).toEqual(reversed);
    expect(result.truncated).toBe(false);
    expect(result.items.map((item) => [item.affectedObjectId, item.depth])).toEqual([
      [workItemId, 1],
      [recordId, 2],
      [impactedBundleId, 3],
    ]);
  });

  it('surfaces the actual depth where the 500-item bound truncates', () => {
    const delta = Array.from({ length: 501 }, (_, index) => ({
      objectType: 'WorkItem' as const,
      objectId: `0190f000-0000-7000-8000-${String(index).padStart(12, '0')}`,
      reason: 'Moved.',
    }));

    const result = buildImpactEvaluation(delta, [], 5);

    expect(result.items).toHaveLength(500);
    expect(result.truncated).toBe(true);
    expect(result.truncatedAtDepth).toBe(1);
  });
});
