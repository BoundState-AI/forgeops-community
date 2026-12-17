// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash } from 'node:crypto';

import {
  READINESS_CATEGORIES,
  READINESS_EVIDENCE_RECORD_KINDS,
  QUALIFICATION_EVIDENCE_RECORD_KINDS,
  SYNTHETIC_COUPON_IDS,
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
  canonicalizeJson,
  type AuthenticatedPrincipal,
  type AuthoritySeatKey,
  type CreateQualificationPackageRequest,
  type QualificationBinding,
  type QualificationEvidenceLinkInput,
  type QualificationRequirementInput,
  type ReadinessBinding,
  type ReadinessItemDefinition,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaEvidenceStore } from '../../src/evidence/prisma-evidence.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { FeedstockService } from '../../src/process-assurance/feedstock.service';
import { PrismaProcessAssuranceStore } from '../../src/process-assurance/prisma-process-assurance.store';
import { PrismaQualificationStore } from '../../src/process-assurance/prisma-qualification.store';
import { PrismaReadinessStore } from '../../src/process-assurance/prisma-readiness.store';
import { ProcessAssuranceService } from '../../src/process-assurance/process-assurance.service';
import { ProcessEvidenceService } from '../../src/process-assurance/process-evidence.service';
import { QualificationService } from '../../src/process-assurance/qualification.service';
import { ReadinessService } from '../../src/process-assurance/readiness.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { createIsolatedCompleteProcessFixture } from './process-assurance-feedstock.fixture';

const principal = (
  role: 'ENGINEER' | 'MANUFACTURING_ENGINEER' | 'QUALITY_ENGINEER',
  sessionId: string,
): AuthenticatedPrincipal => ({
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE[role].personId,
  sessionId,
  displayName: SYNTHETIC_ROLE_PEOPLE[role].displayName,
  email: SYNTHETIC_ROLE_PEOPLE[role].email,
  roleKeys: [role],
  expiresAt: '2030-01-01T00:00:00.000Z',
});

const TEST_SESSION_IDS = {
  engineer: uuidv7(),
  manufacturing: uuidv7(),
  quality: uuidv7(),
} as const;

const engineer = principal('ENGINEER', TEST_SESSION_IDS.engineer);
const processCreator = principal('MANUFACTURING_ENGINEER', TEST_SESSION_IDS.manufacturing);
const quality = principal('QUALITY_ENGINEER', TEST_SESSION_IDS.quality);
const processApprover = processCreator;

const categoryOwner: Record<(typeof READINESS_CATEGORIES)[number], AuthoritySeatKey> = {
  MATERIAL: 'MATERIALS',
  EQUIPMENT: 'PROCESS',
  PROCEDURE: 'TECHNICAL',
  PREPARATION: 'PROCESS',
  PERSONNEL: 'QUALITY',
  EVIDENCE: 'QUALITY',
  CONDITIONS: 'SAFETY',
};

let prisma: PrismaService;
let processStore: PrismaProcessAssuranceStore;
let evidenceStore: PrismaEvidenceStore;
let readiness: ReadinessService;
let processEvidence: ProcessEvidenceService;
let feedstock: FeedstockService;
let processAssurance: ProcessAssuranceService;
let qualification: QualificationService;
let requirementId: string;
let baselineRevisionId: string;
const disposableMaterialIdentityIds: string[] = [];

type UpstreamFixture = {
  binding: QualificationBinding;
  envelopeId: string;
  envelopeRevision: number;
  envelopeSnapshotSha256: string;
};

let upstreamFixture: UpstreamFixture | null = null;

