// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash } from 'node:crypto';

import {
  SYNTHETIC_COUPON_IDS,
  SYNTHETIC_ENVELOPE_DEVELOPMENT_ID,
  SYNTHETIC_ENVELOPE_OBSERVED_ID,
  SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  SYNTHETIC_FEEDSTOCK_CONTAINER_IDS,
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
  hashCanonicalJson,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProcessAssuranceStore } from '../../src/process-assurance/prisma-process-assurance.store';
import { ProcessEvidenceService } from '../../src/process-assurance/process-evidence.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';

let prisma: PrismaService;
let store: PrismaProcessAssuranceStore;
let service: ProcessEvidenceService;
const TEST_SESSION_IDS = {
  QUALITY: '0190f000-0000-7000-8000-00000000c531',
  ENGINEER: '0190f000-0000-7000-8000-00000000c532',
} as const;

const quality: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: TEST_SESSION_IDS.QUALITY,
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2035-01-01T00:00:00.000Z',
};

const engineer: AuthenticatedPrincipal = {
  ...quality,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: TEST_SESSION_IDS.ENGINEER,
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
};

const isolatedObservedEnvelopeId = uuidv7();
const isolatedDevelopmentEnvelopeId = uuidv7();
let isolatedRunId: string;
let isolatedObservedCouponId: string;
let isolatedDevelopmentCouponAId: string;
let isolatedDevelopmentCouponBId: string;
let isolatedObservedTestId: string;
let isolatedDevelopmentTestAId: string;
let isolatedDevelopmentTestBId: string;

