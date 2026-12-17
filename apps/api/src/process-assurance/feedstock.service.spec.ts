// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_CHARACTERIZATION_METHOD_IDS,
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
  SYNTHETIC_FEEDSTOCK_LOT_IDS,
  SYNTHETIC_FEEDSTOCK_PRODUCT_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_MEASURED_HASH,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_POWDER_SAMPLE_IDS,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  createAppendixARules,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type CharacterizationMethod,
  type CharacterizationResult,
  type FeedstockContainer,
  type FeedstockLot,
  type FeedstockPassport,
  type FeedstockProduct,
  type ImportCharacterizationRequest,
  type PowderSample,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import { completeChemistry, completePsd } from './cs2-seed';
import { FeedstockService } from './feedstock.service';
import type {
  ProcessAssuranceStore,
  StoredEvaluation,
  StoredIssuedArtifact,
  StoredMaterialIdentity,
  StoredMatrix,
  StoredPilot,
} from './process-assurance.store';

const now = '2026-08-18T00:00:00.000Z';
const otherId = '0190f000-0000-7000-8000-0000000007b0';
const evaluationId = '0190f000-0000-7000-8000-0000000007b1';
const passportId = '0190f000-0000-7000-8000-0000000007b2';
const artifactId = '0190f000-0000-7000-8000-0000000007b3';
const sha = 'a'.repeat(64);

const quality: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000007b4',
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const pilot: StoredPilot = {
  id: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  displayKey: 'SYN-PILOT-CS2',
  dataClassification: 'SYNTHETIC',
  retentionMethod: 'synthetic-retention',
  currentManifestId: otherId,
  version: 1,
};

const identity: StoredMaterialIdentity = {
  id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  designationSystem: 'SAE',
  designation: '4330',
  gradeVariant: null,
  governingSpecFamily: null,
  governingSpecRevision: 'ISSUE_UNVERIFIED',
  productForm: null,
  condition: null,
  manufacturingRoute: null,
  fieldClassifications: {},
  revision: 1,
};

const released: StoredMatrix = {
  id: '0190f000-0000-7000-8000-0000000007b5',
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  pilotId: pilot.id,
  version: 1,
  reviewRevision: 1,
  state: 'RELEASED',
  ownerPersonId: quality.personId,
  firstReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  secondReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
  rules: createAppendixARules(),
};

const product: FeedstockProduct = {
  id: SYNTHETIC_FEEDSTOCK_PRODUCT_IDS.SAE_4330,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  materialIdentityId: identity.id,
  materialIdentityKey: identity.identityKey,
  designation: identity.designation,
  displayKey: 'SYN-PROD-4330',
  supplierName: 'SYN-SUPPLIER',
  supplierSite: 'SYN-SITE',
  packaging: 'sealed synthetic drum',
  dataRights: 'synthetic-only',
  isCandidate: true,
  isNewProduct: true,
  supplierManufacturingChange: {
    supplierChanged: false,
    manufacturingRouteChanged: false,
  },
  fieldClassifications: { productForm: 'FIXTURE_ASSUMPTION' },
  version: 1,
  createdAt: now,
  updatedAt: now,
};

const lot: FeedstockLot = {
  id: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_COMPLETE,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  productId: product.id,
  materialIdentityId: identity.id,
  materialIdentityKey: identity.identityKey,
  displayKey: 'SYN-LOT-4330',
  originOperation: 'RECEIVED',
  originOperationId: otherId,
  supplierLotCode: 'SYN-SUP-LOT',
  receivedAt: now,
  version: 1,
  createdAt: now,
};

const container: FeedstockContainer = {
  id: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  lotId: lot.id,
  displayKey: 'SYN-CONTAINER-4330',
  status: 'SEALED',
  custodyHolderPersonId: quality.personId,
  custodyRecordedAt: now,
  custodyLocation: 'SYN-LOCKER',
  version: 1,
  createdAt: now,
  updatedAt: now,
};