beforeAll(async () => {
  prisma = new PrismaService();
  await Promise.all(
    [engineer, processCreator, quality].map(async (actor) => {
      if (!actor.sessionId) throw new Error('The CS5 test actor requires a session id.');
      const identity = await prisma.authIdentity.findFirstOrThrow({
        where: {
          organizationId: actor.organizationId,
          personId: actor.personId,
        },
        select: { id: true },
      });
      await prisma.authSession.create({
        data: {
          id: actor.sessionId,
          organizationId: actor.organizationId,
          personId: actor.personId,
          identityId: identity.id,
          tokenHash: createHash('sha256')
            .update(`cs5-integration-session:${actor.sessionId}`)
            .digest('hex'),
          expiresAt: new Date(actor.expiresAt),
          revokedAt: null,
        },
      });
    }),
  );
  const audit = new AuditService(() => new Date(), uuidv7);
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const programs = new ProgramsService(new PrismaProgramsStore(prisma), policy);
  processStore = new PrismaProcessAssuranceStore(prisma, audit);
  evidenceStore = new PrismaEvidenceStore(prisma, audit);
  feedstock = new FeedstockService(processStore, policy, programs);
  processEvidence = new ProcessEvidenceService(processStore, policy, programs);
  readiness = new ReadinessService(
    new PrismaReadinessStore(prisma, audit),
    processStore,
    evidenceStore,
    policy,
    programs,
  );
  processAssurance = new ProcessAssuranceService(
    processStore,
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    programs,
  );
  qualification = new QualificationService(
    new PrismaQualificationStore(prisma, audit),
    processStore,
    new PrismaReadinessStore(prisma, audit),
    evidenceStore,
    policy,
    programs,
  );
  const requirement = await prisma.sourceRequirement.findFirst({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
  });
  if (!requirement) throw new Error('A seeded synthetic requirement is required for CS5 evidence.');
  requirementId = requirement.id;
  const baseline = await prisma.documentRevision.findFirst({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID, state: 'RELEASED' },
    orderBy: { releasedAt: 'desc' },
  });
  if (!baseline) {
    throw new Error('A released DocumentRevision is required for CS5 G0 integration.');
  }
  baselineRevisionId = baseline.id;
  // Every G4 case needs the same governed G0-G3 fixture. Finish this shared
  // prerequisite in setup: lazily constructing it inside the first case lets
  // timed-out asynchronous work overlap a second uncached construction. Keep
  // the existing hook/test deadlines and every gate assertion unchanged.
  await buildUpstreamFixture();
});

afterAll(async () => {
  if (disposableMaterialIdentityIds.length > 0) {
    await prisma.processAssuranceMaterialIdentity.deleteMany({
      where: { id: { in: disposableMaterialIdentityIds } },
    });
  }
  await prisma.authSession.updateMany({
    where: { id: { in: Object.values(TEST_SESSION_IDS) } },
    data: { revokedAt: new Date() },
  });
  await prisma.$disconnect();
});

async function verifiedEvidenceRecord(kind: string, label: string, dataReference?: string) {
  const contentHash = createHash('sha256').update(`cs5:${label}`).digest('hex');
  const record = await evidenceStore.createRecord({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    kind,
    contentHash,
    originatingSystem: 'FORGEOPS_CS5_SYNTHETIC_FIXTURE',
    dataReference: dataReference ?? `synthetic://cs5/${label}`,
    validityConditions: 'Synthetic development fixture only; production release is not authorized.',
    capturedByPersonId: engineer.personId,
    actorSessionId: engineer.sessionId,
    linkedRequirementId: requirementId,
    linkedWorkItemId: null,
  });
  await evidenceStore.appendVerification({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    evidenceObjectType: 'EvidenceRecord',
    evidenceObjectId: record.id,
    outcome: 'VERIFIED',
    verifiedByPersonId: quality.personId,
    actorSessionId: quality.sessionId,
    rationale: 'Verified synthetic CS5 integration evidence.',
  });
  return record;
}

async function approveReadinessReview(reviewId: string, expectedRevision: number) {
  await readiness.review(
    quality,
    reviewId,
    { expectedRevision, seat: 'QUALITY', decision: 'APPROVE' },
    `cs5-quality-approval-${reviewId}`,
  );
  await readiness.review(
    processApprover,
    reviewId,
    { expectedRevision, seat: 'PROCESS', decision: 'APPROVE' },
    `cs5-process-approval-${reviewId}`,
  );
}