beforeAll(async () => {
  prisma = new PrismaService();
  await Promise.all(
    [
      {
        id: TEST_SESSION_IDS.QUALITY,
        person: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER,
      },
      {
        id: TEST_SESSION_IDS.ENGINEER,
        person: SYNTHETIC_ROLE_PEOPLE.ENGINEER,
      },
    ].map(({ id, person }) =>
      prisma.authSession.upsert({
        where: { id },
        create: {
          id,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          personId: person.personId,
          identityId: person.identityId,
          tokenHash: createHash('sha256').update(`cs3-integration:${id}`).digest('hex'),
          expiresAt: new Date('2035-01-01T00:00:00.000Z'),
          revokedAt: null,
        },
        update: {
          expiresAt: new Date('2035-01-01T00:00:00.000Z'),
          revokedAt: null,
        },
      }),
    ),
  );
  const audit = new AuditService(() => new Date(), uuidv7);
  store = new PrismaProcessAssuranceStore(prisma, audit);
  service = new ProcessEvidenceService(
    store,
    new PolicyService(DEFAULT_POLICY_ENGINE),
    new ProgramsService(new PrismaProgramsStore(prisma), new PolicyService(DEFAULT_POLICY_ENGINE)),
  );
  const isolatedRun = await service.createRun(
    quality,
    {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
      processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
      materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
      containerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
      displayKey: `SYN-RUN-ISOLATED-${isolatedObservedEnvelopeId}`,
      startedAt: '2026-08-18T18:00:00.000Z',
      notes: 'Disposable CS3 integration run; no numeric settings are inferred.',
    },
    `cs3-isolated-run-${isolatedObservedEnvelopeId}`,
  );
  isolatedRunId = isolatedRun.id;

  const createCoupon = async (label: string) =>
    service.createCoupon(
      quality,
      {
        runId: isolatedRunId,
        displayKey: `SYN-COUPON-${label}-${isolatedObservedEnvelopeId}`,
        substrateNote: 'Disposable synthetic CS3 integration coupon.',
      },
      `cs3-isolated-coupon-${label}-${isolatedObservedEnvelopeId}`,
    );
  const observedCoupon = await createCoupon('OBS');
  const developmentCouponA = await createCoupon('DEV-A');
  const developmentCouponB = await createCoupon('DEV-B');
  isolatedObservedCouponId = observedCoupon.id;
  isolatedDevelopmentCouponAId = developmentCouponA.id;
  isolatedDevelopmentCouponBId = developmentCouponB.id;

  const createReviewedTest = async (couponId: string, label: string): Promise<string> => {
    const created = await service.createTestResult(
      quality,
      {
        couponId,
        displayKey: `SYN-TEST-${label}-${isolatedObservedEnvelopeId}`,
        methodKey: 'SYN-ISOLATED-METHOD',
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        response: 'Synthetic coupon response; numeric values remain TBD.',
        measuredValue: null,
        unit: null,
        source: 'Synthetic integration fixture',
      },
      `cs3-isolated-test-${label}-${isolatedObservedEnvelopeId}`,
    );
    const reviewed = await service.reviewTestResult(
      engineer,
      created.id,
      { decision: 'APPROVE' },
      `cs3-isolated-test-review-${label}-${isolatedObservedEnvelopeId}`,
    );
    return reviewed.id;
  };
  isolatedObservedTestId = await createReviewedTest(isolatedObservedCouponId, 'OBS');
  isolatedDevelopmentTestAId = await createReviewedTest(isolatedDevelopmentCouponAId, 'DEV-A');
  isolatedDevelopmentTestBId = await createReviewedTest(isolatedDevelopmentCouponBId, 'DEV-B');

  const common = {
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
    runId: isolatedRunId,
    state: 'OBSERVED_POINT' as const,
    actorPersonId: quality.personId,
    actorSessionId: quality.sessionId ?? '',
  };
  await store.createProcessEnvelope({
    ...common,
    id: isolatedObservedEnvelopeId,
    displayKey: `SYN-ENV-ISOLATED-OBS-${isolatedObservedEnvelopeId}`,
    couponIds: [isolatedObservedCouponId],
    testResultIds: [isolatedObservedTestId],
    scope: 'Isolated coupon-scale integration observation.',
    empiricalBounds: [
      { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false },
    ],
    responses: ['Synthetic response; numeric values remain TBD.'],
    identifiedGaps: ['Numeric process bounds remain TBD and must fail closed.'],
    allowedUse: 'Observed point only. Production release is NOT_AUTHORIZED.',
    snapshotSha256: hashCanonicalJson({ id: isolatedObservedEnvelopeId }),
    idempotencyKey: `cs3-isolated-observed-${isolatedObservedEnvelopeId}`,
    requestFingerprint: isolatedObservedEnvelopeId,
  });
  await store.createProcessEnvelope({
    ...common,
    id: isolatedDevelopmentEnvelopeId,
    displayKey: `SYN-ENV-ISOLATED-DEV-${isolatedDevelopmentEnvelopeId}`,
    couponIds: [isolatedDevelopmentCouponAId, isolatedDevelopmentCouponBId],
    testResultIds: [isolatedDevelopmentTestAId, isolatedDevelopmentTestBId],
    scope: 'Isolated bounded development-region integration candidate.',
    empiricalBounds: [
      { name: 'gas_pressure', value: null, unit: null, source: 'TBD', inferred: false },
    ],
    responses: ['Synthetic responses; numeric values remain TBD.'],
    identifiedGaps: ['Numeric process bounds remain TBD and must fail closed.'],
    allowedUse: 'Coupon development only. Production release is NOT_AUTHORIZED.',
    snapshotSha256: hashCanonicalJson({ id: isolatedDevelopmentEnvelopeId }),
    idempotencyKey: `cs3-isolated-development-${isolatedDevelopmentEnvelopeId}`,
    requestFingerprint: isolatedDevelopmentEnvelopeId,
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('CS3: seeded transfer and observed envelopes exist', () => {
  it('loads the synthetic transfer, run, coupons, and envelope fixture records', async () => {
    const transfer = await store.findTransferAssessment(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
    );
    const observed = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_ENVELOPE_OBSERVED_ID,
    );
    const development = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_ENVELOPE_DEVELOPMENT_ID,
    );
    if (!transfer || !observed || !development) {
      throw new Error('CS3 seed did not create the transfer and envelope fixtures.');
    }
    expect(transfer.conclusion).toBe('DEVELOPMENT_REQUIRED');
    expect(transfer.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(['OBSERVED_POINT', 'INVALIDATED']).toContain(observed.state);
    expect(observed.couponIds).toHaveLength(1);
    expect(['OBSERVED_POINT', 'INVALIDATED']).toContain(development.state);
    expect(development.couponIds).toHaveLength(2);
  });
});

describe('CS3: cross-tenant process-evidence access is refused', () => {
  it('does not return another organization transfer or envelope', async () => {
    const outsider: AuthenticatedPrincipal = {
      ...quality,
      organizationId: '0190f000-0000-7000-8000-00000000beef',
    };
    await expect(
      service.readTransfer(outsider, SYNTHETIC_TRANSFER_ASSESSMENT_ID),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.readEnvelope(outsider, SYNTHETIC_ENVELOPE_OBSERVED_ID),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('CS3: direct database fabrication of G2 PASS is rejected', () => {
  it('rejects an unbacked G2 PASS insert', async () => {
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId ?? null,
          gate: 'G2',
          status: 'PASS',
          snapshotSha256: 'b'.repeat(64),
          snapshot: { gate: 'G2' },
          result: {
            gate: 'G2',
            status: 'PASS',
            ruleIds: [],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
      }),
    ).rejects.toThrow(/direct database fabrication of G2 PASS is rejected/i);
  });

  it('keeps historical PASS rows invalidatable without permitting invalid PASS inserts', async () => {
    const [historical] = await prisma.$queryRaw<Array<{ allowed: boolean }>>`
      SELECT forgeops_pa_g2_pass_backed_by_records(
        ${SYNTHETIC_ORGANIZATION_ID}::uuid,
        ${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}::uuid,
        NULL::uuid,
        NULL::uuid,
        '{}'::jsonb,
        '{}'::jsonb,
        'G2',
        'PASS',
        'INVALIDATED'::process_assurance_record_validity
      ) AS allowed
    `;
    expect(historical?.allowed).toBe(true);

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId ?? null,
          gate: 'G2',
          status: 'PASS',
          validity: 'INVALIDATED',
          snapshotSha256: 'd'.repeat(64),
          snapshot: { gate: 'G2' },
          result: {
            gate: 'G2',
            status: 'PASS',
            ruleIds: [],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
      }),
    ).rejects.toThrow(/direct database fabrication of G2 PASS is rejected/i);
  });
});

describe('CS3: single coupon cannot become DEVELOPMENT_REGION', () => {
  it('refuses promotion of the one-coupon observed envelope', async () => {
    const observed = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      isolatedObservedEnvelopeId,
    );
    if (!observed) {
      throw new Error('The observed envelope is required.');
    }
    await expect(
      service.promoteEnvelope(
        quality,
        observed.id,
        { expectedRevision: observed.revision, targetState: 'DEVELOPMENT_REGION' },
        `cs3-single-${uuidv7()}`,
      ),
    ).rejects.toMatchObject({ code: 'GATE_FAILED' });
  });
});

describe('CS3: late process change invalidates G2', () => {
  it('marks a valid envelope INVALIDATED after an explicit late-change command', async () => {
    const observed = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      isolatedObservedEnvelopeId,
    );
    if (!observed) {
      throw new Error('The observed envelope is required.');
    }
    const invalidated = await store.invalidateProcessEnvelope({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      envelopeId: observed.id,
      reason: 'Synthetic late equipment change',
      actorPersonId: quality.personId,
      actorSessionId: quality.sessionId ?? '',
    });
    expect(invalidated.validity).toBe('INVALIDATED');
    expect(invalidated.productionReleaseState).toBe('NOT_AUTHORIZED');
  });
});

describe('CS3: no inferred numeric limits are stored', () => {
  it('keeps process parameters and empirical bounds NULL/TBD', async () => {
    const config = await store.findProcessConfiguration(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_CONFIGURATION_ID,
    );
    const observed = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_ENVELOPE_DEVELOPMENT_ID,
    );
    if (!config || !observed) {
      throw new Error('CS3 process configuration and development envelope are required.');
    }
    expect(config.parameters.every((parameter) => parameter.value === null)).toBe(true);
    expect(config.parameters.every((parameter) => parameter.inferred === false)).toBe(true);
    expect(observed.empiricalBounds.every((bound) => bound.value === null)).toBe(true);
    expect(observed.productionReleaseState).toBe('NOT_AUTHORIZED');
  });
});

describe('CS3: immutable history refuses coupon mutation', () => {
  it('rejects a direct coupon update', async () => {
    await expect(
      prisma.coupon.update({
        where: { id: SYNTHETIC_COUPON_IDS.OBSERVED },
        data: { substrateNote: 'rewritten' },
      }),
    ).rejects.toThrow(/immutable/i);
  });
});

describe('CS3: envelope JSON bindings are enforced at transaction commit', () => {
  it('rejects a test result whose coupon is not linked to the envelope', async () => {
    const envelopeId = uuidv7();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.processEnvelope.create({
          data: {
            id: envelopeId,
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            projectId: SYNTHETIC_PROJECT_ID,
            pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
            displayKey: `DIRECT-ENV-${envelopeId}`,
            materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
            materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
            equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
            processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
            runId: SYNTHETIC_RUN_RECORD_ID,
            state: 'OBSERVED_POINT',
            testResultIds: [SYNTHETIC_TEST_RESULT_IDS.DEVELOPMENT_A],
            scope: 'Direct SQL binding rejection fixture.',
            empiricalBounds: [],
            responses: [],
            identifiedGaps: [],
            allowedUse: 'Binding test only.',
            snapshotSha256: 'd'.repeat(64),
            createdByPersonId: quality.personId,
            createdSessionId: quality.sessionId ?? '',
          },
        });
        await transaction.processEnvelopeCoupon.create({
          data: {
            id: uuidv7(),
            organizationId: SYNTHETIC_ORGANIZATION_ID,
            projectId: SYNTHETIC_PROJECT_ID,
            pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
            envelopeId,
            couponId: SYNTHETIC_COUPON_IDS.OBSERVED,
          },
        });
      }),
    ).rejects.toThrow(/exact linked coupons, run, pilot, and material identity/i);
  });
});