const sample: PowderSample = {
  id: SYNTHETIC_POWDER_SAMPLE_IDS.SAE_4330_COMPLETE,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  lotId: lot.id,
  containerId: container.id,
  materialIdentityId: identity.id,
  displayKey: 'SYN-SAMPLE-4330',
  representative: true,
  samplingEventAt: now,
  methodId: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.SAMPLING_RECORD,
  sampledByPersonId: quality.personId,
  createdAt: now,
};

const psdMethod: CharacterizationMethod = {
  id: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.PSD_ISO_13320,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  methodKey: 'ISO-13320',
  family: 'PSD_LASER_DIFFRACTION',
  domain: 'PSD_RAW',
  displayName: 'ISO PSD',
  defaultUnits: 'um',
  createdAt: now,
};

const chemistryMethod: CharacterizationMethod = {
  id: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.CHEMISTRY_ICP,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  methodKey: 'ICP-OES',
  family: 'CHEMISTRY_ICP',
  domain: 'CHEMISTRY',
  displayName: 'ICP chemistry',
  defaultUnits: 'wt-percent',
  createdAt: now,
};

const factMethod: CharacterizationMethod = {
  id: SYNTHETIC_CHARACTERIZATION_METHOD_IDS.MORPHOLOGY_SEM,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  methodKey: 'SEM-MORPH',
  family: 'MORPHOLOGY_SEM',
  domain: 'MORPHOLOGY',
  displayName: 'SEM morphology',
  defaultUnits: 'none',
  createdAt: now,
};

function result(overrides: Partial<CharacterizationResult> = {}): CharacterizationResult {
  return {
    id: '0190f000-0000-7000-8000-0000000007b6',
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: pilot.id,
    methodId: psdMethod.id,
    methodKey: psdMethod.methodKey,
    methodFamily: psdMethod.family,
    sampleId: sample.id,
    containerId: container.id,
    lotId: lot.id,
    materialIdentityId: identity.id,
    materialIdentityKey: identity.identityKey,
    domain: 'PSD_RAW',
    evidenceType: 'MEASURED',
    pinKind: 'SYNTHETIC_IDENTITY',
    validity: 'VERIFIED',
    dataClassification: 'SYNTHETIC',
    sourcePath: 'MANUAL',
    rawAssetSha256: SYNTHETIC_MEASURED_HASH,
    instrumentId: 'SYN-INST',
    laboratoryId: 'SYN-LAB',
    payload: completePsd(),
    basis: 'VOLUME',
    units: 'um',
    confidence: 0.5,
    reviewerPersonId: quality.personId,
    reviewedAt: now,
    createdByPersonId: quality.personId,
    createdSessionId: quality.sessionId ?? otherId,
    realWorldAuthority: false,
    createdAt: now,
    ...overrides,
  };
}

const passport: FeedstockPassport = {
  id: passportId,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  productId: product.id,
  lotId: lot.id,
  containerId: container.id,
  sampleId: sample.id,
  evaluationId,
  displayKey: 'SYN-PASSPORT',
  revision: 1,
  snapshotSha256: sha,
  validity: 'VALID',
  productionReleaseState: 'NOT_AUTHORIZED',
  productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
  createdAt: now,
};

const evaluation: StoredEvaluation = {
  id: evaluationId,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  pilotId: pilot.id,
  caseId: null,
  caseRevision: null,
  lotId: lot.id,
  containerId: container.id,
  sampleId: sample.id,
  validity: 'VALID',
  matrixId: released.id,
  matrixVersion: released.version,
  manifestId: pilot.currentManifestId,
  evaluatorPersonId: quality.personId,
  snapshot: {} as never,
  snapshotSha256: sha,
  result: {
    gate: 'G1',
    status: 'PASS',
    ruleIds: [],
    gaps: [],
    productionReleaseState: 'NOT_AUTHORIZED',
  },
};

