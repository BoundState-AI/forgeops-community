// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_COUPON_IDS,
  SYNTHETIC_DOE_PLAN_ID,
  SYNTHETIC_ENVELOPE_OBSERVED_ID,
  SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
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
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import { PrismaProcessAssuranceStore } from './prisma-process-assurance.store';

const at = new Date('2026-08-18T00:00:00.000Z');
const organizationId = SYNTHETIC_ORGANIZATION_ID;
const projectId = SYNTHETIC_PROJECT_ID;
const pilotId = SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID;
const personId = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId;
const engineerId = SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId;
const sessionId = '0190f000-0000-7000-8000-0000000007d0';
const fingerprint = 'f'.repeat(64);
const sha = 'a'.repeat(64);
const approvalId = '0190f000-0000-7000-8000-0000000007d2';
const evaluationId = '0190f000-0000-7000-8000-0000000007d3';
const artifactId = '0190f000-0000-7000-8000-0000000007d4';
const gapId = '0190f000-0000-7000-8000-0000000007d5';
const workItemId = '0190f000-0000-7000-8000-0000000007d6';

const actor = {
  actorPersonId: personId,
  actorSessionId: sessionId,
};

function audit(): AuditService {
  return new AuditService(
    () => at,
    () => '0190f000-0000-7000-8000-0000000007d1',
  );
}

function transactionalStore(transaction: Record<string, unknown>): PrismaProcessAssuranceStore {
  const prisma = {
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
    ),
  };
  return new PrismaProcessAssuranceStore(prisma as never, audit());
}

function mutationInput() {
  return {
    organizationId,
    projectId,
    pilotId,
    ...actor,
    idempotencyKey: 'cs3-store-key',
    requestFingerprint: fingerprint,
  };
}

const equipmentRow = {
  id: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  organizationId,
  projectId,
  pilotId,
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
  productionReleaseState: 'NOT_AUTHORIZED',
  createdByPersonId: personId,
  createdAt: at,
  updatedAt: at,
};

const processRow = {
  id: SYNTHETIC_PROCESS_CONFIGURATION_ID,
  organizationId,
  projectId,
  pilotId,
  equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  displayKey: 'SYN-PC',
  parameters: [
    { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false as const },
  ],
  copiedFromMaterialIdentityKey: null,
  authority: 'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL' as const,
  contentSha256: sha,
  revision: 1,
  validity: 'VALID' as const,
  productionReleaseState: 'NOT_AUTHORIZED',
  createdByPersonId: personId,
  createdSessionId: sessionId,
  createdAt: at,
  updatedAt: at,
};

const runRow = {
  id: SYNTHETIC_RUN_RECORD_ID,
  organizationId,
  projectId,
  pilotId,
  equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
  materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  containerId: null,
  displayKey: 'SYN-RUN',
  startedAt: at,
  completedAt: null,
  notes: null,
  contentSha256: sha,
  revision: 1,
  validity: 'VALID' as const,
  productionReleaseState: 'NOT_AUTHORIZED',
  createdByPersonId: personId,
  createdSessionId: sessionId,
  createdAt: at,
};

const couponRow = {
  id: SYNTHETIC_COUPON_IDS.OBSERVED,
  organizationId,
  projectId,
  pilotId,
  runId: SYNTHETIC_RUN_RECORD_ID,
  materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  displayKey: 'SYN-COUPON',
  substrateNote: 'Synthetic coupon.',
  contentSha256: sha,
  createdByPersonId: personId,
  createdSessionId: sessionId,
  createdAt: at,
};

const testRow = {
  id: SYNTHETIC_TEST_RESULT_IDS.OBSERVED,
  organizationId,
  projectId,
  pilotId,
  couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
  materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  displayKey: 'SYN-TEST',
  methodKey: 'SYN-METHOD',
  evidenceType: 'MEASURED',
  pinKind: 'SYNTHETIC_IDENTITY',
  validity: 'PENDING_REVIEW',
  approvalEventId: null,
  response: 'Synthetic response.',
  measuredValue: null,
  unit: null,
  source: 'TBD',
  inferred: false,
  contentSha256: sha,
  createdByPersonId: engineerId,
  createdSessionId: sessionId,
  createdAt: at,
};

const doeRow = {
  id: SYNTHETIC_DOE_PLAN_ID,
  organizationId,
  projectId,
  pilotId,
  materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  displayKey: 'SYN-DOE',
  literatureOrModelOnly: true,
  notes: 'DOE is not run authority.',
  contentSha256: sha,
  revision: 1,
  productionReleaseState: 'NOT_AUTHORIZED',
  createdAt: at,
};

const transferRow = {
  id: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  organizationId,
  projectId,
  pilotId,
  displayKey: 'SYN-XFR',
  referenceMaterialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4340,
  referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
  referenceIdentityRevision: 1,
  candidateMaterialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  candidateIdentityRevision: 1,
  domainComparisons: [],
  assumptions: [],
  evidence: [],
  conclusion: 'DEVELOPMENT_REQUIRED' as const,
  generatedNarrative:
    'Transfer assessment from 4340 to 4330 concludes DEVELOPMENT_REQUIRED. Analogue evidence does not authorize candidate process settings.',
  quotedEvidenceTitles: [],
  snapshotSha256: sha,
  revision: 2,
  validity: 'VALID' as const,
  invalidationReason: null,
  invalidatedAt: null,
  approvalEventId: approvalId,
  evaluationResult: {
    conclusion: 'DEVELOPMENT_REQUIRED' as const,
    domainComparisons: [],
    gaps: [],
    generatedNarrative:
      'Transfer assessment from 4340 to 4330 concludes DEVELOPMENT_REQUIRED. Analogue evidence does not authorize candidate process settings.',
    productionReleaseState: 'NOT_AUTHORIZED' as const,
  },
  evaluatedByPersonId: personId,
  evaluatedAt: at,
  productionReleaseState: 'NOT_AUTHORIZED',
  createdByPersonId: engineerId,
  createdAt: at,
  updatedAt: at,
};

