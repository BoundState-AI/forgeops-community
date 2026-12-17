// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type { AuthenticatedPrincipal, Relationship } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { PolicyService } from '../policy/policy.service';
import { RelationshipsService } from './relationships.service';
import type { RelationshipsStore } from './relationships.store';

const ORGANIZATION_ID = '0190f000-0000-7000-8000-000000000001';
const PERSON_ID = '0190f000-0000-7000-8000-000000000002';
const PROPOSAL_ID = '0190f000-0000-7000-8000-000000000003';
const EXECUTION_ID = '0190f000-0000-7000-8000-000000000004';
const WORK_A = '0190f000-0000-7000-8000-000000000005';
const WORK_B = '0190f000-0000-7000-8000-000000000006';
const RELATIONSHIP_ID = '0190f000-0000-7000-8000-000000000007';

const principal: AuthenticatedPrincipal = {
  organizationId: ORGANIZATION_ID,
  personId: PERSON_ID,
  sessionId: '0190f000-0000-7000-8000-000000000008',
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

describe('M3.4 relationship suggestion acceptance', () => {
  it('confirms a validated proposal into an authoritative edge with provenance', async () => {
    const created: Relationship = {
      id: RELATIONSHIP_ID,
      organizationId: ORGANIZATION_ID,
      type: 'RELATES_TO',
      source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
      target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
      createdByPersonId: PERSON_ID,
      createdAt: '2026-08-16T12:00:00.000Z',
      validFrom: '2026-08-16T12:00:00.000Z',
      validTo: null,
      confidence: 0.7,
      sourceRationale: 'Duplicate candidate confirmed.',
      originatingAiExecutionRecordId: EXECUTION_ID,
      originatingAiProposalId: PROPOSAL_ID,
    };
    const store = {
      create: vi.fn().mockResolvedValue(created),
    } as unknown as RelationshipsStore;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
    } as unknown as PolicyService;
    const service = new RelationshipsService(store, policy);
    const proposal = {
      proposalId: PROPOSAL_ID,
      organizationId: ORGANIZATION_ID,
      aiExecutionRecordId: EXECUTION_ID,
      payload: {
        kind: 'DUPLICATE_WORK' as const,
        relationshipType: 'RELATES_TO' as const,
        source: { objectType: 'WorkItem' as const, objectId: WORK_A, revision: null },
        target: { objectType: 'WorkItem' as const, objectId: WORK_B, revision: null },
        rationale: 'Duplicate candidate confirmed.',
        confidence: 0.7,
      },
      citations: [
        {
          recordKind: 'WORK_ITEM' as const,
          recordId: WORK_A,
          revisionId: '0190f000-0000-7000-8000-000000000009',
        },
      ],
    };

    await expect(service.createFromValidatedAiSuggestion(principal, proposal)).resolves.toEqual(
      created,
    );
    expect(store.create).toHaveBeenCalledWith(
      expect.objectContaining({
        originatingAiExecutionRecordId: EXECUTION_ID,
        originatingAiProposalId: PROPOSAL_ID,
        type: 'RELATES_TO',
      }),
    );
  });

  it('rejects a validated proposal from another organization', async () => {
    const store = { create: vi.fn() } as unknown as RelationshipsStore;
    const policy = {
      decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
    } as unknown as PolicyService;
    const service = new RelationshipsService(store, policy);

    await expect(
      service.createFromValidatedAiSuggestion(principal, {
        proposalId: PROPOSAL_ID,
        organizationId: '0190f000-0000-7000-8000-000000000099',
        aiExecutionRecordId: EXECUTION_ID,
        payload: {
          kind: 'DUPLICATE_WORK',
          relationshipType: 'RELATES_TO',
          source: { objectType: 'WorkItem', objectId: WORK_A, revision: null },
          target: { objectType: 'WorkItem', objectId: WORK_B, revision: null },
          rationale: 'Foreign synthetic proposal.',
          confidence: 0.7,
        },
        citations: [],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(store.create).not.toHaveBeenCalled();
  });
});
