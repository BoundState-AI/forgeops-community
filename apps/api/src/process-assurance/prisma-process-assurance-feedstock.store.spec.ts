// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_CHARACTERIZATION_METHOD_IDS,
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
  SYNTHETIC_FEEDSTOCK_LOT_IDS,
  SYNTHETIC_FEEDSTOCK_PRODUCT_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_POWDER_SAMPLE_IDS,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import { PrismaProcessAssuranceStore } from './prisma-process-assurance.store';

const at = new Date('2026-08-18T00:00:00.000Z');
const organizationId = SYNTHETIC_ORGANIZATION_ID;
const projectId = SYNTHETIC_PROJECT_ID;
const pilotId = SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID;
const personId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;
const sessionId = '0190f000-0000-7000-8000-0000000007c0';
const operationId = '0190f000-0000-7000-8000-0000000007c1';
const resultId = '0190f000-0000-7000-8000-0000000007c2';
const waiverId = '0190f000-0000-7000-8000-0000000007c3';
const passportId = '0190f000-0000-7000-8000-0000000007c4';
const artifactId = '0190f000-0000-7000-8000-0000000007c5';
const fingerprint = 'f'.repeat(64);
const sha = 'a'.repeat(64);

const productRow = {
  id: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330,
  organizationId,
  projectId,
  pilotId,
  materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  designation: '4330',
  displayKey: 'SYN-PROD-4330',
  supplierName: 'SYN-SUPPLIER',
  supplierSite: 'SYN-SITE',
  packaging: 'sealed drum',
  dataRights: 'synthetic-only',
  isCandidate: true,
  isNewProduct: false,
  supplierChanged: false,
  manufacturingRouteChanged: false,
  fieldClassifications: null,
  version: 1,
  createdAt: at,
  updatedAt: at,
};

const lotRow = {
  id: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_COMPLETE,
  organizationId,
  projectId,
  pilotId,
  productId: productRow.id,
  materialIdentityId: productRow.materialIdentityId,
  materialIdentityKey: productRow.materialIdentityKey,
  displayKey: 'SYN-LOT-4330',
  originOperation: 'RECEIVED' as const,
  originOperationId: operationId,
  supplierLotCode: 'SYN-SUP-LOT',
  receivedAt: at,
  version: 1,
  createdAt: at,
};

const containerRow = {
  id: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
  organizationId,
  projectId,
  pilotId,
  lotId: lotRow.id,
  displayKey: 'SYN-CONTAINER',
  status: 'SEALED' as const,
  custodyHolderPersonId: personId,
  custodyRecordedAt: at,
  custodyLocation: 'SYN-LOCKER',
  version: 1,
  createdAt: at,
  updatedAt: at,
};

const methodRow = {
  id: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PSD_ISO_13320,
  organizationId,
  methodKey: 'ISO-13320',
  family: 'PSD_LASER_DIFFRACTION' as const,
  domain: 'PSD_RAW',
  displayName: 'ISO PSD',
  defaultUnits: 'um',
  createdAt: at,
};

const samplingMethodRow = {
  ...methodRow,
  id: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.SAMPLING_RECORD,
  methodKey: 'SAMP-REC',
  family: 'SAMPLING_RECORD' as const,
  domain: 'SAMPLING',
};

const sampleRow = {
  id: SYNTHETIC_POWDER_SAMPLE_IDS.SAE_4330_COMPLETE,
  organizationId,
  projectId,
  pilotId,
  lotId: lotRow.id,
  containerId: containerRow.id,
  materialIdentityId: lotRow.materialIdentityId,
  displayKey: 'SYN-SAMPLE',
  representative: true,
  samplingEventAt: at,
  methodId: samplingMethodRow.id,
  sampledByPersonId: personId,
  createdAt: at,
};

const exposureRow = {
  id: operationId,
  organizationId,
  projectId,
  pilotId,
  containerId: containerRow.id,
  kind: 'OPENED' as const,
  occurredAt: at,
  recordedAt: at,
  details: 'Synthetic opening.',
  recordedByPersonId: personId,
};

