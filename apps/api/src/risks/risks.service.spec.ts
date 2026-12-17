// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AuthenticatedPrincipal,
  RelationshipListItem,
  Risk,
  RiskRevision,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { DirectoryService } from '../directory/directory.service';
import type { PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import { RisksService } from './risks.service';
import type { RisksStore } from './risks.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000002';
const sessionId = '0190f000-0000-7000-8000-000000000003';
const projectId = '0190f000-0000-7000-8000-000000000004';
const riskId = '0190f000-0000-7000-8000-000000000005';
const revisionId = '0190f000-0000-7000-8000-000000000006';
const ownerId = '0190f000-0000-7000-8000-000000000007';
const timestamp = '2026-08-15T12:00:00.000Z';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-08-16T00:00:00.000Z',
};

const risk: Risk = {
  id: riskId,
  organizationId,
  projectId,
  displayId: 'RISK-000001',
  createdByPersonId: personId,
  createdAt: timestamp,
};

function revision(state: RiskRevision['state'] = 'OPEN'): RiskRevision {
  return {
    id: revisionId,
    organizationId,
    riskId,
    revisionNumber: 1,
    title: 'Synthetic delivery risk',
    description: 'A synthetic dependency may miss its planned delivery window.',
    cause: 'Synthetic supplier delay',
    event: 'Synthetic component arrives late',
    consequence: 'Synthetic integration work is delayed',
    likelihood: 3,
    severity: 4,
    detectability: null,
    riskScore: 12,
    mitigationOwnerPersonId: ownerId,
    mitigationPlan: 'Track the synthetic delivery weekly.',
    residualLikelihood: 2,
    residualSeverity: 3,
    residualScore: 6,
    reviewDate: timestamp,
    state,
    rationale: 'Initial synthetic risk assessment.',
    recordedByPersonId: personId,
    predecessorRevisionId: null,
    createdAt: timestamp,
  };
}

const createRequest = {
  projectId,
  title: 'Synthetic delivery risk',
  description: 'A synthetic dependency may miss its planned delivery window.',
  cause: 'Synthetic supplier delay',
  event: 'Synthetic component arrives late',
  consequence: 'Synthetic integration work is delayed',
  likelihood: 3,
  severity: 4,
  detectability: null,
  mitigationOwnerPersonId: ownerId,
  mitigationPlan: 'Track the synthetic delivery weekly.',
  residualLikelihood: 2,
  residualSeverity: 3,
  reviewDate: timestamp,
  state: 'OPEN' as const,
  rationale: 'Initial synthetic risk assessment.',
};

function revisionRequest(state: RiskRevision['state']) {
  return {
    title: createRequest.title,
    description: createRequest.description,
    cause: createRequest.cause,
    event: createRequest.event,
    consequence: createRequest.consequence,
    likelihood: createRequest.likelihood,
    severity: createRequest.severity,
    detectability: createRequest.detectability,
    mitigationOwnerPersonId: createRequest.mitigationOwnerPersonId,
    mitigationPlan: createRequest.mitigationPlan,
    residualLikelihood: createRequest.residualLikelihood,
    residualSeverity: createRequest.residualSeverity,
    reviewDate: createRequest.reviewDate,
    rationale: createRequest.rationale,
    expectedRevisionNumber: 2,
    predecessorRevisionId: revisionId,
    state,
  };
}

function affectedRelationship(overrides: Partial<RelationshipListItem> = {}): RelationshipListItem {
  return {
    id: '0190f000-0000-7000-8000-000000000020',
    organizationId,
    type: 'AFFECTS',
    source: {
      objectType: 'Risk',
      objectId: riskId,
      revision: { kind: 'RISK_REVISION', revisionId },
    },
    target: { objectType: 'Project', objectId: projectId, revision: null },
    createdByPersonId: personId,
    createdAt: timestamp,
    validFrom: timestamp,
    validTo: null,
    confidence: null,
    sourceRationale: null,
    effectiveState: 'ACTIVE',
    ...overrides,
  };
}

