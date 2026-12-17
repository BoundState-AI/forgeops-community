// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  MES0_ERP_ADAPTER_CONTRACT_VERSION,
  MES3_SYNTHETIC_VISIBILITY,
  type Mes3TravelerRevision,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../infrastructure/database/prisma.service';
import type { MesTravelerInstanceDetail } from './mes-traveler.store';
import { PrismaMesTravelerStore } from './prisma-mes-traveler.store';

const organizationId = '0190f000-0000-7000-8000-000000000001';
const projectId = '0190f000-0000-7000-8000-000000000002';
const definitionId = '0190f000-0000-7000-8000-000000000003';
const revisionId = '0190f000-0000-7000-8000-000000000004';
const instanceId = '0190f000-0000-7000-8000-000000000005';
const bindingId = '0190f000-0000-7000-8000-000000000006';
const observationId = '0190f000-0000-7000-8000-000000000007';
const associationId = '0190f000-0000-7000-8000-000000000008';
const dispositionId = '0190f000-0000-7000-8000-000000000009';
const personId = '0190f000-0000-7000-8000-00000000000a';
const sessionId = '0190f000-0000-7000-8000-00000000000b';
const processBaselineId = '0190f000-0000-7000-8000-00000000000c';
const instructionDocumentId = '0190f000-0000-7000-8000-00000000000d';
const instructionRevisionId = '0190f000-0000-7000-8000-00000000000e';
const correlationId = '0190f000-0000-7000-8000-00000000000f';
const digest = 'a'.repeat(64);
const timestamp = new Date('2026-08-27T12:00:00.000Z');

function makeStore(prisma: object): PrismaMesTravelerStore {
  return new PrismaMesTravelerStore(
    prisma as unknown as PrismaService,
    { record: vi.fn() } as unknown as AuditService,
  );
}

function operationRow() {
  return {
    id: '0190f000-0000-7000-8000-000000000010',
    organizationId,
    revisionId,
    sequence: 1,
    operationKind: 'KITTING',
    displayId: 'OP-SYN-HN-001',
    instructionDocumentId,
    instructionRevisionId,
    mandatory: true,
    predecessorSequences: [],
    processBaselineJson: null,
  };
}

function revisionRow() {
  return {
    id: revisionId,
    organizationId,
    projectId,
    definitionId,
    revisionNumber: 1,
    state: 'DRAFT',
    processFamily: 'synthetic industrial pump-cover',
    processBaselineId,
    derivationRelationshipId: null,
    contentDigestSha256: digest,
    releasedAt: null,
    releasedByPersonId: null,
    releasedBySessionId: null,
    supersededAt: null,
    supersededByRevisionId: null,
    supersededByPersonId: null,
    supersededBySessionId: null,
    visibilityJson: MES3_SYNTHETIC_VISIBILITY,
    createdAt: timestamp,
    updatedAt: timestamp,
    operations: [operationRow()],
  };
}

function definitionRow() {
  return {
    id: definitionId,
    organizationId,
    projectId,
    displayId: 'TRV-SYN-HN-PUMP-COVER',
    processFamily: 'synthetic industrial pump-cover',
    currentReleasedRevisionId: null,
    visibilityJson: MES3_SYNTHETIC_VISIBILITY,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function bindingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: bindingId,
    organizationId,
    projectId,
    travelerInstanceId: instanceId,
    revisionId,
    bindingKind: 'INITIAL',
    supersedesBindingId: null,
    dispositionId: null,
    contentDigestSha256: digest,
    actorPersonId: personId,
    actorSessionId: sessionId,
    visibilityJson: MES3_SYNTHETIC_VISIBILITY,
    boundAt: timestamp,
    transactionId: 7n,
    ...overrides,
  };
}

function observationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: observationId,
    organizationId,
    projectId,
    travelerInstanceId: instanceId,
    adapterKind: 'ERP_WORK_ORDER',
    adapterContractVersion: MES0_ERP_ADAPTER_CONTRACT_VERSION,
    sourceShape: 'EPICOR_SHAPED',
    sourceSystem: 'SYNTHETIC_ERP',
    externalWorkOrderId: 'WO-SYN-HN-0001',
    expectedObservedRevision: 'A',
    observedRevision: 'A',
    observedStatus: 'RELEASED',
    observedPartDisplayId: 'PART-SYN-HN-0001',
    observedQuantity: 1,
    observedQuantityUnit: 'EA',
    observationTime: timestamp,
    observationTimeSource: 'ERP_SOURCE',
    forgeopsCommittedAt: timestamp,
    synchronizationStatus: 'CURRENT',
    adapterStatus: 'OK',
    snapshotDigestSha256: digest,
    correlationId,
    idempotencyKey: 'idem-mes3-observe-synthetic',
    actorPersonId: personId,
    actorSessionId: sessionId,
    visibilityJson: MES3_SYNTHETIC_VISIBILITY,
    createdAt: timestamp,
    transactionId: 8n,
    ...overrides,
  };
}

function associationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: associationId,
    organizationId,
    projectId,
    travelerInstanceId: instanceId,
    observationId,
    expectedExternalWorkOrderId: 'WO-SYN-HN-0001',
    expectedObservedRevision: 'A',
    observationSnapshotDigestSha256: digest,
    actorPersonId: personId,
    actorSessionId: sessionId,
    visibilityJson: MES3_SYNTHETIC_VISIBILITY,
    associatedAt: timestamp,
    transactionId: 9n,
    ...overrides,
  };
}

function dispositionRow() {
  return {
    id: dispositionId,
    organizationId,
    projectId,
    travelerInstanceId: instanceId,
    disposition: 'COMPLETE_UNDER_OLD_REVISION',
    fromRevisionId: revisionId,
    targetRevisionId: null,
    rationale: 'Synthetic disposition for persistence projection.',
    actorPersonId: personId,
    actorSessionId: sessionId,
    authorityRoleKeys: ['QUALITY_ENGINEER'],
    committedAt: timestamp,
    inputDigestSha256: digest,
    contentDigestSha256: digest,
    visibilityJson: MES3_SYNTHETIC_VISIBILITY,
    createdAt: timestamp,
    transactionId: 10n,
  };
}

function instanceRow() {
  return {
    id: instanceId,
    organizationId,
    projectId,
    definitionId,
    displayId: 'TRV-SYN-HN-PUMP-COVER-INST-0001',
    cardinality: 'SERIALIZED_UNIT',
    serializedUnitIdentityId: '0190f000-0000-7000-8000-000000000011',
    serializedUnitDisplayId: 'UNIT-SYN-HN-0001',
    visibilityJson: MES3_SYNTHETIC_VISIBILITY,
    createdAt: timestamp,
  };
}

type IdempotencyClaim = {
  organizationId: string;
  scope: string;
  key: string;
  fingerprint: string;
};

type InternalStore = {
  withIdempotency(
    claim: IdempotencyClaim,
    execute: (transaction: object) => Promise<string>,
  ): Promise<string>;
};

const claim: IdempotencyClaim = {
  organizationId,
  scope: 'mes.traveler.synthetic.command',
  key: 'idem-mes3-persistence-command',
  fingerprint: digest,
};

function invokeIdempotency(
  store: PrismaMesTravelerStore,
  execute: (transaction: object) => Promise<string> = async () => revisionId,
) {
  return (store as unknown as InternalStore).withIdempotency(claim, execute);
}

const mutationContext = {
  organizationId,
  actorPersonId: personId,
  actorSessionId: sessionId,
  idempotencyKey: 'idem-mes3-store-mutation',
  requestFingerprint: digest,
};

function transactionalStore(transactionParts: object, rootParts: object = {}) {
  const transaction = {
    idempotencyRecord: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
      update: vi.fn(),
    },
    ...transactionParts,
  };
  return makeStore({
    ...rootParts,
    $transaction: vi.fn(async (callback: (value: typeof transaction) => Promise<string>) =>
      callback(transaction),
    ),
  });
}