async function createPassingG0Evaluation(): Promise<{
  evaluationId: string;
  snapshotSha256: string;
}> {
  const identityKey = `cs5-g0-reference-${uuidv7()}`;
  const identity = await prisma.processAssuranceMaterialIdentity.create({
    data: {
      id: uuidv7(),
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      identityKey,
      designationSystem: 'SYNTHETIC',
      designation: 'CS5-REVIEWED-REFERENCE',
      governingSpecFamily: 'SYNTHETIC-SPEC',
      governingSpecRevision: 'REV-A',
      fieldClassifications: { source: 'SYNTHETIC_FIXTURE' },
    },
  });
  disposableMaterialIdentityIds.push(identity.id);

  const created = await processAssurance.createCase(
    engineer,
    {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: `SYN-CS5-G0-${uuidv7()}`,
      function: 'synthetic qualification upstream feasibility',
      criticality: 'DEVELOPMENT',
      substrate: 'synthetic coupon',
      substrateCondition: 'named development condition',
      geometryAccess: 'open coupon face',
      environment: 'development cell',
      requiredProperties: 'development evidence only',
      finishingInspection: 'visual development inspection',
      assumptions: [],
      analogues: [
        {
          materialIdentityKey: identityKey,
          role: 'REFERENCE',
          rationale: 'Reviewed synthetic reference for CS5 G0 binding; not equivalence.',
        },
      ],
      requirementsBaselineRevisionId: baselineRevisionId,
    },
    `cs5-g0-case-${uuidv7()}`,
  );
  const frozen = await processAssurance.freezeCase(
    engineer,
    created.id,
    { expectedRevision: created.revision },
    `cs5-g0-freeze-${uuidv7()}`,
  );
  const evaluated = await processAssurance.evaluateCaseG0(
    engineer,
    created.id,
    {
      expectedRevision: frozen.revision,
      requestedDisposition: 'FEASIBLE',
      persistGaps: true,
    },
    `cs5-g0-eval-${uuidv7()}`,
  );
  if (!evaluated.latestEvaluationId || evaluated.latestEvaluation?.status !== 'PASS') {
    throw new Error('The CS5 fixture requires a governed current G0 PASS.');
  }
  const g0 = await processStore.findEvaluation(
    SYNTHETIC_ORGANIZATION_ID,
    SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    evaluated.latestEvaluationId,
  );
  if (!g0) throw new Error('The persisted G0 evaluation is required.');
  return { evaluationId: g0.id, snapshotSha256: g0.snapshotSha256 };
}