const envelopeRow = {
  id: SYNTHETIC_ENVELOPE_OBSERVED_ID,
  organizationId,
  projectId,
  pilotId,
  displayKey: 'SYN-ENV',
  materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
  runId: SYNTHETIC_RUN_RECORD_ID,
  state: 'OBSERVED_POINT' as const,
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
  validity: 'VALID' as const,
  invalidationReason: null,
  invalidatedAt: null,
  gateEvaluationId: evaluationId,
  productionReleaseState: 'NOT_AUTHORIZED',
  createdByPersonId: personId,
  createdSessionId: sessionId,
  createdAt: at,
  updatedAt: at,
  coupons: [{ couponId: SYNTHETIC_COUPON_IDS.OBSERVED }],
};

const g2Snapshot = {
  gate: 'G2' as const,
  targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  claimedEnvelopeState: 'OBSERVED_POINT' as const,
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
  g1Status: 'PASS' as const,
  g1Stale: false,
  g2InputsStale: false,
  copiesParametersAcrossIdentities: false,
  treatsFixtureAssumptionAsMeasured: false,
  productionReleaseRequested: false,
  dataClassification: 'SYNTHETIC' as const,
  evidence: [
    {
      kind: 'TEST' as const,
      evidenceType: 'MEASURED' as const,
      pinKind: 'SYNTHETIC_IDENTITY' as const,
      validity: 'VERIFIED' as const,
      materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      approved: true,
    },
  ],
};

const evaluationRow = {
  id: evaluationId,
  organizationId,
  pilotId,
  caseId: null,
  caseRevision: null,
  lotId: null,
  containerId: null,
  sampleId: null,
  transferAssessmentId: null,
  envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
  runId: SYNTHETIC_RUN_RECORD_ID,
  validity: 'VALID' as const,
  matrixId: null,
  matrixVersion: null,
  manifestId: null,
  evaluatorPersonId: personId,
  evaluatorSessionId: sessionId,
  snapshotSha256: sha,
  snapshot: g2Snapshot,
  result: {
    gate: 'G2' as const,
    status: 'FAIL' as const,
    ruleIds: ['g2-envelope'],
    gaps: [],
    productionReleaseState: 'NOT_AUTHORIZED' as const,
  },
  gate: 'G2' as const,
  status: 'FAIL' as const,
  createdAt: at,
};

const artifactRow = {
  id: artifactId,
  organizationId,
  projectId,
  pilotId,
  caseId: null,
  dispositionId: null,
  passportId: null,
  lotId: null,
  containerId: null,
  transferAssessmentId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
  runId: SYNTHETIC_RUN_RECORD_ID,
  kind: 'TRANSFER_EXPORT' as const,
  generatorVersion: 'forgeops-cs3-transfer/1.0.0',
  content: new Uint8Array([1]),
  contentSha256: sha,
  inputSnapshot: { pilot: true },
  inputSnapshotSha256: sha,
  approvalState: 'DEVELOPMENT_REQUIRED',
  dataClassification: 'SYNTHETIC' as const,
  createdAt: at,
};

const gapRow = {
  id: gapId,
  organizationId,
  projectId,
  pilotId,
  caseId: null,
  lotId: null,
  containerId: null,
  passportId: null,
  transferAssessmentId: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
  runId: SYNTHETIC_RUN_RECORD_ID,
  dispositionId: null,
  gateEvaluationId: evaluationId,
  origin: 'GATE_EVALUATION' as const,
  domain: null,
  code: 'G2_SCOPE_MISSING',
  message: 'Scope missing.',
  ownerSeat: 'PROCESS' as const,
  ownerPersonId: personId,
  state: 'OPEN' as const,
  createdAt: at,
};

const identityRow = {
  id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  organizationId,
  identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  designationSystem: 'SAE',
  designation: '4330',
  gradeVariant: null,
  governingSpecFamily: null,
  governingSpecRevision: 'ISSUE_UNVERIFIED',
  productForm: null,
  condition: null,
  manufacturingRoute: null,
  fieldClassifications: null,
  revision: 1,
};

