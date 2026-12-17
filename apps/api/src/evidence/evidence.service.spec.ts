// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AuthenticatedPrincipal,
  EvidenceBundle,
  EvidenceBundleMember,
  EvidenceBundleRevision,
  EvidenceVerificationEvent,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PolicyService } from '../policy/policy.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import { EvidenceService } from './evidence.service';
import type { EvidenceStore } from './evidence.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const workItemId = '0190f000-0000-7000-8000-000000000002';
const bundleId = '0190f000-0000-7000-8000-000000000003';
const bundleRevisionId = '0190f000-0000-7000-8000-000000000004';

function makeService() {
  const bundle: EvidenceBundle = {
    id: bundleId,
    organizationId,
    linkedRequirementId: null,
    linkedWorkItemId: workItemId,
  };
  const revision: EvidenceBundleRevision = {
    id: bundleRevisionId,
    organizationId,
    bundleId,
    revisionNumber: 1,
    manifestSha256: 'a'.repeat(64),
    completeness: 'COMPLETE',
    validityConditions: null,
    originatingSystem: 'synthetic',
    capturedAt: '2026-08-15T00:00:00.000Z',
    capturedByPersonId: '0190f000-0000-7000-8000-000000000005',
    previousRevisionId: null,
  };
  const member: EvidenceBundleMember = {
    bundleRevisionId,
    organizationId,
    memberObjectType: 'WorkItem',
    memberObjectId: workItemId,
    pinnedRevision: { kind: 'WORK_ITEM_VERSION', version: 7 },
    memberContentHash: null,
  };
  const verification: EvidenceVerificationEvent = {
    id: '0190f000-0000-7000-8000-000000000006',
    organizationId,
    evidenceObjectType: 'EvidenceBundleRevision',
    evidenceObjectId: bundleRevisionId,
    outcome: 'VERIFIED',
    verifiedByPersonId: '0190f000-0000-7000-8000-000000000007',
    verifiedAt: '2026-08-15T00:00:00.000Z',
    rationale: 'Verified.',
  };
  const store = {
    listRecords: vi.fn().mockResolvedValue([]),
    listBundlesForWorkItem: vi.fn().mockResolvedValue([bundle]),
    findLatestBundleRevision: vi.fn().mockResolvedValue(revision),
    findLatestVerification: vi.fn().mockResolvedValue(verification),
    listMembers: vi.fn().mockResolvedValue([member]),
  } as unknown as EvidenceStore;
  const relationships = {
    endpointPinIsCurrent: vi.fn().mockResolvedValue(false),
  } as unknown as RelationshipsService;
  return {
    relationships,
    service: new EvidenceService(store, {} as PolicyService, relationships),
  };
}

describe('M2.4: authorizing WorkItem bundle pins', () => {
  it('keeps the decision-time pin effective through the verification version increment', async () => {
    const { relationships, service } = makeService();

    await expect(
      service.hasRequiredEvidenceAndPassingVerification(workItemId, organizationId, 7),
    ).resolves.toBe(true);
    expect(relationships.endpointPinIsCurrent).not.toHaveBeenCalled();
  });

  it('treats the authorizing pin as stale after a genuine later version increment', async () => {
    const { relationships, service } = makeService();

    await expect(
      service.hasRequiredEvidenceAndPassingVerification(workItemId, organizationId, 9),
    ).resolves.toBe(false);
    expect(relationships.endpointPinIsCurrent).toHaveBeenCalledOnce();
  });
});

describe('M2.5: bounded evidence trace reads', () => {
  const principal: AuthenticatedPrincipal = {
    organizationId,
    personId: '0190f000-0000-7000-8000-000000000007',
    sessionId: '0190f000-0000-7000-8000-000000000008',
    displayName: 'Synthetic Engineer',
    email: 'engineer@synthetic.invalid',
    roleKeys: ['ENGINEER'],
    expiresAt: '2026-08-16T00:00:00.000Z',
  };

  it('deduplicates bounded subject and evidence IDs before the tenant store read', async () => {
    const store = {
      listTraceObjects: vi.fn().mockResolvedValue({ records: [], bundles: [] }),
    } as unknown as EvidenceStore;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
    } as unknown as PolicyService;
    const service = new EvidenceService(store, policy, {} as RelationshipsService);

    await expect(
      service.listTraceObjects(principal, [workItemId, workItemId], [bundleId, bundleId]),
    ).resolves.toEqual({ records: [], bundles: [] });
    expect(store.listTraceObjects).toHaveBeenCalledWith(organizationId, [workItemId], [bundleId]);
  });

  it('rejects an oversized trace read before querying evidence', async () => {
    const store = { listTraceObjects: vi.fn() } as unknown as EvidenceStore;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
    } as unknown as PolicyService;
    const service = new EvidenceService(store, policy, {} as RelationshipsService);

    await expect(
      service.listTraceObjects(
        principal,
        Array.from({ length: 501 }, (_, index) => `subject-${index}`),
        [],
      ),
    ).rejects.toMatchObject({ code: 'TRACE_LIMIT_EXCEEDED' });
    expect(store.listTraceObjects).not.toHaveBeenCalled();
  });
});