async function buildUpstreamFixture(): Promise<UpstreamFixture> {
  if (upstreamFixture) return upstreamFixture;

  const g0 = await createPassingG0Evaluation();

  const isolated = await createIsolatedCompleteProcessFixture({
    prisma,
    store: processStore,
    processEvidence,
    feedstockActor: quality,
    testResultReviewer: engineer,
    sourceContainerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
    displayPrefix: 'SYN-CS5-ISOLATED',
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
    processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
  });
  const container = isolated.container;
  if (!container) throw new Error('The complete synthetic 4330 container is required.');
  const g1Detail = await feedstock.evaluateG1(
    quality,
    {
      containerId: container.id,
      expectedRevision: container.version,
      criticality: 'DEVELOPMENT',
      intendedEvidenceUse: 'DEVELOPMENT',
      invokedRequirements: [{ id: 'SYN-REQ-CS-PILOT-R1', revision: '1' }],
      persistGaps: true,
    },
    `cs5-g1-${uuidv7()}`,
  );
  if (!g1Detail.evaluationId || g1Detail.evaluation?.status !== 'PASS') {
    throw new Error('The CS5 fixture requires a governed current G1 PASS.');
  }
  const passport = await feedstock.issuePassport(
    quality,
    {
      containerId: container.id,
      expectedRevision: container.version,
      evaluationId: g1Detail.evaluationId,
    },
    `cs5-passport-${uuidv7()}`,
  );
  if (passport.evaluationId !== g1Detail.evaluationId) {
    throw new Error('The CS5 fixture requires the issued governed passport.');
  }

  const envelope = await processEvidence.createEnvelope(
    engineer,
    {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: `SYN-CS5-ENV-${uuidv7()}`,
      materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
      equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
      processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
      runId: isolated.runId,
      couponIds: isolated.couponIds,
      testResultIds: isolated.testResultIds,
      claimedState: 'OBSERVED_POINT',
      scope: 'Synthetic coupon-scale CS5 integration scope.',
      empiricalBounds: [
        {
          name: 'synthetic_fixture_bound',
          value: 'SYNTHETIC-BOUND-A',
          unit: 'synthetic-unit',
          source: 'FORGEOPS_CS5_SYNTHETIC_FIXTURE',
          inferred: false,
        },
      ],
      responses: ['Synthetic reviewed coupon response.'],
      identifiedGaps: [],
      allowedUse: 'Synthetic development qualification only; not production release.',
    },
    `cs5-envelope-${uuidv7()}`,
  );
  const evaluatedEnvelope = await processEvidence.evaluateG2(
    quality,
    {
      envelopeId: envelope.id,
      expectedRevision: envelope.revision,
      targetState: 'DEVELOPMENT_REGION',
      persistGaps: true,
    },
    `cs5-g2-${uuidv7()}`,
  );
  if (
    !evaluatedEnvelope.evaluationId ||
    evaluatedEnvelope.evaluation?.status !== 'PASS' ||
    !evaluatedEnvelope.evaluationSnapshotSha256
  ) {
    throw new Error('The CS5 fixture requires a governed current G2 PASS.');
  }

  const bindingRecords = {
    procedure: await verifiedEvidenceRecord(READINESS_EVIDENCE_RECORD_KINDS.PROCEDURE, 'procedure'),
    preparation: await verifiedEvidenceRecord(
      READINESS_EVIDENCE_RECORD_KINDS.PREPARATION,
      'preparation',
    ),
    personnel: await verifiedEvidenceRecord(READINESS_EVIDENCE_RECORD_KINDS.PERSONNEL, 'personnel'),
    conditions: await verifiedEvidenceRecord(
      READINESS_EVIDENCE_RECORD_KINDS.CONDITIONS,
      'conditions',
    ),
  };
  const itemEvidence = await Promise.all(
    READINESS_CATEGORIES.map((category) =>
      verifiedEvidenceRecord(
        READINESS_EVIDENCE_RECORD_KINDS.ITEM,
        `item-${category.toLowerCase()}`,
        canonicalizeJson({
          evidenceType: 'MEASURED',
          pinKind: 'SYNTHETIC_IDENTITY',
          dataClassification: 'SYNTHETIC',
        }),
      ),
    ),
  );
  const equipment = await processStore.findEquipmentConfiguration(
    SYNTHETIC_ORGANIZATION_ID,
    SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
  );
  const processConfiguration = await processStore.findProcessConfiguration(
    SYNTHETIC_ORGANIZATION_ID,
    SYNTHETIC_PROCESS_CONFIGURATION_ID,
  );
  const currentEnvelope = await processStore.findProcessEnvelope(
    SYNTHETIC_ORGANIZATION_ID,
    envelope.id,
  );
  const g1 = await processStore.findEvaluation(
    SYNTHETIC_ORGANIZATION_ID,
    SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    g1Detail.evaluationId,
  );
  const g2 = await processStore.findEvaluation(
    SYNTHETIC_ORGANIZATION_ID,
    SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    evaluatedEnvelope.evaluationId,
  );
  if (!equipment || !processConfiguration || !currentEnvelope || !g1 || !g2) {
    throw new Error('The exact CS5 equipment/process/envelope/gate bindings are required.');
  }

  const definitions = READINESS_CATEGORIES.map((category, ordinal) => ({
    category,
    itemKey: `cs5-${category.toLowerCase()}`,
    title: `${category} readiness`,
    description: `Synthetic ${category.toLowerCase()} readiness predicate.`,
    requirement: 'REQUIRED' as const,
    ownerSeat: categoryOwner[category],
    allowedEvidenceTypes: ['MEASURED' as const],
    constraintAllowed: false,
    ordinal,
  }));
  const draftPolicy = await readiness.createPolicy(
    engineer,
    {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: `SYN-CS5-POLICY-${uuidv7()}`,
      sourceCitation: 'Synthetic Kirk-mapped CS5 integration policy.',
      sourceIssue: 'SYN-CS5-ISSUE-1',
      sourceIssueVerified: true,
      requiredSeats: ['QUALITY', 'PROCESS'] as AuthoritySeatKey[],
      itemDefinitions: definitions,
    },
    `cs5-policy-${uuidv7()}`,
  );
  const frozenPolicy = await readiness.freezePolicy(
    engineer,
    draftPolicy.id,
    { expectedRevision: draftPolicy.revision },
    `cs5-policy-freeze-${uuidv7()}`,
  );

  const readinessBinding: ReadinessBinding = {
    materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
    materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
    containerId: container.id,
    passportId: passport.id,
    g1EvaluationId: g1.id,
    g1SnapshotSha256: g1.snapshotSha256,
    equipmentConfigurationId: equipment.id,
    equipmentConfigurationRevision: equipment.revision,
    equipmentConfigurationSha256: equipment.contentSha256,
    processConfigurationId: processConfiguration.id,
    processConfigurationRevision: processConfiguration.revision,
    processConfigurationSha256: processConfiguration.contentSha256,
    processEnvelopeId: currentEnvelope.id,
    processEnvelopeRevision: currentEnvelope.revision,
    processEnvelopeSha256: currentEnvelope.snapshotSha256,
    g2EvaluationId: g2.id,
    g2SnapshotSha256: g2.snapshotSha256,
    procedureRevisionId: bindingRecords.procedure.id,
    procedureSha256: bindingRecords.procedure.contentHash,
    preparationRecordId: bindingRecords.preparation.id,
    preparationSha256: bindingRecords.preparation.contentHash,
    personnelRosterRevisionId: bindingRecords.personnel.id,
    personnelRosterSha256: bindingRecords.personnel.contentHash,
    conditionsRecordId: bindingRecords.conditions.id,
    conditionsSha256: bindingRecords.conditions.contentHash,
  };
  const reviewItems = (itemDefinitions: ReadinessItemDefinition[]) =>
    itemDefinitions.map((definition, index) => ({
      definitionId: definition.id,
      disposition: 'SATISFIED' as const,
      evidence: [
        {
          sourceRecordType: 'EvidenceRecord',
          sourceRecordId: itemEvidence[index]?.id ?? '',
          sourceRevision: 1,
          title: `Verified ${definition.category.toLowerCase()} evidence`,
          evidenceType: 'MEASURED' as const,
          pinKind: 'SYNTHETIC_IDENTITY' as const,
          validity: 'VERIFIED' as const,
          contentSha256: itemEvidence[index]?.contentHash ?? '',
          dataClassification: 'SYNTHETIC' as const,
        },
      ],
      constraintRationale: null,
      ownerPersonId: null,
    }));
  const goReview = await readiness.createReview(
    engineer,
    {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      policyId: frozenPolicy.id,
      displayKey: `SYN-CS5-GO-${uuidv7()}`,
      binding: readinessBinding,
      items: reviewItems(frozenPolicy.itemDefinitions),
    },
    `cs5-review-go-${uuidv7()}`,
  );
  await approveReadinessReview(goReview.id, goReview.revision);
  const goDetail = await readiness.evaluate(
    quality,
    goReview.id,
    { expectedRevision: goReview.revision, persistGaps: true },
    `cs5-g3-${uuidv7()}`,
  );
  expect(goDetail.result).toBe('GO');
  expect(goDetail.evaluation?.status).toBe('PASS');
  expect(goDetail.productionReleaseState).toBe('NOT_AUTHORIZED');
  if (!goDetail.gateEvaluationId) throw new Error('The persisted G3 evaluation is required.');

  const g3 = await processStore.findEvaluation(
    SYNTHETIC_ORGANIZATION_ID,
    SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    goDetail.gateEvaluationId,
  );
  const currentReview = await readiness.readReview(quality, goReview.id);
  if (!g3 || !currentReview.snapshotSha256) {
    throw new Error('The exact CS5 G3 evaluation/review bindings are required.');
  }

  upstreamFixture = {
    binding: {
      materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
      materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4330,
      g0EvaluationId: g0.evaluationId,
      g0SnapshotSha256: g0.snapshotSha256,
      passportId: passport.id,
      g1EvaluationId: g1.id,
      g1SnapshotSha256: g1.snapshotSha256,
      processEnvelopeId: currentEnvelope.id,
      g2EvaluationId: g2.id,
      g2SnapshotSha256: g2.snapshotSha256,
      readinessReviewId: goReview.id,
      g3EvaluationId: g3.id,
      g3SnapshotSha256: g3.snapshotSha256,
    },
    envelopeId: currentEnvelope.id,
    envelopeRevision: currentEnvelope.revision,
    envelopeSnapshotSha256: currentEnvelope.snapshotSha256,
  };
  return upstreamFixture;
}

