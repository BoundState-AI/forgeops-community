// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, RelationshipListItem } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PolicyService } from '../policy/policy.service';
import { RelationshipsService } from './relationships.service';
import type { RelationshipsStore } from './relationships.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const endpointId = '0190f000-0000-7000-8000-000000000002';
const principal: AuthenticatedPrincipal = {
  organizationId,
  personId: '0190f000-0000-7000-8000-000000000003',
  sessionId: '0190f000-0000-7000-8000-000000000004',
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-08-16T00:00:00.000Z',
};
const item: RelationshipListItem = {
  id: '0190f000-0000-7000-8000-000000000005',
  organizationId,
  type: 'IMPLEMENTS',
  source: { objectType: 'SourceRequirement', objectId: endpointId, revision: null },
  target: {
    objectType: 'WorkItem',
    objectId: '0190f000-0000-7000-8000-000000000006',
    revision: { kind: 'WORK_ITEM_VERSION', version: 1 },
  },
  createdByPersonId: principal.personId,
  createdAt: '2026-08-15T00:00:00.000Z',
  validFrom: '2026-08-15T00:00:00.000Z',
  validTo: null,
  confidence: null,
  sourceRationale: null,
  effectiveState: 'ACTIVE',
};

function setup() {
  const store = {
    list: vi.fn().mockResolvedValue([item]),
    create: vi.fn().mockResolvedValue(item),
  } as unknown as RelationshipsStore;
  const policy = {
    decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
  } as unknown as PolicyService;
  return { service: new RelationshipsService(store, policy), store };
}

describe('relationships bounded read port', () => {
  it('deduplicates endpoint IDs and keeps the organization filter in the store call', async () => {
    const { service, store } = setup();

    await expect(service.listForEndpoints(principal, [endpointId, endpointId])).resolves.toEqual([
      item,
    ]);
    expect(store.list).toHaveBeenCalledWith(organizationId, { endpointIds: [endpointId] });
  });

  it('rejects more than 500 endpoint IDs before querying the store', async () => {
    const { service, store } = setup();

    await expect(
      service.listForEndpoints(
        principal,
        Array.from({ length: 501 }, (_, index) => `endpoint-${index}`),
      ),
    ).rejects.toMatchObject({ code: 'TRACE_LIMIT_EXCEEDED' });
    expect(store.list).not.toHaveBeenCalled();
  });

  it('returns an empty result without issuing an unbounded store read', async () => {
    const { service, store } = setup();

    await expect(service.listForEndpoints(principal, [])).resolves.toEqual([]);
    expect(store.list).not.toHaveBeenCalled();
  });
});

describe('MES3 DERIVES_FROM endpoint pair', () => {
  const travelerRevisionId = '0190f000-0000-7000-8000-000000000010';
  const configurationBaselineId = '0190f000-0000-7000-8000-000000000011';
  const documentId = '0190f000-0000-7000-8000-000000000012';
  const documentRevisionId = '0190f000-0000-7000-8000-000000000013';

  it('accepts only TravelerRevision -> exact pinned ConfigurationBaseline', async () => {
    const { service, store } = setup();
    await expect(
      service.create(principal, {
        type: 'DERIVES_FROM',
        source: { objectType: 'TravelerRevision', objectId: travelerRevisionId, revision: null },
        target: {
          objectType: 'ConfigurationBaseline',
          objectId: configurationBaselineId,
          revision: { kind: 'CONFIGURATION_BASELINE', baselineId: configurationBaselineId },
        },
      }),
    ).resolves.toBe(item);
    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'DERIVES_FROM',
        source: expect.objectContaining({ objectType: 'TravelerRevision' }),
        target: expect.objectContaining({ objectType: 'ConfigurationBaseline' }),
      }),
    );
  });

  it('rejects cross-pairs and a target/pin identity mismatch', async () => {
    const { service, store } = setup();
    await expect(
      service.create(principal, {
        type: 'DERIVES_FROM',
        source: { objectType: 'TravelerRevision', objectId: travelerRevisionId, revision: null },
        target: {
          objectType: 'Document',
          objectId: documentId,
          revision: { kind: 'DOCUMENT_REVISION', revisionId: documentRevisionId },
        },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      service.create(principal, {
        type: 'DERIVES_FROM',
        source: { objectType: 'TravelerRevision', objectId: travelerRevisionId, revision: null },
        target: {
          objectType: 'ConfigurationBaseline',
          objectId: configurationBaselineId,
          revision: {
            kind: 'CONFIGURATION_BASELINE',
            baselineId: '0190f000-0000-7000-8000-000000000099',
          },
        },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(store.create).not.toHaveBeenCalled();
  });

  it('preserves legacy SourceRequirement DERIVES_FROM targets', async () => {
    const { service } = setup();
    await expect(
      service.create(principal, {
        type: 'DERIVES_FROM',
        source: { objectType: 'SourceRequirement', objectId: endpointId, revision: null },
        target: {
          objectType: 'Document',
          objectId: documentId,
          revision: { kind: 'DOCUMENT_REVISION', revisionId: documentRevisionId },
        },
      }),
    ).resolves.toBe(item);
    await expect(
      service.create(principal, {
        type: 'DERIVES_FROM',
        source: { objectType: 'SourceRequirement', objectId: endpointId, revision: null },
        target: {
          objectType: 'SourceRequirement',
          objectId: '0190f000-0000-7000-8000-000000000014',
          revision: null,
        },
      }),
    ).resolves.toBe(item);
  });
});