const artifact: StoredIssuedArtifact = {
  id: artifactId,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  caseId: null,
  dispositionId: null,
  passportId,
  lotId: lot.id,
  containerId: container.id,
  kind: 'FEEDSTOCK_PASSPORT',
  generatorVersion: 'forgeops-cs2-feedstock-passport/1.0.0',
  content: new Uint8Array(Buffer.from('{"synthetic":true}\n')),
  contentSha256: sha,
  inputSnapshot: {},
  inputSnapshotSha256: sha,
  approvalState: 'PASS',
  dataClassification: 'SYNTHETIC',
  productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE',
  productionReleaseState: 'NOT_AUTHORIZED',
  createdAt: now,
};

function importRequest(
  overrides: Partial<ImportCharacterizationRequest> = {},
): ImportCharacterizationRequest {
  return {
    sampleId: sample.id,
    methodId: factMethod.id,
    domain: 'MORPHOLOGY',
    evidenceType: 'MEASURED',
    pinKind: 'SYNTHETIC_IDENTITY',
    sourcePath: 'MANUAL',
    csvText: null,
    manualPayload: {
      methodKey: factMethod.methodKey,
      facts: [{ factKey: 'shape', value: 'spherical', unit: null, qualifier: null }],
    },
    instrumentId: 'SYN-INST',
    laboratoryId: 'SYN-LAB',
    confidence: 0.5,
    reviewerPersonId: null,
    ...overrides,
  };
}

function storeDouble(): ProcessAssuranceStore {
  return {
    findPilot: vi.fn().mockResolvedValue(pilot),
    listMaterialIdentities: vi.fn().mockResolvedValue([identity]),
    findReleasedMatrix: vi.fn().mockResolvedValue(released),
    findSeat: vi
      .fn()
      .mockResolvedValue({ holderPersonId: quality.personId, deputyPersonId: otherId }),
    listCharacterizationMethods: vi
      .fn()
      .mockResolvedValue([psdMethod, chemistryMethod, factMethod]),
    createProduct: vi.fn().mockResolvedValue(product),
    findProduct: vi.fn().mockResolvedValue(product),
    listProducts: vi.fn().mockResolvedValue([product]),
    receiveLot: vi.fn().mockResolvedValue(lot),
    findLot: vi.fn().mockResolvedValue(lot),
    listLots: vi.fn().mockResolvedValue([lot]),
    listGenealogyEdges: vi.fn().mockResolvedValue([]),
    mintGenealogyLots: vi.fn().mockResolvedValue([lot]),
    createContainer: vi.fn().mockResolvedValue(container),
    findContainer: vi.fn().mockResolvedValue(container),
    listContainers: vi.fn().mockResolvedValue([container]),
    recordCustody: vi.fn().mockResolvedValue(container),
    listCustodyEvents: vi.fn().mockResolvedValue([]),
    recordExposure: vi.fn().mockResolvedValue({ id: otherId }),
    listExposures: vi.fn().mockResolvedValue([]),
    createSample: vi.fn().mockResolvedValue(sample),
    findSample: vi.fn().mockResolvedValue(sample),
    listSamples: vi.fn().mockResolvedValue([sample]),
    createCharacterizationResult: vi.fn().mockImplementation(async (input) =>
      result({
        methodId: input.methodId,
        methodKey:
          [psdMethod, chemistryMethod, factMethod].find((method) => method.id === input.methodId)
            ?.methodKey ?? factMethod.methodKey,
        methodFamily:
          [psdMethod, chemistryMethod, factMethod].find((method) => method.id === input.methodId)
            ?.family ?? factMethod.family,
        domain: input.domain,
        evidenceType: input.evidenceType,
        pinKind: input.pinKind,
        validity: input.validity,
        sourcePath: input.sourcePath,
        rawAssetSha256: input.rawAssetSha256,
        payload: input.payload,
        basis: input.basis,
        units: input.units,
        confidence: input.confidence,
        reviewerPersonId: input.reviewerPersonId,
      }),
    ),
    findResult: vi.fn().mockResolvedValue(result()),
    listResults: vi.fn().mockResolvedValue([result()]),
    persistG1Result: vi.fn().mockResolvedValue({ evaluation, gaps: [], workItems: [] }),
    createWaiver: vi.fn().mockResolvedValue({ id: otherId }),
    issuePassport: vi.fn().mockResolvedValue({ passport, artifact }),
    findEvaluation: vi.fn().mockResolvedValue(evaluation),
    findPassport: vi.fn().mockResolvedValue(passport),
    listPassports: vi.fn().mockResolvedValue([]),
    listGapsForContainer: vi.fn().mockResolvedValue([]),
    listGapWorkItemsForContainer: vi.fn().mockResolvedValue([]),
    findPassportArtifact: vi.fn().mockResolvedValue(null),
    findLatestG1ForContainer: vi.fn().mockResolvedValue(null),
    findArtifact: vi.fn().mockResolvedValue(artifact),
  } as unknown as ProcessAssuranceStore;
}