function acceptedApplicationEvidence(
  sourceRecordId: string,
  contentSha256: string,
): QualificationEvidenceLinkInput {
  return {
    evidenceClass: 'APPLICATION',
    sourceRecordType: 'EvidenceRecord',
    sourceRecordId,
    sourceRevision: 1,
    title: 'Accepted synthetic APPLICATION evidence',
    contentSha256,
    acceptanceRationale: 'Synthetic accepted current representative APPLICATION evidence.',
  };
}

function ndtOnlyEvidence(
  sourceRecordId: string,
  contentSha256: string,
): QualificationEvidenceLinkInput {
  return {
    ...acceptedApplicationEvidence(sourceRecordId, contentSha256),
    evidenceClass: 'NDT',
    title: 'Accepted synthetic NDT-only evidence',
    acceptanceRationale: 'Synthetic NDT evidence that cannot close APPLICATION requirements.',
  };
}

function applicationRequirement(
  overrides: Partial<QualificationRequirementInput> = {},
): QualificationRequirementInput {
  return {
    requirementKey: `application-bond-${uuidv7().slice(0, 8)}`,
    title: 'Application bond evidence',
    domain: 'APPLICATION',
    scoped: true,
    scope: 'Synthetic APPLICATION qualification scope for coupon-scale development.',
    limits: ['No production release.', 'Synthetic development only.'],
    requiredEvidenceClasses: ['APPLICATION'],
    disposition: 'SATISFIED',
    ownerSeat: 'TECHNICAL',
    ownerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
    evidenceLinks: [],
    deviation: null,
    ...overrides,
  };
}

