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
} from '@forgeops/shared';
import { describe, expect, it, vi } from 'vitest';

import { AuditService } from '../audit/audit.service';
import { PrismaProcessAssuranceStore } from './prisma-process-assurance.store';

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const actor = {
  actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  actorSessionId: '0190f000-0000-7000-8000-0000000007d0',
};

function storeWithPrisma(prisma: object): PrismaProcessAssuranceStore {
  return new PrismaProcessAssuranceStore(
    prisma as never,
    new AuditService(
      () => new Date(),
      () => '0190f000-0000-7000-8000-0000000007d1',
    ),
  );
}

describe('CS3 process-evidence store guards', () => {
  it('refuses a one-coupon DEVELOPMENT_REGION before any write', async () => {
    const store = storeWithPrisma({
      processEnvelope: { findFirst: vi.fn() },
    });
    await expect(
      store.createProcessEnvelope({
        id: SYNTHETIC_ENVELOPE_OBSERVED_ID,
        organizationId,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: 'SYN-ENV-BAD',
        materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
        processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
        runId: SYNTHETIC_RUN_RECORD_ID,
        state: 'DEVELOPMENT_REGION',
        couponIds: [SYNTHETIC_COUPON_IDS.OBSERVED],
        testResultIds: [],
        scope: 'Invalid region',
        empiricalBounds: [],
        responses: [],
        identifiedGaps: [],
        allowedUse: 'none',
        snapshotSha256: 'a'.repeat(64),
        ...actor,
        idempotencyKey: 'cs3-store-single',
        requestFingerprint: 'cs3-store-single',
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('refuses QUALIFICATION_CANDIDATE and APPROVED_PROCESS_REGION writes', async () => {
    const store = storeWithPrisma({
      processEnvelope: { findFirst: vi.fn() },
    });
    await expect(
      store.createProcessEnvelope({
        id: SYNTHETIC_ENVELOPE_OBSERVED_ID,
        organizationId,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: 'SYN-ENV-HIGH',
        materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
        materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
        equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
        processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
        runId: SYNTHETIC_RUN_RECORD_ID,
        state: 'APPROVED_PROCESS_REGION',
        couponIds: [SYNTHETIC_COUPON_IDS.DEVELOPMENT_A, SYNTHETIC_COUPON_IDS.DEVELOPMENT_B],
        testResultIds: [],
        scope: 'Higher claim',
        empiricalBounds: [],
        responses: [],
        identifiedGaps: [],
        allowedUse: 'none',
        snapshotSha256: 'a'.repeat(64),
        ...actor,
        idempotencyKey: 'cs3-store-higher',
        requestFingerprint: 'cs3-store-higher',
      }),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });

  it('rejects a G2 persist when the envelope is missing', async () => {
    const store = storeWithPrisma({
      processEnvelope: { findFirst: vi.fn().mockResolvedValue(null) },
    });
    await expect(
      store.persistG2Result({
        organizationId,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        envelopeId: SYNTHETIC_ENVELOPE_OBSERVED_ID,
        runId: SYNTHETIC_RUN_RECORD_ID,
        evaluation: {
          id: SYNTHETIC_ENVELOPE_OBSERVED_ID,
          matrixId: null,
          matrixVersion: null,
          manifestId: null,
          evaluatorPersonId: actor.actorPersonId,
          evaluatorSessionId: actor.actorSessionId,
          snapshot: {
            gate: 'G2',
            targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
            evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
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
          snapshotSha256: 'a'.repeat(64),
          result: {
            gate: 'G2',
            status: 'PASS',
            ruleIds: ['g2-envelope'],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
        persistGaps: true,
        gapOwnerPersonIds: {},
        ...actor,
        idempotencyKey: 'cs3-store-g2',
        requestFingerprint: 'cs3-store-g2',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