const custodyRow = {
  id: operationId,
  organizationId,
  projectId,
  pilotId,
  containerId: containerRow.id,
  custodyHolderPersonId: personId,
  custodyLocation: 'SYN-LOCKER',
  recordedAt: at,
  recordedByPersonId: personId,
  recordedSessionId: sessionId,
};

const resultRow = {
  id: resultId,
  organizationId,
  projectId,
  pilotId,
  methodId: methodRow.id,
  methodKey: methodRow.methodKey,
  methodFamily: methodRow.family,
  sampleId: sampleRow.id,
  containerId: containerRow.id,
  lotId: lotRow.id,
  materialIdentityId: lotRow.materialIdentityId,
  materialIdentityKey: lotRow.materialIdentityKey,
  domain: 'PSD_RAW',
  evidenceType: 'MEASURED',
  pinKind: 'SYNTHETIC_IDENTITY',
  validity: 'VERIFIED',
  dataClassification: 'SYNTHETIC' as const,
  sourcePath: 'MANUAL' as const,
  rawAssetSha256: sha,
  instrumentId: 'SYN-INST',
  laboratoryId: 'SYN-LAB',
  payload: null,
  basis: 'VOLUME' as const,
  units: 'um',
  confidence: { toNumber: () => 0.5 },
  reviewerPersonId: personId,
  reviewedAt: at,
  createdByPersonId: personId,
  createdSessionId: sessionId,
  realWorldAuthority: false,
  createdAt: at,
};

const waiverRow = {
  id: waiverId,
  organizationId,
  projectId,
  pilotId,
  lotId: lotRow.id,
  containerId: null,
  sampleId: null,
  domain: 'CHEMISTRY',
  rationale: 'Synthetic exception.',
  residualRisk: 'Development use only.',
  expiry: at,
  reopeningTriggers: ['New evidence', 42, null],
  approvalEventId: null,
  createdAt: at,
};

const passportRow = {
  id: passportId,
  organizationId,
  projectId,
  pilotId,
  productId: productRow.id,
  lotId: lotRow.id,
  containerId: containerRow.id,
  sampleId: sampleRow.id,
  evaluationId: operationId,
  displayKey: 'SYN-PASSPORT',
  revision: 1,
  snapshotSha256: sha,
  validity: 'VALID' as const,
  createdAt: at,
};

const artifactRow = {
  id: artifactId,
  organizationId,
  projectId,
  pilotId,
  caseId: null,
  dispositionId: null,
  kind: 'FEEDSTOCK_PASSPORT' as const,
  generatorVersion: 'forgeops-cs2-feedstock-passport/1.0.0',
  content: new Uint8Array(Buffer.from('{}')),
  contentSha256: sha,
  inputSnapshot: null,
  inputSnapshotSha256: sha,
  approvalState: 'PASS',
  dataClassification: 'SYNTHETIC' as const,
  createdAt: at,
};

function audit(): AuditService {
  return new AuditService(
    () => at,
    () => operationId,
  );
}

function mutationInput() {
  return {
    organizationId,
    projectId,
    pilotId,
    actorPersonId: personId,
    actorSessionId: sessionId,
    idempotencyKey: 'stable-key',
    requestFingerprint: fingerprint,
  };
}

function productMutationInput() {
  return {
    ...mutationInput(),
    id: productRow.id,
    materialIdentityId: productRow.materialIdentityId,
    materialIdentityKey: productRow.materialIdentityKey,
    designation: productRow.designation,
    displayKey: productRow.displayKey,
    supplierName: productRow.supplierName,
    supplierSite: productRow.supplierSite,
    packaging: productRow.packaging,
    dataRights: productRow.dataRights,
    isCandidate: true,
    isNewProduct: false,
    supplierChanged: false,
    manufacturingRouteChanged: false,
    fieldClassifications: {},
  };
}

function transactionalStore(transaction: Record<string, unknown>): PrismaProcessAssuranceStore {
  const prisma = {
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
    ),
  };
  return new PrismaProcessAssuranceStore(prisma as never, audit());
}