async function createQualificationPackage(
  requirements: QualificationRequirementInput[],
  displayKeyPrefix: string,
) {
  const upstream = await buildUpstreamFixture();
  const request: CreateQualificationPackageRequest = {
    projectId: SYNTHETIC_PROJECT_ID,
    pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
    displayKey: `${displayKeyPrefix}-${uuidv7()}`,
    scope: 'Synthetic CS5 qualification package for provisional development only.',
    limits: ['No production release.', 'Coupon-scale synthetic scope only.'],
    approvalMethod: 'Independent QUALITY and TECHNICAL seats; creator excluded from quorum.',
    binding: upstream.binding,
    requiredSeats: ['QUALITY', 'TECHNICAL'],
    requirements,
    triggers: [
      {
        triggerKey: `process-envelope-change-${uuidv7().slice(0, 8)}`,
        description: 'Requalify when the bound process envelope revision changes.',
        monitoredRecordType: 'ProcessEnvelope',
        monitoredRecordId: upstream.envelopeId,
        baselineRevision: upstream.envelopeRevision,
        baselineSha256: upstream.envelopeSnapshotSha256,
        active: true,
        ownerSeat: 'PROCESS',
      },
    ],
  };
  return qualification.createPackage(processCreator, request, `cs5-qual-create-${uuidv7()}`);
}

async function approveQualificationPackage(packageId: string, expectedRevision: number) {
  await qualification.review(
    quality,
    packageId,
    { expectedRevision, seat: 'QUALITY', decision: 'APPROVE' },
    `cs5-qual-quality-${packageId}-${uuidv7()}`,
  );
  await qualification.review(
    engineer,
    packageId,
    { expectedRevision, seat: 'TECHNICAL', decision: 'APPROVE' },
    `cs5-qual-technical-${packageId}-${uuidv7()}`,
  );
}

