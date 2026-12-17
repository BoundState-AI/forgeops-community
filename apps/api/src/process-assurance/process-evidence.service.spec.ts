// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import {
  SYNTHETIC_COUPON_IDS,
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
  SYNTHETIC_TRANSFER_ASSESSMENT_ID,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_POLICY_ENGINE, PolicyService } from '../policy/policy.service';
import type { ProgramsService } from '../programs/programs.service';
import { ProcessEvidenceService } from './process-evidence.service';
import type { ProcessAssuranceStore, StoredPilot } from './process-assurance.store';

const quality: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: '0190f000-0000-7000-8000-0000000007c0',
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2030-01-01T00:00:00.000Z',
};

const otherOrg: AuthenticatedPrincipal = {
  ...quality,
  organizationId: '0190f000-0000-7000-8000-00000000beef',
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
};

const identity4330 = {
  ...identity4340,
  id: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  identityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
  designation: '4330',
};

function storeDouble(): ProcessAssuranceStore {
  return {
    findPilot: vi.fn().mockResolvedValue(pilot),
    listMaterialIdentities: vi.fn().mockResolvedValue([identity4340, identity4330]),
    findEquipmentConfiguration: vi.fn().mockResolvedValue({
      id: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      validity: 'VALID',
    }),
    findProcessConfiguration: vi.fn().mockResolvedValue({
      id: SYNTHETIC_PROCESS_CONFIGURATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
      materialIdentityId: identity4330.id,
      materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      parameters: [],
      validity: 'VALID',
    }),
    findRunRecord: vi.fn().mockResolvedValue({
      id: SYNTHETIC_RUN_RECORD_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      materialIdentityId: identity4330.id,
      materialIdentityKey: identity4330.identityKey,
      equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
      processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
      validity: 'VALID',
    }),
    findCoupon: vi.fn().mockResolvedValue({
      id: SYNTHETIC_COUPON_IDS.OBSERVED,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      materialIdentityId: identity4330.id,
      materialIdentityKey: identity4330.identityKey,
      runId: SYNTHETIC_RUN_RECORD_ID,
    }),
    findResult: vi.fn().mockResolvedValue(null),
    findTestResult: vi.fn(),
    recordApproval: vi.fn().mockResolvedValue({ id: '0190f000-0000-7000-8000-0000000007f0' }),
    applyTestResultReview: vi.fn(),
    findSeat: vi.fn().mockResolvedValue({ holderPersonId: quality.personId }),
    createProcessConfiguration: vi.fn(),
    createTransferAssessment: vi.fn().mockResolvedValue({
      id: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
    }),
    findTransferAssessment: vi.fn(),
    listGapsForTransfer: vi.fn().mockResolvedValue([]),
    listGapWorkItemsForTransfer: vi.fn().mockResolvedValue([]),
    findTransferArtifact: vi.fn().mockResolvedValue(null),
    findEvaluation: vi.fn().mockResolvedValue(null),
    createProcessEnvelope: vi.fn(),
    findProcessEnvelope: vi.fn(),
    listProcessEnvelopes: vi.fn().mockResolvedValue([]),
    findLatestG1ForContainer: vi.fn().mockResolvedValue(null),
    findLatestG2ForEnvelope: vi.fn().mockResolvedValue(null),
    listEquipmentConfigurations: vi.fn().mockResolvedValue([]),
    listProcessConfigurations: vi.fn().mockResolvedValue([]),
    listRunRecords: vi.fn().mockResolvedValue([]),
    listCouponsForPilot: vi.fn().mockResolvedValue([]),
    listTestResultsForPilot: vi.fn().mockResolvedValue([]),
    listDoePlans: vi.fn().mockResolvedValue([]),
    listTransferAssessments: vi.fn().mockResolvedValue([]),
  } as unknown as ProcessAssuranceStore;
}