function setup(
  currentRevision = revision(),
  revisions = [currentRevision],
  relationshipItems: RelationshipListItem[] = [],
) {
  const store = {
    createRootAndFirstRevision: vi.fn().mockResolvedValue({ risk, revision: currentRevision }),
    appendRevision: vi.fn(),
    listByProject: vi.fn().mockResolvedValue([risk]),
    load: vi.fn().mockResolvedValue({ risk, revisions }),
  } as unknown as RisksStore;
  const policy = {
    decide: vi.fn().mockReturnValue({ effect: 'ALLOW' }),
  } as unknown as PolicyService;
  const relationships = {
    list: vi.fn().mockResolvedValue(relationshipItems),
  } as unknown as RelationshipsService;
  const programs = {
    assertProjectInOrganization: vi.fn(),
  } as unknown as ProgramsService;
  const directory = {
    assertPeopleInOrganization: vi.fn(),
  } as unknown as DirectoryService;
  return {
    service: new RisksService(store, policy, relationships, programs, directory),
    store,
    relationships,
    programs,
    directory,
  };
}

describe('risks service', () => {
  it('validates tenant-owned project and mitigation owner before creation', async () => {
    const { service, store, relationships, programs, directory } = setup();

    await expect(service.create(principal, createRequest)).resolves.toMatchObject({ risk });

    expect(programs.assertProjectInOrganization).toHaveBeenCalledWith(organizationId, projectId);
    expect(directory.assertPeopleInOrganization).toHaveBeenCalledWith(organizationId, [ownerId]);
    expect(store.createRootAndFirstRevision).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId, projectId, actorSessionId: sessionId }),
    );
    expect(relationships.list).toHaveBeenCalledTimes(1);
  });

  it('rejects a stale predecessor before appending a revision', async () => {
    const { service, store } = setup();

    await expect(
      service.createRevision(principal, riskId, {
        ...revisionRequest('MITIGATING'),
        expectedRevisionNumber: 3,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(store.appendRevision).not.toHaveBeenCalled();
  });

  it('rejects an illegal state transition', async () => {
    const current = revision('ACCEPTED');
    const { service, store } = setup(current);

    await expect(
      service.createRevision(principal, riskId, revisionRequest('MITIGATING')),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(store.appendRevision).not.toHaveBeenCalled();
  });

  it('validates project tenancy before a state-filtered list read', async () => {
    const { service, store, programs } = setup();

    await expect(service.listByProject(principal, projectId, 'OPEN')).resolves.toEqual([risk]);
    expect(programs.assertProjectInOrganization).toHaveBeenCalledWith(organizationId, projectId);
    expect(store.listByProject).toHaveBeenCalledWith(organizationId, projectId, 'OPEN');
  });

  it('returns only active AFFECTS links sourced from this risk', async () => {
    const activeAffected = affectedRelationship();
    const retiredAffected = affectedRelationship({
      id: '0190f000-0000-7000-8000-000000000021',
      effectiveState: 'RETIRED',
    });
    const { service } = setup(revision(), [revision()], [activeAffected, retiredAffected]);

    await expect(service.getDetail(principal, riskId)).resolves.toMatchObject({
      affectedLinks: [activeAffected],
    });
  });

  it('resolves only the exact tenant-owned historical risk revision', async () => {
    const historical = { ...revision('OPEN'), id: '0190f000-0000-7000-8000-000000000030' };
    const current = {
      ...revision('MITIGATING'),
      id: '0190f000-0000-7000-8000-000000000031',
      revisionNumber: 2,
      predecessorRevisionId: historical.id,
    };
    const { service, store } = setup(current, [historical, current]);

    await expect(service.resolvePinnedRevision(principal, riskId, historical.id)).resolves.toEqual({
      risk,
      revision: historical,
    });
    await expect(
      service.resolvePinnedRevision(principal, riskId, '0190f000-0000-7000-8000-000000000099'),
    ).resolves.toBeNull();
    expect(store.load).toHaveBeenCalledWith(organizationId, riskId);
  });
});