describe('CS3 process-evidence store coverage', () => {
  it('maps tenant-scoped CS3 rows and all nullable representation branches', async () => {
    const prisma = {
      equipmentConfiguration: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(equipmentRow),
        findMany: vi.fn().mockResolvedValue([equipmentRow]),
      },
      processConfiguration: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(processRow),
        findMany: vi.fn().mockResolvedValue([
          processRow,
          {
            ...processRow,
            id: SYNTHETIC_PROCESS_CONFIGURATION_ID.replace(/f10$/, 'f11'),
            copiedFromMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
          },
        ]),
      },
      runRecord: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(runRow),
        findMany: vi.fn().mockResolvedValue([
          runRow,
          {
            ...runRow,
            id: SYNTHETIC_RUN_RECORD_ID.replace(/f20$/, 'f21'),
            containerId: '0190f000-0000-7000-8000-000000000c01',
            completedAt: at,
            notes: 'Completed synthetic run.',
          },
        ]),
      },
      coupon: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(couponRow),
        findMany: vi.fn().mockResolvedValue([couponRow]),
      },
      testResult: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(testRow),
        findMany: vi.fn().mockResolvedValue([
          testRow,
          {
            ...testRow,
            id: SYNTHETIC_TEST_RESULT_IDS.DEVELOPMENT_A,
            validity: 'VERIFIED',
            approvalEventId: approvalId,
            measuredValue: '12',
            unit: 'MPa',
            source: 'synthetic record',
          },
        ]),
      },
      doePlan: { findMany: vi.fn().mockResolvedValue([doeRow]) },
      transferAssessment: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(transferRow),
        findMany: vi.fn().mockResolvedValue([
          transferRow,
          {
            ...transferRow,
            id: SYNTHETIC_TRANSFER_ASSESSMENT_ID.replace(/f60$/, 'f61'),
            evaluationResult: null,
            evaluatedAt: null,
            approvalEventId: null,
            invalidationReason: 'TECHNICAL review: REJECT',
            invalidatedAt: at,
            validity: 'INVALIDATED',
          },
        ]),
      },
      processEnvelope: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(envelopeRow),
        findMany: vi.fn().mockResolvedValue([
          envelopeRow,
          {
            ...envelopeRow,
            id: SYNTHETIC_ENVELOPE_OBSERVED_ID.replace(/f70$/, 'f72'),
            invalidationReason: 'Late change',
            invalidatedAt: at,
            gateEvaluationId: null,
            validity: 'INVALIDATED',
            coupons: [{ couponId: SYNTHETIC_COUPON_IDS.DEVELOPMENT_A }],
          },
        ]),
      },
      processAssuranceIssuedArtifact: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(artifactRow)
          .mockResolvedValueOnce(null)
          .mockResolvedValue({
            ...artifactRow,
            kind: 'PROCESS_DECISION_PACKET',
            inputSnapshot: null,
            transferAssessmentId: null,
          }),
      },
      processAssuranceGap: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            gapRow,
            { ...gapRow, id: workItemId, transferAssessmentId: null, envelopeId: null },
          ]),
      },
      processAssuranceGapWorkItem: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: workItemId,
            organizationId,
            projectId,
            gapId,
            workItemId,
            createdAt: at,
            workItem: { displayId: 'WI-CS3-1' },
          },
        ]),
      },
      processAssuranceGateEvaluation: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(evaluationRow),
      },
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());

    await expect(
      store.findEquipmentConfiguration(organizationId, equipmentRow.id),
    ).resolves.toBeNull();
    await expect(
      store.findEquipmentConfiguration(organizationId, equipmentRow.id),
    ).resolves.toMatchObject({
      id: equipmentRow.id,
      productionReleaseState: 'NOT_AUTHORIZED',
    });
    await expect(store.listEquipmentConfigurations(organizationId, pilotId)).resolves.toHaveLength(
      1,
    );
    await expect(store.findProcessConfiguration(organizationId, processRow.id)).resolves.toBeNull();
    await expect(
      store.findProcessConfiguration(organizationId, processRow.id),
    ).resolves.toMatchObject({
      copiedFromMaterialIdentityKey: null,
    });
    await expect(store.listProcessConfigurations(organizationId, pilotId)).resolves.toMatchObject([
      { copiedFromMaterialIdentityKey: null },
      { copiedFromMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330 },
    ]);
    await expect(store.findRunRecord(organizationId, runRow.id)).resolves.toBeNull();
    await expect(store.findRunRecord(organizationId, runRow.id)).resolves.toMatchObject({
      completedAt: null,
      notes: null,
    });
    await expect(store.listRunRecords(organizationId, pilotId)).resolves.toMatchObject([
      { completedAt: null },
      { completedAt: at.toISOString(), notes: 'Completed synthetic run.' },
    ]);
    await expect(store.findCoupon(organizationId, couponRow.id)).resolves.toBeNull();
    await expect(store.findCoupon(organizationId, couponRow.id)).resolves.toMatchObject({
      id: couponRow.id,
    });
    await expect(store.listCouponsForRun(organizationId, runRow.id)).resolves.toHaveLength(1);
    await expect(store.listCouponsForPilot(organizationId, pilotId)).resolves.toHaveLength(1);
    await expect(store.findTestResult(organizationId, testRow.id)).resolves.toBeNull();
    await expect(store.findTestResult(organizationId, testRow.id)).resolves.toMatchObject({
      validity: 'PENDING_REVIEW',
      approvalEventId: null,
    });
    await expect(
      store.listTestResultsForCoupon(organizationId, couponRow.id),
    ).resolves.toMatchObject([
      { measuredValue: null },
      { measuredValue: '12', validity: 'VERIFIED' },
    ]);
    await expect(store.listTestResultsForPilot(organizationId, pilotId)).resolves.toHaveLength(2);
    await expect(store.listDoePlans(organizationId, pilotId)).resolves.toMatchObject([
      { authority: 'NOT_RUN_AUTHORITY', literatureOrModelOnly: true },
    ]);
    await expect(store.findTransferAssessment(organizationId, transferRow.id)).resolves.toBeNull();
    await expect(
      store.findTransferAssessment(organizationId, transferRow.id),
    ).resolves.toMatchObject({
      evaluatedAt: at.toISOString(),
      approvalEventId: approvalId,
    });
    await expect(store.listTransferAssessments(organizationId, pilotId)).resolves.toMatchObject([
      { evaluationResult: expect.objectContaining({ conclusion: 'DEVELOPMENT_REQUIRED' }) },
      { evaluationResult: null, invalidatedAt: at.toISOString() },
    ]);
    await expect(store.findProcessEnvelope(organizationId, envelopeRow.id)).resolves.toBeNull();
    await expect(store.findProcessEnvelope(organizationId, envelopeRow.id)).resolves.toMatchObject({
      couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
      invalidatedAt: null,
    });
    await expect(store.listProcessEnvelopes(organizationId, pilotId)).resolves.toMatchObject([
      { invalidatedAt: null },
      { invalidatedAt: at.toISOString(), gateEvaluationId: null },
    ]);
    await expect(store.findTransferArtifact(organizationId, transferRow.id)).resolves.toBeNull();
    await expect(store.findTransferArtifact(organizationId, transferRow.id)).resolves.toMatchObject(
      {
        kind: 'TRANSFER_EXPORT',
        inputSnapshot: { pilot: true },
      },
    );
    await expect(store.findEnvelopeArtifact(organizationId, envelopeRow.id)).resolves.toBeNull();
    await expect(store.findEnvelopeArtifact(organizationId, envelopeRow.id)).resolves.toMatchObject(
      {
        kind: 'PROCESS_DECISION_PACKET',
        inputSnapshot: {},
        transferAssessmentId: null,
      },
    );
    await expect(store.listGapsForTransfer(organizationId, transferRow.id)).resolves.toMatchObject([
      { code: 'G2_SCOPE_MISSING', transferAssessmentId: SYNTHETIC_TRANSFER_ASSESSMENT_ID },
      { transferAssessmentId: null },
    ]);
    await expect(
      store.listGapWorkItemsForTransfer(organizationId, transferRow.id),
    ).resolves.toMatchObject([{ workItemDisplayId: 'WI-CS3-1' }]);
    await expect(store.listGapsForEnvelope(organizationId, envelopeRow.id)).resolves.toHaveLength(
      2,
    );
    await expect(
      store.listGapWorkItemsForEnvelope(organizationId, envelopeRow.id),
    ).resolves.toHaveLength(1);
    await expect(store.findLatestG2ForEnvelope(organizationId, envelopeRow.id)).resolves.toBeNull();
    await expect(
      store.findLatestG2ForEnvelope(organizationId, envelopeRow.id),
    ).resolves.toMatchObject({
      envelopeId: envelopeRow.id,
      result: { gate: 'G2', status: 'FAIL' },
    });
  });

  it('replays completed CS3 mutations from organization-scoped result refs', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue({
          requestFingerprint: fingerprint,
          status: 'COMPLETED',
          resultRef: equipmentRow.id,
        }),
      },
      equipmentConfiguration: { findFirst: vi.fn().mockResolvedValue(equipmentRow) },
      processConfiguration: { findFirst: vi.fn().mockResolvedValue(processRow) },
      runRecord: { findFirst: vi.fn().mockResolvedValue(runRow) },
      coupon: { findFirst: vi.fn().mockResolvedValue(couponRow) },
      testResult: { findFirst: vi.fn().mockResolvedValue(testRow) },
      doePlan: { findFirst: vi.fn().mockResolvedValue(doeRow) },
      transferAssessment: { findFirst: vi.fn().mockResolvedValue(transferRow) },
      processEnvelope: { findFirst: vi.fn().mockResolvedValue(envelopeRow) },
      processAssuranceGateEvaluation: { findFirst: vi.fn().mockResolvedValue(evaluationRow) },
      processAssuranceIssuedArtifact: { findFirst: vi.fn().mockResolvedValue(artifactRow) },
      processAssuranceGap: { findMany: vi.fn().mockResolvedValue([]) },
      processAssuranceGapWorkItem: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const store = transactionalStore(transaction);
    const common = mutationInput();

    await expect(
      store.createEquipmentConfiguration({
        ...common,
        id: equipmentRow.id,
        displayKey: equipmentRow.displayKey,
        cellId: equipmentRow.cellId,
        machineId: equipmentRow.machineId,
        gunId: equipmentRow.gunId,
        nozzleId: equipmentRow.nozzleId,
        nozzleRevision: equipmentRow.nozzleRevision,
        feederId: equipmentRow.feederId,
      }),
    ).resolves.toMatchObject({ id: equipmentRow.id });
    await expect(
      store.createProcessConfiguration({
        ...common,
        id: processRow.id,
        equipmentConfigurationId: processRow.equipmentConfigurationId,
        materialIdentityId: processRow.materialIdentityId,
        materialIdentityKey: processRow.materialIdentityKey,
        displayKey: processRow.displayKey,
        parameters: processRow.parameters,
        copiedFromMaterialIdentityKey: null,
      }),
    ).resolves.toMatchObject({ id: processRow.id });
    await expect(
      store.createRunRecord({
        ...common,
        id: runRow.id,
        equipmentConfigurationId: runRow.equipmentConfigurationId,
        processConfigurationId: runRow.processConfigurationId,
        materialIdentityId: runRow.materialIdentityId,
        materialIdentityKey: runRow.materialIdentityKey,
        containerId: null,
        displayKey: runRow.displayKey,
        startedAt: at,
        notes: null,
      }),
    ).resolves.toMatchObject({ id: runRow.id });
    await expect(
      store.createCoupon({
        ...common,
        id: couponRow.id,
        runId: couponRow.runId,
        materialIdentityId: couponRow.materialIdentityId,
        materialIdentityKey: couponRow.materialIdentityKey,
        displayKey: couponRow.displayKey,
        substrateNote: couponRow.substrateNote,
      }),
    ).resolves.toMatchObject({ id: couponRow.id });
    await expect(
      store.createTestResult({
        ...common,
        id: testRow.id,
        couponId: testRow.couponId,
        materialIdentityId: testRow.materialIdentityId,
        materialIdentityKey: testRow.materialIdentityKey,
        displayKey: testRow.displayKey,
        methodKey: testRow.methodKey,
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        response: testRow.response,
        measuredValue: null,
        unit: null,
        source: 'TBD',
      }),
    ).resolves.toMatchObject({ id: testRow.id });
    await expect(
      store.createDoePlan({
        ...common,
        id: doeRow.id,
        materialIdentityId: doeRow.materialIdentityId,
        materialIdentityKey: doeRow.materialIdentityKey,
        displayKey: doeRow.displayKey,
        literatureOrModelOnly: true,
        notes: doeRow.notes,
      }),
    ).resolves.toMatchObject({ id: doeRow.id });
    await expect(
      store.createTransferAssessment({
        ...common,
        id: transferRow.id,
        displayKey: transferRow.displayKey,
        referenceMaterialIdentityId: transferRow.referenceMaterialIdentityId,
        referenceMaterialIdentityKey: transferRow.referenceMaterialIdentityKey,
        referenceIdentityRevision: 1,
        candidateMaterialIdentityId: transferRow.candidateMaterialIdentityId,
        candidateMaterialIdentityKey: transferRow.candidateMaterialIdentityKey,
        candidateIdentityRevision: 1,
        evidence: [],
        assumptions: [],
        conclusion: 'DEVELOPMENT_REQUIRED',
        domainComparisons: [],
        generatedNarrative: transferRow.generatedNarrative,
        quotedEvidenceTitles: [],
        snapshotSha256: sha,
      }),
    ).resolves.toMatchObject({ id: transferRow.id });
    await expect(
      store.applyTransferReview({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        approvalEventId: approvalId,
        decision: 'APPROVE',
      }),
    ).resolves.toMatchObject({ id: transferRow.id });
    await expect(
      store.createProcessEnvelope({
        ...common,
        id: envelopeRow.id,
        displayKey: envelopeRow.displayKey,
        materialIdentityId: envelopeRow.materialIdentityId,
        materialIdentityKey: envelopeRow.materialIdentityKey,
        equipmentConfigurationId: envelopeRow.equipmentConfigurationId,
        processConfigurationId: envelopeRow.processConfigurationId,
        runId: envelopeRow.runId,
        state: 'OBSERVED_POINT',
        couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
        testResultIds: [SYNTHETIC_TEST_RESULT_IDS.OBSERVED],
        scope: envelopeRow.scope,
        empiricalBounds: envelopeRow.empiricalBounds,
        responses: envelopeRow.responses,
        identifiedGaps: [],
        allowedUse: envelopeRow.allowedUse,
        snapshotSha256: sha,
      }),
    ).resolves.toMatchObject({ id: envelopeRow.id });
    await expect(
      store.promoteProcessEnvelope({
        organizationId,
        envelopeId: envelopeRow.id,
        expectedRevision: 1,
        targetState: 'DEVELOPMENT_REGION',
        snapshotSha256: sha,
        gateEvaluationId: evaluationId,
        gateSnapshotSha256: sha,
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).resolves.toMatchObject({ id: envelopeRow.id });
    await expect(
      store.persistTransferEvaluation({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        conclusion: 'DEVELOPMENT_REQUIRED',
        domainComparisons: [],
        generatedNarrative: transferRow.generatedNarrative,
        snapshotSha256: sha,
        evaluationResult: transferRow.evaluationResult,
        persistGaps: true,
        gapOwnerPersonIds: {},
      }),
    ).resolves.toMatchObject({ assessment: { id: transferRow.id }, gaps: [], workItems: [] });
  });

  it('creates equipment and DOE plans and refuses inconsistent process, run, coupon, and test bindings', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
      equipmentConfiguration: {
        create: vi.fn().mockResolvedValue(equipmentRow),
        findFirst: vi.fn(),
      },
      processAssuranceMaterialIdentity: { findFirst: vi.fn() },
      processConfiguration: { findFirst: vi.fn(), create: vi.fn() },
      runRecord: { findFirst: vi.fn(), create: vi.fn() },
      feedstockContainer: { findFirst: vi.fn() },
      coupon: { findFirst: vi.fn(), create: vi.fn() },
      testResult: { findFirst: vi.fn(), create: vi.fn() },
      doePlan: { create: vi.fn().mockResolvedValue(doeRow) },
    };
    const store = transactionalStore(transaction);
    const common = mutationInput();

    await expect(
      store.createEquipmentConfiguration({
        ...common,
        id: equipmentRow.id,
        displayKey: equipmentRow.displayKey,
        cellId: equipmentRow.cellId,
        machineId: equipmentRow.machineId,
        gunId: equipmentRow.gunId,
        nozzleId: equipmentRow.nozzleId,
        nozzleRevision: equipmentRow.nozzleRevision,
        feederId: equipmentRow.feederId,
      }),
    ).resolves.toMatchObject({ id: equipmentRow.id, cellId: 'CELL-1' });
    await expect(
      store.createDoePlan({
        ...common,
        id: doeRow.id,
        materialIdentityId: doeRow.materialIdentityId,
        materialIdentityKey: doeRow.materialIdentityKey,
        displayKey: doeRow.displayKey,
        literatureOrModelOnly: true,
        notes: doeRow.notes,
      }),
    ).resolves.toMatchObject({ authority: 'NOT_RUN_AUTHORITY' });

    vi.mocked(transaction.equipmentConfiguration.findFirst).mockResolvedValue(null);
    vi.mocked(transaction.processAssuranceMaterialIdentity.findFirst).mockResolvedValue(
      identityRow,
    );
    await expect(
      store.createProcessConfiguration({
        ...common,
        id: processRow.id,
        equipmentConfigurationId: processRow.equipmentConfigurationId,
        materialIdentityId: processRow.materialIdentityId,
        materialIdentityKey: processRow.materialIdentityKey,
        displayKey: processRow.displayKey,
        parameters: processRow.parameters,
        copiedFromMaterialIdentityKey: null,
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(transaction.processConfiguration.findFirst).mockResolvedValue(null);
    vi.mocked(transaction.equipmentConfiguration.findFirst).mockResolvedValue(equipmentRow);
    vi.mocked(transaction.processAssuranceMaterialIdentity.findFirst).mockResolvedValue(
      identityRow,
    );
    await expect(
      store.createRunRecord({
        ...common,
        id: runRow.id,
        equipmentConfigurationId: runRow.equipmentConfigurationId,
        processConfigurationId: runRow.processConfigurationId,
        materialIdentityId: runRow.materialIdentityId,
        materialIdentityKey: runRow.materialIdentityKey,
        containerId: null,
        displayKey: runRow.displayKey,
        startedAt: at,
        notes: null,
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(transaction.runRecord.findFirst).mockResolvedValue(null);
    await expect(
      store.createCoupon({
        ...common,
        id: couponRow.id,
        runId: couponRow.runId,
        materialIdentityId: couponRow.materialIdentityId,
        materialIdentityKey: couponRow.materialIdentityKey,
        displayKey: couponRow.displayKey,
        substrateNote: couponRow.substrateNote,
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(transaction.coupon.findFirst).mockResolvedValue(null);
    await expect(
      store.createTestResult({
        ...common,
        id: testRow.id,
        couponId: testRow.couponId,
        materialIdentityId: testRow.materialIdentityId,
        materialIdentityKey: testRow.materialIdentityKey,
        displayKey: testRow.displayKey,
        methodKey: testRow.methodKey,
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        response: testRow.response,
        measuredValue: null,
        unit: null,
        source: 'TBD',
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('refuses same-identity transfers, missing identity revisions, and mismatched review state', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
      processAssuranceMaterialIdentity: { findFirst: vi.fn().mockResolvedValue(null) },
      transferAssessment: { findFirst: vi.fn(), update: vi.fn() },
      approvalEvent: { findFirst: vi.fn() },
      testResult: { findFirst: vi.fn(), update: vi.fn() },
    };
    const store = transactionalStore(transaction);
    const common = mutationInput();

    await expect(
      store.createTransferAssessment({
        ...common,
        id: transferRow.id,
        displayKey: transferRow.displayKey,
        referenceMaterialIdentityId: transferRow.candidateMaterialIdentityId,
        referenceMaterialIdentityKey: transferRow.candidateMaterialIdentityKey,
        referenceIdentityRevision: 1,
        candidateMaterialIdentityId: transferRow.candidateMaterialIdentityId,
        candidateMaterialIdentityKey: transferRow.candidateMaterialIdentityKey,
        candidateIdentityRevision: 1,
        evidence: [],
        assumptions: [],
        conclusion: 'UNSUPPORTED',
        domainComparisons: [],
        generatedNarrative: 'same',
        quotedEvidenceTitles: [],
        snapshotSha256: sha,
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    await expect(
      store.createTransferAssessment({
        ...common,
        id: transferRow.id,
        displayKey: transferRow.displayKey,
        referenceMaterialIdentityId: transferRow.referenceMaterialIdentityId,
        referenceMaterialIdentityKey: transferRow.referenceMaterialIdentityKey,
        referenceIdentityRevision: 1,
        candidateMaterialIdentityId: transferRow.candidateMaterialIdentityId,
        candidateMaterialIdentityKey: transferRow.candidateMaterialIdentityKey,
        candidateIdentityRevision: 1,
        evidence: [],
        assumptions: [],
        conclusion: 'DEVELOPMENT_REQUIRED',
        domainComparisons: [],
        generatedNarrative: transferRow.generatedNarrative,
        quotedEvidenceTitles: [],
        snapshotSha256: sha,
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(transaction.transferAssessment.findFirst).mockResolvedValue(null);
    await expect(
      store.persistTransferEvaluation({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        conclusion: 'DEVELOPMENT_REQUIRED',
        domainComparisons: [],
        generatedNarrative: transferRow.generatedNarrative,
        snapshotSha256: sha,
        evaluationResult: transferRow.evaluationResult,
        persistGaps: false,
        gapOwnerPersonIds: {},
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    vi.mocked(transaction.transferAssessment.findFirst).mockResolvedValue({
      ...transferRow,
      validity: 'INVALIDATED',
    });
    await expect(
      store.persistTransferEvaluation({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        conclusion: 'DEVELOPMENT_REQUIRED',
        domainComparisons: [],
        generatedNarrative: transferRow.generatedNarrative,
        snapshotSha256: sha,
        evaluationResult: transferRow.evaluationResult,
        persistGaps: false,
        gapOwnerPersonIds: {},
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(transaction.transferAssessment.findFirst).mockResolvedValue({
      ...transferRow,
      evaluationResult: null,
      evaluatedAt: null,
    });
    await expect(
      store.applyTransferReview({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        approvalEventId: approvalId,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(transaction.transferAssessment.findFirst).mockResolvedValue({
      ...transferRow,
      createdByPersonId: personId,
    });
    await expect(
      store.applyTransferReview({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        approvalEventId: approvalId,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });

    vi.mocked(transaction.transferAssessment.findFirst).mockResolvedValue(transferRow);
    vi.mocked(transaction.approvalEvent.findFirst).mockResolvedValue(null);
    await expect(
      store.applyTransferReview({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        approvalEventId: approvalId,
        decision: 'APPROVE',
      }),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });

    vi.mocked(transaction.testResult.findFirst).mockResolvedValue({
      ...testRow,
      validity: 'VERIFIED',
    });
    await expect(
      store.applyTestResultReview({
        organizationId,
        resultId: testRow.id,
        approvalEventId: approvalId,
        decision: 'APPROVE',
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    vi.mocked(transaction.testResult.findFirst).mockResolvedValue({
      ...testRow,
      createdByPersonId: personId,
    });
    await expect(
      store.applyTestResultReview({
        organizationId,
        resultId: testRow.id,
        approvalEventId: approvalId,
        decision: 'APPROVE',
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });

    vi.mocked(transaction.testResult.findFirst).mockResolvedValue(testRow);
    vi.mocked(transaction.approvalEvent.findFirst).mockResolvedValue(null);
    await expect(
      store.applyTestResultReview({
        organizationId,
        resultId: testRow.id,
        approvalEventId: approvalId,
        decision: 'APPROVE',
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });
  });

  it('refuses envelope writes with stale equipment, coupon, or test bindings', async () => {
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
      equipmentConfiguration: { findFirst: vi.fn().mockResolvedValue(null) },
      processConfiguration: { findFirst: vi.fn().mockResolvedValue(processRow) },
      runRecord: { findFirst: vi.fn().mockResolvedValue(runRow) },
      coupon: { findMany: vi.fn().mockResolvedValue([couponRow]) },
      testResult: { findMany: vi.fn().mockResolvedValue([]) },
      processEnvelope: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
      processEnvelopeCoupon: { create: vi.fn() },
      processAssuranceGateEvaluation: { findFirst: vi.fn(), updateMany: vi.fn() },
    };
    const store = transactionalStore(transaction);
    const input = {
      ...mutationInput(),
      id: envelopeRow.id,
      displayKey: envelopeRow.displayKey,
      materialIdentityId: envelopeRow.materialIdentityId,
      materialIdentityKey: envelopeRow.materialIdentityKey,
      equipmentConfigurationId: envelopeRow.equipmentConfigurationId,
      processConfigurationId: envelopeRow.processConfigurationId,
      runId: envelopeRow.runId,
      state: 'OBSERVED_POINT' as const,
      couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
      testResultIds: [] as string[],
      scope: envelopeRow.scope,
      empiricalBounds: envelopeRow.empiricalBounds,
      responses: envelopeRow.responses,
      identifiedGaps: [],
      allowedUse: envelopeRow.allowedUse,
      snapshotSha256: sha,
    };

    await expect(store.createProcessEnvelope(input)).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(transaction.equipmentConfiguration.findFirst).mockResolvedValue(equipmentRow);
    vi.mocked(transaction.coupon.findMany).mockResolvedValue([]);
    await expect(store.createProcessEnvelope(input)).rejects.toMatchObject({
      code: 'EQUIVALENCE_REFUSED',
    });

    vi.mocked(transaction.coupon.findMany).mockResolvedValue([couponRow]);
    vi.mocked(transaction.testResult.findMany).mockResolvedValue([]);
    await expect(
      store.createProcessEnvelope({
        ...input,
        testResultIds: [SYNTHETIC_TEST_RESULT_IDS.OBSERVED],
      }),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });

    vi.mocked(transaction.processEnvelope.findFirst).mockResolvedValue(null);
    await expect(
      store.promoteProcessEnvelope({
        organizationId,
        envelopeId: envelopeRow.id,
        expectedRevision: 1,
        targetState: 'DEVELOPMENT_REGION',
        snapshotSha256: sha,
        gateEvaluationId: evaluationId,
        gateSnapshotSha256: sha,
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });

    vi.mocked(transaction.processEnvelope.findFirst).mockResolvedValue({
      ...envelopeRow,
      coupons: [{ couponId: SYNTHETIC_COUPON_IDS.OBSERVED }],
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValue(null);
    await expect(
      store.promoteProcessEnvelope({
        organizationId,
        envelopeId: envelopeRow.id,
        expectedRevision: 1,
        targetState: 'DEVELOPMENT_REGION',
        snapshotSha256: sha,
        gateEvaluationId: evaluationId,
        gateSnapshotSha256: sha,
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValue({
      ...evaluationRow,
      status: 'PASS',
      snapshot: { claimedEnvelopeState: 'DEVELOPMENT_REGION' },
    });
    await expect(
      store.promoteProcessEnvelope({
        organizationId,
        envelopeId: envelopeRow.id,
        expectedRevision: 1,
        targetState: 'DEVELOPMENT_REGION',
        snapshotSha256: sha,
        gateEvaluationId: evaluationId,
        gateSnapshotSha256: sha,
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });

    vi.mocked(transaction.processEnvelope.findFirst).mockResolvedValue({
      ...envelopeRow,
      coupons: [
        { couponId: SYNTHETIC_COUPON_IDS.DEVELOPMENT_A },
        { couponId: SYNTHETIC_COUPON_IDS.DEVELOPMENT_B },
      ],
    });
    vi.mocked(transaction.processAssuranceGateEvaluation.findFirst).mockResolvedValue({
      ...evaluationRow,
      status: 'PASS',
      snapshot: { claimedEnvelopeState: 'APPROVED_PROCESS_REGION' },
    });
    await expect(
      store.promoteProcessEnvelope({
        organizationId,
        envelopeId: envelopeRow.id,
        expectedRevision: 1,
        targetState: 'APPROVED_PROCESS_REGION',
        snapshotSha256: sha,
        gateEvaluationId: evaluationId,
        gateSnapshotSha256: sha,
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('invalidates envelopes and refuses missing or digest-invalid artifacts', async () => {
    const prisma = {
      processEnvelope: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValue(envelopeRow),
        update: vi.fn().mockResolvedValue({
          ...envelopeRow,
          state: 'INVALIDATED',
          validity: 'INVALIDATED',
          invalidationReason: 'Late change',
          invalidatedAt: at,
          revision: 2,
        }),
      },
      processAssuranceGateEvaluation: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      $transaction: vi.fn(async (callback: (tx: Record<string, unknown>) => Promise<unknown>) =>
        callback({
          processEnvelope: {
            update: vi.fn().mockResolvedValue({
              ...envelopeRow,
              state: 'INVALIDATED',
              validity: 'INVALIDATED',
              invalidationReason: 'Late change',
              invalidatedAt: at,
              revision: 2,
            }),
          },
          processAssuranceGateEvaluation: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
          activityEvent: { create: vi.fn().mockResolvedValue({}) },
        }),
      ),
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());
    await expect(
      store.invalidateProcessEnvelope({
        organizationId,
        envelopeId: envelopeRow.id,
        reason: 'Late change',
        ...actor,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      store.invalidateProcessEnvelope({
        organizationId,
        envelopeId: envelopeRow.id,
        reason: 'Late change',
        ...actor,
      }),
    ).resolves.toMatchObject({ state: 'INVALIDATED', invalidationReason: 'Late change' });

    const content = new Uint8Array(Buffer.from('{"pilot":true}\n', 'utf8'));
    await expect(
      store.issueTransferArtifact({
        ...mutationInput(),
        id: artifactId,
        transferAssessmentId: transferRow.id,
        approvalEventId: approvalId,
        generatorVersion: artifactRow.generatorVersion,
        content,
        contentSha256: sha,
        inputSnapshot: { pilot: true },
        inputSnapshotSha256: sha,
        approvalState: 'DEVELOPMENT_REQUIRED',
        dataClassification: 'SYNTHETIC',
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
    await expect(
      store.issueProcessDecisionPacket({
        ...mutationInput(),
        id: artifactId,
        envelopeId: envelopeRow.id,
        runId: envelopeRow.runId,
        evaluationId,
        gateSnapshotSha256: sha,
        generatorVersion: 'forgeops-cs3-process-decision-packet/1.0.0',
        content,
        contentSha256: sha,
        inputSnapshot: { envelope: true },
        inputSnapshotSha256: sha,
        approvalState: 'PASS',
        dataClassification: 'SYNTHETIC',
      }),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });

  it('refuses G2 persist for unauthorized states and live-record digest mismatch', async () => {
    const prisma = {
      processEnvelope: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce({ ...envelopeRow, state: 'OBSERVED_POINT' })
          .mockResolvedValue(envelopeRow),
      },
      coupon: { findMany: vi.fn().mockResolvedValue([couponRow]) },
      testResult: {
        findMany: vi.fn().mockResolvedValue([
          {
            ...testRow,
            validity: 'VERIFIED',
            approvalEventId: approvalId,
            evidenceType: 'LITERATURE',
            pinKind: 'FIXTURE_ASSUMPTION',
          },
        ]),
      },
      processConfiguration: {
        findFirst: vi.fn().mockResolvedValue({
          ...processRow,
          copiedFromMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
          parameters: [
            {
              name: 'gas_pressure',
              value: '10',
              unit: 'bar',
              source: 'synthetic record',
              inferred: false,
            },
          ],
        }),
      },
      equipmentConfiguration: { findFirst: vi.fn().mockResolvedValue(equipmentRow) },
      processAssurancePilot: {
        findFirst: vi.fn().mockResolvedValue({
          id: pilotId,
          dataClassification: 'SYNTHETIC',
        }),
      },
      processAssuranceAuthoritySeat: {
        findFirst: vi.fn().mockResolvedValue({
          holderPersonId: personId,
          deputyPersonId: engineerId,
        }),
      },
      runRecord: {
        findFirst: vi.fn().mockResolvedValue({
          ...runRow,
          containerId: null,
          validity: 'INVALIDATED',
        }),
      },
    };
    const store = new PrismaProcessAssuranceStore(prisma as never, audit());
    const g2Input = {
      organizationId,
      projectId,
      pilotId,
      envelopeId: envelopeRow.id,
      runId: envelopeRow.runId,
      evaluation: {
        id: evaluationId,
        matrixId: null,
        matrixVersion: null,
        manifestId: null,
        evaluatorPersonId: personId,
        evaluatorSessionId: sessionId,
        snapshot: { ...g2Snapshot, claimedEnvelopeState: 'APPROVED_PROCESS_REGION' as const },
        snapshotSha256: sha,
        result: evaluationRow.result,
      },
      persistGaps: false,
      gapOwnerPersonIds: {},
      ...actor,
      idempotencyKey: 'cs3-store-g2-high',
      requestFingerprint: 'cs3-store-g2-high',
    };

    await expect(store.persistG2Result(g2Input)).rejects.toMatchObject({ code: 'GATE_FAILED' });
    await expect(
      store.persistG2Result({
        ...g2Input,
        evaluation: {
          ...g2Input.evaluation,
          snapshot: g2Snapshot,
        },
        idempotencyKey: 'cs3-store-g2-digest',
        requestFingerprint: 'cs3-store-g2-digest',
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('creates a process configuration, coupon, test, and applies independent reviews', async () => {
    const approvedTest = {
      ...testRow,
      validity: 'VERIFIED',
      approvalEventId: approvalId,
    };
    const rejectedTransfer = {
      ...transferRow,
      approvalEventId: null,
      validity: 'INVALIDATED',
      invalidationReason: 'TECHNICAL review: REJECT',
      invalidatedAt: at,
    };
    const transaction = {
      idempotencyRecord: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
      },
      activityEvent: { create: vi.fn().mockResolvedValue({}) },
      equipmentConfiguration: { findFirst: vi.fn().mockResolvedValue(equipmentRow) },
      processAssuranceMaterialIdentity: { findFirst: vi.fn().mockResolvedValue(identityRow) },
      processConfiguration: {
        findFirst: vi.fn().mockResolvedValue(processRow),
        create: vi.fn().mockResolvedValue(processRow),
      },
      runRecord: {
        findFirst: vi.fn().mockResolvedValue(runRow),
        create: vi.fn().mockResolvedValue(runRow),
      },
      coupon: {
        findFirst: vi.fn().mockResolvedValue(couponRow),
        create: vi.fn().mockResolvedValue(couponRow),
      },
      testResult: {
        findFirst: vi.fn().mockResolvedValue(testRow),
        create: vi.fn().mockResolvedValue(testRow),
        update: vi.fn().mockResolvedValue(approvedTest),
      },
      transferAssessment: {
        findFirst: vi.fn().mockResolvedValue(transferRow),
        update: vi.fn().mockResolvedValue(rejectedTransfer),
      },
      approvalEvent: {
        findFirst: vi.fn().mockResolvedValue({
          id: approvalId,
          actorPersonId: personId,
          decision: 'APPROVE',
        }),
      },
    };
    const store = transactionalStore(transaction);
    const common = mutationInput();

    await expect(
      store.createProcessConfiguration({
        ...common,
        id: processRow.id,
        equipmentConfigurationId: processRow.equipmentConfigurationId,
        materialIdentityId: processRow.materialIdentityId,
        materialIdentityKey: processRow.materialIdentityKey,
        displayKey: processRow.displayKey,
        parameters: processRow.parameters,
        copiedFromMaterialIdentityKey: null,
      }),
    ).resolves.toMatchObject({
      id: processRow.id,
      authority: 'PHYSICAL_REQUIRES_SAFETY_AND_EMPIRICAL',
    });
    await expect(
      store.createRunRecord({
        ...common,
        id: runRow.id,
        equipmentConfigurationId: runRow.equipmentConfigurationId,
        processConfigurationId: runRow.processConfigurationId,
        materialIdentityId: runRow.materialIdentityId,
        materialIdentityKey: runRow.materialIdentityKey,
        containerId: null,
        displayKey: runRow.displayKey,
        startedAt: at,
        notes: null,
      }),
    ).resolves.toMatchObject({ id: runRow.id, containerId: null });
    await expect(
      store.createCoupon({
        ...common,
        id: couponRow.id,
        runId: couponRow.runId,
        materialIdentityId: couponRow.materialIdentityId,
        materialIdentityKey: couponRow.materialIdentityKey,
        displayKey: couponRow.displayKey,
        substrateNote: couponRow.substrateNote,
      }),
    ).resolves.toMatchObject({ id: couponRow.id });
    await expect(
      store.createTestResult({
        ...common,
        id: testRow.id,
        couponId: testRow.couponId,
        materialIdentityId: testRow.materialIdentityId,
        materialIdentityKey: testRow.materialIdentityKey,
        displayKey: testRow.displayKey,
        methodKey: testRow.methodKey,
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        response: testRow.response,
        measuredValue: null,
        unit: null,
        source: 'TBD',
      }),
    ).resolves.toMatchObject({ validity: 'PENDING_REVIEW' });
    await expect(
      store.applyTestResultReview({
        organizationId,
        resultId: testRow.id,
        approvalEventId: approvalId,
        decision: 'APPROVE',
        ...actor,
        idempotencyKey: 'cs3-store-key',
        requestFingerprint: fingerprint,
      }),
    ).resolves.toMatchObject({ validity: 'VERIFIED', approvalEventId: approvalId });

    vi.mocked(transaction.approvalEvent.findFirst).mockResolvedValue({
      id: approvalId,
      actorPersonId: personId,
      decision: 'REJECT',
    });
    await expect(
      store.applyTransferReview({
        ...common,
        transferAssessmentId: transferRow.id,
        expectedRevision: 2,
        approvalEventId: approvalId,
        decision: 'REJECT',
      }),
    ).resolves.toMatchObject({
      validity: 'INVALIDATED',
      invalidationReason: 'TECHNICAL review: REJECT',
    });
  });
});