describe('CS3: transfer VERIFIED evidence must resolve to a live source', () => {
  it('rejects a fabricated source record at the database boundary', async () => {
    const seeded = await prisma.transferAssessment.findUnique({
      where: { id: SYNTHETIC_TRANSFER_ASSESSMENT_ID },
    });
    if (!seeded) {
      throw new Error('The seeded transfer assessment is required.');
    }
    const id = uuidv7();
    await expect(
      prisma.transferAssessment.create({
        data: {
          id,
          organizationId: seeded.organizationId,
          projectId: seeded.projectId,
          pilotId: seeded.pilotId,
          displayKey: `DIRECT-XFR-${id}`,
          referenceMaterialIdentityId: seeded.referenceMaterialIdentityId,
          referenceMaterialIdentityKey: seeded.referenceMaterialIdentityKey,
          referenceIdentityRevision: seeded.referenceIdentityRevision,
          candidateMaterialIdentityId: seeded.candidateMaterialIdentityId,
          candidateMaterialIdentityKey: seeded.candidateMaterialIdentityKey,
          candidateIdentityRevision: seeded.candidateIdentityRevision,
          domainComparisons: [],
          assumptions: [],
          evidence: [
            {
              domain: 'CHEMISTRY',
              side: 'REFERENCE',
              evidenceType: 'MEASURED',
              pinKind: 'SYNTHETIC_IDENTITY',
              validity: 'VERIFIED',
              methodFamily: 'CHEMISTRY_ICP',
              sourceRecordType: 'CHARACTERIZATION_RESULT',
              sourceRecordId: uuidv7(),
              title: 'Fabricated record',
              quotedTitle: false,
            },
          ],
          conclusion: 'DEVELOPMENT_REQUIRED',
          generatedNarrative: 'Synthetic direct-write evidence binding test.',
          quotedEvidenceTitles: [],
          snapshotSha256: 'e'.repeat(64),
          createdByPersonId: quality.personId,
          createdSessionId: quality.sessionId ?? '',
        },
      }),
    ).rejects.toThrow(/transfer identity revisions are inconsistent/i);
  });
});

