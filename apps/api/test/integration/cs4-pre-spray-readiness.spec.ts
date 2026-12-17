// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash } from 'node:crypto';

import {
  READINESS_CATEGORIES,
  READINESS_EVIDENCE_RECORD_KINDS,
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
  hashCanonicalJson,
  type AuthenticatedPrincipal,
  type AuthoritySeatKey,
  type ReadinessBinding,
  type ReadinessItemDefinition,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { PrismaEvidenceStore } from '../../src/evidence/prisma-evidence.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { FeedstockService } from '../../src/process-assurance/feedstock.service';
import { PrismaProcessAssuranceStore } from '../../src/process-assurance/prisma-process-assurance.store';
import { PrismaReadinessStore } from '../../src/process-assurance/prisma-readiness.store';
import { ProcessEvidenceService } from '../../src/process-assurance/process-evidence.service';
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
  processApprover: uuidv7(),
  quality: uuidv7(),
} as const;

const engineer = principal('ENGINEER', TEST_SESSION_IDS.engineer);
const processApprover = principal('MANUFACTURING_ENGINEER', TEST_SESSION_IDS.processApprover);
const quality = principal('QUALITY_ENGINEER', TEST_SESSION_IDS.quality);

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
let requirementId: string;

beforeAll(async () => {
  prisma = new PrismaService();
  await Promise.all(
    [engineer, processApprover, quality].map(async (actor) => {
      if (!actor.sessionId) throw new Error('The CS4 test actor requires a session id.');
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
            .update(`cs4-integration-session:${actor.sessionId}`)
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
  const requirement = await prisma.sourceRequirement.findFirst({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID },
  });
  if (!requirement) throw new Error('A seeded synthetic requirement is required for CS4 evidence.');
  requirementId = requirement.id;
});

afterAll(async () => {
  await prisma.authSession.updateMany({
    where: { id: { in: Object.values(TEST_SESSION_IDS) } },
    data: { revokedAt: new Date() },
  });
  await prisma.$disconnect();
});

async function verifiedEvidenceRecord(
  kind: string,
  label: string,
  classification?: {
    evidenceType: 'MEASURED';
    pinKind: 'SYNTHETIC_IDENTITY';
    dataClassification: 'SYNTHETIC';
  },
) {
  const contentHash = createHash('sha256').update(`cs4:${label}`).digest('hex');
  const record = await evidenceStore.createRecord({
    organizationId: SYNTHETIC_ORGANIZATION_ID,
    kind,
    contentHash,
    originatingSystem: 'FORGEOPS_CS4_SYNTHETIC_FIXTURE',
    dataReference: classification ? canonicalizeJson(classification) : `synthetic://cs4/${label}`,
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
    rationale: 'Verified synthetic CS4 integration evidence.',
  });
  return record;
}

async function approveReview(reviewId: string, expectedRevision: number) {
  await readiness.review(
    quality,
    reviewId,
    { expectedRevision, seat: 'QUALITY', decision: 'APPROVE' },
    `cs4-quality-approval-${reviewId}`,
  );
  await readiness.review(
    processApprover,
    reviewId,
    { expectedRevision, seat: 'PROCESS', decision: 'APPROVE' },
    `cs4-process-approval-${reviewId}`,
  );
}

describe('CS4: persisted readiness lifecycle', () => {
  it('replays one concurrent G3 snapshot, issues exact bytes, fails closed, and invalidates on drift', async () => {
    const isolated = await createIsolatedCompleteProcessFixture({
      prisma,
      store: processStore,
      processEvidence,
      feedstockActor: quality,
      testResultReviewer: engineer,
      sourceContainerId: SYNTHETIC_FEEDSTOCK_CONTAINER_IDS.SAE_4330_COMPLETE,
      displayPrefix: 'SYN-CS4-ISOLATED',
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
      `cs4-g1-${uuidv7()}`,
    );
    if (!g1Detail.evaluationId || g1Detail.evaluation?.status !== 'PASS') {
      throw new Error('The CS4 fixture requires a governed current G1 PASS.');
    }
    const passportDetail = await feedstock.issuePassport(
      quality,
      {
        containerId: container.id,
        expectedRevision: container.version,
        evaluationId: g1Detail.evaluationId,
      },
      `cs4-passport-${uuidv7()}`,
    );
    const passport = passportDetail;
    if (passport.evaluationId !== g1Detail.evaluationId) {
      throw new Error('The CS4 fixture requires the issued governed passport.');
    }

    const envelope = await processEvidence.createEnvelope(
      engineer,
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: `SYN-CS4-ENV-${uuidv7()}`,
        materialIdentityId: SYNTHETIC_MATERIAL_IDENTITY_IDS.SAE_4330,
        equipmentConfigurationId: SYNTHETIC_EQUIPMENT_CONFIGURATION_ID,
        processConfigurationId: SYNTHETIC_PROCESS_CONFIGURATION_ID,
        runId: isolated.runId,
        couponIds: isolated.couponIds,
        testResultIds: isolated.testResultIds,
        claimedState: 'OBSERVED_POINT',
        scope: 'Synthetic coupon-scale CS4 integration scope.',
        empiricalBounds: [
          {
            name: 'synthetic_fixture_bound',
            value: 'SYNTHETIC-BOUND-A',
            unit: 'synthetic-unit',
            source: 'FORGEOPS_CS4_SYNTHETIC_FIXTURE',
            inferred: false,
          },
        ],
        responses: ['Synthetic reviewed coupon response.'],
        identifiedGaps: [],
        allowedUse: 'Synthetic development readiness only; not production release.',
      },
      `cs4-envelope-${uuidv7()}`,
    );
    const evaluatedEnvelope = await processEvidence.evaluateG2(
      quality,
      {
        envelopeId: envelope.id,
        expectedRevision: envelope.revision,
        targetState: 'DEVELOPMENT_REGION',
        persistGaps: true,
      },
      `cs4-g2-${uuidv7()}`,
    );
    if (
      !evaluatedEnvelope.evaluationId ||
      evaluatedEnvelope.evaluation?.status !== 'PASS' ||
      !evaluatedEnvelope.evaluationSnapshotSha256
    ) {
      throw new Error('The CS4 fixture requires a governed current G2 PASS.');
    }

    const bindingRecords = {
      procedure: await verifiedEvidenceRecord(
        READINESS_EVIDENCE_RECORD_KINDS.PROCEDURE,
        'procedure',
      ),
      preparation: await verifiedEvidenceRecord(
        READINESS_EVIDENCE_RECORD_KINDS.PREPARATION,
        'preparation',
      ),
      personnel: await verifiedEvidenceRecord(
        READINESS_EVIDENCE_RECORD_KINDS.PERSONNEL,
        'personnel',
      ),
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
          {
            evidenceType: 'MEASURED',
            pinKind: 'SYNTHETIC_IDENTITY',
            dataClassification: 'SYNTHETIC',
          },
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
      throw new Error('The exact CS4 equipment/process/envelope/gate bindings are required.');
    }

    const definitions = READINESS_CATEGORIES.map((category, ordinal) => ({
      category,
      itemKey: `cs4-${category.toLowerCase()}`,
      title: `${category} readiness`,
      description: `Synthetic ${category.toLowerCase()} readiness predicate.`,
      requirement: 'REQUIRED' as const,
      ownerSeat: categoryOwner[category],
      allowedEvidenceTypes: ['MEASURED' as const],
      constraintAllowed: false,
      ordinal,
    }));
    const policyRequest = {
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: `SYN-CS4-POLICY-${uuidv7()}`,
      sourceCitation: 'Synthetic Kirk-mapped CS4 integration policy.',
      sourceIssue: 'SYN-CS4-ISSUE-1',
      sourceIssueVerified: true,
      requiredSeats: ['QUALITY', 'PROCESS'] as AuthoritySeatKey[],
      itemDefinitions: definitions,
    };
    const policyIdempotencyKey = `cs4-policy-${uuidv7()}`;
    const draftPolicy = await readiness.createPolicy(engineer, policyRequest, policyIdempotencyKey);
    const replayedDraftPolicy = await readiness.createPolicy(
      engineer,
      policyRequest,
      policyIdempotencyKey,
    );
    expect(replayedDraftPolicy.id).toBe(draftPolicy.id);
    await expect(
      readiness.createPolicy(
        engineer,
        { ...policyRequest, sourceCitation: 'Different command under a reused key.' },
        policyIdempotencyKey,
      ),
    ).rejects.toThrow(/idempotency key was already used/i);
    const frozenPolicy = await readiness.freezePolicy(
      engineer,
      draftPolicy.id,
      { expectedRevision: draftPolicy.revision },
      `cs4-policy-freeze-${uuidv7()}`,
    );

    const binding: ReadinessBinding = {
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
        displayKey: `SYN-CS4-GO-${uuidv7()}`,
        binding,
        items: reviewItems(frozenPolicy.itemDefinitions),
      },
      `cs4-review-go-${uuidv7()}`,
    );
    await approveReview(goReview.id, goReview.revision);

    const g3Keys = [`cs4-g3-a-${uuidv7()}`, `cs4-g3-b-${uuidv7()}`] as const;
    const concurrent = await Promise.allSettled([
      readiness.evaluate(
        quality,
        goReview.id,
        { expectedRevision: goReview.revision, persistGaps: true },
        g3Keys[0],
      ),
      readiness.evaluate(
        quality,
        goReview.id,
        { expectedRevision: goReview.revision, persistGaps: true },
        g3Keys[1],
      ),
    ]);
    if (concurrent.every((outcome) => outcome.status === 'rejected')) {
      const reasons = concurrent.map((outcome) =>
        outcome.status === 'rejected' && outcome.reason instanceof Error
          ? outcome.reason.message
          : String(outcome),
      );
      throw new Error(`Both concurrent G3 evaluations were rejected: ${reasons.join(' | ')}`);
    }
    expect(concurrent.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(concurrent.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    const fulfilled = concurrent.find((outcome) => outcome.status === 'fulfilled');
    const fulfilledIndex = concurrent.findIndex((outcome) => outcome.status === 'fulfilled');
    if (!fulfilled || fulfilled.status !== 'fulfilled') {
      throw new Error('Exactly one concurrent G3 evaluation must win.');
    }
    const goDetail = fulfilled.value;
    expect(goDetail.result).toBe('GO');
    expect(goDetail.evaluation?.status).toBe('PASS');
    expect(goDetail.productionReleaseState).toBe('NOT_AUTHORIZED');
    if (!goDetail.gateEvaluationId) throw new Error('The persisted G3 evaluation is required.');
    const replayedG3 = await readiness.evaluate(
      quality,
      goReview.id,
      { expectedRevision: goReview.revision, persistGaps: true },
      g3Keys[fulfilledIndex] ?? '',
    );
    expect(replayedG3.gateEvaluationId).toBe(goDetail.gateEvaluationId);

    const issueIdempotencyKey = `cs4-go-artifact-${uuidv7()}`;
    const issued = await readiness.issue(
      quality,
      goReview.id,
      { expectedRevision: goDetail.revision, evaluationId: goDetail.gateEvaluationId },
      issueIdempotencyKey,
    );
    const replayedIssue = await readiness.issue(
      quality,
      goReview.id,
      { expectedRevision: goDetail.revision, evaluationId: goDetail.gateEvaluationId },
      issueIdempotencyKey,
    );
    expect(replayedIssue.artifact?.id).toBe(issued.artifact?.id);
    await expect(
      readiness.issue(
        quality,
        goReview.id,
        { expectedRevision: goDetail.revision + 1, evaluationId: goDetail.gateEvaluationId },
        issueIdempotencyKey,
      ),
    ).rejects.toThrow(/idempotency key was already used/i);
    const bytes = Buffer.from(await readiness.readArtifact(quality, goReview.id));
    expect(issued.artifact?.contentSha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(JSON.parse(bytes.toString('utf8'))).toMatchObject({
      aiRole: 'NONE',
      productionReleaseState: 'NOT_AUTHORIZED',
      review: { id: goReview.id, result: 'GO' },
    });

    const noGoReview = await readiness.createReview(
      engineer,
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        policyId: frozenPolicy.id,
        displayKey: `SYN-CS4-NO-GO-${uuidv7()}`,
        binding: { ...binding, conditionsRecordId: null, conditionsSha256: null },
        items: reviewItems(frozenPolicy.itemDefinitions),
      },
      `cs4-review-no-go-${uuidv7()}`,
    );
    await approveReview(noGoReview.id, noGoReview.revision);
    const noGo = await readiness.evaluate(
      quality,
      noGoReview.id,
      { expectedRevision: noGoReview.revision, persistGaps: true },
      `cs4-g3-no-go-${uuidv7()}`,
    );
    expect(noGo.result).toBe('NO_GO');
    expect(noGo.failedPredicates.map((predicate) => predicate.code)).toContain(
      'G3_CONDITIONS_DRIFT',
    );
    expect(noGo.failedPredicates.every((predicate) => predicate.workItemDisplayId !== null)).toBe(
      true,
    );

    const fabricationReview = await readiness.createReview(
      engineer,
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        policyId: frozenPolicy.id,
        displayKey: `SYN-CS4-FABRICATION-${uuidv7()}`,
        binding,
        items: reviewItems(frozenPolicy.itemDefinitions),
      },
      `cs4-review-fabrication-${uuidv7()}`,
    );
    await approveReview(fabricationReview.id, fabricationReview.revision);
    const storedG3 = await prisma.processAssuranceGateEvaluation.findUnique({
      where: { id: goDetail.gateEvaluationId },
    });
    if (!storedG3 || !storedG3.snapshot || typeof storedG3.snapshot !== 'object') {
      throw new Error('The persisted passing G3 snapshot is required.');
    }
    const originalSnapshot = storedG3.snapshot as Record<string, unknown>;
    const originalItems = originalSnapshot['items'];
    if (!Array.isArray(originalItems) || !originalItems[0]) {
      throw new Error('The persisted passing G3 items are required.');
    }
    const malformedSnapshot: Record<string, unknown> = {
      ...originalSnapshot,
      reviewId: fabricationReview.id,
      reviewRevision: fabricationReview.revision,
      items: originalItems,
    };
    delete malformedSnapshot.conditionsBindingMatches;
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          readinessReviewId: fabricationReview.id,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId,
          gate: 'G3',
          status: 'PASS',
          snapshotSha256: hashCanonicalJson(malformedSnapshot),
          snapshot: malformedSnapshot,
          result: {
            gate: 'G3',
            status: 'PASS',
            ruleIds: ['forged-missing-boolean'],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
      }),
    ).rejects.toThrow(/direct database fabrication of G3 PASS is rejected/i);
    const forgedSnapshot = {
      ...originalSnapshot,
      reviewId: fabricationReview.id,
      reviewRevision: fabricationReview.revision,
      items: originalItems.map(() => originalItems[0]),
    };
    const passResult = {
      gate: 'G3',
      status: 'PASS',
      ruleIds: ['forged-direct-write'],
      gaps: [],
      productionReleaseState: 'NOT_AUTHORIZED',
    };
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          readinessReviewId: fabricationReview.id,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId,
          gate: 'G3',
          status: 'PASS',
          snapshotSha256: hashCanonicalJson(forgedSnapshot),
          snapshot: forgedSnapshot,
          result: passResult,
        },
      }),
    ).rejects.toThrow(/direct database fabrication of G3 PASS is rejected/i);

    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          readinessReviewId: noGoReview.id,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId,
          gate: 'G3',
          status: 'FAIL',
          snapshotSha256: hashCanonicalJson({ gate: 'G3' }),
          snapshot: { gate: 'G3' },
          result: {
            gate: 'G3',
            status: 'FAIL',
            ruleIds: ['forged-second-g3'],
            gaps: [{ domain: null, code: 'FORGED', message: 'Synthetic direct write.' }],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
      }),
    ).rejects.toThrow(/unique constraint|one_g3_per_review/i);
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          readinessReviewId: fabricationReview.id,
          evaluatorPersonId: quality.personId,
          evaluatorSessionId: quality.sessionId,
          gate: 'G3',
          status: 'PASS',
          validity: 'INVALIDATED',
          snapshotSha256: hashCanonicalJson(forgedSnapshot),
          snapshot: forgedSnapshot,
          result: passResult,
        },
      }),
    ).rejects.toThrow(/direct database fabrication of G3 PASS is rejected/i);

    await processStore.invalidateProcessEnvelope({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      envelopeId: currentEnvelope.id,
      reason: 'Synthetic CS4 configuration drift test.',
      actorPersonId: quality.personId,
      actorSessionId: quality.sessionId ?? '',
    });
    const invalidated = await readiness.readReview(quality, goReview.id);
    expect(invalidated.result).toBe('INVALIDATED');
    expect(invalidated.validity).toBe('INVALIDATED');
    expect(invalidated.evaluationValidity).toBe('INVALIDATED');
    expect(invalidated.artifact?.contentSha256).toBe(issued.artifact?.contentSha256);
    expect(invalidated.approvals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ seat: 'QUALITY', decision: 'APPROVE' }),
        expect.objectContaining({ seat: 'PROCESS', decision: 'APPROVE' }),
      ]),
    );
  }, 20_000);
});