describe('Prisma MES3 traveler read projections', () => {
  it('distinguishes missing, mismatched, in-flight, and completed idempotency records', async () => {
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ requestFingerprint: 'b'.repeat(64), status: 'COMPLETED' })
      .mockResolvedValueOnce({ requestFingerprint: digest, status: 'IN_FLIGHT', resultRef: null })
      .mockResolvedValueOnce({
        requestFingerprint: digest,
        status: 'COMPLETED',
        resultRef: revisionId,
      });
    const store = makeStore({ idempotencyRecord: { findFirst } });

    await expect(
      store.findIdempotentResult(organizationId, claim.scope, claim.key, digest),
    ).resolves.toBeNull();
    await expect(
      store.findIdempotentResult(organizationId, claim.scope, claim.key, digest),
    ).resolves.toBe('mismatch');
    await expect(
      store.findIdempotentResult(organizationId, claim.scope, claim.key, digest),
    ).resolves.toEqual({ resultRef: null });
    await expect(
      store.findIdempotentResult(organizationId, claim.scope, claim.key, digest),
    ).resolves.toEqual({ resultRef: revisionId });
  });

  it('maps definitions, revisions, numeric observations, and their null read alternatives', async () => {
    const store = makeStore({
      travelerDefinition: {
        findFirst: vi.fn().mockResolvedValueOnce(definitionRow()).mockResolvedValueOnce(null),
      },
      travelerRevision: {
        findMany: vi.fn().mockResolvedValue([revisionRow()]),
        findFirst: vi.fn().mockResolvedValueOnce(revisionRow()).mockResolvedValueOnce(null),
      },
      travelerErpWorkOrderObservation: {
        findFirst: vi.fn().mockResolvedValueOnce(observationRow()).mockResolvedValueOnce(null),
      },
    });

    await expect(store.loadDefinition(organizationId, definitionId)).resolves.toMatchObject({
      definition: { id: definitionId },
      revisions: [{ id: revisionId, operations: [{ processBaseline: null }] }],
    });
    await expect(store.loadDefinition(organizationId, definitionId)).resolves.toBeNull();
    await expect(store.loadRevision(organizationId, revisionId)).resolves.toMatchObject({
      id: revisionId,
    });
    await expect(store.loadRevision(organizationId, revisionId)).resolves.toBeNull();
    await expect(store.loadErpObservation(organizationId, observationId)).resolves.toMatchObject({
      observedQuantity: 1,
    });
    await expect(store.loadErpObservation(organizationId, observationId)).resolves.toBeNull();
  });

  it('loads an incomplete BUILD_INITIATION seed privately but excludes it from public reads', async () => {
    const incompleteRevision = {
      ...revisionRow(),
      originType: 'BUILD_INITIATION',
      processFamily: null,
      processBaselineId: null,
      visibilityJson: null,
      operations: [],
    };
    const findMany = vi.fn();
    const store = makeStore({
      travelerDefinition: {
        findFirst: vi.fn().mockResolvedValue({
          ...definitionRow(),
          processFamily: null,
          visibilityJson: null,
        }),
      },
      travelerRevision: {
        findFirst: vi.fn().mockResolvedValue(incompleteRevision),
        findMany,
      },
    });

    await expect(store.loadDraftSeed(organizationId, revisionId)).resolves.toMatchObject({
      id: revisionId,
      originType: 'BUILD_INITIATION',
      state: 'DRAFT',
      processFamily: null,
      processBaselineId: null,
      operations: [],
    });
    await expect(store.loadRevision(organizationId, revisionId)).resolves.toBeNull();
    await expect(store.loadDefinition(organizationId, definitionId)).resolves.toBeNull();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('fails closed when a public definition contains an incomplete mature revision', async () => {
    const store = makeStore({
      travelerDefinition: { findFirst: vi.fn().mockResolvedValue(definitionRow()) },
      travelerRevision: {
        findMany: vi.fn().mockResolvedValue([
          {
            ...revisionRow(),
            processBaselineId: null,
          },
        ]),
      },
    });

    await expect(store.loadDefinition(organizationId, definitionId)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('maps the complete immutable instance graph and resolves its unique current leaf', async () => {
    const store = makeStore({
      travelerInstance: { findFirst: vi.fn().mockResolvedValue(instanceRow()) },
      travelerInstanceRevisionBinding: { findMany: vi.fn().mockResolvedValue([bindingRow()]) },
      travelerErpWorkOrderObservation: { findMany: vi.fn().mockResolvedValue([observationRow()]) },
      travelerErpWorkOrderAssociation: { findFirst: vi.fn().mockResolvedValue(associationRow()) },
      travelerSupersessionDisposition: { findMany: vi.fn().mockResolvedValue([dispositionRow()]) },
    });
    vi.spyOn(store, 'loadRevision').mockResolvedValue(
      revisionRow() as unknown as Mes3TravelerRevision,
    );

    await expect(store.loadInstance(organizationId, instanceId)).resolves.toMatchObject({
      instance: { state: 'OPEN', erpWorkOrderAssociationId: associationId },
      currentBinding: { id: bindingId },
      associatedObservation: { id: observationId },
      dispositions: [{ id: dispositionId }],
    });
  });

  it('fails closed for absent instances, ambiguous leaves, and missing bound revisions', async () => {
    const absentStore = makeStore({
      travelerInstance: { findFirst: vi.fn().mockResolvedValue(null) },
    });
    await expect(absentStore.loadInstance(organizationId, instanceId)).resolves.toBeNull();

    const graphPrisma = {
      travelerInstance: { findFirst: vi.fn().mockResolvedValue(instanceRow()) },
      travelerInstanceRevisionBinding: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            bindingRow(),
            bindingRow({ id: '0190f000-0000-7000-8000-000000000012' }),
          ]),
      },
      travelerErpWorkOrderObservation: { findMany: vi.fn().mockResolvedValue([]) },
      travelerErpWorkOrderAssociation: { findFirst: vi.fn().mockResolvedValue(null) },
      travelerSupersessionDisposition: { findMany: vi.fn().mockResolvedValue([]) },
    };
    await expect(
      makeStore(graphPrisma).loadInstance(organizationId, instanceId),
    ).rejects.toMatchObject({ code: 'INTERNAL' });

    const missingRevisionStore = makeStore({
      ...graphPrisma,
      travelerInstanceRevisionBinding: { findMany: vi.fn().mockResolvedValue([bindingRow()]) },
    });
    vi.spyOn(missingRevisionStore, 'loadRevision').mockResolvedValue(null);
    await expect(
      missingRevisionStore.loadInstance(organizationId, instanceId),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('reports released revision and projected instance state, including null alternatives', async () => {
    const store = makeStore({
      travelerRevision: {
        findFirst: vi.fn().mockResolvedValueOnce({ state: 'RELEASED' }).mockResolvedValueOnce(null),
      },
    });
    await expect(store.assertReleasedRevisionState(organizationId, revisionId)).resolves.toBe(
      'RELEASED',
    );
    await expect(store.assertReleasedRevisionState(organizationId, revisionId)).resolves.toBeNull();

    const detail = { instance: { state: 'PENDING_ASSOCIATION' } } as MesTravelerInstanceDetail;
    vi.spyOn(store, 'loadInstance').mockResolvedValueOnce(detail).mockResolvedValueOnce(null);
    await expect(store.assertInstanceState(organizationId, instanceId)).resolves.toBe(
      'PENDING_ASSOCIATION',
    );
    await expect(store.assertInstanceState(organizationId, instanceId)).resolves.toBeNull();
  });
});

describe('Prisma MES3 traveler idempotency transaction', () => {
  it('claims, executes, and completes a new command atomically', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
        update: vi.fn(),
      },
    };
    const store = makeStore({
      $transaction: vi.fn(async (callback: (value: typeof transaction) => Promise<string>) =>
        callback(transaction),
      ),
    });

    await expect(invokeIdempotency(store)).resolves.toBe(revisionId);
    expect(transaction.idempotencyRecord.create).toHaveBeenCalledTimes(1);
    expect(transaction.idempotencyRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'COMPLETED', resultRef: revisionId }),
      }),
    );
  });

  it('replays completed commands and rejects mismatched, incomplete, or empty results', async () => {
    const run = (existing: object | null, execute = async () => revisionId) => {
      const transaction = {
        idempotencyRecord: {
          findFirst: vi.fn().mockResolvedValue(existing),
          create: vi.fn(),
          update: vi.fn(),
        },
      };
      return invokeIdempotency(
        makeStore({
          $transaction: vi.fn(async (callback: (value: typeof transaction) => Promise<string>) =>
            callback(transaction),
          ),
        }),
        execute,
      );
    };

    await expect(
      run({ requestFingerprint: digest, status: 'COMPLETED', resultRef: revisionId }),
    ).resolves.toBe(revisionId);
    await expect(
      run({ requestFingerprint: 'b'.repeat(64), status: 'COMPLETED', resultRef: revisionId }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await expect(
      run({ requestFingerprint: digest, status: 'IN_FLIGHT', resultRef: null }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(run(null, async () => '')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('recovers a concurrent claim by exact or composite unique target', async () => {
    const existing = { requestFingerprint: digest, status: 'COMPLETED', resultRef: revisionId };
    for (const target of [
      'idempotency_records_organization_id_scope_key_key',
      ['organization_id', 'scope', 'key'],
    ]) {
      const store = makeStore({
        $transaction: vi.fn().mockRejectedValue({ code: 'P2002', meta: { target } }),
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(existing) },
      });
      await expect(invokeIdempotency(store)).resolves.toBe(revisionId);
    }
  });

  it('rejects concurrent mismatches and incomplete concurrent claims', async () => {
    const conflict = {
      code: 'P2002',
      meta: { target: 'idempotency_records_organization_id_scope_key_key' },
    };
    for (const existing of [
      null,
      { requestFingerprint: 'b'.repeat(64), status: 'COMPLETED', resultRef: revisionId },
    ]) {
      const store = makeStore({
        $transaction: vi.fn().mockRejectedValue(conflict),
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(existing) },
      });
      await expect(invokeIdempotency(store)).rejects.toMatchObject({
        code: 'IDEMPOTENCY_KEY_REUSED',
      });
    }

    const incompleteStore = makeStore({
      $transaction: vi.fn().mockRejectedValue(conflict),
      idempotencyRecord: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ requestFingerprint: digest, status: 'IN_FLIGHT', resultRef: null }),
      },
    });
    await expect(invokeIdempotency(incompleteStore)).rejects.toMatchObject({
      code: 'VERSION_CONFLICT',
    });
  });

  it('normalizes persistence conflicts but preserves unrelated failures', async () => {
    for (const error of [
      { code: 'P2002', meta: { target: ['organization_id', 'other_column'] } },
      { code: 'P2039' },
    ]) {
      const store = makeStore({ $transaction: vi.fn().mockRejectedValue(error) });
      await expect(invokeIdempotency(store)).rejects.toMatchObject({ code: 'CONFLICT' });
    }

    const failure = new Error('synthetic database failure');
    const store = makeStore({ $transaction: vi.fn().mockRejectedValue(failure) });
    await expect(invokeIdempotency(store)).rejects.toBe(failure);
  });
});