describe('CS3: test evidence requires independent human review', () => {
  it('stores seeded tests with an approval and rejects direct VERIFIED insertion', async () => {
    const seeded = await store.findTestResult(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_TEST_RESULT_IDS.DEVELOPMENT_A,
    );
    if (!seeded) {
      throw new Error('The seeded test result is required.');
    }
    expect(seeded.validity).toBe('VERIFIED');
    expect(seeded.approvalEventId).not.toBeNull();
    await expect(
      prisma.testResult.create({
        data: {
          id: uuidv7(),
          organizationId: seeded.organizationId,
          projectId: seeded.projectId,
          pilotId: seeded.pilotId,
          couponId: seeded.couponId,
          materialIdentityId: seeded.materialIdentityId,
          materialIdentityKey: seeded.materialIdentityKey,
          displayKey: `DIRECT-${uuidv7()}`,
          methodKey: seeded.methodKey,
          evidenceType: seeded.evidenceType,
          pinKind: seeded.pinKind,
          validity: 'VERIFIED',
          response: seeded.response,
          measuredValue: null,
          unit: null,
          source: 'TBD',
          inferred: false,
          contentSha256: 'c'.repeat(64),
          createdByPersonId: quality.personId,
          createdSessionId: quality.sessionId ?? '',
        },
      }),
    ).rejects.toThrow(/must begin PENDING_REVIEW/i);
  });
});

