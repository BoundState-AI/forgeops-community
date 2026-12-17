// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { createAppendixARules, SYNTHETIC_ORGANIZATION_ID } from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import { PrismaProcessAssuranceStore } from './prisma-process-assurance.store';

function audit(): AuditService {
  return new AuditService(
    () => new Date('2026-08-13T12:00:00.000Z'),
    () => '0190f000-0000-7000-8000-0000000000d1',
  );
}

describe('PrismaProcessAssuranceStore', () => {
  it('maps missing rows to null and foreign lists to empty', async () => {
    const prisma = {
      processAssurancePilot: { findFirst: vi.fn().mockResolvedValue(null) },
      processAssuranceMaterialIdentity: { findMany: vi.fn().mockResolvedValue([]) },
      processAssuranceApplicabilityMatrix: { findFirst: vi.fn().mockResolvedValue(null) },
      processAssuranceAuthoritySeat: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    await expect(store.findPilot(SYNTHETIC_ORGANIZATION_ID, 'missing')).resolves.toBeNull();
    await expect(store.listMaterialIdentities(SYNTHETIC_ORGANIZATION_ID)).resolves.toEqual([]);
    await expect(store.findMatrix(SYNTHETIC_ORGANIZATION_ID, 'missing')).resolves.toBeNull();
    await expect(
      store.findReleasedMatrix(SYNTHETIC_ORGANIZATION_ID, 'missing'),
    ).resolves.toBeNull();
    await expect(
      store.findSeat(SYNTHETIC_ORGANIZATION_ID, 'missing', 'TECHNICAL'),
    ).resolves.toBeNull();
  });

  it('publishes a matrix and assigns a seat inside a transaction', async () => {
    const rules = createAppendixARules();
    const matrixRow = {
      id: '0190f000-0000-7000-8000-0000000000a2',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: '0190f000-0000-7000-8000-0000000000a0',
      version: 1,
      state: 'RELEASED',
      ownerPersonId: '0190f000-0000-7000-8000-000000000023',
      firstReviewerPersonId: '0190f000-0000-7000-8000-000000000021',
      secondReviewerPersonId: '0190f000-0000-7000-8000-000000000022',
      rules: rules.map((rule) => ({
        ruleKey: rule.id,
        sortOrder: rule.order,
        predicates: rule.predicates,
        requiredDomains: rule.requiredDomains,
        permittedEvidenceTypes: rule.permittedEvidenceTypes,
        defaultAction: rule.defaultAction,
      })),
    };
    const transaction = {
      processAssuranceApplicabilityMatrix: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue(matrixRow),
      },
      processAssuranceAuthoritySeat: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({ id: '0190f000-0000-7000-8000-0000000000e1' }),
      },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => Promise<unknown>) =>
        fn(transaction),
      ),
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    const published = await store.publishMatrix({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: matrixRow.pilotId,
      matrixId: matrixRow.id,
      actorPersonId: '0190f000-0000-7000-8000-000000000023',
      actorSessionId: '0190f000-0000-7000-8000-0000000000c0',
      firstReviewerPersonId: matrixRow.firstReviewerPersonId,
      secondReviewerPersonId: matrixRow.secondReviewerPersonId,
      publishedAt: new Date('2026-08-13T12:00:00.000Z'),
    });

    expect(published.state).toBe('RELEASED');
    expect(published.rules).toHaveLength(rules.length);
    expect(transaction.processAssuranceApplicabilityMatrix.updateMany).toHaveBeenCalledWith({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId: matrixRow.pilotId,
        state: 'RELEASED',
        id: { not: matrixRow.id },
      },
      data: { state: 'SUPERSEDED' },
    });
    expect(transaction.processAssuranceApplicabilityMatrix.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId_id: {
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            id: matrixRow.id,
          },
          pilotId: matrixRow.pilotId,
        },
      }),
    );

    await store.upsertSeat({
      id: '0190f000-0000-7000-8000-0000000000e0',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: matrixRow.pilotId,
      seat: 'TECHNICAL',
      holderPersonId: '0190f000-0000-7000-8000-000000000025',
      deputyPersonId: '0190f000-0000-7000-8000-000000000021',
      actorPersonId: '0190f000-0000-7000-8000-000000000023',
      actorSessionId: '0190f000-0000-7000-8000-0000000000c0',
    });

    expect(transaction.processAssuranceAuthoritySeat.upsert).toHaveBeenCalled();
    expect(transaction.activityEvent.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ objectId: '0190f000-0000-7000-8000-0000000000e1' }),
      }),
    );
  });

  it('returns the winning approval when a concurrent insert takes the actor-target revision key', async () => {
    const input = {
      id: '0190f000-0000-7000-8000-0000000000f0',
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      actorPersonId: '0190f000-0000-7000-8000-000000000023',
      actorSessionId: '0190f000-0000-7000-8000-0000000000c0',
      targetType: 'ProcessAssuranceApplicabilityMatrix',
      targetId: '0190f000-0000-7000-8000-0000000000a2',
      targetRevision: 1,
      decision: 'APPROVE' as const,
    };
    const concurrentApproval = {
      id: '0190f000-0000-7000-8000-0000000000f1',
      actorPersonId: input.actorPersonId,
      actorSessionId: input.actorSessionId,
      seat: null,
      roleContext: null,
      decision: input.decision,
      targetRevision: input.targetRevision,
    };
    const transaction = {
      approvalEvent: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockRejectedValue({
          code: 'P2002',
          meta: {
            target: [
              'organization_id',
              'actor_person_id',
              'target_type',
              'target_id',
              'target_revision',
            ],
          },
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => Promise<unknown>) =>
        fn(transaction),
      ),
      approvalEvent: { findFirst: vi.fn().mockResolvedValue(concurrentApproval) },
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    await expect(store.recordApproval(input)).resolves.toEqual(concurrentApproval);
    expect(prisma.approvalEvent.findFirst).toHaveBeenCalledWith({
      where: {
        organizationId: input.organizationId,
        actorPersonId: input.actorPersonId,
        targetType: input.targetType,
        targetId: input.targetId,
        targetRevision: input.targetRevision,
      },
    });
  });

  it('records a gate evaluation and its immutable audit event in one transaction', async () => {
    const evaluationId = '0190f000-0000-7000-8000-0000000000f2';
    const pilotId = '0190f000-0000-7000-8000-0000000000a0';
    const evaluatorPersonId = '0190f000-0000-7000-8000-000000000023';
    const evaluatorSessionId = '0190f000-0000-7000-8000-0000000000c0';
    const transaction = {
      processAssuranceGateEvaluation: {
        create: vi.fn().mockImplementation(async ({ data }) => data),
      },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => Promise<unknown>) =>
        fn(transaction),
      ),
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    const recorded = await store.createEvaluation({
      id: evaluationId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId,
      matrixId: null,
      matrixVersion: null,
      manifestId: null,
      evaluatorPersonId,
      evaluatorSessionId,
      snapshot: { gate: 'G0' } as never,
      snapshotSha256: 'a'.repeat(64),
      result: { gate: 'G0', status: 'FAIL' } as never,
    });

    expect(recorded.id).toBe(evaluationId);
    expect(transaction.processAssuranceGateEvaluation.create).toHaveBeenCalledOnce();
    expect(transaction.activityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorPersonId: evaluatorPersonId,
          actorSessionId: evaluatorSessionId,
          action: 'processAssurance.gate.evaluate',
          objectId: evaluationId,
          details: expect.objectContaining({ pilotId, snapshotSha256: 'a'.repeat(64) }),
        }),
      }),
    );
  });

  it('does not hide a P2002 from a different constraint as approval idempotency', async () => {
    const error = { code: 'P2002', meta: { target: 'unrelated_unique_key' } };
    const transaction = {
      approvalEvent: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockRejectedValue(error),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => Promise<unknown>) =>
        fn(transaction),
      ),
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    await expect(
      store.recordApproval({
        id: '0190f000-0000-7000-8000-0000000000f0',
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: '0190f000-0000-7000-8000-000000000023',
        actorSessionId: '0190f000-0000-7000-8000-0000000000c0',
        targetType: 'ProcessAssuranceApplicabilityMatrix',
        targetId: '0190f000-0000-7000-8000-0000000000a2',
        targetRevision: 1,
        decision: 'APPROVE',
      }),
    ).rejects.toBe(error);
  });

  it('seeds the CS0 contract tables in one transaction', async () => {
    const transaction = {
      processAssurancePilot: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      processAssuranceFixtureManifestRevision: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      processAssuranceMaterialIdentity: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      processAssuranceApplicabilityRule: {
        create: vi.fn().mockResolvedValue({}),
      },
      processAssuranceApplicabilityMatrix: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => Promise<unknown>) =>
        fn(transaction),
      ),
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());
    const rules = createAppendixARules();

    await store.seedContract({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: '0190f000-0000-7000-8000-000000000090',
      pilotId: '0190f000-0000-7000-8000-0000000000a0',
      displayKey: 'SYN-PILOT-CS-4340-4330-01',
      manifestId: '0190f000-0000-7000-8000-0000000000a1',
      manifestVersion: 1,
      manifestFormat: 'forgeops.process-assurance-fixture/v1',
      contentSha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      pins: [],
      identities: [
        {
          id: '0190f000-0000-7000-8000-0000000000b0',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          identityKey: 'sae-4340-uns-g43400',
          designationSystem: 'SAE',
          designation: '4340',
          gradeVariant: null,
          governingSpecFamily: null,
          governingSpecRevision: 'ISSUE_UNVERIFIED',
          productForm: null,
          condition: null,
          manufacturingRoute: null,
          fieldClassifications: { designation: 'PUBLIC_MATERIAL' },
          revision: 1,
        },
      ],
      matrixId: '0190f000-0000-7000-8000-0000000000a2',
      matrixVersion: 2,
      matrixOwnerPersonId: '0190f000-0000-7000-8000-000000000023',
      rules,
    });

    expect(transaction.processAssurancePilot.create).toHaveBeenCalled();
    expect(transaction.processAssuranceMaterialIdentity.create).toHaveBeenCalled();
    expect(transaction.processAssuranceApplicabilityRule.create).toHaveBeenCalledTimes(
      rules.length,
    );
  });

  it('does not overwrite an existing fixture revision or matrix', async () => {
    const transaction = {
      processAssurancePilot: {
        findFirst: vi.fn().mockResolvedValue({
          id: '0190f000-0000-7000-8000-0000000000a0',
          currentManifestId: '0190f000-0000-7000-8000-0000000000a1',
        }),
        create: vi.fn(),
        update: vi.fn(),
      },
      processAssuranceFixtureManifestRevision: {
        findFirst: vi.fn().mockResolvedValue({ id: '0190f000-0000-7000-8000-0000000000a1' }),
        create: vi.fn(),
      },
      processAssuranceMaterialIdentity: {
        findFirst: vi.fn().mockResolvedValue({ id: 'existing' }),
        create: vi.fn(),
      },
      processAssuranceApplicabilityMatrix: {
        findFirst: vi.fn().mockResolvedValue({ id: '0190f000-0000-7000-8000-0000000000a2' }),
        create: vi.fn(),
      },
      processAssuranceApplicabilityRule: { create: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => Promise<unknown>) =>
        fn(transaction),
      ),
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    await store.seedContract({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: '0190f000-0000-7000-8000-000000000090',
      pilotId: '0190f000-0000-7000-8000-0000000000a0',
      displayKey: 'SYN-PILOT-CS-4340-4330-01',
      manifestId: '0190f000-0000-7000-8000-0000000000a1',
      manifestVersion: 1,
      manifestFormat: 'forgeops.process-assurance-fixture/v1',
      contentSha256: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      pins: [],
      identities: [
        {
          id: '0190f000-0000-7000-8000-0000000000b0',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          identityKey: 'sae-4340-uns-g43400',
          designationSystem: 'SAE',
          designation: '4340',
          gradeVariant: null,
          governingSpecFamily: null,
          governingSpecRevision: 'ISSUE_UNVERIFIED',
          productForm: null,
          condition: null,
          manufacturingRoute: null,
          fieldClassifications: { designation: 'PUBLIC_MATERIAL' },
          revision: 1,
        },
      ],
      matrixId: '0190f000-0000-7000-8000-0000000000a2',
      matrixVersion: 2,
      matrixOwnerPersonId: '0190f000-0000-7000-8000-000000000023',
      rules: createAppendixARules(),
    });

    expect(transaction.processAssuranceFixtureManifestRevision.create).not.toHaveBeenCalled();
    expect(transaction.processAssuranceApplicabilityMatrix.create).not.toHaveBeenCalled();
    expect(transaction.processAssuranceApplicabilityRule.create).not.toHaveBeenCalled();
  });

  it('delegates closure WorkItem creation to the governed work store in the same transaction', async () => {
    const projectId = '0190f000-0000-7000-8000-000000000090';
    const pilotId = '0190f000-0000-7000-8000-0000000000a0';
    const caseId = '0190f000-0000-7000-8000-0000000000c1';
    const gapId = '0190f000-0000-7000-8000-0000000000d0';
    const workItemId = '0190f000-0000-7000-8000-0000000000e0';
    const actorPersonId = '0190f000-0000-7000-8000-000000000023';
    const actorSessionId = '0190f000-0000-7000-8000-0000000000f0';
    const createdAt = new Date('2026-08-13T12:00:00.000Z');
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      processAssuranceGap: {
        create: vi.fn().mockResolvedValue({
          id: gapId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId,
          pilotId,
          caseId,
          dispositionId: null,
          gateEvaluationId: null,
          origin: 'HUMAN_COMMAND',
          domain: 'APPLICATION',
          code: 'G0.APPLICATION.FUNCTION',
          message: 'Function evidence is missing.',
          ownerSeat: 'TECHNICAL',
          ownerPersonId: actorPersonId,
          state: 'OPEN',
          createdAt,
        }),
      },
      processAssuranceGapWorkItem: {
        create: vi.fn().mockResolvedValue({
          id: '0190f000-0000-7000-8000-0000000000e1',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId,
          gapId,
          workItemId,
          linkType: 'CLOSURE_ACTION',
          createdAt,
        }),
      },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (tx: typeof transaction) => Promise<unknown>) =>
        fn(transaction),
      ),
    };
    const createLinkedClosureAction = vi.fn().mockResolvedValue({
      id: workItemId,
      displayId: 'WORK-000001',
    });
    const store = new PrismaProcessAssuranceStore(prisma as never, audit(), {
      createLinkedClosureAction,
    } as never);

    await expect(
      store.createHumanGap({
        id: gapId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId,
        pilotId,
        caseId,
        code: 'G0.APPLICATION.FUNCTION',
        message: 'Function evidence is missing.',
        ownerSeat: 'TECHNICAL',
        domain: 'APPLICATION',
        ownerPersonId: actorPersonId,
        actorPersonId,
        actorSessionId,
        idempotencyKey: 'cs1-gap-command-0001',
        requestFingerprint: 'f'.repeat(64),
      }),
    ).resolves.toMatchObject({
      gap: { id: gapId },
      workItem: { workItemId, workItemDisplayId: 'WORK-000001' },
    });

    expect(createLinkedClosureAction).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId,
        linkedObjectType: 'ProcessAssuranceGap',
        linkedObjectId: gapId,
      }),
    );
    expect(transaction.processAssuranceGapWorkItem.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ gapId, workItemId }) }),
    );
  });

  it('maps a found pilot, identity, seat, and matrix', async () => {
    const prisma = {
      processAssurancePilot: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'p',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: 'proj',
          displayKey: 'k',
          dataClassification: 'SYNTHETIC',
          retentionMethod: 'r',
          currentManifestId: null,
          version: 1,
        }),
      },
      processAssuranceMaterialIdentity: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'i',
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            identityKey: 'k',
            designationSystem: 'SAE',
            designation: '4340',
            gradeVariant: null,
            governingSpecFamily: null,
            governingSpecRevision: 'ISSUE_UNVERIFIED',
            productForm: null,
            condition: null,
            manufacturingRoute: null,
            fieldClassifications: null,
          },
        ]),
      },
      processAssuranceApplicabilityMatrix: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'm',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: 'p',
          version: 1,
          state: 'DRAFT',
          ownerPersonId: 'o',
          firstReviewerPersonId: null,
          secondReviewerPersonId: null,
          rules: [
            {
              ruleKey: 'r1',
              sortOrder: 1,
              predicates: {
                identityKey: null,
                designation: null,
                isCandidate: null,
                isNewProduct: null,
                criticality: null,
                intendedEvidenceUse: null,
                supplierManufacturingChange: null,
                invokedRequirements: null,
              },
              requiredDomains: ['SAMPLING'],
              permittedEvidenceTypes: ['MEASURED'],
              defaultAction: 'REQUIRE',
            },
          ],
        }),
      },
      processAssuranceAuthoritySeat: {
        findFirst: vi.fn().mockResolvedValue({
          holderPersonId: 'h',
          deputyPersonId: 'd',
        }),
      },
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    await expect(store.findPilot(SYNTHETIC_ORGANIZATION_ID, 'p')).resolves.toMatchObject({
      displayKey: 'k',
    });
    await expect(store.listMaterialIdentities(SYNTHETIC_ORGANIZATION_ID)).resolves.toHaveLength(1);
    await expect(store.findMatrix(SYNTHETIC_ORGANIZATION_ID, 'm')).resolves.toMatchObject({
      rules: [{ id: 'r1' }],
    });
    await expect(store.findSeat(SYNTHETIC_ORGANIZATION_ID, 'p', 'QUALITY')).resolves.toEqual({
      holderPersonId: 'h',
      deputyPersonId: 'd',
    });
  });
});
