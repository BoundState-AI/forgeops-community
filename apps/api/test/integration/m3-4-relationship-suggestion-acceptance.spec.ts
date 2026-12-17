// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ADMIN_PERSON_ID,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  type RelationshipSuggestionPayload,
  type SuggestionCitation,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaAiExecutionStore } from '../../src/ai/prisma-ai-execution.store';
import { PrismaAiInteractionStore } from '../../src/ai/prisma-ai-interaction.store';
import { canonicalJsonSha256 } from '../../src/ai/ai-json';
import { AuditService } from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaRelationshipsStore } from '../../src/relationships/prisma-relationships.store';

let prisma: PrismaService;

beforeAll(() => {
  prisma = new PrismaService();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function createWorkPair(label: string): Promise<{
  workItemA: string;
  workItemB: string;
  snapshotA: string;
  snapshotB: string;
}> {
  const workItemA = randomUUID();
  const workItemB = randomUUID();
  const sequenceA = 2_000_000 + (Number.parseInt(randomUUID().slice(0, 7), 16) % 100_000_000);
  const sequenceB = sequenceA + 1;
  const titleA = `Synthetic suggestion source ${label} ${workItemA.slice(0, 8)}`;
  const titleB = `Synthetic suggestion target ${label} ${workItemB.slice(0, 8)}`;

  await prisma.workItem.create({
    data: {
      id: workItemA,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      displayId: `WORK-${sequenceA}`,
      sequenceNumber: sequenceA,
      title: titleA,
      normalizedTitle: titleA.toLowerCase(),
      description: 'Synthetic source work for relationship suggestion tests.',
      type: 'ACTION',
      state: 'DRAFT',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      requestedDate: new Date('2026-08-16T12:00:00.000Z'),
      version: 1,
    },
  });
  await prisma.workItem.create({
    data: {
      id: workItemB,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      displayId: `WORK-${sequenceB}`,
      sequenceNumber: sequenceB,
      title: titleB,
      normalizedTitle: titleB.toLowerCase(),
      description: 'Synthetic target work for relationship suggestion tests.',
      type: 'ACTION',
      state: 'DRAFT',
      projectId: SYNTHETIC_PROJECT_ID,
      requesterPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      requestedDate: new Date('2026-08-16T12:00:00.000Z'),
      version: 1,
    },
  });
  const snapshotA = await prisma.workItemVersionSnapshot.findFirstOrThrow({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      workItemId: workItemA,
      version: 1,
    },
    select: { id: true },
  });
  const snapshotB = await prisma.workItemVersionSnapshot.findFirstOrThrow({
    where: {
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      workItemId: workItemB,
      version: 1,
    },
    select: { id: true },
  });
  return {
    workItemA,
    workItemB,
    snapshotA: snapshotA.id,
    snapshotB: snapshotB.id,
  };
}

async function createProposal(params: {
  workItemA: string;
  workItemB: string;
  snapshotA: string;
  snapshotB: string;
  outputHash?: string;
  payload?: RelationshipSuggestionPayload;
  citations?: SuggestionCitation[];
}): Promise<{ proposalId: string; executionId: string }> {
  const interactionRunId = randomUUID();
  const executionRecordId = randomUUID();
  const proposalId = randomUUID();
  const inputHash = randomUUID().replaceAll('-', '').slice(0, 64).padEnd(64, 'a');
  const outputHash =
    params.outputHash ?? randomUUID().replaceAll('-', '').slice(0, 64).padEnd(64, 'b');
  const citations: SuggestionCitation[] = params.citations ?? [
    {
      recordKind: 'WORK_ITEM',
      recordId: params.workItemA,
      revisionId: params.snapshotA,
    },
    {
      recordKind: 'WORK_ITEM',
      recordId: params.workItemB,
      revisionId: params.snapshotB,
    },
  ];
  const payload: RelationshipSuggestionPayload = params.payload ?? {
    kind: 'DUPLICATE_WORK',
    relationshipType: 'RELATES_TO',
    source: { objectType: 'WorkItem', objectId: params.workItemA, revision: null },
    target: { objectType: 'WorkItem', objectId: params.workItemB, revision: null },
    rationale: 'Synthetic relationship suggestion integration case.',
    confidence: 0.6,
  };

  await prisma.aiInteractionRun.create({
    data: {
      id: interactionRunId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      kind: 'RELATIONSHIP_SUGGESTION',
      actorPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      actorSessionId: null,
      queryClass: 'RELATIONSHIP_SUGGESTION',
      retrievalScope: { kind: 'ORGANIZATION' },
      inputSha256: inputHash,
    },
  });
  const execution = await new PrismaAiExecutionStore(prisma).append({
    id: executionRecordId,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    actorPersonId: SYNTHETIC_ADMIN_PERSON_ID,
    actorSessionId: null,
    correlationId: interactionRunId,
    task: 'RELATIONSHIP_SUGGESTION',
    providerKind: 'fake',
    model: 'fake-deterministic',
    engine: 'in-process',
    promptTemplateVersion: 'relationship-suggestion/v1',
    inputReference: { aiInteractionRunId: interactionRunId, inputSha256: inputHash },
    retrievalScope: { kind: 'ORGANIZATION' },
    policyContext: { action: 'relationship.create', roles: ['ADMIN'], permissionVersion: null },
    outputHash,
    citations: [],
    tokenUsage: null,
    cost: null,
    latencyMs: 1,
    limitations: null,
    outcome: 'SUCCEEDED',
    failureCode: null,
    assistantRunId: null,
    extractionRunId: null,
    aiInteractionRunId: interactionRunId,
  });
  await prisma.aiDraftProposal.create({
    data: {
      id: proposalId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      aiInteractionRunId: interactionRunId,
      aiExecutionRecordId: execution.id,
      kind: 'RELATIONSHIP_SUGGESTION',
      payload,
      payloadSha256: canonicalJsonSha256(payload),
      providerOutputSha256: outputHash,
      citations,
    },
  });
  return { proposalId, executionId: execution.id };
}

describe('M3.4: authoritative relationship suggestion acceptance', () => {
  it('confirms a fresh proposal into an authoritative edge with provenance', async () => {
    const pair = await createWorkPair('accept');
    const { proposalId, executionId } = await createProposal(pair);
    const store = new PrismaRelationshipsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );

    const created = await store.create({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      type: 'RELATES_TO',
      source: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
      target: { objectType: 'WorkItem', objectId: pair.workItemB, revision: null },
      createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      actorSessionId: null,
      validFrom: new Date(),
      confidence: 0.6,
      sourceRationale: 'Synthetic relationship suggestion integration case.',
      originatingAiExecutionRecordId: executionId,
      originatingAiProposalId: proposalId,
    });

    expect(created.originatingAiProposalId).toBe(proposalId);
    expect(created.originatingAiExecutionRecordId).toBe(executionId);
  });

  it('rejects a proposal when its cited work revision became stale before acceptance', async () => {
    const pair = await createWorkPair('stale');
    const { proposalId, executionId } = await createProposal(pair);

    await prisma.workItem.update({
      where: { id: pair.workItemA },
      data: {
        title: `Revised ${pair.workItemA.slice(0, 8)}`,
        normalizedTitle: `revised ${pair.workItemA.slice(0, 8)}`,
        version: { increment: 1 },
      },
    });

    const store = new PrismaRelationshipsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );
    await expect(
      store.create({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: 'RELATES_TO',
        source: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
        target: { objectType: 'WorkItem', objectId: pair.workItemB, revision: null },
        createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
        validFrom: new Date(),
        confidence: 0.6,
        sourceRationale: 'Synthetic stale-citation rejection case.',
        originatingAiExecutionRecordId: executionId,
        originatingAiProposalId: proposalId,
      }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'The relationship proposal is stale, invalid, or already dispositioned.',
    });

    await expect(
      prisma.relationship.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          originatingAiProposalId: proposalId,
        },
      }),
    ).resolves.toBeNull();
  });

  it('rejects a proposal when a newer document revision supersedes its citation', async () => {
    const pair = await createWorkPair('stale-document');
    const documentId = randomUUID();
    const citedRevisionId = randomUUID();
    await prisma.document.create({
      data: {
        id: documentId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        documentNumber: `SYN-M34-${documentId.slice(0, 8)}`,
        title: 'Synthetic M3.4 citation freshness document',
      },
    });
    await prisma.documentRevision.create({
      data: {
        id: citedRevisionId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        documentId,
        revisionLabel: 'A',
        state: 'DRAFT',
        contentHashAlgorithm: 'SHA-256',
        contentHashDigest: 'a'.repeat(64),
        authoredByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      },
    });
    const payload: RelationshipSuggestionPayload = {
      kind: 'AFFECTED_DOCUMENT',
      relationshipType: 'RELATES_TO',
      source: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
      target: {
        objectType: 'Document',
        objectId: documentId,
        revision: { kind: 'DOCUMENT_REVISION', revisionId: citedRevisionId },
      },
      rationale: 'Synthetic stale document citation.',
      confidence: 0.7,
    };
    const proposal = await createProposal({
      ...pair,
      payload,
      citations: [
        {
          recordKind: 'WORK_ITEM',
          recordId: pair.workItemA,
          revisionId: pair.snapshotA,
        },
        { recordKind: 'DOCUMENT', recordId: documentId, revisionId: citedRevisionId },
      ],
    });
    await prisma.documentRevision.create({
      data: {
        id: randomUUID(),
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        documentId,
        revisionLabel: 'B',
        state: 'DRAFT',
        contentHashAlgorithm: 'SHA-256',
        contentHashDigest: 'b'.repeat(64),
        authoredByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
      },
    });
    const store = new PrismaRelationshipsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );

    await expect(
      store.create({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: payload.relationshipType,
        source: payload.source,
        target: payload.target,
        createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
        validFrom: new Date(),
        confidence: payload.confidence,
        sourceRationale: payload.rationale,
        originatingAiExecutionRecordId: proposal.executionId,
        originatingAiProposalId: proposal.proposalId,
      }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'The relationship proposal is stale, invalid, or already dispositioned.',
    });
  });

  it('allows only one of accept or reject under concurrency', async () => {
    const pair = await createWorkPair('race');
    const { proposalId, executionId } = await createProposal(pair);
    const store = new PrismaRelationshipsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );

    const accept = () =>
      store.create({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: 'RELATES_TO',
        source: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
        target: { objectType: 'WorkItem', objectId: pair.workItemB, revision: null },
        createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
        validFrom: new Date(),
        confidence: 0.6,
        sourceRationale: 'Synthetic race accept.',
        originatingAiExecutionRecordId: executionId,
        originatingAiProposalId: proposalId,
      });
    const rejectionStore = new PrismaAiInteractionStore(prisma);
    const reject = () =>
      rejectionStore.rejectRelationshipProposal({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        proposalId,
        rejectedByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        rejectedBySessionId: null,
        reason: 'Synthetic race reject.',
      });

    const results = await Promise.allSettled([accept(), reject()]);
    const edge = await prisma.relationship.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        originatingAiProposalId: proposalId,
      },
    });
    const rejection = await prisma.aiDraftProposalRejection.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        aiDraftProposalId: proposalId,
      },
    });
    expect(Boolean(edge) !== Boolean(rejection)).toBe(true);
    const rejectionResult = results[1];
    const losingPathObserved =
      results[0]?.status === 'rejected' ||
      (rejectionResult?.status === 'fulfilled' &&
        rejectionResult.value.status === 'VERSION_CONFLICT');
    expect(losingPathObserved).toBe(true);
  });

  it('rejects mismatched provenance and leaves no edge', async () => {
    const pair = await createWorkPair('mismatch');
    const first = await createProposal(pair);
    const second = await createProposal({
      ...pair,
      // force distinct work pair collision avoidance via unique edge key by swapping after create
    });

    const store = new PrismaRelationshipsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );
    await expect(
      store.create({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: 'RELATES_TO',
        source: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
        target: { objectType: 'WorkItem', objectId: pair.workItemB, revision: null },
        createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
        validFrom: new Date(),
        confidence: 0.6,
        sourceRationale: 'Synthetic mismatched provenance.',
        originatingAiExecutionRecordId: second.executionId,
        originatingAiProposalId: first.proposalId,
      }),
    ).rejects.toThrow(/AI provenance|invalid|rejected/i);

    await expect(
      prisma.relationship.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          originatingAiProposalId: first.proposalId,
        },
      }),
    ).resolves.toBeNull();
  });

  it('rejects an authoritative edge that differs from the immutable proposal payload', async () => {
    const pair = await createWorkPair('payload-mismatch');
    const proposal = await createProposal(pair);
    const store = new PrismaRelationshipsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );

    await expect(
      store.create({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        type: 'RELATES_TO',
        source: { objectType: 'WorkItem', objectId: pair.workItemB, revision: null },
        target: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
        createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
        validFrom: new Date(),
        confidence: 0.6,
        sourceRationale: 'Synthetic payload mismatch.',
        originatingAiExecutionRecordId: proposal.executionId,
        originatingAiProposalId: proposal.proposalId,
      }),
    ).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
      message: 'The relationship proposal is stale, invalid, or already dispositioned.',
    });

    await expect(
      prisma.relationship.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          originatingAiProposalId: proposal.proposalId,
        },
      }),
    ).resolves.toBeNull();
  });

  it('does not expose or reject a proposal through another organization scope', async () => {
    const pair = await createWorkPair('tenant-scope');
    const proposal = await createProposal(pair);
    const interactionStore = new PrismaAiInteractionStore(prisma);
    const otherOrganizationId = '0190f000-0000-7000-8000-000000000002';

    await expect(
      interactionStore.loadRelationshipProposal(otherOrganizationId, proposal.proposalId),
    ).resolves.toBeNull();
    await expect(
      interactionStore.rejectRelationshipProposal({
        organizationId: otherOrganizationId,
        proposalId: proposal.proposalId,
        rejectedByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        rejectedBySessionId: null,
        reason: 'Synthetic foreign-tenant attempt.',
      }),
    ).resolves.toEqual({ status: 'NOT_FOUND' });
    await expect(
      prisma.aiDraftProposalRejection.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          aiDraftProposalId: proposal.proposalId,
        },
      }),
    ).resolves.toBeNull();
  });

  it('accepts fresh document, reviewer, and latest-decision citations', async () => {
    const pair = await createWorkPair('extended-citations');
    const document = await prisma.document.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      include: {
        revisions: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
        },
      },
    });
    const documentRevision = document.revisions[0];
    if (!documentRevision) throw new Error('Synthetic document revision is required.');
    const decision = await prisma.decision.findFirstOrThrow({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
      include: {
        revisions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
        },
      },
    });
    const decisionRevision = decision.revisions[0];
    if (!decisionRevision) throw new Error('Synthetic decision revision is required.');
    const workCitation: SuggestionCitation = {
      recordKind: 'WORK_ITEM',
      recordId: pair.workItemA,
      revisionId: pair.snapshotA,
    };
    const cases: Array<{
      payload: RelationshipSuggestionPayload;
      citations: SuggestionCitation[];
    }> = [
      {
        payload: {
          kind: 'AFFECTED_DOCUMENT',
          relationshipType: 'RELATES_TO',
          source: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
          target: {
            objectType: 'Document',
            objectId: document.id,
            revision: { kind: 'DOCUMENT_REVISION', revisionId: documentRevision.id },
          },
          rationale: 'Synthetic affected-document citation.',
          confidence: 0.7,
        },
        citations: [
          workCitation,
          { recordKind: 'DOCUMENT', recordId: document.id, revisionId: documentRevision.id },
        ],
      },
      {
        payload: {
          kind: 'LIKELY_REVIEWER',
          relationshipType: 'REVIEWED_BY',
          source: {
            objectType: 'WorkItem',
            objectId: pair.workItemA,
            revision: { kind: 'WORK_ITEM_VERSION', version: 1 },
          },
          target: { objectType: 'Person', objectId: SYNTHETIC_ADMIN_PERSON_ID, revision: null },
          rationale: 'Synthetic reviewer citation.',
          confidence: 0.8,
        },
        citations: [
          workCitation,
          {
            recordKind: 'PERSON',
            recordId: SYNTHETIC_ADMIN_PERSON_ID,
            revisionId: null,
          },
        ],
      },
      {
        payload: {
          kind: 'RELATED_PRIOR_DECISION',
          relationshipType: 'RELATES_TO',
          source: {
            objectType: 'Decision',
            objectId: decision.id,
            revision: { kind: 'DECISION_REVISION', revisionId: decisionRevision.id },
          },
          target: { objectType: 'WorkItem', objectId: pair.workItemA, revision: null },
          rationale: 'Synthetic latest-decision citation.',
          confidence: 0.6,
        },
        citations: [
          {
            recordKind: 'DECISION',
            recordId: decision.id,
            revisionId: decisionRevision.id,
          },
          workCitation,
        ],
      },
    ];
    const store = new PrismaRelationshipsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );

    for (const testCase of cases) {
      const proposal = await createProposal({
        ...pair,
        payload: testCase.payload,
        citations: testCase.citations,
      });
      await expect(
        store.create({
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          type: testCase.payload.relationshipType,
          source: testCase.payload.source,
          target: testCase.payload.target,
          createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
          actorSessionId: null,
          validFrom: new Date(),
          confidence: testCase.payload.confidence,
          sourceRationale: testCase.payload.rationale,
          originatingAiExecutionRecordId: proposal.executionId,
          originatingAiProposalId: proposal.proposalId,
        }),
      ).resolves.toMatchObject({ originatingAiProposalId: proposal.proposalId });
    }
  });
});
