// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ADMIN_PERSON_ID,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaAiExecutionStore } from '../../src/ai/prisma-ai-execution.store';
import { PrismaDecisionsStore } from '../../src/decisions/prisma-decisions.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';

let prisma: PrismaService;

beforeAll(() => {
  prisma = new PrismaService();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('M3.3: authoritative AI proposal acceptance', () => {
  it('rejects a proposal when its cited work revision became stale before acceptance', async () => {
    const workItemId = randomUUID();
    const sequenceNumber =
      1_000_000 + (Number.parseInt(randomUUID().slice(0, 7), 16) % 900_000_000);
    const displayId = `WORK-${sequenceNumber}`;
    const originalTitle = `Synthetic citation freshness ${workItemId.slice(0, 8)}`;
    await prisma.workItem.create({
      data: {
        id: workItemId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        displayId,
        sequenceNumber,
        title: originalTitle,
        normalizedTitle: originalTitle.toLowerCase(),
        description: 'Synthetic work used only to prove proposal citation freshness.',
        type: 'ACTION',
        state: 'DRAFT',
        projectId: SYNTHETIC_PROJECT_ID,
        requesterPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        requestedDate: new Date('2026-08-16T12:00:00.000Z'),
        version: 1,
      },
    });
    const snapshot = await prisma.workItemVersionSnapshot.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        workItemId,
        version: 1,
      },
      select: { id: true },
    });

    const interactionRunId = randomUUID();
    const executionRecordId = randomUUID();
    const proposalId = randomUUID();
    const inputHash = 'a'.repeat(64);
    const outputHash = 'b'.repeat(64);
    await prisma.aiInteractionRun.create({
      data: {
        id: interactionRunId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        kind: 'DECISION_DRAFT_PROPOSAL',
        actorPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
        queryClass: 'DECISION_RECORD_DRAFT',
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
      task: 'DECISION_DRAFT_PROPOSAL',
      providerKind: 'fake',
      model: 'fake-deterministic',
      engine: 'in-process',
      promptTemplateVersion: 'decision-draft/v1',
      inputReference: { aiInteractionRunId: interactionRunId, inputSha256: inputHash },
      retrievalScope: { kind: 'ORGANIZATION' },
      policyContext: { action: 'decision.create', roles: ['ADMIN'], permissionVersion: null },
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
        kind: 'DECISION_RECORD_DRAFT',
        payload: { synthetic: true },
        payloadSha256: 'c'.repeat(64),
        providerOutputSha256: outputHash,
        citations: [{ recordKind: 'WORK_ITEM', recordId: workItemId, revisionId: snapshot.id }],
      },
    });

    const revisedTitle = `${originalTitle} revised`;
    await prisma.workItem.update({
      where: { id: workItemId },
      data: {
        title: revisedTitle,
        normalizedTitle: revisedTitle.toLowerCase(),
        version: { increment: 1 },
      },
    });

    const store = new PrismaDecisionsStore(
      prisma,
      new AuditService(() => new Date('2026-08-16T13:00:00.000Z'), randomUUID),
    );
    await expect(
      store.createRootAndFirstRevision({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        createdByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        actorSessionId: null,
        question: 'Should this stale synthetic proposal be accepted?',
        context: null,
        constraints: null,
        selectedOption: 'Do not accept',
        rationale: 'The cited revision changed before acceptance.',
        evidenceSummary: null,
        dissentOrUncertainty: null,
        decisionOwnerPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        decisionAuthorityPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        decisionDate: new Date('2026-08-16T13:00:00.000Z'),
        reconsiderationTrigger: null,
        reviewDate: null,
        recordedByPersonId: SYNTHETIC_ADMIN_PERSON_ID,
        alternatives: [{ label: 'Do not accept', description: null, selected: true }],
        consultedPersonIds: [],
        originatingAiExecutionRecordId: execution.id,
        originatingAiProposalId: proposalId,
      }),
    ).rejects.toThrow(/proposal citation is stale/i);

    await expect(
      prisma.decisionRevision.findFirst({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          originatingAiProposalId: proposalId,
        },
      }),
    ).resolves.toBeNull();
  });
});
