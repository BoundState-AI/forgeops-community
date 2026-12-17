// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import type {
  AuthenticatedPrincipal,
  Decision,
  DecisionAlternative,
  DecisionConsultedParticipant,
  DecisionRevision,
  RelationshipListItem,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { DirectoryService } from '../directory/directory.service';
import type { PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import type { RelationshipsService } from '../relationships/relationships.service';
import { DecisionsService } from './decisions.service';
import type { DecisionsStore } from './decisions.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const personId = '0190f000-0000-7000-8000-000000000002';
const sessionId = '0190f000-0000-7000-8000-000000000003';
const projectId = '0190f000-0000-7000-8000-000000000004';
const decisionId = '0190f000-0000-7000-8000-000000000005';
const revisionId = '0190f000-0000-7000-8000-000000000006';
const ownerId = '0190f000-0000-7000-8000-000000000007';
const authorityId = '0190f000-0000-7000-8000-000000000008';
const consultedId = '0190f000-0000-7000-8000-000000000009';
const workItemId = '0190f000-0000-7000-8000-000000000010';
const evidenceId = '0190f000-0000-7000-8000-000000000011';
const timestamp = '2026-08-15T12:00:00.000Z';
const proposalId = '0190f000-0000-7000-8000-000000000014';
const aiExecutionRecordId = '0190f000-0000-7000-8000-000000000015';

const principal: AuthenticatedPrincipal = {
  organizationId,
  personId,
  sessionId,
  displayName: 'Synthetic Engineer',
  email: 'engineer@synthetic.invalid',
  roleKeys: ['ENGINEER'],
  expiresAt: '2026-08-16T00:00:00.000Z',
};

const decision: Decision = {
  id: decisionId,
  organizationId,
  projectId,
  displayId: 'DEC-000001',
  createdByPersonId: personId,
  createdAt: timestamp,
};

const revision: DecisionRevision = {
  id: revisionId,
  organizationId,
  decisionId,
  revisionNumber: 1,
  question: 'Which synthetic route should the project use?',
  context: null,
  constraints: null,
  selectedOption: 'Route A',
  rationale: 'Route A minimizes synthetic integration risk.',
  evidenceSummary: null,
  dissentOrUncertainty: null,
  decisionOwnerPersonId: ownerId,
  decisionAuthorityPersonId: authorityId,
  decisionDate: timestamp,
  reconsiderationTrigger: null,
  reviewDate: null,
  recordedByPersonId: personId,
  predecessorRevisionId: null,
  createdAt: timestamp,
};

const alternative: DecisionAlternative = {
  id: '0190f000-0000-7000-8000-000000000012',
  organizationId,
  decisionRevisionId: revisionId,
  ordinal: 0,
  label: 'Route A',
  description: null,
  selected: true,
};

const participant: DecisionConsultedParticipant = {
  id: '0190f000-0000-7000-8000-000000000013',
  organizationId,
  decisionRevisionId: revisionId,
  personId: consultedId,
};

const createRequest = {
  projectId,
  question: revision.question,
  context: null,
  constraints: null,
  selectedOption: revision.selectedOption,
  rationale: revision.rationale,
  evidenceSummary: null,
  dissentOrUncertainty: null,
  decisionOwnerPersonId: ownerId,
  decisionAuthorityPersonId: authorityId,
  decisionDate: timestamp,
  reconsiderationTrigger: null,
  reviewDate: null,
  alternatives: [{ label: 'Route A', description: null, selected: true }],
  consultedPersonIds: [consultedId],
};

function relationship(
  id: string,
  type: 'AFFECTS' | 'EVIDENCE_FOR',
  state: 'ACTIVE' | 'RETIRED',
): RelationshipListItem {
  const source =
    type === 'AFFECTS'
      ? {
          objectType: 'Decision' as const,
          objectId: decisionId,
          revision: { kind: 'DECISION_REVISION' as const, revisionId },
        }
      : { objectType: 'EvidenceRecord' as const, objectId: evidenceId, revision: null };
  const target =
    type === 'AFFECTS'
      ? {
          objectType: 'WorkItem' as const,
          objectId: workItemId,
          revision: { kind: 'WORK_ITEM_VERSION' as const, version: 1 },
        }
      : {
          objectType: 'Decision' as const,
          objectId: decisionId,
          revision: { kind: 'DECISION_REVISION' as const, revisionId },
        };
  return {
    id,
    organizationId,
    type,
    source,
    target,
    createdByPersonId: personId,
    createdAt: timestamp,
    validFrom: timestamp,
    validTo: null,
    confidence: null,
    sourceRationale: null,
    effectiveState: state,
  };
}

function setup(options?: {
  allow?: boolean;
  relationships?: RelationshipListItem[];
  revisions?: DecisionRevision[];
}) {
  const revisions = options?.revisions ?? [revision];
  const store = {
    createRootAndFirstRevision: vi.fn().mockResolvedValue({
      decision,
      revision,
      alternatives: [alternative],
      consultedParticipants: [participant],
    }),
    appendRevision: vi.fn(),
    listByProject: vi.fn().mockResolvedValue([decision]),
    load: vi.fn().mockResolvedValue({
      decision,
      revisions,
      alternatives: revisions.length === 0 ? [] : [alternative],
      consultedParticipants: revisions.length === 0 ? [] : [participant],
    }),
  } as unknown as DecisionsStore;
  const policy = {
    decide: vi.fn().mockReturnValue({
      effect: options?.allow === false ? 'DENY' : 'ALLOW',
      reason: 'synthetic policy decision',
    }),
  } as unknown as PolicyService;
  const relationships = {
    list: vi.fn().mockResolvedValue(options?.relationships ?? []),
  } as unknown as RelationshipsService;
  const programs = {
    assertProjectInOrganization: vi.fn(),
  } as unknown as ProgramsService;
  const directory = {
    assertPeopleInOrganization: vi.fn(),
  } as unknown as DirectoryService;
  const aiProposals = {
    validateDecisionProposalForAcceptance: vi.fn(),
  };
  return {
    service: new DecisionsService(store, policy, relationships, programs, directory, aiProposals),
    store,
    relationships,
    programs,
    directory,
    aiProposals,
  };
}

describe('decisions service', () => {
  it('validates tenant-owned project and people before creating an audited root and revision', async () => {
    const { service, store, relationships, programs, directory } = setup();

    await expect(service.create(principal, createRequest)).resolves.toMatchObject({ decision });

    expect(programs.assertProjectInOrganization).toHaveBeenCalledWith(organizationId, projectId);
    expect(directory.assertPeopleInOrganization).toHaveBeenCalledWith(organizationId, [
      ownerId,
      authorityId,
      consultedId,
    ]);
    expect(store.createRootAndFirstRevision).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId, projectId, actorSessionId: sessionId }),
    );
    expect(relationships.list).toHaveBeenCalledTimes(1);
  });

  it('fails closed before tenant reads when policy denies', async () => {
    const { service, store, programs } = setup({ allow: false });

    await expect(service.listByProject(principal, projectId)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(programs.assertProjectInOrganization).not.toHaveBeenCalled();
    expect(store.listByProject).not.toHaveBeenCalled();
  });

  it('returns only active, directionally valid affected and evidence links', async () => {
    const activeAffected = relationship(
      '0190f000-0000-7000-8000-000000000020',
      'AFFECTS',
      'ACTIVE',
    );
    const activeEvidence = relationship(
      '0190f000-0000-7000-8000-000000000021',
      'EVIDENCE_FOR',
      'ACTIVE',
    );
    const retired = relationship('0190f000-0000-7000-8000-000000000022', 'AFFECTS', 'RETIRED');
    const { service, relationships } = setup({
      relationships: [retired, activeEvidence, activeAffected],
    });

    const detail = await service.getDetail(principal, decisionId);

    expect(detail.affectedLinks).toEqual([activeAffected]);
    expect(detail.evidenceLinks).toEqual([activeEvidence]);
    expect(relationships.list).toHaveBeenCalledTimes(1);
  });

  it('rejects a corrupt decision with no revision history', async () => {
    const { service } = setup({ revisions: [] });

    await expect(service.getDetail(principal, decisionId)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('resolves only the exact tenant-owned historical decision revision', async () => {
    const historical = {
      ...revision,
      id: '0190f000-0000-7000-8000-000000000030',
      revisionNumber: 1,
    };
    const current = {
      ...revision,
      id: '0190f000-0000-7000-8000-000000000031',
      revisionNumber: 2,
      predecessorRevisionId: historical.id,
    };
    const { service, store } = setup({ revisions: [historical, current] });

    await expect(
      service.resolvePinnedRevision(principal, decisionId, historical.id),
    ).resolves.toEqual({ decision, revision: historical });
    await expect(
      service.resolvePinnedRevision(principal, decisionId, '0190f000-0000-7000-8000-000000000099'),
    ).resolves.toBeNull();
    expect(store.load).toHaveBeenCalledWith(organizationId, decisionId);
  });

  it('turns a validated AI proposal into an authoritative decision only on human acceptance', async () => {
    const { service, store, aiProposals, programs, directory } = setup();
    aiProposals.validateDecisionProposalForAcceptance.mockResolvedValue({
      proposalId,
      organizationId,
      aiExecutionRecordId,
      payload: createRequest,
      citations: [
        {
          recordKind: 'WORK_ITEM',
          recordId: workItemId,
          revisionId: '0190f000-0000-7000-8000-000000000016',
        },
      ],
    });
    const editedPayload = {
      ...createRequest,
      rationale: 'A human corrected the synthetic rationale before acceptance.',
    };

    await expect(
      service.acceptAiDraftProposal(principal, { proposalId, editedPayload }),
    ).resolves.toEqual({
      proposalId,
      aiExecutionRecordId,
      decisionId,
      decisionRevisionId: revisionId,
    });

    expect(programs.assertProjectInOrganization).toHaveBeenCalledWith(organizationId, projectId);
    expect(directory.assertPeopleInOrganization).toHaveBeenCalledWith(organizationId, [
      ownerId,
      authorityId,
      consultedId,
    ]);
    expect(store.createRootAndFirstRevision).toHaveBeenCalledWith(
      expect.objectContaining({
        rationale: editedPayload.rationale,
        originatingAiExecutionRecordId: aiExecutionRecordId,
        originatingAiProposalId: proposalId,
      }),
    );
  });

  it('does not reveal or create a decision for an unavailable tenant-scoped proposal', async () => {
    const { service, store, aiProposals, programs } = setup();
    aiProposals.validateDecisionProposalForAcceptance.mockResolvedValue(null);

    await expect(service.acceptAiDraftProposal(principal, { proposalId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(programs.assertProjectInOrganization).not.toHaveBeenCalled();
    expect(store.createRootAndFirstRevision).not.toHaveBeenCalled();
  });
});