describe('CS5: qualification pack lifecycle', () => {
  it('builds G0–G3 lineage, passes G4, issues QUALIFICATION_CLAIM bytes, and keeps release NOT_AUTHORIZED', async () => {
    const evidence = await verifiedEvidenceRecord(
      QUALIFICATION_EVIDENCE_RECORD_KINDS.APPLICATION,
      'application-pass',
      canonicalizeJson({
        evidenceClass: 'APPLICATION',
        representative: true,
        dataClassification: 'SYNTHETIC',
      }),
    );
    const created = await createQualificationPackage(
      [
        applicationRequirement({
          evidenceLinks: [acceptedApplicationEvidence(evidence.id, evidence.contentHash)],
        }),
      ],
      'SYN-CS5-QUAL-PASS',
    );
    expect(created.state).toBe('DRAFT');
    expect(created.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(created.requiredSeats).toEqual(['QUALITY', 'TECHNICAL']);
    expect(created.triggers).toHaveLength(1);
    expect(created.triggers[0]?.active).toBe(true);

    await approveQualificationPackage(created.id, created.revision);
    const evaluated = await qualification.evaluate(
      quality,
      created.id,
      { expectedRevision: created.revision, persistGaps: true },
      `cs5-g4-pass-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('PASS');
    expect(evaluated.state).toBe('PASS');
    expect(evaluated.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(evaluated.authorityStrip.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(evaluated.gateEvaluationId).toBeTruthy();
    if (!evaluated.gateEvaluationId) {
      throw new Error('The persisted G4 evaluation is required.');
    }

    const issued = await qualification.issue(
      quality,
      created.id,
      {
        expectedRevision: evaluated.revision,
        evaluationId: evaluated.gateEvaluationId,
      },
      `cs5-claim-${uuidv7()}`,
    );
    expect(issued.artifact?.kind).toBe('QUALIFICATION_CLAIM');
    expect(issued.artifact?.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(issued.productionReleaseState).toBe('NOT_AUTHORIZED');

    const bytes = Buffer.from(await qualification.readArtifact(quality, created.id));
    expect(issued.artifact?.contentSha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(JSON.parse(bytes.toString('utf8'))).toMatchObject({
      packageId: created.id,
      productionReleaseState: 'NOT_AUTHORIZED',
      aiRole: 'NONE',
    });

    await evidenceStore.appendVerification({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      evidenceObjectType: 'EvidenceRecord',
      evidenceObjectId: evidence.id,
      outcome: 'RETRACTED',
      verifiedByPersonId: quality.personId,
      actorSessionId: quality.sessionId,
      rationale: 'Synthetic retraction proves exact CS5 evidence invalidation.',
    });
    const invalidated = await qualification.readPackage(quality, created.id);
    expect(invalidated.validity).toBe('INVALIDATED');
    expect(invalidated.evaluationValidity).toBe('INVALIDATED');
    expect(invalidated.approvals).toHaveLength(2);
  });

  it('fails an open scoped requirement and creates linked gap work items', async () => {
    const created = await createQualificationPackage(
      [
        applicationRequirement({
          disposition: 'OPEN',
          evidenceLinks: [],
        }),
      ],
      'SYN-CS5-QUAL-OPEN',
    );
    await approveQualificationPackage(created.id, created.revision);
    const evaluated = await qualification.evaluate(
      quality,
      created.id,
      { expectedRevision: created.revision, persistGaps: true },
      `cs5-g4-open-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('FAIL');
    expect(evaluated.state).toBe('FAIL');
    expect(evaluated.productionReleaseState).toBe('NOT_AUTHORIZED');
    expect(evaluated.failedPredicates.map((predicate) => predicate.code)).toContain(
      'G4_REQUIREMENT_OPEN',
    );
    expect(evaluated.gapWorkItems.length).toBeGreaterThan(0);
    expect(
      evaluated.failedPredicates.every((predicate) => predicate.workItemDisplayId !== null),
    ).toBe(true);
  });

  it('derives an exact deviation binding and requires independent approval', async () => {
    const created = await createQualificationPackage(
      [
        applicationRequirement({
          disposition: 'DEVIATED',
          evidenceLinks: [],
          deviation: {
            reason: 'Synthetic bounded deviation for development-only qualification.',
            limits: ['No production release.', 'Synthetic coupon scope only.'],
            expiresAt: '2030-01-01T00:00:00.000Z',
          },
        }),
      ],
      'SYN-CS5-QUAL-DEVIATION',
    );
    const deviation = created.requirements[0]?.deviation;
    if (!deviation) throw new Error('The persisted CS5 deviation is required.');
    expect(deviation).toMatchObject({
      approved: false,
      approvedByPersonId: null,
      approvalEventId: null,
      boundPackageRevision: created.revision,
      boundSnapshotSha256: created.snapshotSha256,
    });

    const reviewed = await qualification.reviewDeviation(
      quality,
      created.id,
      deviation.id,
      { expectedRevision: created.revision, seat: 'QUALITY', decision: 'APPROVE' },
      `cs5-deviation-approval-${uuidv7()}`,
    );
    expect(reviewed.requirements[0]?.deviation).toMatchObject({
      approved: true,
      approvedByPersonId: quality.personId,
      boundPackageRevision: created.revision,
      boundSnapshotSha256: created.snapshotSha256,
    });

    await approveQualificationPackage(created.id, created.revision);
    const evaluated = await qualification.evaluate(
      quality,
      created.id,
      { expectedRevision: created.revision, persistGaps: true },
      `cs5-g4-deviation-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('PASS_WITH_CONSTRAINT');
    expect(evaluated.state).toBe('PASS_WITH_CONSTRAINT');
  });

  it('rejects caller relabeling and direct-database fabrication of trigger or G4 PASS', async () => {
    const ndtEvidence = await verifiedEvidenceRecord(
      QUALIFICATION_EVIDENCE_RECORD_KINDS.NDT,
      'relabel-attempt',
      canonicalizeJson({
        evidenceClass: 'NDT',
        representative: true,
        dataClassification: 'SYNTHETIC',
      }),
    );
    await expect(
      createQualificationPackage(
        [
          applicationRequirement({
            evidenceLinks: [acceptedApplicationEvidence(ndtEvidence.id, ndtEvidence.contentHash)],
          }),
        ],
        'SYN-CS5-QUAL-RELABEL',
      ),
    ).rejects.toMatchObject({ code: 'MISSING_REQUIRED_INPUT' });

    const draft = await createQualificationPackage(
      [applicationRequirement({ disposition: 'OPEN', evidenceLinks: [] })],
      'SYN-CS5-QUAL-DIRECT-SQL',
    );
    const exactTrigger = draft.triggers[0];
    if (!exactTrigger) throw new Error('The CS5 package requires a baseline trigger.');
    await expect(
      prisma.$executeRaw`
        INSERT INTO "requalification_triggers" (
          "requalification_trigger_id", "organization_id", "project_id", "pilot_id",
          "package_id", "trigger_key", "description", "monitored_record_type",
          "monitored_record_id", "baseline_revision", "baseline_sha256", "active", "owner_seat"
        ) VALUES (
          ${uuidv7()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid, ${SYNTHETIC_PROJECT_ID}::uuid,
          ${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}::uuid, ${draft.id}::uuid,
          'fabricated-trigger', 'Synthetic direct database trigger.', 'QualificationPackage',
          ${exactTrigger.monitoredRecordId}::uuid, ${exactTrigger.baselineRevision},
          ${exactTrigger.baselineSha256}, true, 'PROCESS'
        )
      `,
    ).rejects.toThrow(
      'requalification trigger must bind a current exact process envelope baseline',
    );
    const fabricatedSnapshot = {
      gate: 'G4',
      packageId: draft.id,
      packageRevision: draft.revision,
      packageSnapshotSha256: draft.snapshotSha256,
      packageCurrent: true,
      configurationDriftDetected: false,
      binding: draft.binding,
      bindingMatches: true,
      evidenceBindingMatches: true,
      evaluatedAt: new Date().toISOString(),
      requirements: draft.requirements,
      triggers: draft.triggers,
      requiredSeats: draft.requiredSeats,
      occupiedSeats: draft.requiredSeats,
      approvals: [],
      productionReleaseRequested: false,
      productionReleaseState: 'NOT_AUTHORIZED',
      g0Stale: false,
      g1Stale: false,
      g2Stale: false,
      g3Stale: false,
    };
    await expect(
      prisma.$executeRaw`
        INSERT INTO "process_assurance_gate_evaluations" (
          "process_assurance_gate_evaluation_id", "organization_id", "pilot_id",
          "qualification_package_id", "evaluator_person_id", "evaluator_session_id",
          "gate", "status", "snapshot_sha256", "snapshot", "result"
        ) VALUES (
          ${uuidv7()}::uuid, ${SYNTHETIC_ORGANIZATION_ID}::uuid,
          ${SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID}::uuid, ${draft.id}::uuid,
          ${quality.personId}::uuid, ${quality.sessionId}::uuid, 'G4', 'PASS',
          ${createHash('sha256').update('fabricated-g4').digest('hex')},
          ${JSON.stringify(fabricatedSnapshot)}::jsonb,
          ${JSON.stringify({
            gate: 'G4',
            status: 'PASS',
            ruleIds: [],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          })}::jsonb
        )
      `,
    ).rejects.toThrow('direct database fabrication of G4 PASS is rejected');
  });

  it('fails NDT-only APPLICATION evidence with G4_NDT_ONLY_CANNOT_CLOSE and keeps release NOT_AUTHORIZED', async () => {
    const evidence = await verifiedEvidenceRecord(
      QUALIFICATION_EVIDENCE_RECORD_KINDS.NDT,
      'application-ndt-only',
      canonicalizeJson({
        evidenceClass: 'NDT',
        representative: true,
        dataClassification: 'SYNTHETIC',
      }),
    );
    const created = await createQualificationPackage(
      [
        applicationRequirement({
          requiredEvidenceClasses: ['APPLICATION'],
          evidenceLinks: [ndtOnlyEvidence(evidence.id, evidence.contentHash)],
        }),
      ],
      'SYN-CS5-QUAL-NDT',
    );
    await approveQualificationPackage(created.id, created.revision);
    const evaluated = await qualification.evaluate(
      quality,
      created.id,
      { expectedRevision: created.revision, persistGaps: true },
      `cs5-g4-ndt-${uuidv7()}`,
    );
    expect(evaluated.evaluation?.status).toBe('FAIL');
    expect(evaluated.productionReleaseState).toBe('NOT_AUTHORIZED');
    const codes = evaluated.failedPredicates.map((predicate) => predicate.code);
    expect(codes).toEqual(
      expect.arrayContaining(['G4_NDT_ONLY_CANNOT_CLOSE', 'G4_EVIDENCE_CLASS_INSUFFICIENT']),
    );
    expect(evaluated.gapWorkItems.length).toBeGreaterThan(0);
    expect(
      evaluated.failedPredicates.every((predicate) => predicate.workItemDisplayId !== null),
    ).toBe(true);
  });
});
