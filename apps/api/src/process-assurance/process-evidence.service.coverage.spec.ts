// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { ForbiddenException } from '@nestjs/common';
import {
  SYNTHETIC_COUPON_IDS,
  SYNTHETIC_ENVELOPE_OBSERVED_ID,
  SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
  SYNTHETIC_FEEDSTOCK_LOT_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROCESS_CONFIGURATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_RUN_RECORD_ID,
  SYNTHETIC_TEST_RESULT_IDS,
  SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  type AuthenticatedPrincipal,
  type ProcessEnvelope,
  type TestResult,
  type TransferAssessment,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import { ProcessEvidenceService } from './process-evidence.service';
import type { ProcessAssuranceStore, StoredPilot } from './process-assurance.store';

const at = '2026-08-18T00:00:00.000Z';
const sha = 'a'.repeat(64);
const approvalId = '0190f000-0000-7000-8000-0000000007f0';
const evaluationId = '0190f000-0000-7000-8000-0000000007f1';
const artifactId = '0190f000-0000-7000-8000-0000000007f2';
const gapId = '0190f000-0000-7000-8000-0000000007f3';
const workItemId = '0190f000-0000-7000-8000-0000000007f4';
const resultRecordId = '0190f000-0000-7000-8000-0000000007f5';

const quality: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000007c0',
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const engineer: AuthenticatedPrincipal = {
  ...quality,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000007c1',
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
};

const technician: AuthenticatedPrincipal = {
  ...quality,
  personId: SYNTHETIC_ROLE_PEOPLE.TECHNICIAN_OPERATOR.personId,
  roleKeys: ['TECHNICIAN_OPERATOR'],
};

const noSession: AuthenticatedPrincipal = {
  ...quality,
  sessionId: undefined as unknown as string,
};

const pilot: StoredPilot = {
  id: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  displayKey: 'SYN-PILOT-CS3',
  dataClassification: 'SYNTHETIC',
  retentionMethod: 'synthetic-retention',
  currentManifestId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  version: 1,
};

const identity4340 = {
  id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4340,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
  designationSystem: 'SAE',
  designation: '4340',
  gradeVariant: null,
  governingSpecFamily: null,
  governingSpecRevision: 'ISSUE_UNVERIFIED',
  productForm: null,
  condition: null,
  manufacturingRoute: null,
  fieldClassifications: {},
  revision: 1,
};

const identity4330 = {
  ...identity4340,
  id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  designation: '4330',
};

const equipment = {
  id: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  displayKey: 'SYN-EQ',
  cellId: 'CELL-1',
  machineId: 'MACHINE-1',
  gunId: 'GUN-1',
  nozzleId: 'NOZZLE-1',
  nozzleRevision: 'R1',
  feederId: 'FEEDER-1',
  contentSha256: sha,
  revision: 1,
  validity: 'VALID' as const,
  productionReleaseState: 'NOT_AUTHORIZED' as const,
  createdAt: at,
  updatedAt: at,
};

const processConfiguration = {
  id: SYNTHETIC_PROCESS_CONFIGURATION_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  materialIdentityId: identity4330.id,
  materialIdentityKey: identity4330.identityKey,
  displayKey: 'SYN-PC',
  parameters: [
    {
      name: 'gas_pressure',
      value: '10',
      unit: 'bar',
      source: 'synthetic record',
      inferred: false as const,
    },
  ],
  copiedFromMaterialIdentityKey: identity4330.identityKey,
  authority: 'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL' as const,
  contentSha256: sha,
  revision: 1,
  validity: 'VALID' as const,
  productionReleaseState: 'NOT_AUTHORIZED' as const,
  createdAt: at,
  updatedAt: at,
};

const run = {
  id: SYNTHETIC_RUN_RECORD_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
  materialIdentityId: identity4330.id,
  materialIdentityKey: identity4330.identityKey,
  containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
  displayKey: 'SYN-RUN',
  startedAt: at,
  completedAt: null,
  notes: null,
  contentSha256: sha,
  revision: 1,
  validity: 'VALID' as const,
  productionReleaseState: 'NOT_AUTHORIZED' as const,
  createdAt: at,
};

const coupon = {
  id: SYNTHETIC_COUPON_IDS.OBSERVED,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  runId: SYNTHETIC_RUN_RECORD_ID,
  materialIdentityId: identity4330.id,
  materialIdentityKey: identity4330.identityKey,
  displayKey: 'SYN-COUPON',
  substrateNote: 'Synthetic coupon.',
  contentSha256: sha,
  createdAt: at,
};

const testResult: TestResult = {
  id: SYNTHETIC_TEST_RESULT_IDS.OBSERVED,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
  materialIdentityId: identity4330.id,
  materialIdentityKey: identity4330.identityKey,
  displayKey: 'SYN-TEST',
  methodKey: 'SYN-METHOD',
  evidenceType: 'MEASURED',
  pinKind: 'SYNTHETIC_IDENTITY',
  validity: 'VERIFIED',
  approvalEventId: approvalId,
  response: 'Synthetic response.',
  measuredValue: '12',
  unit: 'MPa',
  source: 'synthetic record',
  inferred: false,
  contentSha256: sha,
  createdByPersonId: engineer.personId,
  createdAt: at,
};

const envelope: ProcessEnvelope = {
  id: SYNTHETIC_ENVELOPE_OBSERVED_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  displayKey: 'SYN-ENV',
  materialIdentityId: identity4330.id,
  materialIdentityKey: identity4330.identityKey,
  equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
  runId: SYNTHETIC_RUN_RECORD_ID,
  state: 'OBSERVED_POINT',
  couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
  testResultIds: [SYNTHETIC_TEST_RESULT_IDS.OBSERVED],
  scope: 'Synthetic observed-point envelope.',
  empiricalBounds: [
    {
      name: 'gas_pressure',
      value: '10',
      unit: 'bar',
      source: 'synthetic record',
      inferred: false as const,
    },
  ],
  responses: ['Synthetic response.'],
  identifiedGaps: [],
  allowedUse: 'Development only.',
  snapshotSha256: sha,
  revision: 1,
  validity: 'VALID',
  invalidationReason: null,
  invalidatedAt: null,
  gateEvaluationId: evaluationId,
  productionReleaseState: 'NOT_AUTHORIZED',
  createdAt: at,
  updatedAt: at,
};

const transfer: TransferAssessment = {
  id: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  displayKey: 'SYN-XFR',
  referenceMaterialIdentityId: identity4340.id,
  referenceMaterialIdentityKey: identity4340.identityKey,
  referenceIdentityRevision: 1,
  candidateMaterialIdentityId: identity4330.id,
  candidateMaterialIdentityKey: identity4330.identityKey,
  candidateIdentityRevision: 1,
  domainComparisons: [],
  assumptions: [],
  evidence: [],
  conclusion: 'DEVELOPMENT_REQUIRED',
  generatedNarrative:
    'Transfer assessment from 4340 to 4330 concludes DEVELOPMENT_REQUIRED. Analogue evidence does not authorize candidate process settings.',
  quotedEvidenceTitles: [],
  snapshotSha256: sha,
  revision: 2,
  validity: 'VALID',
  invalidationReason: null,
  invalidatedAt: null,
  approvalEventId: approvalId,
  evaluationResult: {
    conclusion: 'DEVELOPMENT_REQUIRED',
    domainComparisons: [],
    gaps: [],
    generatedNarrative:
      'Transfer assessment from 4340 to 4330 concludes DEVELOPMENT_REQUIRED. Analogue evidence does not authorize candidate process settings.',
    productionReleaseState: 'NOT_AUTHORIZED',
  },
  evaluatedByPersonId: quality.personId,
  evaluatedAt: at,
  productionReleaseState: 'NOT_AUTHORIZED',
  createdByPersonId: engineer.personId,
  createdAt: at,
  updatedAt: at,
};

const issuedArtifact = {
  id: artifactId,
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  projectId: SYNTHETIC_PROJECT_ID,
  pilotId: pilot.id,
  caseId: null,
  dispositionId: null,
  transferAssessmentId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
  kind: 'TRANSFER_EXPORT' as const,
  generatorVersion: 'forgeops-cs3-transfer/1.0.0',
  content: new Uint8Array([1]),
  contentSha256: sha,
  inputSnapshot: {},
  inputSnapshotSha256: sha,
  approvalState: 'DEVELOPMENT_REQUIRED',
  dataClassification: 'SYNTHETIC' as const,
  productionReleaseLabel: 'PILOT / NOT PRODUCTION RELEASE' as const,
  productionReleaseState: 'NOT_AUTHORIZED' as const,
  createdAt: at,
};

function storeDouble(): ProcessAssuranceStore {
  return {
    findPilot: vi.fn().mockResolvedValue(pilot),
    listMaterialIdentities: vi.fn().mockResolvedValue([identity4340, identity4330]),
    findEquipmentConfiguration: vi.fn().mockResolvedValue(equipment),
    findProcessConfiguration: vi.fn().mockResolvedValue(processConfiguration),
    findRunRecord: vi.fn().mockResolvedValue(run),
    findCoupon: vi.fn().mockResolvedValue(coupon),
    findResult: vi.fn().mockResolvedValue(null),
    findTestResult: vi.fn().mockResolvedValue(testResult),
    recordApproval: vi.fn().mockResolvedValue({ id: approvalId }),
    applyTestResultReview: vi.fn().mockResolvedValue(testResult),
    findSeat: vi.fn().mockResolvedValue({
      holderPersonId: quality.personId,
      deputyPersonId: engineer.personId,
    }),
    createEquipmentConfiguration: vi.fn().mockResolvedValue(equipment),
    createProcessConfiguration: vi.fn().mockResolvedValue(processConfiguration),
    createRunRecord: vi.fn().mockResolvedValue(run),
    createCoupon: vi.fn().mockResolvedValue(coupon),
    createTestResult: vi.fn().mockResolvedValue(testResult),
    createDoePlan: vi.fn().mockResolvedValue({ id: '0190f000-0000-7000-8000-000000000f50' }),
    createTransferAssessment: vi.fn().mockResolvedValue(transfer),
    findTransferAssessment: vi.fn().mockResolvedValue(transfer),
    persistTransferEvaluation: vi.fn().mockResolvedValue(undefined),
    applyTransferReview: vi.fn().mockResolvedValue(transfer),
    listGapsForTransfer: vi.fn().mockResolvedValue([]),
    listGapWorkItemsForTransfer: vi.fn().mockResolvedValue([]),
    findTransferArtifact: vi.fn().mockResolvedValue(null),
    findEvaluation: vi.fn().mockResolvedValue(null),
    createProcessEnvelope: vi.fn().mockResolvedValue(envelope),
    findProcessEnvelope: vi.fn().mockResolvedValue(envelope),
    listProcessEnvelopes: vi.fn().mockResolvedValue([envelope]),
    persistG2Result: vi.fn().mockResolvedValue({ evaluation: { id: evaluationId } }),
    promoteProcessEnvelope: vi.fn().mockResolvedValue({ ...envelope, state: 'DEVELOPMENT_REGION' }),
    issueTransferArtifact: vi.fn().mockResolvedValue(issuedArtifact),
    issueProcessDecisionPacket: vi.fn().mockResolvedValue(issuedArtifact),
    findLatestG1ForContainer: vi.fn().mockResolvedValue(null),
    findLatestG2ForEnvelope: vi.fn().mockResolvedValue(null),
    findCurrentPassportedG1ForContainer: vi.fn().mockResolvedValue(null),
    listEquipmentConfigurations: vi.fn().mockResolvedValue([equipment]),
    listProcessConfigurations: vi.fn().mockResolvedValue([processConfiguration]),
    listRunRecords: vi.fn().mockResolvedValue([run]),
    listCouponsForPilot: vi.fn().mockResolvedValue([coupon]),
    listTestResultsForPilot: vi.fn().mockResolvedValue([testResult]),
    listDoePlans: vi.fn().mockResolvedValue([]),
    listTransferAssessments: vi.fn().mockResolvedValue([transfer]),
    listGapsForEnvelope: vi.fn().mockResolvedValue([]),
    listGapWorkItemsForEnvelope: vi.fn().mockResolvedValue([]),
    findEnvelopeArtifact: vi.fn().mockResolvedValue(null),
    findArtifact: vi.fn().mockResolvedValue(issuedArtifact),
    findContainer: vi.fn().mockResolvedValue({
      id: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      lotId: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_COMPLETE,
    }),
    findLot: vi.fn().mockResolvedValue({
      id: SYNTHETIC_FEEDSTOCK_LOT_IDS.SAE_4330_COMPLETE,
      materialIdentityKey: identity4330.identityKey,
    }),
    listApprovals: vi.fn().mockResolvedValue([]),
  } as unknown as ProcessAssuranceStore;
}

describe('ProcessEvidenceService coverage', () => {
  let store: ProcessAssuranceStore;
  let service: ProcessEvidenceService;

  beforeEach(() => {
    store = storeDouble();
    service = new ProcessEvidenceService(store, new PolicyService(DEFAULT_POLICY_ENGINE), {
      assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
    } as unknown as ProgramsService);
  });

  it('refuses unauthorized, unauthenticated, and missing-idempotency mutations', async () => {
    await expect(
      service.readWorkbench(technician, SYNTHETIC_PROJECT_ID, pilot.id),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.createEquipment(
        noSession,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-EQ',
          cellId: 'CELL-1',
          machineId: 'MACHINE-1',
          gunId: 'GUN-1',
          nozzleId: 'NOZZLE-1',
          nozzleRevision: 'R1',
          feederId: 'FEEDER-1',
        },
        'cs3-equipment',
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(
      service.createEquipment(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-EQ',
          cellId: 'CELL-1',
          machineId: 'MACHINE-1',
          gunId: 'GUN-1',
          nozzleId: 'NOZZLE-1',
          nozzleRevision: 'R1',
          feederId: 'FEEDER-1',
        },
        'short',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });
  });

  it('reads the process workbench and hides a missing pilot', async () => {
    await expect(
      service.readWorkbench(quality, SYNTHETIC_PROJECT_ID, pilot.id),
    ).resolves.toMatchObject({
      equipment: [equipment],
      transfers: [transfer],
      envelopes: [envelope],
    });
    vi.mocked(store.findPilot).mockResolvedValue(null);
    await expect(
      service.readWorkbench(quality, SYNTHETIC_PROJECT_ID, pilot.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('creates equipment, same-identity process settings, coupons, tests, and DOE plans', async () => {
    await expect(
      service.createEquipment(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-EQ',
          cellId: 'CELL-1',
          machineId: 'MACHINE-1',
          gunId: 'GUN-1',
          nozzleId: 'NOZZLE-1',
          nozzleRevision: 'R1',
          feederId: 'FEEDER-1',
        },
        'cs3-equipment',
      ),
    ).resolves.toEqual(equipment);
    await expect(
      service.createProcessConfiguration(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          displayKey: 'SYN-PC',
          parameters: processConfiguration.parameters,
          copiedFromMaterialIdentityKey: identity4330.identityKey,
        },
        'cs3-process-config',
      ),
    ).resolves.toEqual(processConfiguration);
    await expect(
      service.createCoupon(
        quality,
        {
          runId: SYNTHETIC_RUN_RECORD_ID,
          displayKey: 'SYN-COUPON',
          substrateNote: 'Synthetic coupon.',
        },
        'cs3-coupon',
      ),
    ).resolves.toEqual(coupon);
    await expect(
      service.createTestResult(
        quality,
        {
          couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
          displayKey: 'SYN-TEST',
          methodKey: 'SYN-METHOD',
          evidenceType: 'MEASURED',
          pinKind: 'SYNTHETIC_IDENTITY',
          response: 'Synthetic response.',
          measuredValue: '12',
          unit: 'MPa',
          source: 'synthetic record',
        },
        'cs3-test-create',
      ),
    ).resolves.toEqual(testResult);
    await expect(
      service.createDoePlan(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          materialIdentityId: identity4330.id,
          displayKey: 'SYN-DOE',
          literatureOrModelOnly: true,
          notes: 'DOE is not run authority.',
        },
        'cs3-doe-plan',
      ),
    ).resolves.toMatchObject({ id: '0190f000-0000-7000-8000-000000000f50' });
  });

  it('refuses missing identities, missing equipment, and missing run or coupon bindings', async () => {
    await expect(
      service.createProcessConfiguration(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          materialIdentityId: '0190f000-0000-7000-8000-00000000dead',
          displayKey: 'SYN-PC',
          parameters: [],
          copiedFromMaterialIdentityKey: null,
        },
        'cs3-missing-identity',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findEquipmentConfiguration).mockResolvedValue(null);
    await expect(
      service.createProcessConfiguration(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          displayKey: 'SYN-PC',
          parameters: [],
          copiedFromMaterialIdentityKey: null,
        },
        'cs3-missing-equipment',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findRunRecord).mockResolvedValue(null);
    await expect(
      service.createCoupon(
        quality,
        {
          runId: SYNTHETIC_RUN_RECORD_ID,
          displayKey: 'SYN-COUPON',
          substrateNote: 'Synthetic coupon.',
        },
        'cs3-missing-run',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findCoupon).mockResolvedValue(null);
    await expect(
      service.createTestResult(
        quality,
        {
          couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
          displayKey: 'SYN-TEST',
          methodKey: 'SYN-METHOD',
          evidenceType: 'MEASURED',
          pinKind: 'SYNTHETIC_IDENTITY',
          response: 'Synthetic response.',
          measuredValue: null,
          unit: null,
          source: 'TBD',
        },
        'cs3-missing-coupon',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.createDoePlan(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          materialIdentityId: '0190f000-0000-7000-8000-00000000dead',
          displayKey: 'SYN-DOE',
          literatureOrModelOnly: false,
          notes: 'Missing identity.',
        },
        'cs3-doe-missing',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('creates a run when equipment, process, and optional container bindings match', async () => {
    await expect(
      service.createRun(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
          displayKey: 'SYN-RUN',
          startedAt: at,
          notes: null,
        },
        'cs3-run-container',
      ),
    ).resolves.toEqual(run);
    await expect(
      service.createRun(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          containerId: null,
          displayKey: 'SYN-RUN',
          startedAt: at,
          notes: 'No container.',
        },
        'cs3-run-no-container',
      ),
    ).resolves.toEqual(run);
  });

  it('refuses runs with missing identity, mismatched process, stale equipment, or wrong container', async () => {
    await expect(
      service.createRun(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          materialIdentityId: '0190f000-0000-7000-8000-00000000dead',
          containerId: null,
          displayKey: 'SYN-RUN',
          startedAt: at,
          notes: null,
        },
        'cs3-run-missing-identity',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findProcessConfiguration).mockResolvedValue({
      ...processConfiguration,
      materialIdentityId: identity4340.id,
      materialIdentityKey: identity4340.identityKey,
    });
    await expect(
      service.createRun(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          containerId: null,
          displayKey: 'SYN-RUN',
          startedAt: at,
          notes: null,
        },
        'cs3-run-identity-mismatch',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
    vi.mocked(store.findProcessConfiguration).mockResolvedValue(processConfiguration);
    vi.mocked(store.findEquipmentConfiguration).mockResolvedValue({
      ...equipment,
      validity: 'INVALIDATED',
    });
    await expect(
      service.createRun(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          containerId: null,
          displayKey: 'SYN-RUN',
          startedAt: at,
          notes: null,
        },
        'cs3-run-stale-equipment',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
    vi.mocked(store.findEquipmentConfiguration).mockResolvedValue(equipment);
    vi.mocked(store.findContainer).mockResolvedValue(null);
    await expect(
      service.createRun(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
          displayKey: 'SYN-RUN',
          startedAt: at,
          notes: null,
        },
        'cs3-run-missing-container',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('creates a transfer, then refuses missing identities and stale live evidence on evaluate/export', async () => {
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence: [],
          assumptions: [],
        },
        'cs3-transfer-create',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID });

    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-MISSING',
          referenceMaterialIdentityId: '0190f000-0000-7000-8000-00000000dead',
          candidateMaterialIdentityId: identity4330.id,
          evidence: [],
          assumptions: [],
        },
        'cs3-transfer-missing',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      service.evaluateTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 1, persistGaps: true },
        'cs3-transfer-rev',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    vi.mocked(store.listMaterialIdentities).mockResolvedValue([identity4330]);
    await expect(
      service.evaluateTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, persistGaps: true },
        'cs3-transfer-ids',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.mocked(store.listMaterialIdentities).mockResolvedValue([
      { ...identity4340, revision: 2 },
      identity4330,
    ]);
    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      ...transfer,
      evidence: [],
    });
    await expect(
      service.evaluateTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, persistGaps: true },
        'cs3-transfer-stale-identity',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('resolves live characterization and test evidence and refuses mismatched bindings', async () => {
    vi.mocked(store.findResult).mockResolvedValue({
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      materialIdentityId: identity4340.id,
      materialIdentityKey: identity4340.identityKey,
      domain: 'CHEMISTRY',
      evidenceType: 'MEASURED',
      pinKind: 'SYNTHETIC_IDENTITY',
      validity: 'VERIFIED',
      methodFamily: 'CHEMISTRY_ICP',
      reviewerPersonId: quality.personId,
      reviewedAt: at,
    } as never);
    const evidence = [
      {
        domain: 'CHEMISTRY' as const,
        side: 'REFERENCE' as const,
        evidenceType: 'MEASURED' as const,
        pinKind: 'SYNTHETIC_IDENTITY' as const,
        validity: 'VERIFIED' as const,
        methodFamily: 'CHEMISTRY_ICP',
        sourceRecordType: 'CHARACTERIZATION_RESULT' as const,
        sourceRecordId: resultRecordId,
        title: 'Live chemistry',
        quotedTitle: false,
      },
    ];
    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      ...transfer,
      evidence,
    });
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-LIVE',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence,
          assumptions: [],
        },
        'cs3-transfer-live-chem',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID });

    vi.mocked(store.findResult).mockResolvedValue({
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: '0190f000-0000-7000-8000-00000000dead',
      materialIdentityId: identity4340.id,
      materialIdentityKey: identity4340.identityKey,
      domain: 'CHEMISTRY',
      evidenceType: 'MEASURED',
      pinKind: 'SYNTHETIC_IDENTITY',
      validity: 'VERIFIED',
      methodFamily: 'CHEMISTRY_ICP',
      reviewerPersonId: quality.personId,
      reviewedAt: at,
    } as never);
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-MISMATCH',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence,
          assumptions: [],
        },
        'cs3-transfer-mismatch-chem',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(store.findTestResult).mockResolvedValue({
      ...testResult,
      methodKey: 'SYN-METHOD',
    });
    const testEvidence = [
      {
        domain: 'PROCESS_RESPONSE' as const,
        side: 'CANDIDATE' as const,
        evidenceType: 'MEASURED' as const,
        pinKind: 'SYNTHETIC_IDENTITY' as const,
        validity: 'VERIFIED' as const,
        methodFamily: 'SYN-METHOD',
        sourceRecordType: 'TEST_RESULT' as const,
        sourceRecordId: SYNTHETIC_TEST_RESULT_IDS.OBSERVED,
        title: 'Live test',
        quotedTitle: false,
      },
    ];
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-TEST',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence: testEvidence,
          assumptions: [],
        },
        'cs3-transfer-live-test',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID });

    vi.mocked(store.findTestResult).mockResolvedValue({
      ...testResult,
      projectId: '0190f000-0000-7000-8000-00000000dead',
    });
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-TEST-BAD',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence: testEvidence,
          assumptions: [],
        },
        'cs3-transfer-mismatch-test',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('reviews an independent transfer and refuses missing evaluation, revision mismatch, or vacant seats', async () => {
    await expect(
      service.reviewTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, decision: 'APPROVE' },
        'cs3-transfer-review-ok',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID });

    await expect(
      service.reviewTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 1, decision: 'APPROVE' },
        'cs3-transfer-review-rev',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      ...transfer,
      evaluationResult: null,
      evaluatedAt: null,
    });
    await expect(
      service.reviewTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, decision: 'APPROVE' },
        'cs3-transfer-review-unevaluated',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(store.findTransferAssessment).mockResolvedValue(transfer);
    vi.mocked(store.findSeat).mockResolvedValue(null);
    await expect(
      service.reviewTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, decision: 'APPROVE' },
        'cs3-transfer-review-vacant',
      ),
    ).rejects.toMatchObject({ code: 'SEAT_VACANT' });
  });

  it('issues a transfer export only for a current approved assessment', async () => {
    await expect(
      service.issueTransferExport(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2 },
        'cs3-transfer-export',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID });
    await expect(
      service.issueTransferExport(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 1 },
        'cs3-transfer-export-rev',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      ...transfer,
      approvalEventId: null,
    });
    await expect(
      service.issueTransferExport(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2 },
        'cs3-transfer-export-unapproved',
      ),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
    vi.mocked(store.findTransferAssessment).mockResolvedValue(transfer);
    vi.mocked(store.listMaterialIdentities).mockResolvedValue([identity4330]);
    await expect(
      service.issueTransferExport(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2 },
        'cs3-transfer-export-missing',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.listMaterialIdentities).mockResolvedValue([
      { ...identity4340, revision: 9 },
      identity4330,
    ]);
    await expect(
      service.issueTransferExport(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2 },
        'cs3-transfer-export-stale',
      ),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('creates an observed-point envelope and fails closed on missing or mismatched bindings', async () => {
    await expect(
      service.createEnvelope(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-ENV',
          materialIdentityId: identity4330.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          runId: SYNTHETIC_RUN_RECORD_ID,
          couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
          testResultIds: [SYNTHETIC_TEST_RESULT_IDS.OBSERVED],
          claimedState: 'OBSERVED_POINT',
          scope: 'Synthetic observed-point envelope.',
          empiricalBounds: envelope.empiricalBounds,
          responses: envelope.responses,
          identifiedGaps: [],
          allowedUse: 'Development only.',
        },
        'cs3-envelope-create',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID, state: 'OBSERVED_POINT' });

    await expect(
      service.createEnvelope(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-ENV',
          materialIdentityId: '0190f000-0000-7000-8000-00000000dead',
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          runId: SYNTHETIC_RUN_RECORD_ID,
          couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
          testResultIds: [],
          claimedState: 'OBSERVED_POINT',
          scope: 'Missing identity.',
          empiricalBounds: [],
          responses: [],
          identifiedGaps: [],
          allowedUse: 'Development only.',
        },
        'cs3-envelope-missing-identity',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    vi.mocked(store.findProcessConfiguration).mockResolvedValue({
      ...processConfiguration,
      materialIdentityKey: identity4340.identityKey,
    });
    await expect(
      service.createEnvelope(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-ENV',
          materialIdentityId: identity4330.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          runId: SYNTHETIC_RUN_RECORD_ID,
          couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
          testResultIds: [],
          claimedState: 'OBSERVED_POINT',
          scope: 'Mismatched process.',
          empiricalBounds: [],
          responses: [],
          identifiedGaps: [],
          allowedUse: 'Development only.',
        },
        'cs3-envelope-process-mismatch',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(store.findProcessConfiguration).mockResolvedValue(processConfiguration);
    vi.mocked(store.findRunRecord).mockResolvedValue(null);
    await expect(
      service.createEnvelope(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-ENV',
          materialIdentityId: identity4330.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          runId: SYNTHETIC_RUN_RECORD_ID,
          couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
          testResultIds: [],
          claimedState: 'OBSERVED_POINT',
          scope: 'Missing run.',
          empiricalBounds: [],
          responses: [],
          identifiedGaps: [],
          allowedUse: 'Development only.',
        },
        'cs3-envelope-missing-run',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(store.findRunRecord).mockResolvedValue(run);
    vi.mocked(store.findCoupon).mockResolvedValue(null);
    await expect(
      service.createEnvelope(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-ENV',
          materialIdentityId: identity4330.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          runId: SYNTHETIC_RUN_RECORD_ID,
          couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
          testResultIds: [],
          claimedState: 'OBSERVED_POINT',
          scope: 'Missing coupon.',
          empiricalBounds: [],
          responses: [],
          identifiedGaps: [],
          allowedUse: 'Development only.',
        },
        'cs3-envelope-missing-coupon',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(store.findCoupon).mockResolvedValue(coupon);
    vi.mocked(store.findTestResult).mockResolvedValue(null);
    await expect(
      service.createEnvelope(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-ENV',
          materialIdentityId: identity4330.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          runId: SYNTHETIC_RUN_RECORD_ID,
          couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
          testResultIds: [SYNTHETIC_TEST_RESULT_IDS.OBSERVED],
          claimedState: 'OBSERVED_POINT',
          scope: 'Missing test.',
          empiricalBounds: [],
          responses: [],
          identifiedGaps: [],
          allowedUse: 'Development only.',
        },
        'cs3-envelope-missing-test',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('evaluates G2 for the current or next authorized state and refuses stale revisions', async () => {
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          persistGaps: true,
        },
        'cs3-g2-current',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID });
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          targetState: 'DEVELOPMENT_REGION',
          persistGaps: true,
        },
        'cs3-g2-next',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID });
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 9,
          persistGaps: true,
        },
        'cs3-g2-rev',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          targetState: 'APPROVED_PROCESS_REGION',
          persistGaps: true,
        },
        'cs3-g2-higher',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('refuses promotion without a current matching G2 and refuses decision packets without current G1/G2', async () => {
    await expect(
      service.promoteEnvelope(
        quality,
        SYNTHETIC_ENVELOPE_OBSERVED_ID,
        { expectedRevision: 9, targetState: 'DEVELOPMENT_REGION' },
        'cs3-promote-rev',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      service.promoteEnvelope(
        quality,
        SYNTHETIC_ENVELOPE_OBSERVED_ID,
        { expectedRevision: 1, targetState: 'DEVELOPMENT_REGION' },
        'cs3-promote-missing-g2',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    await expect(
      service.issueDecisionPacket(
        quality,
        SYNTHETIC_ENVELOPE_OBSERVED_ID,
        { expectedRevision: 9, evaluationId },
        'cs3-packet-rev',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      service.issueDecisionPacket(
        quality,
        SYNTHETIC_ENVELOPE_OBSERVED_ID,
        { expectedRevision: 1, evaluationId },
        'cs3-packet-missing',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findEvaluation).mockResolvedValue({
      id: evaluationId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      envelopeId: envelope.id,
      runId: envelope.runId,
      validity: 'VALID',
      matrixId: null,
      matrixVersion: null,
      manifestId: null,
      evaluatorPersonId: quality.personId,
      snapshot: { gate: 'G0' },
      snapshotSha256: sha,
      result: {
        gate: 'G0',
        status: 'PASS',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    } as never);
    await expect(
      service.issueDecisionPacket(
        quality,
        SYNTHETIC_ENVELOPE_OBSERVED_ID,
        { expectedRevision: 1, evaluationId },
        'cs3-packet-not-g2',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findEvaluation).mockResolvedValue({
      id: evaluationId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      envelopeId: '0190f000-0000-7000-8000-00000000dead',
      runId: envelope.runId,
      validity: 'VALID',
      matrixId: null,
      matrixVersion: null,
      manifestId: null,
      evaluatorPersonId: quality.personId,
      snapshot: { gate: 'G2' },
      snapshotSha256: sha,
      result: {
        gate: 'G2',
        status: 'PASS',
        ruleIds: ['g2-envelope'],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    } as never);
    await expect(
      service.issueDecisionPacket(
        quality,
        SYNTHETIC_ENVELOPE_OBSERVED_ID,
        { expectedRevision: 1, evaluationId },
        'cs3-packet-stale',
      ),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('reads envelopes with and without artifacts, gaps, and missing bindings', async () => {
    const gap = {
      id: gapId,
      code: 'G2_SCOPE_MISSING',
      message: 'Scope missing.',
      domain: null,
      ownerSeat: 'PROCESS' as const,
      ownerPersonId: quality.personId,
      origin: 'GATE_EVALUATION' as const,
      state: 'OPEN' as const,
    };
    vi.mocked(store.listGapsForEnvelope).mockResolvedValue([gap] as never);
    vi.mocked(store.listGapWorkItemsForEnvelope).mockResolvedValue([
      {
        id: workItemId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        gapId,
        workItemId,
        workItemDisplayId: 'WI-CS3-1',
        linkType: 'CLOSURE_ACTION',
        createdAt: at,
      },
    ]);
    vi.mocked(store.findEnvelopeArtifact).mockResolvedValue(issuedArtifact);
    vi.mocked(store.findEvaluation).mockResolvedValue({
      id: evaluationId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      envelopeId: envelope.id,
      runId: envelope.runId,
      validity: 'VALID',
      matrixId: null,
      matrixVersion: null,
      manifestId: null,
      evaluatorPersonId: quality.personId,
      snapshot: {
        gate: 'G2',
        targetMaterialIdentityKey: identity4330.identityKey,
        evidenceMaterialIdentityKey: identity4330.identityKey,
        claimedEnvelopeState: 'OBSERVED_POINT',
        couponCount: 1,
        testResultCount: 1,
        hasApprovedReferenceOrDevelopmentEvidence: true,
        scopeIdentified: true,
        empiricalBoundsPresent: true,
        responsesPresent: true,
        gapsIdentified: true,
        allowedUseIdentified: true,
        safetySeatOccupied: true,
        empiricalOrCouponAnchorsPresent: true,
        literatureOrModelOnly: false,
        doePlanOnly: false,
        physicalSettingsPresent: true,
        g1Status: 'PASS',
        g1Stale: false,
        g2InputsStale: false,
        copiesParametersAcrossIdentities: false,
        treatsFixtureAssumptionAsMeasured: false,
        productionReleaseRequested: false,
        dataClassification: 'SYNTHETIC',
        evidence: [],
      },
      snapshotSha256: sha,
      result: {
        gate: 'G2',
        status: 'FAIL',
        ruleIds: ['g2-envelope'],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
    } as never);
    await expect(service.readEnvelope(quality, envelope.id)).resolves.toMatchObject({
      artifact: { id: artifactId, kind: 'PROCESS_DECISION_PACKET' },
      failedPredicates: [
        expect.objectContaining({
          code: 'G2_SCOPE_MISSING',
          workItemDisplayId: 'WI-CS3-1',
        }),
      ],
      evaluationClaimedEnvelopeState: 'OBSERVED_POINT',
    });

    vi.mocked(store.findProcessEnvelope).mockResolvedValue({
      ...envelope,
      gateEvaluationId: null,
    });
    vi.mocked(store.findLatestG2ForEnvelope).mockResolvedValue(null);
    vi.mocked(store.findEnvelopeArtifact).mockResolvedValue(null);
    vi.mocked(store.listGapsForEnvelope).mockResolvedValue([]);
    vi.mocked(store.listGapWorkItemsForEnvelope).mockResolvedValue([]);
    await expect(service.readEnvelope(quality, envelope.id)).resolves.toMatchObject({
      artifact: null,
      evaluation: null,
    });

    vi.mocked(store.findEquipmentConfiguration).mockResolvedValue(null);
    await expect(service.readEnvelope(quality, envelope.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findEquipmentConfiguration).mockResolvedValue(equipment);
    vi.mocked(store.findCoupon).mockResolvedValue(null);
    await expect(service.readEnvelope(quality, envelope.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findCoupon).mockResolvedValue(coupon);
    vi.mocked(store.findTestResult).mockResolvedValue(null);
    await expect(service.readEnvelope(quality, envelope.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('reads transfer artifacts and refuses missing artifacts, tests, and transfers', async () => {
    vi.mocked(store.findTransferArtifact).mockResolvedValue(issuedArtifact);
    vi.mocked(store.listApprovals).mockResolvedValue([
      { id: approvalId, actorPersonId: quality.personId },
    ] as never);
    await expect(service.readTransfer(quality, transfer.id)).resolves.toMatchObject({
      artifact: { id: artifactId, kind: 'TRANSFER_EXPORT' },
      authorityStrip: { namedApproverPersonId: quality.personId },
    });
    await expect(service.readArtifact(quality, artifactId)).resolves.toEqual(issuedArtifact);
    vi.mocked(store.findArtifact).mockResolvedValue(null);
    await expect(service.readArtifact(quality, artifactId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    vi.mocked(store.findTestResult).mockResolvedValue(null);
    await expect(
      service.reviewTestResult(quality, testResult.id, { decision: 'REJECT' }, 'cs3-test-missing'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findTestResult).mockResolvedValue({
      ...testResult,
      validity: 'VERIFIED',
    });
    await expect(
      service.reviewTestResult(
        quality,
        testResult.id,
        { decision: 'REJECT' },
        'cs3-test-not-pending',
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    vi.mocked(store.findTransferAssessment).mockResolvedValue(null);
    await expect(service.readTransfer(quality, transfer.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('allows a deputy TECHNICAL reviewer and refuses an unrelated seat holder', async () => {
    vi.mocked(store.findTestResult).mockResolvedValue({
      ...testResult,
      validity: 'PENDING_REVIEW',
      approvalEventId: null,
    });
    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: engineer.personId,
      deputyPersonId: quality.personId,
    });
    await expect(
      service.reviewTestResult(quality, testResult.id, { decision: 'REJECT' }, 'cs3-test-deputy'),
    ).resolves.toEqual(testResult);

    vi.mocked(store.findSeat).mockResolvedValue({
      holderPersonId: engineer.personId,
      deputyPersonId: engineer.personId,
    });
    await expect(
      service.reviewTestResult(quality, testResult.id, { decision: 'REJECT' }, 'cs3-test-not-seat'),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });
  });

  it('refuses G2 construction when live envelope bindings are incomplete', async () => {
    vi.mocked(store.findPilot).mockResolvedValue(null);
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          persistGaps: true,
        },
        'cs3-g2-incomplete',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    vi.mocked(store.findPilot).mockResolvedValue(pilot);
    vi.mocked(store.findRunRecord).mockResolvedValue(null);
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          persistGaps: true,
        },
        'cs3-g2-missing-run',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('evaluates a current transfer and refuses a project-mismatched pilot', async () => {
    await expect(
      service.evaluateTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, persistGaps: true },
        'cs3-transfer-evaluate',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID });
    vi.mocked(store.findPilot).mockResolvedValue({
      ...pilot,
      projectId: '0190f000-0000-7000-8000-00000000dead',
    });
    await expect(
      service.createEquipment(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-EQ',
          cellId: 'CELL-1',
          machineId: 'MACHINE-1',
          gunId: 'GUN-1',
          nozzleId: 'NOZZLE-1',
          nozzleRevision: 'R1',
          feederId: 'FEEDER-1',
        },
        'cs3-pilot-mismatch',
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('accepts live PSD characterization evidence and refuses an invalidated transfer review', async () => {
    vi.mocked(store.findResult).mockResolvedValue({
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      materialIdentityId: identity4340.id,
      materialIdentityKey: identity4340.identityKey,
      domain: 'PSD_RAW',
      evidenceType: 'MEASURED',
      pinKind: 'SYNTHETIC_IDENTITY',
      validity: 'VERIFIED',
      methodFamily: 'PSD_LASER_DIFFRACTION',
      reviewerPersonId: quality.personId,
      reviewedAt: at,
    } as never);
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-PSD',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence: [
            {
              domain: 'PSD',
              side: 'REFERENCE',
              evidenceType: 'MEASURED',
              pinKind: 'SYNTHETIC_IDENTITY',
              validity: 'VERIFIED',
              methodFamily: 'PSD_LASER_DIFFRACTION',
              sourceRecordType: 'CHARACTERIZATION_RESULT',
              sourceRecordId: resultRecordId,
              title: 'Live PSD',
              quotedTitle: false,
            },
          ],
          assumptions: [],
        },
        'cs3-transfer-psd',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_TRANSFER_ASSESSMENT_ID });

    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      ...transfer,
      validity: 'INVALIDATED',
    });
    await expect(
      service.reviewTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, decision: 'APPROVE' },
        'cs3-transfer-invalid',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('builds G2 from literature, fixture, copied, and stale G1 live records', async () => {
    vi.mocked(store.findTestResult).mockResolvedValue({
      ...testResult,
      evidenceType: 'LITERATURE',
      pinKind: 'FIXTURE_ASSUMPTION',
    });
    vi.mocked(store.findProcessConfiguration).mockResolvedValue({
      ...processConfiguration,
      copiedFromMaterialIdentityKey: identity4340.identityKey,
    });
    vi.mocked(store.findCurrentPassportedG1ForContainer).mockResolvedValue({
      result: {
        gate: 'G1',
        status: 'PASS',
        ruleIds: [],
        gaps: [],
        productionReleaseState: 'NOT_AUTHORIZED',
      },
      validity: 'INVALIDATED',
    } as never);
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          persistGaps: true,
        },
        'cs3-g2-literature-fixture',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID });

    vi.mocked(store.findTestResult).mockResolvedValue({
      ...testResult,
      evidenceType: 'HUMAN_APPROVED',
    });
    vi.mocked(store.findRunRecord).mockResolvedValue({
      ...run,
      containerId: null,
      validity: 'INVALIDATED',
    });
    vi.mocked(store.findProcessConfiguration).mockResolvedValue({
      ...processConfiguration,
      parameters: [
        { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false as const },
      ],
      copiedFromMaterialIdentityKey: null,
    });
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          persistGaps: true,
        },
        'cs3-g2-stale-run',
      ),
    ).resolves.toMatchObject({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID });
  });

  it('fails closed for every stale persisted G2 binding used by promotion', async () => {
    await service.evaluateG2(
      quality,
      {
        envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
        expectedRevision: 1,
        targetState: 'DEVELOPMENT_REGION',
        persistGaps: true,
      },
      'cs3-g2-promotion-baseline',
    );
    const persisted = vi.mocked(store.persistG2Result).mock.calls.at(-1)?.[0];
    expect(persisted).toBeDefined();
    if (!persisted) {
      throw new Error('Expected the G2 evaluation to be persisted.');
    }
    const currentG2 = {
      ...persisted.evaluation,
      id: evaluationId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      envelopeId: envelope.id,
      runId: envelope.runId,
      validity: 'VALID' as const,
    };
    const staleBindings = [
      { ...currentG2, id: '0190f000-0000-7000-8000-0000000007f9' },
      { ...currentG2, envelopeId: '0190f000-0000-7000-8000-0000000007f9' },
      { ...currentG2, runId: '0190f000-0000-7000-8000-0000000007f9' },
      { ...currentG2, validity: 'INVALIDATED' as const },
      { ...currentG2, snapshotSha256: 'b'.repeat(64) },
      {
        ...currentG2,
        result: { ...currentG2.result, ruleIds: [...currentG2.result.ruleIds, 'tampered'] },
      },
    ];

    for (const [index, staleG2] of staleBindings.entries()) {
      vi.mocked(store.findLatestG2ForEnvelope).mockResolvedValue(staleG2 as never);
      await expect(
        service.promoteEnvelope(
          quality,
          envelope.id,
          { expectedRevision: 1, targetState: 'DEVELOPMENT_REGION' },
          `cs3-promote-stale-binding-${index}`,
        ),
      ).rejects.toMatchObject({ code: 'GATE_FAILED' });
    }

    vi.mocked(store.findLatestG2ForEnvelope).mockResolvedValue(currentG2 as never);
    await expect(
      service.promoteEnvelope(
        quality,
        envelope.id,
        { expectedRevision: 1, targetState: 'DEVELOPMENT_REGION' },
        'cs3-promote-policy-denial',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('fails closed for stale decision-packet G2 bindings and missing G1 authority', async () => {
    await service.evaluateG2(
      quality,
      {
        envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
        expectedRevision: 1,
        persistGaps: true,
      },
      'cs3-g2-packet-baseline',
    );
    const persisted = vi.mocked(store.persistG2Result).mock.calls.at(-1)?.[0];
    expect(persisted).toBeDefined();
    if (!persisted) {
      throw new Error('Expected the G2 evaluation to be persisted.');
    }
    const currentG2 = {
      ...persisted.evaluation,
      id: evaluationId,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId: pilot.id,
      caseId: null,
      caseRevision: null,
      envelopeId: envelope.id,
      runId: envelope.runId,
      validity: 'VALID' as const,
    };
    const staleBindings = [
      { ...currentG2, runId: '0190f000-0000-7000-8000-0000000007f9' },
      { ...currentG2, validity: 'INVALIDATED' as const },
      { ...currentG2, snapshotSha256: 'b'.repeat(64) },
      {
        ...currentG2,
        result: { ...currentG2.result, ruleIds: [...currentG2.result.ruleIds, 'tampered'] },
      },
    ];

    for (const [index, staleG2] of staleBindings.entries()) {
      vi.mocked(store.findEvaluation).mockResolvedValue(staleG2 as never);
      await expect(
        service.issueDecisionPacket(
          quality,
          envelope.id,
          { expectedRevision: 1, evaluationId },
          `cs3-packet-stale-binding-${index}`,
        ),
      ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
    }

    vi.mocked(store.findEvaluation).mockResolvedValue(currentG2 as never);
    vi.mocked(store.findCurrentPassportedG1ForContainer).mockResolvedValue(null);
    await expect(
      service.issueDecisionPacket(
        quality,
        envelope.id,
        { expectedRevision: 1, evaluationId },
        'cs3-packet-missing-g1',
      ),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('preserves fail-closed null fallbacks for seats, gaps, transfer review, and artifacts', async () => {
    vi.mocked(store.findSeat).mockResolvedValue(null);
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          expectedRevision: 1,
          persistGaps: true,
        },
        'cs3-g2-vacant-seats',
      ),
    ).resolves.toMatchObject({ id: envelope.id });

    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      ...transfer,
      evaluationResult: null,
      approvalEventId: null,
    });
    vi.mocked(store.findTransferArtifact).mockResolvedValue({
      ...issuedArtifact,
      transferAssessmentId: null,
    });
    await expect(service.readTransfer(quality, transfer.id)).resolves.toMatchObject({
      evaluation: null,
      artifact: { transferAssessmentId: artifactId },
      authorityStrip: { gateStatus: null, namedApproverPersonId: null },
    });

    vi.mocked(store.findProcessEnvelope).mockResolvedValue(envelope);
    vi.mocked(store.findEvaluation).mockResolvedValue(null);
    vi.mocked(store.listGapsForEnvelope).mockResolvedValue([
      {
        id: gapId,
        code: 'G2_SCOPE_MISSING',
        message: 'Scope missing.',
        domain: null,
        ownerSeat: 'PROCESS',
        ownerPersonId: null,
        origin: 'GATE_EVALUATION',
        state: 'OPEN',
      },
    ] as never);
    vi.mocked(store.listGapWorkItemsForEnvelope).mockResolvedValue([]);
    vi.mocked(store.findEnvelopeArtifact).mockResolvedValue({
      ...issuedArtifact,
      envelopeId: null,
    });
    await expect(service.readEnvelope(quality, envelope.id)).resolves.toMatchObject({
      artifact: { envelopeId: artifactId },
      failedPredicates: [expect.objectContaining({ workItemDisplayId: null })],
    });
  });

  it('retains unverified manual transfer evidence without treating it as authoritative', async () => {
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-MANUAL',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence: [
            {
              domain: 'CHEMISTRY',
              side: 'REFERENCE',
              evidenceType: 'MEASURED',
              pinKind: 'SYNTHETIC_IDENTITY',
              validity: 'PENDING_REVIEW',
              methodFamily: 'SYN-METHOD',
              sourceRecordType: null,
              sourceRecordId: null,
              title: 'Synthetic unverified manual evidence',
              quotedTitle: false,
            },
          ],
          assumptions: [],
        },
        'cs3-transfer-manual-unverified',
      ),
    ).resolves.toMatchObject({ id: transfer.id });
  });

  it('refuses transfer evaluation after a bound evidence record changes', async () => {
    const recordedEvidence = {
      domain: 'CHEMISTRY' as const,
      side: 'REFERENCE' as const,
      evidenceType: 'MEASURED' as const,
      pinKind: 'SYNTHETIC_IDENTITY' as const,
      validity: 'VERIFIED' as const,
      methodFamily: 'SYN-METHOD-OLD',
      sourceRecordType: 'CHARACTERIZATION_RESULT' as const,
      sourceRecordId: resultRecordId,
      title: 'Synthetic bound chemistry evidence',
      quotedTitle: false,
    };
    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      ...transfer,
      evidence: [recordedEvidence],
    });
    vi.mocked(store.findResult).mockResolvedValue({
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      materialIdentityId: identity4340.id,
      materialIdentityKey: identity4340.identityKey,
      domain: 'CHEMISTRY',
      evidenceType: 'MEASURED',
      pinKind: 'SYNTHETIC_IDENTITY',
      validity: 'VERIFIED',
      methodFamily: 'SYN-METHOD-NEW',
      reviewerPersonId: quality.personId,
      reviewedAt: at,
    } as never);

    await expect(
      service.evaluateTransfer(
        quality,
        transfer.id,
        { expectedRevision: transfer.revision, persistGaps: true },
        'cs3-transfer-stale-bound-evidence',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('evaluates an empty historical test binding as a fail-closed G2 gap', async () => {
    vi.mocked(store.findProcessEnvelope).mockResolvedValue({
      ...envelope,
      testResultIds: [],
    });
    await expect(
      service.evaluateG2(
        quality,
        {
          envelopeId: envelope.id,
          expectedRevision: 1,
          persistGaps: true,
        },
        'cs3-g2-empty-historical-tests',
      ),
    ).resolves.toMatchObject({ id: envelope.id });
  });
});