describe('CS3: unknown bounds fail G2 and block transfer export without approval', () => {
  it('fails G2 on NULL/TBD bounds and refuses an unapproved transfer export', async () => {
    const envelope = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      isolatedDevelopmentEnvelopeId,
    );
    const transfer = await store.findTransferAssessment(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
    );
    if (!envelope || !transfer) {
      throw new Error('The development envelope and transfer are required.');
    }
    const evaluated = await service.evaluateG2(
      quality,
      {
        envelopeId: envelope.id,
        expectedRevision: envelope.revision,
        targetState: 'DEVELOPMENT_REGION',
        persistGaps: true,
      },
      `cs3-tbd-g2-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('FAIL');
    expect(evaluated.evaluation?.gaps.some((gap) => gap.code === 'G2_BOUNDS_MISSING')).toBe(true);
    await expect(
      service.issueTransferExport(
        quality,
        transfer.id,
        { expectedRevision: transfer.revision },
        `cs3-unapproved-transfer-${uuidv7()}`,
      ),
    ).rejects.toMatchObject({ code: 'ARTIFACT_NOT_ELIGIBLE' });
  });
});

describe('CS3: transfer screening is not represented as G2', () => {
  it('persists its own deterministic result without creating a gate-evaluation row', async () => {
    const transfer = await store.findTransferAssessment(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_TRANSFER_ASSESSMENT_ID,
    );
    if (!transfer) {
      throw new Error('The seeded transfer assessment is required.');
    }
    const before = await prisma.processAssuranceGateEvaluation.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
    });
    const evaluated = await service.evaluateTransfer(
      quality,
      transfer.id,
      { expectedRevision: transfer.revision, persistGaps: true },
      `cs3-transfer-screening-${uuidv7()}`,
    );
    const after = await prisma.processAssuranceGateEvaluation.count({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
    });
    expect(evaluated.evaluation?.conclusion).toBe('DEVELOPMENT_REQUIRED');
    expect(evaluated.authorityStrip.authority).toBe('TRANSFER_SCREENING');
    expect(after).toBe(before);
  });
});

describe('CS3: late coupon evidence invalidates the dependent envelope and G2', () => {
  it('invalidates the development envelope when a new result arrives on a linked coupon', async () => {
    const seedEnvelopeBefore = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_ENVELOPE_DEVELOPMENT_ID,
    );
    const created = await service.createTestResult(
      quality,
      {
        couponId: isolatedDevelopmentCouponAId,
        displayKey: `SYN-LATE-${uuidv7()}`,
        methodKey: 'SYN-LATE-METHOD',
        evidenceType: 'MEASURED',
        pinKind: 'SYNTHETIC_IDENTITY',
        response: 'Late synthetic evidence; numeric values remain TBD.',
        measuredValue: null,
        unit: null,
        source: 'TBD',
      },
      `cs3-late-test-${uuidv7()}`,
    );
    expect(created.validity).toBe('PENDING_REVIEW');
    const envelope = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      isolatedDevelopmentEnvelopeId,
    );
    const latestG2 = await store.findLatestG2ForEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      isolatedDevelopmentEnvelopeId,
    );
    const seedEnvelopeAfter = await store.findProcessEnvelope(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_ENVELOPE_DEVELOPMENT_ID,
    );
    expect(envelope?.state).toBe('INVALIDATED');
    expect(envelope?.validity).toBe('INVALIDATED');
    expect(latestG2?.validity).toBe('INVALIDATED');
    expect(seedEnvelopeAfter?.state).toBe(seedEnvelopeBefore?.state);
    expect(seedEnvelopeAfter?.validity).toBe(seedEnvelopeBefore?.validity);
  });
});

describe('CS3: versioned configurations cannot be rewritten in place', () => {
  it('rejects direct process-configuration mutation', async () => {
    await expect(
      prisma.processConfiguration.update({
        where: { id: SYNTHETIC_PROCESS_CONFIGURATION_ID },
        data: { displayKey: 'REWRITTEN' },
      }),
    ).rejects.toThrow(/immutable/i);
  });

  it('rejects grounded parameters without explicit same-identity provenance', async () => {
    const id = uuidv7();
    await expect(
      prisma.processConfiguration.create({
        data: {
          id,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
          materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
          materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
          displayKey: `DIRECT-PROC-${id}`,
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
          contentSha256: 'f'.repeat(64),
          createdByPersonId: quality.personId,
          createdSessionId: quality.sessionId ?? '',
        },
      }),
    ).rejects.toThrow(/explicit same-identity provenance/i);
  });
});
