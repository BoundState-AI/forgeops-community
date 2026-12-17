// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash } from 'node:crypto';

import {
  SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
  SYNTHETIC_FIXTURE_MANIFEST_ID,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { PrismaProcessAssuranceStore } from '../../src/process-assurance/prisma-process-assurance.store';
import { AuditService } from '../../src/audit/audit.service';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let prisma: PrismaService;
let store: PrismaProcessAssuranceStore;

const TEST_SESSION_IDS = {
  QUALITY_PUBLISHER: '0190f000-0000-7000-8000-00000000c501',
  ENGINEER_REVIEWER: '0190f000-0000-7000-8000-00000000c502',
  MANUFACTURING_REVIEWER: '0190f000-0000-7000-8000-00000000c503',
} as const;

const BASE_G1_DOMAINS = ['SAMPLING', 'CHEMISTRY', 'PSD_RAW', 'EXPOSURE_CUSTODY'] as const;
const CANDIDATE_G1_DOMAINS = [
  ...BASE_G1_DOMAINS,
  'MORPHOLOGY',
  'DENSITY_FLOW',
  'INTERSTITIAL_SURFACE_MOISTURE',
  'PACKAGING',
] as const;

function verifiedG1Evidence(domain: string, index: number, evidenceType = 'MEASURED') {
  return {
    domain,
    evidenceType,
    pinKind: 'PUBLIC_SPEC',
    validity: 'VERIFIED',
    dataClassification: 'SYNTHETIC',
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    methodId: `SYN-METHOD-${domain}-${String(index + 1)}`,
    instrumentId: `SYN-INST-${String(index + 1)}`,
    laboratoryId: 'SYN-LAB-01',
    rawAssetSha256: (index + 1).toString(16).repeat(64),
    reviewerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    realWorldAuthority: false,
  };
}

function candidateG1Snapshot(
  evidence: ReturnType<typeof verifiedG1Evidence>[],
  isNewProduct = false,
) {
  return {
    gate: 'G1',
    targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    criticality: 'DEVELOPMENT',
    isCandidate: true,
    isNewProduct,
    designation: '4330',
    intendedEvidenceUse: 'DEVELOPMENT',
    supplierManufacturingChange: {
      supplierChanged: false,
      manufacturingRouteChanged: false,
    },
    invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
    dataClassification: 'SYNTHETIC',
    governingSpecRevision: 'ISSUE_UNVERIFIED',
    requestedDisposition: 'NONE',
    requirementsBaselinePresent: true,
    technicalApproverPresent: true,
    evidence,
  };
}

const g1PassResult = {
  gate: 'G1',
  status: 'PASS',
  ruleIds: ['all-4330-candidate-lots'],
  gaps: [],
  productionReleaseState: 'NOT_AUTHORIZED',
};

function g1PassEvaluationData(
  id: string,
  snapshotSha256: string,
  snapshot: ReturnType<typeof candidateG1Snapshot>,
) {
  return {
    id,
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    matrixId: SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
    matrixVersion: 2,
    manifestId: SYNTHETIC_FIXTURE_MANIFEST_ID,
    evaluatorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
    evaluatorSessionId: TEST_SESSION_IDS.QUALITY_PUBLISHER,
    gate: 'G1' as const,
    status: 'PASS' as const,
    snapshotSha256,
    snapshot,
    result: g1PassResult,
  };
}

beforeAll(async () => {
  prisma = new PrismaService();
  await Promise.all(
    [
      {
        sessionId: TEST_SESSION_IDS.ENGINEER_REVIEWER,
        person: SYNTHETIC_ROLE_PEOPLE.ENGINEER,
      },
      {
        sessionId: TEST_SESSION_IDS.MANUFACTURING_REVIEWER,
        person: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER,
      },
      {
        sessionId: TEST_SESSION_IDS.QUALITY_PUBLISHER,
        person: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER,
      },
    ].map(({ sessionId, person }) =>
      prisma.authSession.upsert({
        where: { id: sessionId },
        create: {
          id: sessionId,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          personId: person.personId,
          identityId: person.identityId,
          tokenHash: createHash('sha256')
            .update(`cs0-integration-session:${sessionId}`)
            .digest('hex'),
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
  store = new PrismaProcessAssuranceStore(
    prisma,
    new AuditService(
      () => new Date(),
      () => '0190f000-0000-7000-8000-0000000000d0',
    ),
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('CS0: seeded contract persists identities without powder genealogy', () => {
  it('stores the four distinct seeded material identities and the feedstock tables', async () => {
    const identities = await store.listMaterialIdentities(SYNTHETIC_ORGANIZATION_ID);
    const seededKeys = [
      SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330M,
      SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330V,
      SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
    ].sort();
    const persistedSeededKeys = identities
      .map((identity) => identity.identityKey)
      .filter((identityKey) => seededKeys.includes(identityKey))
      .sort();

    expect(persistedSeededKeys).toEqual(seededKeys);

    const schema = await prisma.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'feedstock_lots',
          'feedstock_containers',
          'powder_samples',
          'exposure_events',
          'characterization_results'
        )
    `;

    expect(schema.map((row) => row.table_name).sort()).toEqual(
      [
        'characterization_results',
        'exposure_events',
        'feedstock_containers',
        'feedstock_lots',
        'powder_samples',
      ].sort(),
    );
  });

  it('keeps the released Appendix A matrix and technical seat on the seeded pilot', async () => {
    const pilot = await store.findPilot(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    const matrix = await store.findReleasedMatrix(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    );
    const seat = await store.findSeat(
      SYNTHETIC_ORGANIZATION_ID,
      SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      'TECHNICAL',
    );

    expect(pilot?.displayKey).toBe('SYN-PILOT-CS-4340-4330-01');
    expect(matrix?.state).toBe('RELEASED');
    expect(matrix?.id).toBe(SYNTHETIC_APPLICABILITY_MATRIX_V2_ID);
    expect(matrix?.version).toBe(2);
    expect(matrix?.rules.some((rule) => rule.id === 'all-4330-candidate-lots')).toBe(true);
    expect(seat).not.toBeNull();
  });

  it('returns nothing for a foreign organization', async () => {
    await expect(
      store.listMaterialIdentities('0190f000-0000-7000-8000-0000000000ff'),
    ).resolves.toEqual([]);
  });
});

describe('CS0: database rejects unauthorized release and fabricated evaluations', () => {
  it('rejects creating a matrix already RELEASED', async () => {
    await expect(
      prisma.$executeRaw`
        INSERT INTO "process_assurance_applicability_matrices" (
          "process_assurance_applicability_matrix_id",
          "organization_id",
          "pilot_id",
          "version",
          "state",
          "owner_person_id",
          "created_at",
          "updated_at"
        ) VALUES (
          '0190f000-0000-7000-8000-00000000b10d'::uuid,
          ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}::uuid,
          9,
          'RELEASED',
          ${SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId}::uuid,
          NOW(),
          NOW()
        )
      `,
    ).rejects.toThrow(/must be created as DRAFT/);
  });

  it('rejects releasing a draft without two non-owner approvals', async () => {
    await prisma.$executeRaw`
      INSERT INTO "process_assurance_applicability_matrices" (
        "process_assurance_applicability_matrix_id",
        "organization_id",
        "pilot_id",
        "version",
        "state",
        "owner_person_id",
        "created_at",
        "updated_at"
      ) VALUES (
        '0190f000-0000-7000-8000-00000000b11d'::uuid,
        ${SYNTHETIC_ORGANIZATION_ID}::uuid,
        ${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}::uuid,
        8,
        'DRAFT',
        ${SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId}::uuid,
        NOW(),
        NOW()
      )
    `;

    await expect(
      prisma.$executeRaw`
        UPDATE "process_assurance_applicability_matrices"
           SET "state" = 'RELEASED'
         WHERE "process_assurance_applicability_matrix_id" = '0190f000-0000-7000-8000-00000000b11d'::uuid
      `,
    ).rejects.toThrow(/two distinct non-owner approvals/);
  });

  it('rejects a matrix approval without a matching live actor session', async () => {
    const matrixId = '0190f000-0000-7000-8000-00000000b14d';

    await prisma.processAssuranceApplicabilityMatrix.create({
      data: {
        id: matrixId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        version: 10,
        state: 'DRAFT',
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      },
    });

    await expect(
      prisma.approvalEvent.create({
        data: {
          id: '0190f000-0000-7000-8000-00000000b15d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          actorSessionId: null,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: 1,
          decision: 'APPROVE',
        },
      }),
    ).rejects.toThrow(/authenticated actor session/);

    await expect(
      prisma.approvalEvent.create({
        data: {
          id: '0190f000-0000-7000-8000-00000000b16d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          actorSessionId: SYNTHETIC_PROCESS_ASSURANCE_SESSION_IDS.MANUFACTURING_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: 1,
          decision: 'APPROVE',
        },
      }),
    ).rejects.toThrow(/authenticated actor session/);
  });

  it('invalidates approvals when draft rule contents change', async () => {
    const matrixId = '0190f000-0000-7000-8000-00000000b17d';
    const ruleId = '0190f000-0000-7000-8000-00000000b18d';

    await prisma.processAssuranceApplicabilityMatrix.create({
      data: {
        id: matrixId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        version: 11,
        state: 'DRAFT',
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      },
    });
    await prisma.processAssuranceApplicabilityRule.create({
      data: {
        id: ruleId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        matrixId,
        ruleKey: 'reviewed-rule',
        sortOrder: 1,
        predicates: {
          identityKey: null,
          designation: null,
          isCandidate: null,
          isNewProduct: null,
          criticality: null,
          intendedEvidenceUse: null,
          supplierManufacturingChange: null,
          invokedRequirements: null,
        },
        requiredDomains: ['CHEMISTRY', 'SAMPLING'],
        permittedEvidenceTypes: ['MEASURED'],
        defaultAction: 'REQUIRE',
      },
    });

    const reviewed = await prisma.processAssuranceApplicabilityMatrix.findUniqueOrThrow({
      where: { id: matrixId },
    });

    await prisma.approvalEvent.createMany({
      data: [
        {
          id: '0190f000-0000-7000-8000-00000000b19d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.ENGINEER_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: reviewed.reviewRevision,
          decision: 'APPROVE',
        },
        {
          id: '0190f000-0000-7000-8000-00000000b20d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.MANUFACTURING_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: reviewed.reviewRevision,
          decision: 'APPROVE',
        },
      ],
    });

    await prisma.processAssuranceApplicabilityRule.update({
      where: { id: ruleId },
      data: { requiredDomains: ['CHEMISTRY'] },
    });
    const changed = await prisma.processAssuranceApplicabilityMatrix.findUniqueOrThrow({
      where: { id: matrixId },
    });

    expect(changed.reviewRevision).toBeGreaterThan(reviewed.reviewRevision);
    await expect(
      prisma.processAssuranceApplicabilityMatrix.update({
        where: { id: matrixId },
        data: {
          state: 'RELEASED',
          firstReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          secondReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
          publishedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/two distinct non-owner approvals/);
  });

  it('rejects mutating rules on the released matrix', async () => {
    await expect(
      prisma.$executeRaw`
        INSERT INTO "process_assurance_applicability_rules" (
          "process_assurance_applicability_rule_id",
          "organization_id",
          "matrix_id",
          "rule_key",
          "sort_order",
          "predicates",
          "required_domains",
          "permitted_evidence_types",
          "default_action"
        ) VALUES (
          '0190f000-0000-7000-8000-00000000b12d'::uuid,
          ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${SYNTHETIC_APPLICABILITY_MATRIX_V2_ID}::uuid,
          'forged-empty',
          99,
          '{}'::jsonb,
          '[]'::jsonb,
          '["MEASURED"]'::jsonb,
          'REQUIRE'
        )
      `,
    ).rejects.toThrow(/immutable|require_domains|required_domains/);
  });

  it('rejects a fabricated G1 PASS with empty evidence', async () => {
    await expect(
      prisma.$executeRaw`
        INSERT INTO "process_assurance_gate_evaluations" (
          "process_assurance_gate_evaluation_id",
          "organization_id",
          "pilot_id",
          "matrix_id",
          "matrix_version",
          "manifest_id",
          "evaluator_person_id",
          "evaluator_session_id",
          "gate",
          "status",
          "snapshot_sha256",
          "snapshot",
          "result"
        ) VALUES (
          '0190f000-0000-7000-8000-00000000b13d'::uuid,
          ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}::uuid,
          ${SYNTHETIC_APPLICABILITY_MATRIX_V2_ID}::uuid,
          2,
          ${SYNTHETIC_FIXTURE_MANIFEST_ID}::uuid,
          ${SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId}::uuid,
          ${TEST_SESSION_IDS.QUALITY_PUBLISHER}::uuid,
          'G1',
          'PASS',
          '0000000000000000000000000000000000000000000000000000000000000000',
          '{"evidence":[]}'::jsonb,
          '{"gate":"G1","status":"PASS"}'::jsonb
        )
      `,
    ).rejects.toThrow(/evidence|G1 evaluation|backed_by_records/);
  });

  it('rejects a fabricated G1 PASS with a non-empty but malformed evidence item', async () => {
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: '0190f000-0000-7000-8000-00000000b31d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          matrixId: SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
          matrixVersion: 2,
          manifestId: SYNTHETIC_FIXTURE_MANIFEST_ID,
          evaluatorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
          evaluatorSessionId: TEST_SESSION_IDS.QUALITY_PUBLISHER,
          gate: 'G1',
          status: 'PASS',
          snapshotSha256: '3'.repeat(64),
          snapshot: {
            gate: 'G1',
            targetMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
            evidenceMaterialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
            criticality: 'DEVELOPMENT',
            intendedEvidenceUse: 'DEVELOPMENT',
            supplierManufacturingChange: {
              supplierChanged: false,
              manufacturingRouteChanged: false,
            },
            invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
            dataClassification: 'SYNTHETIC',
            evidence: [{}],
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
    ).rejects.toThrow(/pa_evaluations_g1_pass_payload_well_formed|check constraint/i);
  });

  it('rejects complete candidate evidence when one authorizing type is LITERATURE', async () => {
    const evidence = CANDIDATE_G1_DOMAINS.map((domain, index) =>
      verifiedG1Evidence(domain, index, domain === 'PACKAGING' ? 'LITERATURE' : 'MEASURED'),
    );

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: g1PassEvaluationData(
          '0190f000-0000-7000-8000-00000000b32d',
          '4'.repeat(64),
          candidateG1Snapshot(evidence),
        ),
      }),
    ).rejects.toThrow(/pa_evaluations_g1_pass_payload_well_formed|check constraint/i);
  });

  it('rejects MEASURED candidate evidence missing one required domain', async () => {
    const evidence = CANDIDATE_G1_DOMAINS.filter((domain) => domain !== 'PACKAGING').map(
      (domain, index) => verifiedG1Evidence(domain, index),
    );

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: g1PassEvaluationData(
          '0190f000-0000-7000-8000-00000000b33d',
          '5'.repeat(64),
          candidateG1Snapshot(evidence),
        ),
      }),
    ).rejects.toThrow(/pa_evaluations_g1_pass_payload_well_formed|check constraint/i);
  });

  it('rejects a new-product PASS without its additive evidence domains', async () => {
    const evidence = CANDIDATE_G1_DOMAINS.map((domain, index) => verifiedG1Evidence(domain, index));

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: g1PassEvaluationData(
          '0190f000-0000-7000-8000-00000000b34d',
          '6'.repeat(64),
          candidateG1Snapshot(evidence, true),
        ),
      }),
    ).rejects.toThrow(/pa_evaluations_g1_pass_payload_well_formed|check constraint/i);
  });

  it('rejects forbidden authorizing evidence through direct SQL', async () => {
    const evidence = CANDIDATE_G1_DOMAINS.map((domain, index) =>
      verifiedG1Evidence(domain, index, domain === 'PACKAGING' ? 'LITERATURE' : 'MEASURED'),
    );
    const snapshot = candidateG1Snapshot(evidence);

    await expect(
      prisma.$executeRaw`
        INSERT INTO "process_assurance_gate_evaluations" (
          "process_assurance_gate_evaluation_id",
          "organization_id",
          "pilot_id",
          "matrix_id",
          "matrix_version",
          "manifest_id",
          "evaluator_person_id",
          "evaluator_session_id",
          "gate",
          "status",
          "snapshot_sha256",
          "snapshot",
          "result"
        ) VALUES (
          '0190f000-0000-7000-8000-00000000b35d'::uuid,
          ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}::uuid,
          ${SYNTHETIC_APPLICABILITY_MATRIX_V2_ID}::uuid,
          2,
          ${SYNTHETIC_FIXTURE_MANIFEST_ID}::uuid,
          ${SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId}::uuid,
          ${TEST_SESSION_IDS.QUALITY_PUBLISHER}::uuid,
          'G1',
          'PASS',
          ${'7'.repeat(64)},
          ${JSON.stringify(snapshot)}::jsonb,
          ${JSON.stringify(g1PassResult)}::jsonb
        )
      `,
    ).rejects.toThrow(/pa_evaluations_g1_pass_payload_well_formed|check constraint/i);
  });

  it('requires an authenticated evaluator session for a G1 evaluation', async () => {
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: '0190f000-0000-7000-8000-00000000b21d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          matrixId: SYNTHETIC_APPLICABILITY_MATRIX_V2_ID,
          matrixVersion: 2,
          manifestId: SYNTHETIC_FIXTURE_MANIFEST_ID,
          evaluatorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
          evaluatorSessionId: null,
          gate: 'G1',
          status: 'PASS',
          snapshotSha256: '1'.repeat(64),
          snapshot: { evidence: [{}] },
          result: { gate: 'G1', status: 'PASS' },
        },
      }),
    ).rejects.toThrow(/authenticated evaluator/);
  });

  it('rejects in-place fixture-manifest mutation', async () => {
    await expect(
      prisma.processAssuranceFixtureManifestRevision.update({
        where: { id: SYNTHETIC_FIXTURE_MANIFEST_ID },
        data: { contentSha256: 'f'.repeat(64) },
      }),
    ).rejects.toThrow(/Fixture manifest revisions are immutable/);
  });

  it('supersedes the prior release, rejects stale lineage, and freezes release metadata', async () => {
    const pilotId = '0190f000-0000-7000-8000-00000000b40d';
    const manifestId = '0190f000-0000-7000-8000-00000000b45d';
    const baselineMatrixId = '0190f000-0000-7000-8000-00000000b41d';
    const matrixId = '0190f000-0000-7000-8000-00000000b22d';
    const ruleId = '0190f000-0000-7000-8000-00000000b23d';

    // Exercise supersession on a dedicated pilot so this shared integration
    // database retains the seeded revision-2 matrix for later CS slices.
    await prisma.processAssurancePilot.create({
      data: {
        id: pilotId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        displayKey: 'SYN-PILOT-CS0-SUPERSESSION-01',
        dataClassification: 'SYNTHETIC',
        retentionMethod: 'synthetic-test-retention',
      },
    });
    await prisma.processAssuranceFixtureManifestRevision.create({
      data: {
        id: manifestId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId,
        version: 1,
        format: 'forgeops.process-assurance-fixture/v1',
        contentSha256: 'b'.repeat(64),
        pins: [],
      },
    });
    await prisma.processAssurancePilot.update({
      where: { id: pilotId },
      data: { currentManifestId: manifestId },
    });
    await prisma.processAssuranceApplicabilityMatrix.create({
      data: {
        id: baselineMatrixId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId,
        version: 11,
        state: 'DRAFT',
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      },
    });
    await prisma.processAssuranceApplicabilityRule.create({
      data: {
        id: '0190f000-0000-7000-8000-00000000b42d',
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        matrixId: baselineMatrixId,
        ruleKey: 'supersession-baseline-rule',
        sortOrder: 1,
        predicates: {
          identityKey: null,
          designation: null,
          isCandidate: null,
          isNewProduct: null,
          criticality: null,
          intendedEvidenceUse: null,
          supplierManufacturingChange: null,
          invokedRequirements: null,
        },
        requiredDomains: ['CHEMISTRY'],
        permittedEvidenceTypes: ['MEASURED'],
        defaultAction: 'REQUIRE',
      },
    });
    const baselineDraft = await prisma.processAssuranceApplicabilityMatrix.findUniqueOrThrow({
      where: { id: baselineMatrixId },
    });
    await prisma.approvalEvent.createMany({
      data: [
        {
          id: '0190f000-0000-7000-8000-00000000b43d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.ENGINEER_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: baselineMatrixId,
          targetRevision: baselineDraft.reviewRevision,
          decision: 'APPROVE',
        },
        {
          id: '0190f000-0000-7000-8000-00000000b44d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.MANUFACTURING_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: baselineMatrixId,
          targetRevision: baselineDraft.reviewRevision,
          decision: 'APPROVE',
        },
      ],
    });
    await prisma.processAssuranceApplicabilityMatrix.update({
      where: { id: baselineMatrixId },
      data: {
        state: 'RELEASED',
        firstReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        secondReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
        publishedAt: new Date(),
      },
    });

    await prisma.processAssuranceApplicabilityMatrix.create({
      data: {
        id: matrixId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId,
        version: 12,
        state: 'DRAFT',
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      },
    });
    await prisma.processAssuranceApplicabilityRule.create({
      data: {
        id: ruleId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        matrixId,
        ruleKey: 'supersession-rule',
        sortOrder: 1,
        predicates: {
          identityKey: null,
          designation: null,
          isCandidate: null,
          isNewProduct: null,
          criticality: null,
          intendedEvidenceUse: null,
          supplierManufacturingChange: null,
          invokedRequirements: null,
        },
        requiredDomains: ['CHEMISTRY'],
        permittedEvidenceTypes: ['MEASURED'],
        defaultAction: 'REQUIRE',
      },
    });
    const draft = await prisma.processAssuranceApplicabilityMatrix.findUniqueOrThrow({
      where: { id: matrixId },
    });
    await prisma.approvalEvent.createMany({
      data: [
        {
          id: '0190f000-0000-7000-8000-00000000b24d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.ENGINEER_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: draft.reviewRevision,
          decision: 'APPROVE',
        },
        {
          id: '0190f000-0000-7000-8000-00000000b25d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.MANUFACTURING_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: draft.reviewRevision,
          decision: 'APPROVE',
        },
      ],
    });
    await store.publishMatrix({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      pilotId,
      matrixId,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      actorSessionId: TEST_SESSION_IDS.QUALITY_PUBLISHER,
      firstReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      secondReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
      publishedAt: new Date(),
    });

    const [previous, replacement, releasedCount] = await Promise.all([
      prisma.processAssuranceApplicabilityMatrix.findUniqueOrThrow({
        where: { id: baselineMatrixId },
      }),
      prisma.processAssuranceApplicabilityMatrix.findUniqueOrThrow({ where: { id: matrixId } }),
      prisma.processAssuranceApplicabilityMatrix.count({
        where: {
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId,
          state: 'RELEASED',
        },
      }),
    ]);

    expect(previous.state).toBe('SUPERSEDED');
    expect(replacement.state).toBe('RELEASED');
    expect(releasedCount).toBe(1);

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: '0190f000-0000-7000-8000-00000000b26d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId,
          matrixId: baselineMatrixId,
          matrixVersion: 11,
          manifestId,
          evaluatorPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
          evaluatorSessionId: TEST_SESSION_IDS.QUALITY_PUBLISHER,
          gate: 'G1',
          status: 'FAIL',
          snapshotSha256: '2'.repeat(64),
          snapshot: { evidence: [] },
          result: {
            gate: 'G1',
            status: 'FAIL',
            ruleIds: [],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
      }),
    ).rejects.toThrow(/cite the current released matrix for its pilot/);

    await expect(
      prisma.processAssuranceApplicabilityMatrix.update({
        where: { id: matrixId },
        data: {
          state: 'SUPERSEDED',
          version: 99,
          ownerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        },
      }),
    ).rejects.toThrow(/immutable/);
  });

  it('rejects a second released matrix for the same pilot at the database boundary', async () => {
    const matrixId = '0190f000-0000-7000-8000-00000000b27d';

    await prisma.processAssuranceApplicabilityMatrix.create({
      data: {
        id: matrixId,
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        version: 13,
        state: 'DRAFT',
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
      },
    });
    await prisma.processAssuranceApplicabilityRule.create({
      data: {
        id: '0190f000-0000-7000-8000-00000000b28d',
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        matrixId,
        ruleKey: 'single-release-rule',
        sortOrder: 1,
        predicates: {
          identityKey: null,
          designation: null,
          isCandidate: null,
          isNewProduct: null,
          criticality: null,
          intendedEvidenceUse: null,
          supplierManufacturingChange: null,
          invokedRequirements: null,
        },
        requiredDomains: ['CHEMISTRY'],
        permittedEvidenceTypes: ['MEASURED'],
        defaultAction: 'REQUIRE',
      },
    });
    const draft = await prisma.processAssuranceApplicabilityMatrix.findUniqueOrThrow({
      where: { id: matrixId },
    });
    await prisma.approvalEvent.createMany({
      data: [
        {
          id: '0190f000-0000-7000-8000-00000000b29d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.ENGINEER_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: draft.reviewRevision,
          decision: 'APPROVE',
        },
        {
          id: '0190f000-0000-7000-8000-00000000b30d',
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
          actorSessionId: TEST_SESSION_IDS.MANUFACTURING_REVIEWER,
          targetType: 'ProcessAssuranceApplicabilityMatrix',
          targetId: matrixId,
          targetRevision: draft.reviewRevision,
          decision: 'APPROVE',
        },
      ],
    });

    await expect(
      prisma.processAssuranceApplicabilityMatrix.update({
        where: { id: matrixId },
        data: {
          state: 'RELEASED',
          firstReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
          secondReviewerPersonId: SYNTHETIC_ROLE_PEOPLE.MANUFACTURING_ENGINEER.personId,
          publishedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/unique|pa_matrices_one_released_per_pilot_key/i);
  });

  it('does not resolve an evaluation under a different pilot', async () => {
    await expect(
      store.findEvaluation(
        SYNTHETIC_ORGANIZATION_ID,
        '0190f000-0000-7000-8000-00000000beef',
        '0190f000-0000-7000-8000-00000000b13d',
      ),
    ).resolves.toBeNull();
  });
});