describe('PrismaProcessAssuranceStore CS2', () => {
  it('maps tenant-scoped CS2 rows and all nullable representation branches', async () => {
    const prisma = {
      characterizationMethod: { findMany: vi.fn().mockResolvedValue([methodRow]) },
      feedstockProduct: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(productRow),
        findMany: vi.fn().mockResolvedValue([productRow]),
      },
      feedstockLot: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(lotRow),
        findMany: vi.fn().mockResolvedValue([lotRow]),
      },
      feedstockGenealogyEdge: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: operationId,
            organizationId,
            operationId,
            operationType: 'SPLIT',
            ancestorLotId: lotRow.id,
            descendantLotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_INCOMPLETE,
            createdAt: at,
          },
        ]),
      },
      feedstockContainer: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(containerRow),
        findMany: vi
          .fn()
          .mockResolvedValue([
            { ...containerRow, custodyHolderPersonId: null, custodyRecordedAt: null },
          ]),
      },
      containerCustodyEvent: { findMany: vi.fn().mockResolvedValue([custodyRow]) },
      exposureEvent: { findMany: vi.fn().mockResolvedValue([exposureRow]) },
      powderSample: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(sampleRow),
        findMany: vi.fn().mockResolvedValue([sampleRow]),
      },
      characterizationResult: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(resultRow),
        findMany: vi.fn().mockResolvedValue([
          resultRow,
          {
            ...resultRow,
            id: operationId,
            confidence: 0.8,
            reviewedAt: null,
            payload: { measured: true },
          },
          { ...resultRow, id: artifactId, confidence: null },
        ]),
      },
      feedstockPassport: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(passportRow),
        findMany: vi.fn().mockResolvedValue([passportRow]),
      },
      processAssuranceGap: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: operationId,
            organizationId,
            projectId,
            pilotId,
            caseId: null,
            dispositionId: null,
            gateEvaluationId: null,
            origin: 'GATE_EVALUATION',
            domain: null,
            code: 'SYN-GAP',
            message: 'Synthetic gap.',
            ownerSeat: 'QUALITY',
            ownerPersonId: null,
            state: 'OPEN',
            createdAt: at,
          },
        ]),
      },
      processAssuranceGapWorkItem: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: artifactId,
            organizationId,
            projectId,
            gapId: operationId,
            workItemId: resultId,
            createdAt: at,
            workItem: { displayId: 'WI-CS2-1' },
          },
        ]),
      },
      processAssuranceIssuedArtifact: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(artifactRow),
      },
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    await expect(store.listCharacterizationMethods(organizationId)).resolves.toHaveLength(1);
    await expect(store.findProduct(organizationId, productRow.id)).resolves.toBeNull();
    await expect(store.findProduct(organizationId, productRow.id)).resolves.toMatchObject({
      fieldClassifications: {},
    });
    await expect(store.listProducts(organizationId, pilotId)).resolves.toHaveLength(1);
    await expect(store.findLot(organizationId, lotRow.id)).resolves.toBeNull();
    await expect(store.findLot(organizationId, lotRow.id)).resolves.toMatchObject({
      id: lotRow.id,
    });
    await expect(store.listLots(organizationId, pilotId)).resolves.toHaveLength(1);
    await expect(store.listGenealogyEdges(organizationId, lotRow.id)).resolves.toHaveLength(1);
    expect(prisma.feedstockGenealogyEdge.findMany).toHaveBeenCalledWith({
      where: { organizationId, descendantLotId: lotRow.id },
      orderBy: { createdAt: 'asc' },
    });
    await expect(store.findContainer(organizationId, containerRow.id)).resolves.toBeNull();
    await expect(store.findContainer(organizationId, containerRow.id)).resolves.toMatchObject({
      custodyRecordedAt: at.toISOString(),
    });
    await expect(store.listContainers(organizationId, pilotId)).resolves.toMatchObject([
      { custodyRecordedAt: null },
    ]);
    await expect(store.listCustodyEvents(organizationId, containerRow.id)).resolves.toHaveLength(1);
    await expect(store.listExposures(organizationId, containerRow.id)).resolves.toHaveLength(1);
    await expect(store.findSample(organizationId, sampleRow.id)).resolves.toBeNull();
    await expect(store.findSample(organizationId, sampleRow.id)).resolves.toMatchObject({
      id: sampleRow.id,
    });
    await expect(store.listSamples(organizationId, containerRow.id)).resolves.toHaveLength(1);
    await expect(store.findResult(organizationId, resultId)).resolves.toBeNull();
    await expect(store.findResult(organizationId, resultId)).resolves.toMatchObject({
      confidence: 0.5,
      payload: {},
    });
    await expect(store.listResults(organizationId, sampleRow.id)).resolves.toMatchObject([
      { confidence: 0.5 },
      { confidence: 0.8, reviewedAt: null },
      { confidence: null },
    ]);
    await expect(store.findPassport(organizationId, passportId)).resolves.toBeNull();
    await expect(store.findPassport(organizationId, passportId)).resolves.toMatchObject({
      productionReleaseState: 'NOT_AUTHORIZED',
    });
    await expect(store.listPassports(organizationId, pilotId)).resolves.toHaveLength(1);
    await expect(
      store.listGapsForContainer(organizationId, containerRow.id),
    ).resolves.toMatchObject([{ lotId: null, containerId: null, passportId: null }]);
    await expect(
      store.listGapWorkItemsForContainer(organizationId, containerRow.id),
    ).resolves.toMatchObject([{ workItemDisplayId: 'WI-CS2-1' }]);
    await expect(store.findPassportArtifact(organizationId, passportId)).resolves.toBeNull();
    await expect(store.findPassportArtifact(organizationId, passportId)).resolves.toMatchObject({
      inputSnapshot: {},
      passportId: null,
    });
  });

  it('replays each completed CS2 mutation from the exact organization-scoped result', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue({
          requestFingerprint: fingerprint,
          status: 'COMPLETED',
          resultRef: productRow.id,
        }),
      },
      feedstockProduct: { findFirst: vi.fn().mockResolvedValue(productRow) },
      feedstockLot: {
        findFirst: vi.fn().mockResolvedValue(lotRow),
        findMany: vi.fn().mockResolvedValue([lotRow]),
      },
      feedstockContainer: { findFirst: vi.fn().mockResolvedValue(containerRow) },
      exposureEvent: { findFirst: vi.fn().mockResolvedValue(exposureRow) },
      powderSample: { findFirst: vi.fn().mockResolvedValue(sampleRow) },
      characterizationResult: { findFirst: vi.fn().mockResolvedValue(resultRow) },
      feedstockWaiver: { findFirst: vi.fn().mockResolvedValue(waiverRow) },
      feedstockPassport: { findFirst: vi.fn().mockResolvedValue(passportRow) },
      processAssuranceIssuedArtifact: { findFirst: vi.fn().mockResolvedValue(artifactRow) },
    };
    const store = transactionalStore(transaction);
    const common = mutationInput();

    await expect(
      store.createProduct({
        ...common,
        id: productRow.id,
        materialIdentityId: productRow.materialIdentityId,
        materialIdentityKey: productRow.materialIdentityKey,
        designation: productRow.designation,
        displayKey: productRow.displayKey,
        supplierName: productRow.supplierName,
        supplierSite: productRow.supplierSite,
        packaging: productRow.packaging,
        dataRights: productRow.dataRights,
        isCandidate: true,
        isNewProduct: false,
        supplierChanged: false,
        manufacturingRouteChanged: false,
        fieldClassifications: {},
      }),
    ).resolves.toMatchObject({ id: productRow.id });

    await expect(
      store.receiveLot({
        ...common,
        id: lotRow.id,
        productId: productRow.id,
        displayKey: lotRow.displayKey,
        supplierLotCode: lotRow.supplierLotCode,
        receivedAt: at,
      }),
    ).resolves.toMatchObject({ id: lotRow.id });

    await expect(
      store.mintGenealogyLots({
        ...common,
        operationType: 'SPLIT',
        operationId,
        operationPayload: {},
        inputLotIds: [lotRow.id],
        outputLots: [
          {
            id: resultId,
            productId: productRow.id,
            materialIdentityId: productRow.materialIdentityId,
            materialIdentityKey: productRow.materialIdentityKey,
            displayKey: 'SYN-SPLIT',
            supplierLotCode: 'SYN-SPLIT-SUP',
            receivedAt: at,
          },
        ],
      }),
    ).resolves.toHaveLength(1);

    await expect(
      store.createContainer({
        ...common,
        id: containerRow.id,
        lotId: lotRow.id,
        displayKey: containerRow.displayKey,
        status: 'SEALED',
      }),
    ).resolves.toMatchObject({ id: containerRow.id });
    await expect(
      store.recordCustody({
        ...common,
        eventId: operationId,
        containerId: containerRow.id,
        expectedRevision: 1,
        custodyHolderPersonId: personId,
        custodyLocation: 'SYN-LOCKER',
      }),
    ).resolves.toMatchObject({ id: containerRow.id });
    await expect(
      store.recordExposure({
        ...common,
        id: exposureRow.id,
        containerId: containerRow.id,
        kind: 'OPENED',
        occurredAt: at,
        details: 'Synthetic opening.',
      }),
    ).resolves.toMatchObject({ id: exposureRow.id });
    await expect(
      store.createSample({
        ...common,
        id: sampleRow.id,
        containerId: containerRow.id,
        displayKey: sampleRow.displayKey,
        representative: true,
        samplingEventAt: at,
        methodId: samplingMethodRow.id,
      }),
    ).resolves.toMatchObject({ id: sampleRow.id });
    await expect(
      store.createCharacterizationResult({
        ...common,
        id: resultRow.id,
        methodId: methodRow.id,
        sampleId: sampleRow.id,
        domain: 'PSD_RAW',
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        validity: 'VERIFIED',
        sourcePath: 'MANUAL',
        rawAssetSha256: sha,
        instrumentId: 'SYN-INST',
        laboratoryId: 'SYN-LAB',
        payload: {},
        basis: 'VOLUME',
        units: 'um',
        confidence: 0.5,
        reviewerPersonId: personId,
      }),
    ).resolves.toMatchObject({ id: resultRow.id });
    await expect(
      store.createWaiver({
        ...common,
        id: waiverRow.id,
        lotId: lotRow.id,
        containerId: null,
        sampleId: null,
        domain: 'CHEMISTRY',
        rationale: waiverRow.rationale,
        residualRisk: waiverRow.residualRisk,
        expiry: at,
        reopeningTriggers: ['New evidence'],
      }),
    ).resolves.toMatchObject({ reopeningTriggers: ['New evidence'] });
    await expect(
      store.issuePassport({
        ...common,
        id: passportRow.id,
        productId: productRow.id,
        lotId: lotRow.id,
        containerId: containerRow.id,
        sampleId: sampleRow.id,
        evaluationId: operationId,
        displayKey: passportRow.displayKey,
        snapshot: {},
        snapshotSha256: sha,
        artifactId,
        generatorVersion: artifactRow.generatorVersion,
        content: artifactRow.content,
        contentSha256: sha,
        inputSnapshot: {},
        inputSnapshotSha256: sha,
        approvalState: 'PASS',
        dataClassification: 'SYNTHETIC',
      }),
    ).resolves.toMatchObject({ passport: { id: passportId }, artifact: { id: artifactId } });
  });

  it('refuses mismatched and incomplete idempotency claims', async () => {
    const transaction = {
      idempotencyRecord: { findFirst: vi.fn() },
      feedstockProduct: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const store = transactionalStore(transaction);
    const input = productMutationInput();

    vi.mocked(transaction.idempotencyRecord.findFirst).mockResolvedValueOnce({
      requestFingerprint: 'different',
      status: 'COMPLETED',
      resultRef: productRow.id,
    });
    await expect(store.createProduct(input)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    vi.mocked(transaction.idempotencyRecord.findFirst).mockResolvedValueOnce({
      requestFingerprint: fingerprint,
      status: 'IN_FLIGHT',
      resultRef: null,
    });
    await expect(store.createProduct(input)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    vi.mocked(transaction.idempotencyRecord.findFirst).mockResolvedValueOnce({
      requestFingerprint: fingerprint,
      status: 'COMPLETED',
      resultRef: productRow.id,
    });
    await expect(store.createProduct(input)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('refuses receiving a lot for a product from another project or pilot', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(),
      },
      feedstockProduct: {
        findFirst: vi.fn().mockResolvedValue({
          ...productRow,
          pilotId: '0190f000-0000-7000-8000-000000000099',
        }),
      },
      feedstockGenealogyOperation: { create: vi.fn() },
      feedstockLot: { create: vi.fn() },
    };
    const store = transactionalStore(transaction);

    await expect(
      store.receiveLot({
        ...mutationInput(),
        id: lotRow.id,
        productId: productRow.id,
        displayKey: lotRow.displayKey,
        supplierLotCode: lotRow.supplierLotCode,
        receivedAt: at,
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
    expect(transaction.feedstockGenealogyOperation.create).not.toHaveBeenCalled();
    expect(transaction.feedstockLot.create).not.toHaveBeenCalled();
  });

  it('resolves concurrent idempotency claims only from completed matching records', async () => {
    async function replayAfterConflict(
      existing: object | null,
      replayedProduct: object | null,
      target: string | string[] = 'idempotency_records_organization_id_scope_key_key',
    ) {
      const transaction = {
        idempotencyRecord: { findFirst: vi.fn().mockResolvedValue(existing) },
        feedstockProduct: { findFirst: vi.fn().mockResolvedValue(replayedProduct) },
      };
      let attempt = 0;
      const prisma = {
        $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) => {
          attempt += 1;
          if (attempt === 1) {
            throw { code: 'P2002', meta: { target } };
          }
          return callback(transaction);
        }),
      };
      const store = new PrismaProcessAssuranceStore(prisma as never, audit());
      return store.createProduct(productMutationInput());
    }

    await expect(replayAfterConflict(null, null)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    await expect(
      replayAfterConflict(
        { requestFingerprint: 'different', status: 'COMPLETED', resultRef: productRow.id },
        productRow,
        ['organization_id', 'scope', 'key'],
      ),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await expect(
      replayAfterConflict(
        {
          requestFingerprint: fingerprint,
          status: 'IN_FLIGHT',
          resultRef: productRow.id,
        },
        productRow,
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      replayAfterConflict(
        {
          requestFingerprint: fingerprint,
          status: 'COMPLETED',
          resultRef: null,
        },
        productRow,
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      replayAfterConflict(
        {
          requestFingerprint: fingerprint,
          status: 'COMPLETED',
          resultRef: productRow.id,
        },
        null,
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      replayAfterConflict(
        {
          requestFingerprint: fingerprint,
          status: 'COMPLETED',
          resultRef: productRow.id,
        },
        productRow,
      ),
    ).resolves.toMatchObject({ id: productRow.id });
  });

  it('refuses invalid sample and characterization relationships inside the transaction', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      feedstockContainer: { findFirst: vi.fn() },
      feedstockLot: { findFirst: vi.fn() },
      characterizationMethod: { findFirst: vi.fn() },
      powderSample: { findFirst: vi.fn() },
      characterizationResult: { create: vi.fn() },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const store = transactionalStore(transaction);
    const sampleInput = {
      ...mutationInput(),
      id: sampleRow.id,
      containerId: containerRow.id,
      displayKey: sampleRow.displayKey,
      representative: true,
      samplingEventAt: at,
      methodId: samplingMethodRow.id,
    };

    vi.mocked(transaction.feedstockContainer.findFirst).mockResolvedValueOnce(null);
    await expect(store.createSample(sampleInput)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(transaction.feedstockContainer.findFirst).mockResolvedValue(containerRow);
    vi.mocked(transaction.feedstockLot.findFirst).mockResolvedValueOnce(null);
    await expect(store.createSample(sampleInput)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(transaction.feedstockLot.findFirst).mockResolvedValue(lotRow);
    vi.mocked(transaction.characterizationMethod.findFirst).mockResolvedValueOnce(null);
    await expect(store.createSample(sampleInput)).rejects.toMatchObject({ code: 'GATE_FAILED' });
    vi.mocked(transaction.characterizationMethod.findFirst).mockResolvedValueOnce({
      ...samplingMethodRow,
      family: 'PACKAGING_RECORD',
    });
    await expect(store.createSample(sampleInput)).rejects.toMatchObject({ code: 'GATE_FAILED' });
    vi.mocked(transaction.characterizationMethod.findFirst).mockResolvedValueOnce({
      ...samplingMethodRow,
      domain: 'PACKAGING',
    });
    await expect(store.createSample(sampleInput)).rejects.toMatchObject({ code: 'GATE_FAILED' });
    vi.mocked(transaction.characterizationMethod.findFirst).mockResolvedValue(samplingMethodRow);
    vi.mocked(transaction.feedstockContainer.findFirst).mockResolvedValue({
      ...containerRow,
      projectId: operationId,
    });
    await expect(store.createSample(sampleInput)).rejects.toMatchObject({
      code: 'EQUIVALENCE_REFUSED',
    });

    const characterizationInput = {
      ...mutationInput(),
      id: resultRow.id,
      methodId: methodRow.id,
      sampleId: sampleRow.id,
      domain: 'PSD_RAW' as const,
      evidenceType: 'MEASURED' as const,
      pinKind: 'SYNTHETIC_IDENTITY' as const,
      validity: 'VERIFIED' as const,
      sourcePath: 'MANUAL' as const,
      rawAssetSha256: sha,
      instrumentId: 'SYN-INST',
      laboratoryId: 'SYN-LAB',
      payload: {},
      basis: 'VOLUME' as const,
      units: 'um',
      confidence: null,
      reviewerPersonId: null,
    };
    vi.mocked(transaction.powderSample.findFirst).mockResolvedValueOnce(null);
    await expect(store.createCharacterizationResult(characterizationInput)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(transaction.powderSample.findFirst).mockResolvedValue(sampleRow);
    vi.mocked(transaction.feedstockLot.findFirst).mockResolvedValueOnce(null);
    vi.mocked(transaction.characterizationMethod.findFirst).mockResolvedValue(methodRow);
    await expect(store.createCharacterizationResult(characterizationInput)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(transaction.feedstockLot.findFirst).mockResolvedValue(lotRow);
    vi.mocked(transaction.characterizationMethod.findFirst).mockResolvedValue({
      ...methodRow,
      domain: 'CHEMISTRY',
    });
    await expect(store.createCharacterizationResult(characterizationInput)).rejects.toMatchObject({
      code: 'NON_COMPARABLE',
    });
    vi.mocked(transaction.characterizationMethod.findFirst).mockResolvedValue(methodRow);
    await expect(
      store.createCharacterizationResult({
        ...characterizationInput,
        evidenceType: 'ASSUMED',
        validity: 'VERIFIED',
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('refuses missing, self-referential, cross-boundary, and mixed-identity genealogy inputs', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      feedstockProduct: { findFirst: vi.fn().mockResolvedValue(null) },
      feedstockLot: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn() },
      feedstockContainer: { findFirst: vi.fn().mockResolvedValue(null) },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const store = transactionalStore(transaction);
    const genealogyInput = {
      ...mutationInput(),
      operationType: 'BLEND' as const,
      operationId,
      operationPayload: {},
      inputLotIds: [lotRow.id],
      outputLots: [
        {
          id: resultId,
          productId: productRow.id,
          materialIdentityId: productRow.materialIdentityId,
          materialIdentityKey: productRow.materialIdentityKey,
          displayKey: 'SYN-OUTPUT',
          supplierLotCode: 'SYN-OUTPUT-SUP',
          receivedAt: at,
        },
      ],
    };
    const firstOutput = genealogyInput.outputLots[0];
    if (!firstOutput) {
      throw new Error('The synthetic genealogy output fixture is required.');
    }

    await expect(
      store.mintGenealogyLots({
        ...genealogyInput,
        outputLots: [{ ...firstOutput, id: lotRow.id }],
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
    vi.mocked(transaction.feedstockLot.findMany).mockResolvedValueOnce([]);
    await expect(store.mintGenealogyLots(genealogyInput)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(transaction.feedstockLot.findMany).mockResolvedValueOnce([
      { ...lotRow, projectId: operationId },
    ]);
    await expect(store.mintGenealogyLots(genealogyInput)).rejects.toMatchObject({
      code: 'EQUIVALENCE_REFUSED',
    });
    vi.mocked(transaction.feedstockLot.findMany).mockResolvedValueOnce([
      lotRow,
      { ...lotRow, id: resultId, materialIdentityId: operationId },
    ]);
    await expect(
      store.mintGenealogyLots({
        ...genealogyInput,
        inputLotIds: [lotRow.id, resultId],
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    await expect(
      store.receiveLot({
        ...mutationInput(),
        id: lotRow.id,
        productId: productRow.id,
        displayKey: lotRow.displayKey,
        supplierLotCode: lotRow.supplierLotCode,
        receivedAt: at,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      store.createContainer({
        ...mutationInput(),
        id: containerRow.id,
        lotId: lotRow.id,
        displayKey: containerRow.displayKey,
        status: 'SEALED',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      store.recordCustody({
        ...mutationInput(),
        eventId: operationId,
        containerId: containerRow.id,
        expectedRevision: 1,
        custodyHolderPersonId: personId,
        custodyLocation: 'SYN-LOCKER',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(transaction.feedstockContainer.findFirst).mockResolvedValueOnce({
      ...containerRow,
      version: 2,
    });
    await expect(
      store.recordCustody({
        ...mutationInput(),
        eventId: operationId,
        containerId: containerRow.id,
        expectedRevision: 1,
        custodyHolderPersonId: personId,
        custodyLocation: 'SYN-LOCKER',
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    vi.mocked(transaction.feedstockContainer.findFirst).mockResolvedValueOnce(null);
    await expect(
      store.recordExposure({
        ...mutationInput(),
        id: exposureRow.id,
        containerId: containerRow.id,
        kind: 'OPENED',
        occurredAt: at,
        details: 'Synthetic opening.',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses invalid passport evaluation state and lineage before inserts', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      processAssuranceGateEvaluation: { findFirst: vi.fn() },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const store = transactionalStore(transaction);
    const input = {
      ...mutationInput(),
      id: passportRow.id,
      productId: productRow.id,
      lotId: lotRow.id,
      containerId: containerRow.id,
      sampleId: sampleRow.id,
      evaluationId: operationId,
      displayKey: passportRow.displayKey,
      snapshot: {},
      snapshotSha256: sha,
      artifactId,
      generatorVersion: artifactRow.generatorVersion,
      content: artifactRow.content,
      contentSha256: sha,
      inputSnapshot: {},
      inputSnapshotSha256: sha,
      approvalState: 'PASS',
      dataClassification: 'SYNTHETIC' as const,
    };
    const validEvaluation = {
      id: operationId,
      gate: 'G1',
      validity: 'VALID',
      status: 'PASS',
      pilotId,
      lotId: lotRow.id,
      containerId: containerRow.id,
      sampleId: sampleRow.id,
    };

    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce(null);
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      validity: 'INVALIDATED',
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      gate: 'G0',
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      status: 'FAIL',
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      status: 'PASS_WITH_CONSTRAINT',
      lotId: operationId,
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      pilotId: operationId,
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      lotId: operationId,
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      containerId: operationId,
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValueOnce({
      ...validEvaluation,
      sampleId: operationId,
    });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst)
      .mockResolvedValueOnce(validEvaluation)
      .mockResolvedValueOnce(null);
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst)
      .mockResolvedValueOnce(validEvaluation)
      .mockResolvedValueOnce({ ...validEvaluation, id: resultId });
    await expect(store.issuePassport(input)).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
  });
});