describe('Prisma MES3 traveler atomic mutation refusals', () => {
  const associationParams: Parameters<PrismaMesTravelerStore['associateErpObservation']>[0] = {
    ...mutationContext,
    instanceId,
    observationId,
    associationId,
    expectedExternalWorkOrderId: 'WO-SYN-HN-0001',
    expectedObservedRevision: null,
    visibility: MES3_SYNTHETIC_VISIBILITY,
  };

  it('associates an accepted immutable ERP observation and projects the association', async () => {
    const create = vi.fn();
    const store = transactionalStore(
      {
        $queryRaw: vi.fn().mockResolvedValue([{ projectId }]),
        travelerErpWorkOrderObservation: {
          findMany: vi.fn().mockResolvedValue([observationRow()]),
        },
        travelerErpWorkOrderAssociation: { create },
      },
      {
        travelerErpWorkOrderAssociation: {
          findFirst: vi.fn().mockResolvedValue(associationRow()),
        },
      },
    );

    await expect(store.associateErpObservation(associationParams)).resolves.toMatchObject({
      id: associationId,
      observationId,
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('fails closed when association inputs disappear or the observation gate refuses them', async () => {
    const missingInstanceStore = transactionalStore({
      $queryRaw: vi.fn().mockResolvedValue([]),
    });
    await expect(
      missingInstanceStore.associateErpObservation(associationParams),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const missingObservationStore = transactionalStore({
      $queryRaw: vi.fn().mockResolvedValue([{ projectId }]),
      travelerErpWorkOrderObservation: { findMany: vi.fn().mockResolvedValue([]) },
    });
    await expect(
      missingObservationStore.associateErpObservation(associationParams),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const refusedObservationStore = transactionalStore({
      $queryRaw: vi.fn().mockResolvedValue([{ projectId }]),
      travelerErpWorkOrderObservation: {
        findMany: vi.fn().mockResolvedValue([observationRow({ adapterStatus: 'STALE' })]),
      },
    });
    await expect(
      refusedObservationStore.associateErpObservation(associationParams),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { code: 'ERP_OBSERVATION_BLOCKED' } });
  });

  it('rejects missing, immutable, and stale-digest draft updates inside the row lock', async () => {
    const params: Parameters<PrismaMesTravelerStore['updateDraftRevision']>[0] = {
      ...mutationContext,
      revisionId,
      contentDigestSha256: digest,
      expectedContentDigestSha256: digest,
    };

    await expect(
      transactionalStore({ $queryRaw: vi.fn().mockResolvedValue([]) }).updateDraftRevision(params),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      transactionalStore({
        $queryRaw: vi
          .fn()
          .mockResolvedValue([{ id: revisionId, projectId, state: 'RELEASED', digest }]),
      }).updateDraftRevision(params),
    ).rejects.toMatchObject({ details: { code: 'REVISION_IMMUTABLE' } });
    await expect(
      transactionalStore({
        $queryRaw: vi
          .fn()
          .mockResolvedValue([
            { id: revisionId, projectId, state: 'DRAFT', digest: 'b'.repeat(64) },
          ]),
      }).updateDraftRevision(params),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('replaces draft operations atomically and maps non-null operation baselines', async () => {
    const operation = {
      id: operationRow().id,
      sequence: 1,
      operationKind: 'KITTING' as const,
      displayId: 'OP-SYN-HN-001',
      instructionDocumentId,
      instructionRevisionId,
      mandatory: true,
      predecessorSequences: [],
      processBaseline: {
        mode: 'MES_NATIVE' as const,
        mesEnvelopeId: '0190f000-0000-7000-8000-000000000013',
      },
    };
    const create = vi.fn();
    const store = transactionalStore({
      $queryRaw: vi.fn().mockResolvedValue([{ id: revisionId, projectId, state: 'DRAFT', digest }]),
      travelerRevisionOperation: { deleteMany: vi.fn(), create },
      travelerRevision: { update: vi.fn() },
    });
    vi.spyOn(store, 'loadRevision').mockResolvedValue(
      revisionRow() as unknown as Mes3TravelerRevision,
    );

    await expect(
      store.updateDraftRevision({
        ...mutationContext,
        revisionId,
        operations: [operation],
        contentDigestSha256: digest,
      }),
    ).resolves.toMatchObject({ id: revisionId });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ processBaselineJson: operation.processBaseline }),
      }),
    );
  });

  it('persists complete BUILD_INITIATION maturation across definition and revision fields', async () => {
    const operation = {
      id: operationRow().id,
      sequence: 1,
      operationKind: 'KITTING' as const,
      displayId: 'OP-SYN-HN-001',
      instructionDocumentId,
      instructionRevisionId,
      mandatory: true,
      predecessorSequences: [],
      processBaseline: null,
    };
    const updateDefinition = vi.fn();
    const updateRevision = vi.fn();
    const createOperation = vi.fn();
    const store = transactionalStore({
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: revisionId,
          definitionId,
          projectId,
          state: 'DRAFT',
          digest,
          originType: 'BUILD_INITIATION',
          processFamily: null,
        },
      ]),
      travelerDefinition: { update: updateDefinition },
      travelerRevisionOperation: {
        deleteMany: vi.fn(),
        create: createOperation,
      },
      travelerRevision: { update: updateRevision },
    });
    vi.spyOn(store, 'loadRevision').mockResolvedValue(
      revisionRow() as unknown as Mes3TravelerRevision,
    );

    await expect(
      store.updateDraftRevision({
        ...mutationContext,
        revisionId,
        processFamily: 'synthetic industrial pump-cover',
        processBaselineId,
        visibility: MES3_SYNTHETIC_VISIBILITY,
        operations: [operation],
        contentDigestSha256: digest,
      }),
    ).resolves.toMatchObject({ id: revisionId });
    expect(updateDefinition).toHaveBeenCalledWith({
      where: { id: definitionId },
      data: {
        processFamily: 'synthetic industrial pump-cover',
        visibilityJson: MES3_SYNTHETIC_VISIBILITY,
        updatedAt: expect.any(Date),
      },
    });
    expect(updateRevision).toHaveBeenCalledWith({
      where: { id: revisionId },
      data: {
        processFamily: 'synthetic industrial pump-cover',
        visibilityJson: MES3_SYNTHETIC_VISIBILITY,
        processBaselineId,
        contentDigestSha256: digest,
        updatedAt: expect.any(Date),
      },
    });
    expect(createOperation).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          revisionId,
          sequence: 1,
          operationKind: 'KITTING',
        }),
      }),
    );
  });

  it('rejects changing an established BUILD_INITIATION process family inside the row lock', async () => {
    const updateDefinition = vi.fn();
    const updateRevision = vi.fn();
    const store = transactionalStore({
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: revisionId,
          definitionId,
          projectId,
          state: 'DRAFT',
          digest,
          originType: 'BUILD_INITIATION',
          processFamily: 'synthetic industrial pump-cover',
        },
      ]),
      travelerDefinition: { update: updateDefinition },
      travelerRevision: { update: updateRevision },
    });

    await expect(
      store.updateDraftRevision({
        ...mutationContext,
        revisionId,
        processFamily: 'different synthetic process family',
        visibility: MES3_SYNTHETIC_VISIBILITY,
        contentDigestSha256: digest,
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { code: 'PROCESS_FAMILY_IMMUTABLE' },
    });
    expect(updateDefinition).not.toHaveBeenCalled();
    expect(updateRevision).not.toHaveBeenCalled();
  });

  it('refuses absent and stale-digest releases inside the revision lock', async () => {
    const params: Parameters<PrismaMesTravelerStore['releaseRevision']>[0] = {
      ...mutationContext,
      revisionId,
      relationshipId: '0190f000-0000-7000-8000-000000000014',
      relationshipStateEventId: '0190f000-0000-7000-8000-000000000015',
      expectedContentDigestSha256: digest,
    };
    await expect(
      transactionalStore({ $queryRaw: vi.fn().mockResolvedValue([]) }).releaseRevision(params),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      transactionalStore({
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: revisionId,
            definitionId,
            projectId,
            processBaselineId,
            state: 'DRAFT',
            digest: 'b'.repeat(64),
          },
        ]),
      }).releaseRevision(params),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('refuses missing draft projections and invalid successor predecessors', async () => {
    const replayTransaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue({
          requestFingerprint: digest,
          status: 'COMPLETED',
          resultRef: revisionId,
        }),
      },
    };
    const replayStore = makeStore({
      $transaction: vi.fn(async (callback: (value: typeof replayTransaction) => Promise<string>) =>
        callback(replayTransaction),
      ),
    });
    vi.spyOn(replayStore, 'loadRevision').mockResolvedValue(null);
    const draftParams: Parameters<PrismaMesTravelerStore['createDraft']>[0] = {
      ...mutationContext,
      projectId,
      definitionId,
      revisionId,
      displayId: 'TRV-SYN-HN-PUMP-COVER',
      processFamily: 'synthetic industrial pump-cover',
      processBaselineId,
      contentDigestSha256: digest,
      operations: [],
      visibility: MES3_SYNTHETIC_VISIBILITY,
    };
    await expect(replayStore.createDraft(draftParams)).rejects.toMatchObject({ code: 'INTERNAL' });
    vi.spyOn(replayStore, 'loadRevision').mockResolvedValue(
      revisionRow() as unknown as Mes3TravelerRevision,
    );
    vi.spyOn(replayStore, 'loadDefinition').mockResolvedValue(null);
    await expect(replayStore.createDraft(draftParams)).rejects.toMatchObject({ code: 'INTERNAL' });

    const successorParams: Parameters<PrismaMesTravelerStore['createSuccessorDraft']>[0] = {
      ...mutationContext,
      predecessorRevisionId: revisionId,
      newRevisionId: '0190f000-0000-7000-8000-000000000018',
      rationale: 'Synthetic successor refusal coverage.',
      contentDigestSha256: digest,
      operations: [],
    };
    await expect(
      transactionalStore({ $queryRaw: vi.fn().mockResolvedValue([]) }).createSuccessorDraft(
        successorParams,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      transactionalStore({
        $queryRaw: vi.fn().mockResolvedValue([
          {
            definitionId,
            projectId,
            revisionNumber: 1,
            processFamily: 'synthetic industrial pump-cover',
            processBaselineId,
            state: 'DRAFT',
            visibilityJson: MES3_SYNTHETIC_VISIBILITY,
          },
        ]),
      }).createSuccessorDraft(successorParams),
    ).rejects.toMatchObject({ details: { code: 'REVISION_NOT_RELEASED' } });
  });

  it('refuses invalid disposition resource and target combinations inside the instance lock', async () => {
    const baseParams: Parameters<PrismaMesTravelerStore['recordDisposition']>[0] = {
      ...mutationContext,
      instanceId,
      dispositionId,
      migrationBindingId: null,
      disposition: 'COMPLETE_UNDER_OLD_REVISION',
      fromRevisionId: revisionId,
      targetRevisionId: null,
      rationale: 'Synthetic row-lock refusal coverage.',
      authorityRoleKeys: ['QUALITY_ENGINEER'],
      inputDigestSha256: digest,
      contentDigestSha256: digest,
      visibility: MES3_SYNTHETIC_VISIBILITY,
    };
    await expect(
      transactionalStore({ $queryRaw: vi.fn().mockResolvedValue([]) }).recordDisposition(
        baseParams,
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const lockedParts = {
      $queryRaw: vi.fn().mockResolvedValue([{ projectId, definitionId }]),
      travelerInstanceRevisionBinding: { findMany: vi.fn().mockResolvedValue([bindingRow()]) },
    };
    await expect(
      transactionalStore(lockedParts).recordDisposition({
        ...baseParams,
        disposition: 'MIGRATE_TO_NEW_REVISION',
      }),
    ).rejects.toMatchObject({ details: { code: 'DISPOSITION_INVALID' } });
    await expect(
      transactionalStore(lockedParts).recordDisposition({
        ...baseParams,
        targetRevisionId: '0190f000-0000-7000-8000-000000000016',
      }),
    ).rejects.toMatchObject({ details: { code: 'DISPOSITION_INVALID' } });

    await expect(
      transactionalStore({
        ...lockedParts,
        travelerRevision: { findFirst: vi.fn().mockResolvedValue(null) },
      }).recordDisposition({
        ...baseParams,
        disposition: 'MIGRATE_TO_NEW_REVISION',
        targetRevisionId: '0190f000-0000-7000-8000-000000000016',
        migrationBindingId: '0190f000-0000-7000-8000-000000000017',
      }),
    ).rejects.toMatchObject({ details: { code: 'DISPOSITION_INVALID' } });
  });
});
