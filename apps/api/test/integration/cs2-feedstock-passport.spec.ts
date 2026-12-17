// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash } from 'node:crypto';

import {
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
  SYNTHETIC_FEEDSTOCK_LOT_IDS,
  SYNTHETIC_CHARACTERIZATION_METHOD_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  FeedstockG1SnapshotSchema,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { FeedstockService } from '../../src/process-assurance/feedstock.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProcessAssuranceStore } from '../../src/process-assurance/prisma-process-assurance.store';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let prisma: PrismaService;
let store: PrismaProcessAssuranceStore;
let service: FeedstockService;
const TEST_QUALITY_SESSION_ID = '0190f000-0000-7000-8000-00000000c521';

const quality: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: TEST_QUALITY_SESSION_ID,
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2035-01-01T00:00:00.000Z',
};

beforeAll(async () => {
  prisma = new PrismaService();
  await prisma.authSession.upsert({
    where: { id: TEST_QUALITY_SESSION_ID },
    create: {
      id: TEST_QUALITY_SESSION_ID,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      identityId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.identityId,
      tokenHash: createHash('sha256')
        .update(`cs2-integration:${TEST_QUALITY_SESSION_ID}`)
        .digest('hex'),
      expiresAt: new Date('2035-01-01T00:00:00.000Z'),
      revokedAt: null,
    },
    update: {
      expiresAt: new Date('2035-01-01T00:00:00.000Z'),
      revokedAt: null,
    },
  });
  const audit = new AuditService(() => new Date(), uuidv7);
  store = new PrismaProcessAssuranceStore(prisma, audit);
  service = new FeedstockService(
    store,
    new PolicyService(DEFAULT_POLICY_ENGINE),
    new ProgramsService(new PrismaProgramsStore(prisma), new PolicyService(DEFAULT_POLICY_ENGINE)),
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('CS2: incomplete 4330 persistent path fails G1', () => {
  it('matches the CS0 incomplete DTO outcome and creates closure work', async () => {
    const container = await store.findContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_INCOMPLETE,
    );
    if (!container) {
      throw new Error('CS2 seed did not create the incomplete 4330 container.');
    }
    const detail = await service.evaluateG1(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        criticality: 'DEVELOPMENT',
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      `cs2-incomplete-${uuidv7()}`,
    );
    expect(detail.evaluation?.status).toBe('FAIL');
    expect(detail.evaluation?.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(detail.failedPredicates.map((item) => item.code)).toEqual(
      expect.arrayContaining(['SAMPLING_NOT_REPRESENTATIVE', 'CUSTODY_MISSING']),
    );
    expect(detail.gapWorkItems.length).toBeGreaterThan(0);
  });
});

describe('CS2: passport lineage and replay are exact', () => {
  it('issues immutable bytes once and refuses cross-container or mismatched replay', async () => {
    const container = await store.findContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
    );
    const otherContainer = await store.findContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340,
    );
    if (!container || !otherContainer) {
      throw new Error('Complete CS2 containers are required.');
    }

    const evaluated = await service.evaluateG1(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        criticality: 'DEVELOPMENT',
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      `cs2-passport-g1-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('PASS');
    if (!evaluated.evaluationId) {
      throw new Error('A persisted G1 evaluation is required.');
    }

    await expect(
      service.issuePassport(
        quality,
        {
          containerId: otherContainer.id,
          expectedRevision: otherContainer.version,
          evaluationId: evaluated.evaluationId,
        },
        `cs2-cross-container-${uuidv7()}`,
      ),
    ).rejects.toThrow(/not bound|container/i);

    const key = `cs2-passport-${uuidv7()}`;
    const request = {
      containerId: container.id,
      expectedRevision: container.version,
      evaluationId: evaluated.evaluationId,
    };
    const first = await service.issuePassport(quality, request, key);
    const firstArtifact = first.artifact;
    expect(firstArtifact?.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    const replay = await service.issuePassport(quality, request, key);
    expect(replay.artifact).toEqual(firstArtifact);

    const storedFirst = firstArtifact
      ? await store.findPassportArtifact(SYNTHETIC_ORGANIZATION_ID, firstArtifact.passportId)
      : null;
    expect(storedFirst).not.toBeNull();

    const newer = await service.evaluateG1(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        criticality: 'DEVELOPMENT',
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      `cs2-passport-newer-${uuidv7()}`,
    );
    if (!newer.evaluationId) {
      throw new Error('A newer G1 evaluation is required.');
    }
    await expect(
      service.issuePassport(quality, { ...request, evaluationId: newer.evaluationId }, key),
    ).rejects.toThrow(/idempotency/i);

    const storedAgain = firstArtifact
      ? await store.findPassportArtifact(SYNTHETIC_ORGANIZATION_ID, firstArtifact.passportId)
      : null;
    expect(Buffer.from(storedAgain?.content ?? [])).toEqual(
      Buffer.from(storedFirst?.content ?? []),
    );
  });

  it('rejects a copied PASS whose evidence omits matrix-required domains', async () => {
    const source = await store.findLatestG1ForContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
    );
    if (!source || source.result.status !== 'PASS') {
      throw new Error('A complete current G1 PASS is required.');
    }
    const snapshot = FeedstockG1SnapshotSchema.parse(source.snapshot);
    const retainedIndexes = snapshot.evidence
      .map((item, index) => ({ domain: item.domain, index }))
      .filter(({ domain }) => domain === 'SAMPLING' || domain === 'EXPOSURE_CUSTODY')
      .map(({ index }) => index);
    const partialSnapshot = {
      ...snapshot,
      evidence: retainedIndexes.map((index) => snapshot.evidence[index]),
      feedstockContext: {
        ...snapshot.feedstockContext,
        evidenceResultIds: retainedIndexes.map(
          (index) => snapshot.feedstockContext.evidenceResultIds[index],
        ),
      },
    };

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: source.organizationId,
          pilotId: source.pilotId,
          lotId: source.lotId,
          containerId: source.containerId,
          sampleId: source.sampleId,
          matrixId: source.matrixId,
          matrixVersion: source.matrixVersion,
          manifestId: source.manifestId,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId ?? null,
          gate: 'G1',
          status: 'PASS',
          snapshotSha256: hashCanonicalJson(partialSnapshot),
          snapshot: partialSnapshot,
          result: source.result,
        },
      }),
    ).rejects.toThrow(/backed|check|constraint/i);
  });
});

describe('CS2: late exposure invalidates prior eligibility', () => {
  it('invalidates a prior G1 evaluation when a later exposure is recorded', async () => {
    const container = await store.findContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
    );
    if (!container) {
      throw new Error('CS2 seed did not create the complete 4330 container.');
    }
    const evaluated = await service.evaluateG1(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        criticality: 'DEVELOPMENT',
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      `cs2-late-g1-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('PASS');
    if (!evaluated.evaluationId) {
      throw new Error('A persisted G1 evaluation is required.');
    }
    await service.recordExposure(
      quality,
      container.id,
      {
        kind: 'HUMIDITY',
        occurredAt: new Date(Date.now() + 60_000).toISOString(),
        details: 'Synthetic late humidity excursion.',
      },
      `cs2-late-exp-${uuidv7()}`,
    );
    const invalidated = await store.findEvaluation(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      evaluated.evaluationId,
    );
    expect(invalidated?.validity).toBe('INVALIDATED');

    const stale = await service.evaluateG1(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        criticality: 'DEVELOPMENT',
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      `cs2-stale-exposure-${uuidv7()}`,
    );
    expect(stale.evaluation?.status).toBe('FAIL');
    expect(stale.failedPredicates.map((item) => item.code)).toContain('EXPOSURE_EVIDENCE_STALE');
  });
});

describe('CS2: custody history is append-only and invalidates stale G1', () => {
  it('records a new custody event and refuses an unbacked container rewrite', async () => {
    const container = await store.findContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340,
    );
    if (!container) {
      throw new Error('The complete 4340 container is required.');
    }
    const evaluated = await service.evaluateG1(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        criticality: 'DEVELOPMENT',
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      `cs2-custody-g1-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('PASS');
    if (!evaluated.evaluationId) {
      throw new Error('A persisted G1 evaluation is required.');
    }

    const updated = await service.recordCustody(
      quality,
      container.id,
      {
        expectedRevision: container.version,
        custodyHolderPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        custodyLocation: 'SYN-LOCKER-02',
      },
      `cs2-custody-change-${uuidv7()}`,
    );
    expect(updated.version).toBe(container.version + 1);
    const invalidated = await store.findEvaluation(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      evaluated.evaluationId,
    );
    expect(invalidated?.validity).toBe('INVALIDATED');

    const events = await store.listCustodyEvents(SYNTHETIC_ORGANIZATION_ID, container.id);
    expect(events).toHaveLength(2);
    expect(events[0]?.custodyHolderPersonId).toBe(SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId);
    if (!events[0]) {
      throw new Error('A current custody event is required.');
    }
    await expect(
      prisma.containerCustodyEvent.delete({ where: { id: events[0].id } }),
    ).rejects.toThrow(/append-only|cannot be updated or deleted/i);

    await expect(
      prisma.feedstockContainer.update({
        where: { id: container.id },
        data: {
          custodyHolderPersonId: quality.personId,
          custodyLocation: 'SYN-UNBACKED',
          custodyRecordedAt: new Date(),
          version: { increment: 1 },
        },
      }),
    ).rejects.toThrow(/custody event|versioned custody/i);
  });
});

describe('CS2: direct database fabrication of G1 PASS is rejected', () => {
  it('rejects a directly inserted invalidated PASS while allowing later invalidation updates', async () => {
    const source = await prisma.processAssuranceGateEvaluation.findFirst({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        gate: 'G1',
        status: { in: ['PASS', 'PASS_WITH_CONSTRAINT'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!source) {
      throw new Error('A governed G1 PASS is required for the insert fabrication test.');
    }

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: source.organizationId,
          pilotId: source.pilotId,
          caseId: source.caseId,
          caseRevision: source.caseRevision,
          lotId: source.lotId,
          containerId: source.containerId,
          sampleId: source.sampleId,
          matrixId: source.matrixId,
          matrixVersion: source.matrixVersion,
          manifestId: source.manifestId,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId,
          gate: 'G1',
          status: source.status,
          validity: 'INVALIDATED',
          snapshotSha256: source.snapshotSha256,
          snapshot: source.snapshot ?? {},
          result: source.result ?? {},
        },
      }),
    ).rejects.toThrow(/newly inserted G1 PASS|insert_valid|check constraint/i);
  });

  it('rejects a PASS row that names a lot without matching live results', async () => {
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          lotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_INCOMPLETE,
          containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_INCOMPLETE,
          sampleId: null,
          evaluatorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
          evaluatorSessionId: TEST_QUALITY_SESSION_ID,
          gate: 'G1',
          status: 'PASS',
          snapshotSha256: hashCanonicalJson({ forged: true }),
          snapshot: {
            gate: 'G1',
            targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
            evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
            criticality: 'DEVELOPMENT',
            isCandidate: true,
            isNewProduct: true,
            designation: '4330',
            intendedEvidenceUse: 'DEVELOPMENT',
            supplierManufacturingChange: {
              supplierChanged: false,
              manufacturingRouteChanged: false,
            },
            invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
            dataClassification: 'SYNTHETIC',
            evidence: [],
          },
          result: {
            gate: 'G1',
            status: 'PASS',
            ruleIds: ['all-4330-candidate-lots'],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects even a well-formed copied PASS when typed feedstock ids are absent', async () => {
    const passports = await store.listPassports(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    const sourcePassport = passports[0];
    if (!sourcePassport) {
      throw new Error('A governed passport fixture is required.');
    }
    const source = await store.findEvaluation(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      sourcePassport.evaluationId,
    );
    if (!source) {
      throw new Error('A governed G1 evaluation is required.');
    }
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: source.organizationId,
          pilotId: source.pilotId,
          lotId: null,
          containerId: null,
          sampleId: null,
          matrixId: source.matrixId,
          matrixVersion: source.matrixVersion,
          manifestId: source.manifestId,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId ?? null,
          gate: source.result.gate,
          status: source.result.status,
          snapshotSha256: source.snapshotSha256,
          snapshot: source.snapshot,
          result: source.result,
        },
      }),
    ).rejects.toThrow();
  });
});

describe('CS2: container status is not inherited from its lot', () => {
  it('keeps a distinct container status from any lot field', async () => {
    const container = await store.findContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340,
    );
    const lot = await store.findLot(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340,
    );
    expect(container?.status).toBe('SEALED');
    expect(lot && 'status' in lot).toBe(false);
  });
});

describe('CS2: ASSUMED cannot become measured evidence', () => {
  it('refuses to persist ASSUMED as VERIFIED', async () => {
    const sample = await store.findSample(
      SYNTHETIC_ORGANIZATION_ID,
      (
        await store.listSamples(
          SYNTHETIC_ORGANIZATION_ID,
          SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_INCOMPLETE,
        )
      )[0]?.id ?? '',
    );
    if (!sample) {
      throw new Error('Incomplete 4330 sample is required.');
    }
    await expect(
      service.importCharacterization(
        quality,
        {
          sampleId: sample.id,
          methodId: sample.methodId,
          domain: 'CHEMISTRY',
          evidenceType: 'ASSUMED',
          pinKind: 'FIXTURE_ASSUMPTION',
          sourcePath: 'MANUAL',
          csvText: null,
          manualPayload: { assumed: true },
          instrumentId: 'SYN-INST-CHEM-01',
          laboratoryId: 'SYN-LAB-01',
          confidence: 0.99,
          reviewerPersonId: quality.personId,
        },
        `cs2-assumed-${uuidv7()}`,
      ),
    ).rejects.toThrow(/ASSUMED|verified|FIXTURE|method domain/i);
  });

  it('does not let a caller attribute review to a different person', async () => {
    const sample = (
      await store.listSamples(
        SYNTHETIC_ORGANIZATION_ID,
        SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_INCOMPLETE,
      )
    )[0];
    if (!sample) {
      throw new Error('A powder sample is required.');
    }
    await expect(
      service.importCharacterization(
        quality,
        {
          sampleId: sample.id,
          methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.CHEMISTRY_ICP,
          domain: 'CHEMISTRY',
          evidenceType: 'MEASURED',
          pinKind: 'SYNTHETIC_IDENTITY',
          sourcePath: 'MANUAL',
          csvText: null,
          manualPayload: {
            methodKey: 'ICP-OES',
            analytes: [{ analyte: 'Fe', value: 97, unit: 'wt-percent' }],
            unitsBasis: 'wt-percent',
          },
          instrumentId: 'SYN-INST-CHEM-01',
          laboratoryId: 'SYN-LAB-01',
          confidence: 0.5,
          reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        },
        `cs2-review-spoof-${uuidv7()}`,
      ),
    ).rejects.toThrow(/another person|forbidden/i);
  });

  it('rejects source-path/domain substitution before parsing evidence', async () => {
    const sample = (
      await store.listSamples(
        SYNTHETIC_ORGANIZATION_ID,
        SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_INCOMPLETE,
      )
    )[0];
    if (!sample) {
      throw new Error('A powder sample is required.');
    }
    await expect(
      service.importCharacterization(
        quality,
        {
          sampleId: sample.id,
          methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.CHEMISTRY_ICP,
          domain: 'CHEMISTRY',
          evidenceType: 'MEASURED',
          pinKind: 'SYNTHETIC_IDENTITY',
          sourcePath: 'PSD_CSV',
          csvText: '# d50=33',
          manualPayload: null,
          instrumentId: 'SYN-INST-CHEM-01',
          laboratoryId: 'SYN-LAB-01',
          confidence: null,
          reviewerPersonId: null,
        },
        `cs2-path-substitution-${uuidv7()}`,
      ),
    ).rejects.toThrow(/PSD CSV|PSD_RAW|NON_COMPARABLE/i);
  });

  it('rejects a direct VERIFIED row whose reviewer is not its authenticated creator', async () => {
    const source = await prisma.characterizationResult.findFirst({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, domain: 'PSD_RAW', validity: 'VERIFIED' },
    });
    if (!source) {
      throw new Error('A verified characterization result is required.');
    }
    await expect(
      prisma.characterizationResult.create({
        data: {
          ...source,
          id: uuidv7(),
          reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        },
      }),
    ).rejects.toThrow(/review|creator/i);
  });
});

describe('CS2: genealogy mutation and identity replacement fail', () => {
  it('rejects a self-edge and a lot identity rewrite', async () => {
    await expect(
      prisma.feedstockGenealogyEdge.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          operationId:
            (await store.findLot(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340))
              ?.originOperationId ?? uuidv7(),
          operationType: 'SPLIT',
          ancestorLotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340,
          descendantLotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340,
        },
      }),
    ).rejects.toThrow(/self-edge|cycle|check/i);

    await expect(
      prisma.feedstockLot.update({
        where: { id: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340 },
        data: { materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330 },
      }),
    ).rejects.toThrow(/append-only|cannot be updated/i);

    const received4340 = await store.findLot(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340,
    );
    if (!received4340) {
      throw new Error('A received 4340 lot is required.');
    }
    await expect(
      prisma.feedstockGenealogyEdge.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          operationId: received4340.originOperationId,
          operationType: 'RECEIVED',
          ancestorLotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_COMPLETE,
          descendantLotId: received4340.id,
        },
      }),
    ).rejects.toThrow(/identity|boundary|genealogy/i);
  });
});

describe('CS2: representative sampling methods are governed', () => {
  it('rejects a direct sample that substitutes a PSD method for a sampling record', async () => {
    await expect(
      prisma.powderSample.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          lotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4340,
          containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340,
          materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4340,
          displayKey: `SYN-BAD-SAMPLE-${uuidv7().slice(-8)}`,
          representative: true,
          samplingEventAt: new Date(),
          methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PSD_ISO_13320,
          sampledByPersonId: quality.personId,
        },
      }),
    ).rejects.toThrow(/SAMPLING_RECORD|sampling/i);
  });
});

describe('CS2: idempotent retry returns the exact prior artifact', () => {
  it('replays the same product create and rejects a mismatched reuse', async () => {
    const key = `cs2-idemp-${uuidv7()}`;
    const request = {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
      displayKey: `SYN-PROD-RETRY-${key.slice(-12)}`,
      supplierName: 'SYN-POWDER-SUPPLIER',
      supplierSite: 'SYN-SITE-NORTH',
      packaging: 'sealed synthetic drum',
      dataRights: 'synthetic-fixture-only',
      isCandidate: true,
      isNewProduct: false,
      supplierManufacturingChange: { supplierChanged: false, manufacturingRouteChanged: false },
      fieldClassifications: { supplierName: 'SYNTHETIC_IDENTITY' as const },
    };
    const first = await service.createProduct(quality, request, key);
    const second = await service.createProduct(quality, request, key);
    expect(second.id).toBe(first.id);
    await expect(
      service.createProduct(quality, { ...request, displayKey: `${request.displayKey}-X` }, key),
    ).rejects.toThrow(/idempotency/i);
  });
});

describe('CS2: tenant isolation and immutable artifact bytes', () => {
  it('hides foreign-organization feedstock and refuses artifact byte mutation', async () => {
    const foreign = await store.listProducts(
      '0190f000-0000-7000-8000-0000000000ff',
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    expect(foreign).toEqual([]);
    const passports = await store.listPassports(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    const passport = passports[0];
    if (!passport) {
      throw new Error('A governed passport is required.');
    }
    const artifact = await store.findPassportArtifact(SYNTHETIC_ORGANIZATION_ID, passport.id);
    if (!artifact) {
      throw new Error('An issued passport artifact is required.');
    }
    await expect(
      prisma.processAssuranceIssuedArtifact.update({
        where: { id: artifact.id },
        data: { contentSha256: 'b'.repeat(64) },
      }),
    ).rejects.toThrow(/append-only|immutable/i);
  });
});

describe('CS2: later characterization invalidates G1 and passport lineage', () => {
  it('invalidates a PASS before a junk result can be issued as current', async () => {
    const container = await store.findContainer(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340,
    );
    const sample = (
      await store.listSamples(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340)
    ).find((candidate) => candidate.representative);
    if (!container || !sample) {
      throw new Error('The governed 4340 container and sample are required.');
    }

    await service.importCharacterization(
      quality,
      {
        sampleId: sample.id,
        methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.EXPOSURE_RECORD,
        domain: 'EXPOSURE_CUSTODY',
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        sourcePath: 'MANUAL',
        csvText: null,
        manualPayload: {
          methodKey: 'EXP-REC',
          facts: [{ factKey: 'custody-reviewed', value: true, unit: 'none', qualifier: null }],
        },
        instrumentId: 'SYN-INST-EXPOSURE-02',
        laboratoryId: 'SYN-LAB-01',
        confidence: 0.5,
        reviewerPersonId: quality.personId,
      },
      `cs2-current-custody-result-${uuidv7()}`,
    );

    const evaluated = await service.evaluateG1(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        criticality: 'DEVELOPMENT',
        intendedEvidenceUse: 'DEVELOPMENT',
        invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
        persistGaps: true,
      },
      `cs2-characterization-g1-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('PASS');
    if (!evaluated.evaluationId) {
      throw new Error('A current G1 evaluation is required.');
    }
    const issued = await service.issuePassport(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        evaluationId: evaluated.evaluationId,
      },
      `cs2-characterization-passport-${uuidv7()}`,
    );
    expect(issued.artifact).not.toBeNull();

    await service.importCharacterization(
      quality,
      {
        sampleId: sample.id,
        methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PSD_ISO_13320,
        domain: 'PSD_RAW',
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        sourcePath: 'MANUAL',
        csvText: null,
        manualPayload: { methodKey: 'ISO-13320', d50: 22 },
        instrumentId: 'SYN-INST-PSD-JUNK',
        laboratoryId: 'SYN-LAB-01',
        confidence: null,
        reviewerPersonId: null,
      },
      `cs2-late-characterization-${uuidv7()}`,
    );

    const invalidated = await store.findEvaluation(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      evaluated.evaluationId,
    );
    expect(invalidated?.validity).toBe('INVALIDATED');
    const passports = await store.listPassports(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    expect(
      passports.find((passport) => passport.evaluationId === evaluated.evaluationId)?.validity,
    ).toBe('INVALIDATED');
    await expect(
      service.issuePassport(
        quality,
        {
          containerId: container.id,
          expectedRevision: container.version,
          evaluationId: evaluated.evaluationId,
        },
        `cs2-stale-characterization-passport-${uuidv7()}`,
      ),
    ).rejects.toThrow(/invalidated|not eligible|current/i);
  });
});