describe('ProcessEvidenceService', () => {
  let store: ProcessAssuranceStore;
  let service: ProcessEvidenceService;

  beforeEach(() => {
    store = storeDouble();
    service = new ProcessEvidenceService(store, new PolicyService(DEFAULT_POLICY_ENGINE), {
      assertProjectInOrganization: vi.fn().mockResolvedValue(undefined),
    } as unknown as ProgramsService);
  });

  it('refuses process-parameter copy across distinct MaterialIdentity keys', async () => {
    await expect(
      service.createProcessConfiguration(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          displayKey: 'SYN-COPY',
          parameters: [
            { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false },
          ],
          copiedFromMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
        },
        'cs3-copy-parameters',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('requires explicit same-identity provenance for grounded process parameters', async () => {
    await expect(
      service.createProcessConfiguration(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          materialIdentityId: identity4330.id,
          displayKey: 'SYN-GROUNDED-WITHOUT-PROVENANCE',
          parameters: [
            {
              name: 'gas_pressure',
              value: '10',
              unit: 'bar',
              source: 'Synthetic test source',
              inferred: false,
            },
          ],
          copiedFromMaterialIdentityKey: null,
        },
        'cs3-grounded-without-provenance',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('refuses a same-identity transfer assessment', async () => {
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-SAME',
          referenceMaterialIdentityId: identity4330.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence: [],
          assumptions: [],
        },
        'cs3-same-identity',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('rejects client-authored VERIFIED transfer evidence without a live source record', async () => {
    await expect(
      service.createTransfer(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-XFR-FABRICATED-EVIDENCE',
          referenceMaterialIdentityId: identity4340.id,
          candidateMaterialIdentityId: identity4330.id,
          evidence: [
            {
              domain: 'CHEMISTRY',
              side: 'REFERENCE',
              evidenceType: 'MEASURED',
              pinKind: 'SYNTHETIC_IDENTITY',
              validity: 'VERIFIED',
              methodFamily: 'CHEMISTRY_ICP',
              sourceRecordType: 'CHARACTERIZATION_RESULT',
              sourceRecordId: '0190f000-0000-7000-8000-000000000f33',
              title: 'Fabricated evidence',
              quotedTitle: false,
            },
          ],
          assumptions: [],
        },
        'cs3-fabricated-transfer-evidence',
      ),
    ).rejects.toMatchObject({ code: 'EQUIVALENCE_REFUSED' });
  });

  it('refuses a one-coupon DEVELOPMENT_REGION and missing safety/empirical anchors', async () => {
    vi.mocked(store.findSeat).mockResolvedValue(null);
    await expect(
      service.createEnvelope(
        quality,
        {
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: pilot.id,
          displayKey: 'SYN-ENV-BAD',
          materialIdentityId: identity4330.id,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
          runId: SYNTHETIC_RUN_RECORD_ID,
          couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
          testResultIds: [],
          claimedState: 'DEVELOPMENT_REGION',
          scope: 'Unbounded claim',
          empiricalBounds: [],
          responses: [],
          identifiedGaps: [],
          allowedUse: 'Not authorized',
        },
        'cs3-single-coupon',
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('hides another tenant process envelope', async () => {
    vi.mocked(store.findProcessEnvelope).mockResolvedValue(null);
    await expect(
      service.readEnvelope(otherOrg, SYNTHETIC_ENVELOPE_OBSERVED_ID),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(store.findProcessEnvelope).toHaveBeenCalledWith(
      otherOrg.organizationId,
      SYNTHETIC_ENVELOPE_OBSERVED_ID,
    );
  });

  it('records and applies an independent TECHNICAL test review', async () => {
    const pending = {
      id: '0190f000-0000-7000-8000-000000000f31',
      organizationId: quality.organizationId,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
      materialIdentityId: identity4330.id,
      materialIdentityKey: identity4330.identityKey,
      displayKey: 'SYN-TEST-PENDING',
      methodKey: 'SYN-METHOD',
      evidenceType: 'MEASURED' as const,
      pinKind: 'SYNTHETIC_IDENTITY' as const,
      validity: 'PENDING_REVIEW' as const,
      approvalEventId: null,
      response: 'Synthetic response.',
      measuredValue: null,
      unit: null,
      source: 'TBD',
      inferred: false as const,
      contentSha256: 'a'.repeat(64),
      createdByPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      createdAt: '2026-08-18T00:00:00.000Z',
    };
    const verified = {
      ...pending,
      validity: 'VERIFIED' as const,
      approvalEventId: '0190f000-0000-7000-8000-0000000007f0',
    };
    vi.mocked(store.findTestResult).mockResolvedValue(pending);
    vi.mocked(store.applyTestResultReview).mockResolvedValue(verified);

    await expect(
      service.reviewTestResult(quality, pending.id, { decision: 'APPROVE' }, 'cs3-test-review'),
    ).resolves.toEqual(verified);
    expect(store.recordApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: 'TestResult',
        targetId: pending.id,
        seat: 'TECHNICAL',
        decision: 'APPROVE',
      }),
    );
    expect(store.applyTestResultReview).toHaveBeenCalledOnce();
  });

  it('rejects creator self-review before recording an approval event', async () => {
    vi.mocked(store.findTestResult).mockResolvedValue({
      id: '0190f000-0000-7000-8000-000000000f32',
      organizationId: quality.organizationId,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
      materialIdentityId: identity4330.id,
      materialIdentityKey: identity4330.identityKey,
      displayKey: 'SYN-TEST-SELF',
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
      contentSha256: 'b'.repeat(64),
      createdByPersonId: quality.personId,
      createdAt: '2026-08-18T00:00:00.000Z',
    });

    await expect(
      service.reviewTestResult(
        quality,
        '0190f000-0000-7000-8000-000000000f32',
        { decision: 'APPROVE' },
        'cs3-test-self-review',
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });
    expect(store.recordApproval).not.toHaveBeenCalled();
  });

  it('rejects transfer creator self-review before recording an approval event', async () => {
    vi.mocked(store.findTransferAssessment).mockResolvedValue({
      id: SYNTHETIC_TRANSFER_ASSESSMENT_ID,
      organizationId: quality.organizationId,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: pilot.id,
      revision: 2,
      validity: 'VALID',
      evaluationResult: {
        conclusion: 'DEVELOPMENT_REQUIRED',
        domainComparisons: [],
        gaps: [],
        generatedNarrative: 'Synthetic evaluated transfer.',
        productionReleaseState: 'NOT_AUTHORIZED',
      },
      evaluatedAt: '2026-08-18T00:00:00.000Z',
      createdByPersonId: quality.personId,
    } as never);

    await expect(
      service.reviewTransfer(
        quality,
        SYNTHETIC_TRANSFER_ASSESSMENT_ID,
        { expectedRevision: 2, decision: 'APPROVE' },
        'cs3-transfer-self-review',
      ),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_AUTHORIZED' });
    expect(store.recordApproval).not.toHaveBeenCalled();
  });
});