describe('FeedstockService', () => {
  let store: ProcessAssuranceStore;
  let service: FeedstockService;

  beforeEach(() => {
    store = storeDouble();
    service = new FeedstockService(store, new PolicyService(DEFAULT_POLICY_ENGINE), {
      assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
    } as unknown as ProgramsService);
  });

  it('reads the organization-scoped workbench and flattens container samples', async () => {
    vi.mocked(store.listContainers).mockResolvedValue([
      container,
      { ...container, id: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4340 },
    ]);
    vi.mocked(store.listSamples).mockImplementation(async (_organizationId, containerId) => [
      { ...sample, containerId },
    ]);

    const workbench = await service.readWorkbench(quality, SYNTHETIC_PROJECT_ID, pilot.id);

    expect(workbench.samples).toHaveLength(2);
    expect(store.listSamples).toHaveBeenCalledTimes(2);
  });

  it('fails closed for a missing or project-mismatched pilot', async () => {
    vi.mocked(store.findPilot)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...pilot,
        projectId: otherId,
      });

    await expect(
      service.readWorkbench(quality, SYNTHETIC_PROJECT_ID, pilot.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.readWorkbench(quality, SYNTHETIC_PROJECT_ID, pilot.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('enforces idempotency, governed identity lookup, and authenticated sessions', async () => {
    const request = {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      materialIdentityId: identity.id,
      displayKey: 'SYN-PROD-NEW',
      supplierName: 'SYN-SUPPLIER',
      supplierSite: 'SYN-SITE',
      packaging: 'sealed drum',
      dataRights: 'synthetic-only',
      isCandidate: true,
      isNewProduct: false,
      supplierManufacturingChange: {
        supplierChanged: false,
        manufacturingRouteChanged: false,
      },
      fieldClassifications: {},
    };

    await expect(service.createProduct(quality, request, '')).rejects.toMatchObject({
      code: 'MISSING_REQUIRED_INPUT',
    });
    vi.mocked(store.listMaterialIdentities).mockResolvedValueOnce([]);
    await expect(service.createProduct(quality, request, 'stable-key')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.createProduct(quality, request, 'stable-key')).resolves.toEqual(product);
    await expect(
      service.createProduct({ ...quality, sessionId: '' }, request, 'stable-key'),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('orchestrates lot genealogy and rejects revision or identity substitution', async () => {
    await expect(
      service.receiveLot(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          productId: product.id,
          displayKey: 'SYN-LOT-NEW',
          supplierLotCode: 'SUP-NEW',
          receivedAt: now,
        },
        'receive-key',
      ),
    ).resolves.toEqual(lot);

    await expect(
      service.splitLot(
        quality,
        lot.id,
        { expectedRevision: 2, displayKeys: ['SPLIT-A'] },
        'split-key',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      service.splitLot(
        quality,
        lot.id,
        { expectedRevision: 1, displayKeys: ['SPLIT-A'] },
        'split-key',
      ),
    ).resolves.toEqual([lot]);

    await expect(
      service.conditionLot(
        quality,
        lot.id,
        { expectedRevision: 2, displayKey: 'COND-A', conditionNote: 'Synthetic conditioning.' },
        'condition-key',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      service.conditionLot(
        quality,
        lot.id,
        { expectedRevision: 1, displayKey: 'COND-A', conditionNote: 'Synthetic conditioning.' },
        'condition-key',
      ),
    ).resolves.toEqual([lot]);

    vi.mocked(store.findLot)
      .mockResolvedValueOnce(lot)
      .mockResolvedValueOnce({ ...lot, id: otherId, materialIdentityId: otherId });
    await expect(
      service.blendLots(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          inputLotIds: [lot.id, otherId],
          displayKey: 'BLEND-A',
        },
        'blend-key',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
    await expect(
      service.blendLots(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          inputLotIds: [lot.id, otherId],
          displayKey: 'BLEND-A',
        },
        'blend-key',
      ),
    ).resolves.toEqual([lot]);
  });

  it('forwards container, custody, exposure, and sampling commands', async () => {
    await expect(
      service.createContainer(
        quality,
        { lotId: lot.id, displayKey: 'SYN-C', status: 'OPEN' },
        'container',
      ),
    ).resolves.toEqual(container);
    await expect(
      service.recordCustody(
        quality,
        container.id,
        {
          expectedRevision: 1,
          custodyHolderPersonId: quality.personId,
          custodyLocation: 'SYN-LOCKER',
        },
        'custody-key',
      ),
    ).resolves.toEqual(container);
    await service.recordExposure(
      quality,
      container.id,
      { kind: 'OPENED', occurredAt: now, details: 'Synthetic opening.' },
      'exposure',
    );
    await expect(
      service.createSample(
        quality,
        {
          containerId: container.id,
          displayKey: 'SYN-SAMPLE',
          representative: true,
          samplingEventAt: now,
          methodId: factMethod.id,
        },
        'sample-key',
      ),
    ).resolves.toEqual(sample);
  });

  it('rejects missing samples, methods, domain substitution, reviewer spoofing, and missing seats', async () => {
    vi.mocked(store.findSample).mockResolvedValueOnce(null);
    await expect(
      service.importCharacterization(quality, importRequest(), 'import-1'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.mocked(store.listCharacterizationMethods).mockResolvedValueOnce([]);
    await expect(
      service.importCharacterization(quality, importRequest(), 'import-2'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      service.importCharacterization(
        quality,
        importRequest({ methodId: psdMethod.id }),
        'import-3',
      ),
    ).rejects.toMatchObject({ code: 'NON_COMPARABLE' });

    await expect(
      service.importCharacterization(
        quality,
        importRequest({ reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId }),
        'import-4',
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    vi.mocked(store.findSeat).mockResolvedValue(null);
    await expect(
      service.importCharacterization(
        quality,
        importRequest({ reviewerPersonId: quality.personId }),
        'import-5',
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('enforces CSV source families and parses complete PSD and chemistry assets', async () => {
    const invalidPsdFamily = { ...psdMethod, family: 'PACKAGING_RECORD' as const };
    vi.mocked(store.listCharacterizationMethods).mockResolvedValueOnce([invalidPsdFamily]);
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          sourcePath: 'PSD_CSV',
          csvText: '# d50=33',
        }),
        'csv-key-1',
      ),
    ).rejects.toMatchObject({ code: 'NON_COMPARABLE' });

    const invalidChemistryFamily = { ...chemistryMethod, family: 'PACKAGING_RECORD' as const };
    vi.mocked(store.listCharacterizationMethods).mockResolvedValueOnce([invalidChemistryFamily]);
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          sourcePath: 'CHEMISTRY_CSV',
          csvText: '# method_key=ICP-OES',
        }),
        'csv-key-2',
      ),
    ).rejects.toMatchObject({ code: 'NON_COMPARABLE' });

    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          sourcePath: 'PSD_CSV',
          csvText: null,
        }),
        'csv-key-3',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          sourcePath: 'PSD_CSV',
          csvText: '# d50=33',
        }),
        'csv-key-4',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    const psdCsv = `
# basis=VOLUME
# method_key=ISO-13320
# d10=12
# d50=33
# d90=68
# lower_tail=0.02
# upper_tail=0.03
# units=um
bin_low,bin_high,fraction
1,10,0.1
10,40,0.6
40,90,0.3
repeat_index,d10,d50,d90
1,12,33,68
`;
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          sourcePath: 'PSD_CSV',
          csvText: psdCsv.replace('ISO-13320', 'WRONG-METHOD'),
        }),
        'csv-key-5',
      ),
    ).rejects.toMatchObject({ code: 'NON_COMPARABLE' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          sourcePath: 'PSD_CSV',
          csvText: psdCsv,
        }),
        'csv-key-6',
      ),
    ).resolves.toMatchObject({ domain: 'PSD_RAW', units: 'um' });

    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          sourcePath: 'CHEMISTRY_CSV',
          csvText: null,
        }),
        'csv-key-7',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          sourcePath: 'CHEMISTRY_CSV',
          csvText: '# method_key=ICP-OES',
        }),
        'csv-key-8',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
    const chemistryCsv = `
# method_key=ICP-OES
# unit=wt-percent
analyte,value,unit
Fe,97,
Ni,2,wt-percent
`;
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          sourcePath: 'CHEMISTRY_CSV',
          csvText: chemistryCsv.replace('ICP-OES', 'WRONG-METHOD'),
        }),
        'csv-key-9',
      ),
    ).rejects.toMatchObject({ code: 'NON_COMPARABLE' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          sourcePath: 'CHEMISTRY_CSV',
          csvText: chemistryCsv,
        }),
        'csv-key-10',
      ),
    ).resolves.toMatchObject({ domain: 'CHEMISTRY', units: 'wt-percent' });
  });

  it('validates manual typed payloads and keeps confidence display-only', async () => {
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          manualPayload: { d50: 33 },
        }),
        'manual-1',
      ),
    ).resolves.toMatchObject({ validity: 'INVALID' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          manualPayload: { ...completePsd(), methodKey: 'WRONG' },
        }),
        'manual-2',
      ),
    ).rejects.toMatchObject({ code: 'NON_COMPARABLE' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: psdMethod.id,
          domain: 'PSD_RAW',
          manualPayload: completePsd(),
        }),
        'manual-3',
      ),
    ).resolves.toMatchObject({ basis: 'VOLUME', validity: 'PENDING_REVIEW' });

    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          manualPayload: { methodKey: 'ICP-OES' },
        }),
        'manual-4',
      ),
    ).resolves.toMatchObject({ validity: 'INVALID' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          manualPayload: { ...completeChemistry(), methodKey: 'WRONG' },
        }),
        'manual-5',
      ),
    ).rejects.toMatchObject({ code: 'NON_COMPARABLE' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          methodId: chemistryMethod.id,
          domain: 'CHEMISTRY',
          manualPayload: completeChemistry(),
        }),
        'manual-6',
      ),
    ).resolves.toMatchObject({ units: 'wt-percent' });

    await expect(
      service.importCharacterization(
        quality,
        importRequest({ manualPayload: { methodKey: factMethod.methodKey, facts: [] } }),
        'manual-7',
      ),
    ).resolves.toMatchObject({ validity: 'INVALID' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({
          evidenceType: 'ASSUMED',
          reviewerPersonId: quality.personId,
        }),
        'manual-8',
      ),
    ).resolves.toMatchObject({ validity: 'PENDING_REVIEW' });
    await expect(
      service.importCharacterization(
        quality,
        importRequest({ pinKind: 'FIXTURE_ASSUMPTION', reviewerPersonId: quality.personId }),
        'manual-9',
      ),
    ).resolves.toMatchObject({ validity: 'INVALID' });
  });

  it('compares only existing characterization results', async () => {
    vi.mocked(store.findResult).mockResolvedValueOnce(null).mockResolvedValueOnce(result());
    await expect(
      service.compareCharacterization(quality, {
        leftResultId: result().id,
        rightResultId: otherId,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.mocked(store.findResult).mockResolvedValue(result());
    await expect(
      service.compareCharacterization(quality, {
        leftResultId: result().id,
        rightResultId: otherId,
      }),
    ).resolves.toMatchObject({ leftResultId: result().id });
  });

  it('fails G1 before persistence when revisions or authority records are stale', async () => {
    const request = {
      containerId: container.id,
      expectedRevision: 1,
      criticality: 'DEVELOPMENT' as const,
      intendedEvidenceUse: 'DEVELOPMENT',
      invokedRequirements: [{ id: 'SYN-REQ-CS2', revision: '1' }],
      persistGaps: true as const,
    };

    await expect(
      service.evaluateG1(quality, { ...request, expectedRevision: 2 }, 'g1-key-1'),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    vi.mocked(store.findProduct).mockResolvedValueOnce(null);
    await expect(service.evaluateG1(quality, request, 'g1-key-2')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findReleasedMatrix).mockResolvedValueOnce(null);
    await expect(service.evaluateG1(quality, request, 'g1-key-3')).rejects.toMatchObject({
      code: 'GATE_FAILED',
    });
    vi.mocked(store.findPilot).mockResolvedValueOnce(null);
    await expect(service.evaluateG1(quality, request, 'g1-key-4')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.listMaterialIdentities).mockResolvedValueOnce([]);
    await expect(service.evaluateG1(quality, request, 'g1-key-5')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('creates only lot- or container-bound waivers', async () => {
    const base = {
      sampleId: null,
      domain: 'CHEMISTRY' as const,
      rationale: 'Synthetic development exception.',
      residualRisk: 'Must remain development-only.',
      expiry: '2027-08-18T00:00:00.000Z',
      reopeningTriggers: ['New evidence'],
    };
    await expect(
      service.createWaiver(quality, { ...base, lotId: lot.id, containerId: null }, 'waiver-lot'),
    ).resolves.toEqual({ id: otherId });
    await expect(
      service.createWaiver(
        quality,
        { ...base, lotId: null, containerId: container.id },
        'waiver-container',
      ),
    ).resolves.toEqual({ id: otherId });
    await expect(
      service.createWaiver(quality, { ...base, lotId: null, containerId: null }, 'waiver-none'),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('hides missing passports and artifacts', async () => {
    vi.mocked(store.findPassport).mockResolvedValueOnce(null);
    await expect(service.readPassport(quality, passportId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findArtifact).mockResolvedValueOnce(null);
    await expect(service.readArtifact(quality, artifactId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.readArtifact(quality, artifactId)).resolves.toEqual(artifact);
  });

  it('assembles previews and invalidated issued passports with linked closure work', async () => {
    const preview = await service.readContainerDetail(quality, container.id);
    expect(preview.currentEligibility).toBe('NOT_EVALUATED');
    expect(preview.artifact).toBeNull();

    vi.mocked(store.listPassports).mockResolvedValue([passport]);
    vi.mocked(store.findLatestG1ForContainer).mockResolvedValue({
      ...evaluation,
      validity: 'INVALIDATED',
    });
    vi.mocked(store.findPassportArtifact).mockResolvedValue(artifact);
    vi.mocked(store.listGapsForContainer).mockResolvedValue([
      {
        id: otherId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: pilot.id,
        caseId: null,
        lotId: lot.id,
        containerId: container.id,
        passportId,
        dispositionId: null,
        gateEvaluationId: evaluationId,
        origin: 'GATE_EVALUATION',
        domain: 'CHEMISTRY',
        code: 'SYN-GAP',
        message: 'Synthetic closure is required.',
        ownerSeat: 'QUALITY',
        ownerPersonId: quality.personId,
        state: 'OPEN',
        createdAt: now,
      },
    ]);
    vi.mocked(store.listGapWorkItemsForContainer).mockResolvedValue([
      {
        id: artifactId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        gapId: otherId,
        workItemId: evaluationId,
        workItemDisplayId: 'WI-CS2-1',
        linkType: 'CLOSURE_ACTION',
        createdAt: now,
      },
    ]);

    const issued = await service.readContainerDetail(quality, container.id);
    expect(issued.currentEligibility).toBe('INVALIDATED');
    expect(issued.failedPredicates).toEqual([
      expect.objectContaining({ code: 'SYN-GAP', workItemDisplayId: 'WI-CS2-1' }),
    ]);
    expect(issued.artifact?.passportId).toBe(passportId);
  });

  it('rejects stale or unbound passport evaluations before issuance', async () => {
    const request = { containerId: container.id, expectedRevision: 1, evaluationId };

    await expect(
      service.issuePassport(quality, { ...request, expectedRevision: 2 }, 'passport-1'),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    vi.mocked(store.findEvaluation).mockResolvedValueOnce(null);
    await expect(service.issuePassport(quality, request, 'passport-2')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findEvaluation).mockResolvedValueOnce({
      ...evaluation,
      result: { ...evaluation.result, gate: 'G0' },
    });
    await expect(service.issuePassport(quality, request, 'passport-3')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findEvaluation).mockResolvedValueOnce({
      ...evaluation,
      containerId: otherId,
    });
    await expect(service.issuePassport(quality, request, 'passport-4')).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(store.findEvaluation).mockResolvedValueOnce({
      ...evaluation,
      validity: 'INVALIDATED',
    });
    await expect(service.issuePassport(quality, request, 'passport-5')).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(store.findEvaluation).mockResolvedValueOnce({
      ...evaluation,
      result: { ...evaluation.result, status: 'FAIL' },
    });
    await expect(service.issuePassport(quality, request, 'passport-6')).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(store.findEvaluation).mockResolvedValueOnce({ ...evaluation, lotId: otherId });
    await expect(service.issuePassport(quality, request, 'passport-7')).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(store.findProduct).mockResolvedValueOnce(null);
    await expect(service.issuePassport(quality, request, 'passport-8')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findEvaluation).mockResolvedValueOnce({ ...evaluation, sampleId: otherId });
    await expect(service.issuePassport(quality, request, 'passport-9')).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
    vi.mocked(store.findContainer).mockResolvedValue({
      ...container,
      custodyHolderPersonId: null,
      custodyRecordedAt: null,
      custodyLocation: null,
    });
    await expect(service.issuePassport(quality, request, 'passport-10')).rejects.toMatchObject({
      code: 'GATE_FAILED',
    });
  });

  it('refuses malformed snapshots and changed authority packs at passport time', async () => {
    const request = { containerId: container.id, expectedRevision: 1, evaluationId };

    await expect(service.issuePassport(quality, request, 'passport-11')).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });

    const context = {
      product,
      lot,
      container,
      sample,
      exposures: [],
      custodyEvents: [],
      results: [result()],
      methods: [psdMethod],
      criticality: 'DEVELOPMENT' as const,
      intendedEvidenceUse: 'DEVELOPMENT',
      invokedRequirements: [{ id: 'SYN-REQ-CS2', revision: '1' }],
      dataClassification: 'SYNTHETIC' as const,
      governingSpecRevision: identity.governingSpecRevision,
      requirementsAuthorityPresent: true,
      materialsAuthorityPresent: true,
      qualityAuthorityPresent: true,
      asOf: now,
    };
    const { buildG1SnapshotFromRecords } = await import('@forgeops/policy');
    const snapshot = buildG1SnapshotFromRecords(context).snapshot;
    vi.mocked(store.findEvaluation).mockResolvedValue({
      ...evaluation,
      snapshot,
      snapshotSha256: hashCanonicalJson(snapshot),
    });
    vi.mocked(store.findReleasedMatrix).mockResolvedValue(null);

    await expect(service.issuePassport(quality, request, 'passport-12')).rejects.toMatchObject({
      code: 'ARTIFACT_NOT_ELIGIBLE',
    });
  });
});
