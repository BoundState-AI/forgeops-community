// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { evaluateTransferAssessment } from '@forgeops/policy';
import {
  SYNTHETIC_COUPON_IDS,
  SYNTHETIC_DOE_PLAN_ID,
  SYNTHETIC_ENVELOPE_DEVELOPMENT_ID,
  SYNTHETIC_ENVELOPE_OBSERVED_ID,
  SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_IDS,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_PROCESS_CONFIGURATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  SYNTHETIC_RUN_RECORD_ID,
  SYNTHETIC_TEST_RESULT_IDS,
  SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  hashCanonicalJson,
} from '@forgeops/shared';
import { v7 as uuidv7 } from 'uuid';

import type { TransferEvidenceItem } from '@forgeops/shared';

import type { ProcessAssuranceStore } from './process-assurance.store';

export async function seedCs3ProcessEvidence(store: ProcessAssuranceStore): Promise<void> {
  const actor = {
    actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    actorSessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.QUALITY_PUBLISHER,
  };
  const technicalReviewer = {
    actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    actorSessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.ENGINEER_REVIEWER,
  };
  const [
    existingEquipment,
    existingTransfer,
    existingObservedEnvelope,
    existingDevelopmentEnvelope,
  ] = await Promise.all([
    store.findEquipmentConfiguration(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    ),
    store.findTransferAssessment(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_TRANSFER_ASSESSMENT_ID),
    store.findProcessEnvelope(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_ENVELOPE_OBSERVED_ID),
    store.findProcessEnvelope(SYNTHETIC_ORGANIZATION_ID, SYNTHETIC_ENVELOPE_DEVELOPMENT_ID),
  ]);
  if (
    existingEquipment &&
    existingTransfer &&
    existingObservedEnvelope &&
    existingDevelopmentEnvelope
  ) {
    return;
  }

  await store.createEquipmentConfiguration({
    id: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    displayKey: 'SYN-CELL-01',
    cellId: 'SYN-CELL-01',
    machineId: 'SYN-CS-01',
    gunId: 'SYN-GUN-01',
    nozzleId: 'SYN-NZL-01',
    nozzleRevision: 'N1',
    feederId: 'SYN-FDR-01',
    ...actor,
    idempotencyKey: 'cs3-seed-equipment',
    requestFingerprint: 'cs3-seed-equipment',
  });

  await store.createProcessConfiguration({
    id: SYNTHETIC_PROCESS_CONFIGURATION_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    displayKey: 'SYN-PROC-4330-DEV',
    parameters: [
      {
        name: 'gas_pressure',
        value: null,
        unit: null,
        source: 'TBD',
        inferred: false,
      },
      {
        name: 'standoff',
        value: null,
        unit: null,
        source: 'TBD',
        inferred: false,
      },
    ],
    copiedFromMaterialIdentityKey: null,
    ...actor,
    idempotencyKey: 'cs3-seed-process',
    requestFingerprint: 'cs3-seed-process',
  });

  await store.createRunRecord({
    id: SYNTHETIC_RUN_RECORD_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
    displayKey: 'SYN-RUN-4330-01',
    startedAt: new Date('2026-08-18T00:00:00.000Z'),
    notes: 'Synthetic coupon-scale development run. Not run authority.',
    ...actor,
    idempotencyKey: 'cs3-seed-run',
    requestFingerprint: 'cs3-seed-run',
  });

  const coupons = [
    { id: SYNTHETIC_COUPON_IDS.OBSERVED, displayKey: 'SYN-CPN-OBS-01' },
    { id: SYNTHETIC_COUPON_IDS.DEVELOPMENT_A, displayKey: 'SYN-CPN-DEV-A' },
    { id: SYNTHETIC_COUPON_IDS.DEVELOPMENT_B, displayKey: 'SYN-CPN-DEV-B' },
  ];
  for (const coupon of coupons) {
    await store.createCoupon({
      id: coupon.id,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      runId: SYNTHETIC_RUN_RECORD_ID,
      materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
      materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      displayKey: coupon.displayKey,
      substrateNote: 'Synthetic coupon. 4340 Q&T named as unverified fixture context only.',
      ...actor,
      idempotencyKey: `cs3-seed-coupon-${coupon.displayKey}`,
      requestFingerprint: `cs3-seed-coupon-${coupon.displayKey}`,
    });
  }

  const tests = [
    {
      id: SYNTHETIC_TEST_RESULT_IDS.OBSERVED,
      couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
      displayKey: 'SYN-TST-OBS-01',
    },
    {
      id: SYNTHETIC_TEST_RESULT_IDS.DEVELOPMENT_A,
      couponId: SYNTHETIC_COUPON_IDS.DEVELOPMENT_A,
      displayKey: 'SYN-TST-DEV-A',
    },
    {
      id: SYNTHETIC_TEST_RESULT_IDS.DEVELOPMENT_B,
      couponId: SYNTHETIC_COUPON_IDS.DEVELOPMENT_B,
      displayKey: 'SYN-TST-DEV-B',
    },
  ];
  for (const test of tests) {
    const createdTest = await store.createTestResult({
      id: test.id,
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      couponId: test.couponId,
      materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
      materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      displayKey: test.displayKey,
      methodKey: 'SYN-ADHESION-RECORD',
      evidenceType: 'MEASURED',
      pinKind: 'SYNTHETIC_IDENTITY',
      response: 'Synthetic coupon response recorded. Numeric acceptance limits remain TBD.',
      measuredValue: null,
      unit: null,
      source: 'TBD',
      ...actor,
      idempotencyKey: `cs3-seed-test-${test.displayKey}`,
      requestFingerprint: `cs3-seed-test-${test.displayKey}`,
    });
    if (createdTest.validity === 'PENDING_REVIEW') {
      const approval = await store.recordApproval({
        id: uuidv7(),
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        actorPersonId: technicalReviewer.actorPersonId,
        actorSessionId: technicalReviewer.actorSessionId,
        seat: 'TECHNICAL',
        targetType: 'TestResult',
        targetId: createdTest.id,
        targetRevision: 1,
        decision: 'APPROVE',
        auditAction: 'processAssurance.process.test.review',
      });
      await store.applyTestResultReview({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        resultId: createdTest.id,
        approvalEventId: approval.id,
        decision: 'APPROVE',
        ...technicalReviewer,
        idempotencyKey: `cs3-seed-test-review-${test.displayKey}`,
        requestFingerprint: `cs3-seed-test-review-${test.displayKey}`,
      });
    }
  }

  await store.createDoePlan({
    id: SYNTHETIC_DOE_PLAN_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    displayKey: 'SYN-DOE-4330-01',
    literatureOrModelOnly: true,
    notes: 'Literature/model DOE record. NOT RUN AUTHORITY.',
    ...actor,
    idempotencyKey: 'cs3-seed-doe',
    requestFingerprint: 'cs3-seed-doe',
  });

  const evidence: TransferEvidenceItem[] = [];
  const evaluated = evaluateTransferAssessment({
    referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
    candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    referenceDesignation: '4340',
    candidateDesignation: '4330',
    evidence,
    assumptions: [
      {
        key: 'product-form-gas-atomized',
        value: 'gas-atomized powder',
        rationale: 'Pilot assumption used only to exercise transfer domains.',
        owner: 'product-technical-lead',
        verificationState: 'UNVERIFIED',
        intendedUse: 'Comparability screening only',
        replacementTrigger: 'Replace when an approved CoA states the atomization route',
      },
    ],
  });
  const identities = await store.listMaterialIdentities(SYNTHETIC_ORGANIZATION_ID);
  const referenceIdentity = identities.find(
    (identity) => identity.id === SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4340,
  );
  const candidateIdentity = identities.find(
    (identity) => identity.id === SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  );
  if (!referenceIdentity || !candidateIdentity) {
    throw new Error('CS3 seed requires the synthetic 4340 and 4330 MaterialIdentity rows.');
  }
  const transferSnapshot = {
    referenceMaterialIdentityKey: referenceIdentity.identityKey,
    candidateMaterialIdentityKey: candidateIdentity.identityKey,
    referenceDesignation: referenceIdentity.designation,
    candidateDesignation: candidateIdentity.designation,
    referenceIdentityRevision: referenceIdentity.revision,
    candidateIdentityRevision: candidateIdentity.revision,
    referenceIdentity,
    candidateIdentity,
    evidence,
    assumptions: [
      {
        key: 'product-form-gas-atomized',
        value: 'gas-atomized powder',
        rationale: 'Pilot assumption used only to exercise transfer domains.',
        owner: 'product-technical-lead',
        verificationState: 'UNVERIFIED' as const,
        intendedUse: 'Comparability screening only',
        replacementTrigger: 'Replace when an approved CoA states the atomization route',
      },
    ],
  };

  await store.createTransferAssessment({
    id: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    displayKey: 'SYN-XFR-4340-4330-01',
    referenceMaterialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4340,
    referenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
    referenceIdentityRevision: referenceIdentity.revision,
    candidateMaterialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    candidateMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    candidateIdentityRevision: candidateIdentity.revision,
    evidence,
    assumptions: [
      {
        key: 'product-form-gas-atomized',
        value: 'gas-atomized powder',
        rationale: 'Pilot assumption used only to exercise transfer domains.',
        owner: 'product-technical-lead',
        verificationState: 'UNVERIFIED',
        intendedUse: 'Comparability screening only',
        replacementTrigger: 'Replace when an approved CoA states the atomization route',
      },
    ],
    conclusion: evaluated.conclusion,
    domainComparisons: evaluated.domainComparisons,
    generatedNarrative: evaluated.generatedNarrative,
    quotedEvidenceTitles: ['4340 equivalent hardness coupon'],
    snapshotSha256: hashCanonicalJson(transferSnapshot),
    ...actor,
    idempotencyKey: 'cs3-seed-transfer',
    requestFingerprint: 'cs3-seed-transfer',
  });

  await store.createProcessEnvelope({
    id: SYNTHETIC_ENVELOPE_OBSERVED_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    displayKey: 'SYN-ENV-OBS-01',
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
    runId: SYNTHETIC_RUN_RECORD_ID,
    state: 'OBSERVED_POINT',
    couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
    testResultIds: [SYNTHETIC_TEST_RESULT_IDS.OBSERVED],
    scope: 'Coupon-scale synthetic development observation on SAE 4330. Not a qualified region.',
    empiricalBounds: [
      { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false },
    ],
    responses: ['Synthetic observed coupon response. Numeric limits remain TBD.'],
    identifiedGaps: ['Numeric process bounds remain TBD and must fail closed.'],
    allowedUse: 'Observed point only. Not run authority. Production release is NOT_AUTHORIZED.',
    snapshotSha256: hashCanonicalJson({ id: SYNTHETIC_ENVELOPE_OBSERVED_ID }),
    ...actor,
    idempotencyKey: 'cs3-seed-envelope-observed',
    requestFingerprint: 'cs3-seed-envelope-observed',
  });

  await store.createProcessEnvelope({
    id: SYNTHETIC_ENVELOPE_DEVELOPMENT_ID,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    displayKey: 'SYN-ENV-DEV-01',
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
    runId: SYNTHETIC_RUN_RECORD_ID,
    state: 'OBSERVED_POINT',
    couponIds: [SYNTHETIC_COUPON_IDS.DEVELOPMENT_A, SYNTHETIC_COUPON_IDS.DEVELOPMENT_B],
    testResultIds: [
      SYNTHETIC_TEST_RESULT_IDS.DEVELOPMENT_A,
      SYNTHETIC_TEST_RESULT_IDS.DEVELOPMENT_B,
    ],
    scope: 'Bounded coupon-scale development region candidate. Not qualification.',
    empiricalBounds: [
      { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false },
      { name: 'standoff', value: null, unit: null, source: 'TBD', inferred: false },
    ],
    responses: [
      'Synthetic development coupon A response. Numeric limits remain TBD.',
      'Synthetic development coupon B response. Numeric limits remain TBD.',
    ],
    identifiedGaps: ['Numeric process bounds remain TBD and must fail closed.'],
    allowedUse:
      'Coupon-scale development only. Not run authority. Production release is NOT_AUTHORIZED.',
    snapshotSha256: hashCanonicalJson({ id: SYNTHETIC_ENVELOPE_DEVELOPMENT_ID }),
    ...actor,
    idempotencyKey: 'cs3-seed-envelope-development',
    requestFingerprint: 'cs3-seed-envelope-development',
  });
}
