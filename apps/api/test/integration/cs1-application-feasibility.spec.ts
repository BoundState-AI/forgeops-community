// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash } from 'node:crypto';
import {
  PILOT_NOT_PRODUCTION_RELEASE_LABEL,
  SYNTHETIC_MATERIAL_IDENTITY_KEYS,
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  hashCanonicalJson,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { v7 as uuidv7 } from 'uuid';

import { AuditService } from '../../src/audit/audit.service';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProcessAssuranceStore } from '../../src/process-assurance/prisma-process-assurance.store';
import { ProcessAssuranceService } from '../../src/process-assurance/process-assurance.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';

let prisma: PrismaService;
let store: PrismaProcessAssuranceStore;
let service: ProcessAssuranceService;
let baselineRevisionId: string | null = null;
const disposableMaterialIdentityIds: string[] = [];
const TEST_SESSION_IDS = {
  ENGINEER: '0190f000-0000-7000-8000-00000000c511',
  QUALITY: '0190f000-0000-7000-8000-00000000c512',
} as const;

const engineer: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
  sessionId: TEST_SESSION_IDS.ENGINEER,
  displayName: SYNTHETIC_ROLE_PEOPLE.ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.ENGINEER.email,
  roleKeys: ['ENGINEER'],
  expiresAt: '2035-01-01T00:00:00.000Z',
};

const qualityEngineer: AuthenticatedPrincipal = {
  organizationId: SYNTHETIC_ORGANIZATION_ID,
  personId: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.personId,
  sessionId: TEST_SESSION_IDS.QUALITY,
  displayName: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.displayName,
  email: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER.email,
  roleKeys: ['QUALITY_ENGINEER'],
  expiresAt: '2035-01-01T00:00:00.000Z',
};

beforeAll(async () => {
  prisma = new PrismaService();
  await Promise.all(
    [
      {
        id: TEST_SESSION_IDS.ENGINEER,
        person: SYNTHETIC_ROLE_PEOPLE.ENGINEER,
      },
      {
        id: TEST_SESSION_IDS.QUALITY,
        person: SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER,
      },
    ].map(({ id, person }) =>
      prisma.authSession.upsert({
        where: { id },
        create: {
          id,
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          personId: person.personId,
          identityId: person.identityId,
          tokenHash: createHash('sha256').update(`cs1-integration:${id}`).digest('hex'),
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
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  store = new PrismaProcessAssuranceStore(prisma, audit);
  service = new ProcessAssuranceService(
    store,
    policy,
    new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy),
    new ProgramsService(new PrismaProgramsStore(prisma), policy),
  );
  const baseline = await prisma.documentRevision.findFirst({
    where: { organizationId: SYNTHETIC_ORGANIZATION_ID, state: 'RELEASED' },
    orderBy: { releasedAt: 'desc' },
  });
  baselineRevisionId = baseline?.id ?? null;
});

afterAll(async () => {
  if (disposableMaterialIdentityIds.length > 0) {
    await prisma.processAssuranceMaterialIdentity.deleteMany({
      where: { id: { in: disposableMaterialIdentityIds } },
    });
  }
  await prisma.$disconnect();
});

describe('CS1: application case persistence is tenant-scoped and freeze-immutable', () => {
  it('creates, freezes, and refuses a cross-tenant read', async () => {
    if (!baselineRevisionId) {
      throw new Error('A released DocumentRevision is required for CS1 integration tests.');
    }

    const created = await store.createCase({
      id: uuidv7(),
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: `SYN-APP-${Date.now()}`,
      function: 'coupon-scale steel repair development',
      criticality: 'DEVELOPMENT',
      substrate: 'synthetic coupon',
      substrateCondition: '4340 Q&T named as context',
      geometryAccess: 'open coupon face',
      environment: 'development cell',
      requiredProperties: 'no performance commitment',
      finishingInspection: 'visual only',
      assumptions: [],
      analogues: [
        {
          materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
          role: 'REFERENCE',
          rationale: 'Reference analogue only; not equivalence.',
        },
      ],
      requirementsBaselineRevisionId: baselineRevisionId,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      actorSessionId: TEST_SESSION_IDS.ENGINEER,
      idempotencyKey: `cs1-create-${uuidv7()}`,
      requestFingerprint: hashCanonicalJson({ k: 'create' }),
    });
    expect((await service.readCase(engineer, created.id)).authorityStrip.validity).toBe(
      'INVALIDATED',
    );

    const frozenSnapshot = {
      displayKey: created.displayKey,
      function: created.function,
      criticality: created.criticality,
      substrate: created.substrate,
      substrateCondition: created.substrateCondition,
      geometryAccess: created.geometryAccess,
      environment: created.environment,
      requiredProperties: created.requiredProperties,
      finishingInspection: created.finishingInspection,
      assumptions: created.assumptions,
      analogues: created.analogues,
      requirementsBaselineRevisionId: created.requirementsBaselineRevisionId,
      caseId: created.id,
      organizationId: created.organizationId,
      projectId: created.projectId,
      pilotId: created.pilotId,
      revision: created.revision + 1,
      dataClassification: 'SYNTHETIC' as const,
      analogueIdentitySnapshots: [
        {
          materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
          role: 'REFERENCE' as const,
          designation: '4340',
          governingSpecRevision: 'ISSUE_UNVERIFIED',
        },
      ],
    };
    const frozen = await store.freezeCase({
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      caseId: created.id,
      expectedRevision: created.revision,
      frozenSnapshot,
      frozenSnapshotSha256: hashCanonicalJson(frozenSnapshot),
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      actorSessionId: TEST_SESSION_IDS.ENGINEER,
      idempotencyKey: `cs1-freeze-${created.id}`,
      requestFingerprint: hashCanonicalJson({ freeze: created.id }),
    });

    expect(frozen.state).toBe('FROZEN');
    expect(frozen.frozenSnapshotSha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await service.readCase(engineer, frozen.id)).authorityStrip.validity).toBe(
      'INVALIDATED',
    );

    await expect(
      store.updateCase({
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        caseId: created.id,
        expectedRevision: frozen.revision,
        changes: { function: 'changed after freeze' },
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        actorSessionId: TEST_SESSION_IDS.ENGINEER,
        idempotencyKey: `cs1-update-${created.id}`,
        requestFingerprint: hashCanonicalJson({ update: created.id }),
      }),
    ).rejects.toMatchObject({ code: 'TRANSITION_NOT_ALLOWED' });

    const foreign = await store.findCase('0190f000-0000-7000-8000-00000000ffff', created.id);
    expect(foreign).toBeNull();
    expect(PILOT_NOT_PRODUCTION_RELEASE_LABEL).toContain('NOT PRODUCTION RELEASE');
  });

  it('replays the same idempotency key and rejects a fingerprint mismatch', async () => {
    if (!baselineRevisionId) {
      throw new Error('A released DocumentRevision is required for CS1 integration tests.');
    }

    const key = `cs1-idem-${uuidv7()}`;
    const fingerprint = hashCanonicalJson({ key, n: 1 });
    const first = await store.createCase({
      id: uuidv7(),
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: `SYN-APP-IDEM-${Date.now()}`,
      function: 'idempotent create',
      criticality: 'DEVELOPMENT',
      substrate: 'synthetic coupon',
      substrateCondition: 'named context',
      geometryAccess: 'open',
      environment: 'development',
      requiredProperties: 'none',
      finishingInspection: 'visual',
      assumptions: [],
      analogues: [
        {
          materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
          role: 'REFERENCE',
          rationale: 'Explicit analogue.',
        },
      ],
      requirementsBaselineRevisionId: baselineRevisionId,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      actorSessionId: TEST_SESSION_IDS.ENGINEER,
      idempotencyKey: key,
      requestFingerprint: fingerprint,
    });

    const second = await store.createCase({
      id: uuidv7(),
      organizationId: SYNTHETIC_ORGANIZATION_ID,
      projectId: SYNTHETIC_PROJECT_ID,
      pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
      displayKey: first.displayKey,
      function: first.function,
      criticality: first.criticality,
      substrate: first.substrate,
      substrateCondition: first.substrateCondition,
      geometryAccess: first.geometryAccess,
      environment: first.environment,
      requiredProperties: first.requiredProperties,
      finishingInspection: first.finishingInspection,
      assumptions: first.assumptions,
      analogues: first.analogues,
      requirementsBaselineRevisionId: first.requirementsBaselineRevisionId,
      actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
      actorSessionId: TEST_SESSION_IDS.ENGINEER,
      idempotencyKey: key,
      requestFingerprint: fingerprint,
    });
    expect(second.id).toBe(first.id);

    await expect(
      store.createCase({
        id: uuidv7(),
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: `${first.displayKey}-other`,
        function: first.function,
        criticality: first.criticality,
        substrate: first.substrate,
        substrateCondition: first.substrateCondition,
        geometryAccess: first.geometryAccess,
        environment: first.environment,
        requiredProperties: first.requiredProperties,
        finishingInspection: first.finishingInspection,
        assumptions: first.assumptions,
        analogues: first.analogues,
        requirementsBaselineRevisionId: first.requirementsBaselineRevisionId,
        actorPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        actorSessionId: TEST_SESSION_IDS.ENGINEER,
        idempotencyKey: key,
        requestFingerprint: hashCanonicalJson({ key, n: 2 }),
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });
});

describe('CS1: deterministic G0 and issued-artifact lineage', () => {
  it('persists UNCLASSIFIED as the exact deterministic PROHIBITED result and rejects a forged PASS', async () => {
    if (!baselineRevisionId) {
      throw new Error('A released DocumentRevision is required for CS1 integration tests.');
    }

    const created = await service.createCase(
      engineer,
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: `SYN-CS1-UNCLASSIFIED-${uuidv7()}`,
        function: 'synthetic application feasibility evaluation',
        criticality: 'UNCLASSIFIED',
        substrate: 'synthetic coupon',
        substrateCondition: 'named development condition',
        geometryAccess: 'open coupon face',
        environment: 'development cell',
        requiredProperties: 'no production performance commitment',
        finishingInspection: 'visual development inspection',
        assumptions: [],
        analogues: [
          {
            materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
            role: 'REFERENCE',
            rationale: 'Reference analogue only; not equivalence.',
          },
        ],
        requirementsBaselineRevisionId: baselineRevisionId,
      },
      uuidv7(),
    );
    const frozen = await service.freezeCase(
      engineer,
      created.id,
      { expectedRevision: created.revision },
      uuidv7(),
    );
    const detail = await service.evaluateCaseG0(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        requestedDisposition: 'DEVELOPMENT_REQUIRED',
        persistGaps: true,
      },
      uuidv7(),
    );

    expect(detail.latestEvaluation?.status).toBe('PROHIBITED');
    expect(detail.failedPredicates).toEqual([
      expect.objectContaining({
        code: 'DEFAULT_DENY',
        ownerSeat: 'APPLICATION',
        ownerPersonId: SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId,
        workItemDisplayId: expect.stringMatching(/^WORK-\d{6}$/),
      }),
    ]);

    const reevaluated = await service.evaluateCaseG0(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        requestedDisposition: 'DEVELOPMENT_REQUIRED',
        persistGaps: true,
      },
      uuidv7(),
    );
    expect(reevaluated.latestEvaluation?.status).toBe('PROHIBITED');
    const repeatedGaps = await prisma.processAssuranceGap.findMany({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        caseId: created.id,
        origin: 'GATE_EVALUATION',
        code: 'DEFAULT_DENY',
      },
      orderBy: { createdAt: 'asc' },
    });
    expect(repeatedGaps.map((gap) => gap.state).sort()).toEqual(['OPEN', 'SUPERSEDED']);
    const repeatedLinks = await prisma.processAssuranceGapWorkItem.findMany({
      where: { gapId: { in: repeatedGaps.map((gap) => gap.id) } },
    });
    expect(new Set(repeatedLinks.map((link) => link.workItemId)).size).toBe(1);
    const closureWorkItem = await prisma.workItem.findUniqueOrThrow({
      where: { id: repeatedLinks[0]?.workItemId ?? '' },
    });
    expect(closureWorkItem.accountableOwnerPersonId).toBe(SYNTHETIC_ROLE_PEOPLE.ENGINEER.personId);

    await expect(
      prisma.approvalEvent.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          actorPersonId: engineer.personId,
          actorSessionId: engineer.sessionId,
          seat: 'TECHNICAL',
          roleContext: 'DOCUMENT_CONTROLLER_ADMIN',
          authenticationContext: {
            authenticated: true,
            sessionId: engineer.sessionId,
          },
          targetType: 'ProcessAssuranceApplicationCase',
          targetId: created.id,
          targetRevision: frozen.revision,
          decision: 'APPROVE',
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.processAssuranceGap.create({
        data: {
          id: uuidv7(),
          organizationId: SYNTHETIC_ORGANIZATION_ID,
          projectId: SYNTHETIC_PROJECT_ID,
          pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
          caseId: created.id,
          origin: 'HUMAN_COMMAND',
          domain: null,
          code: 'MISASSIGNED_OWNER',
          message: 'This direct write names a person who does not hold the APPLICATION seat.',
          ownerSeat: 'APPLICATION',
          ownerPersonId: qualityEngineer.personId,
          createdByPersonId: engineer.personId,
          createdSessionId: engineer.sessionId,
        },
      }),
    ).rejects.toThrow();

    const persisted = await prisma.processAssuranceGateEvaluation.findUniqueOrThrow({
      where: { id: detail.latestEvaluationId ?? '' },
    });
    await expect(
      prisma.processAssuranceGateEvaluation.create({
        data: {
          id: uuidv7(),
          organizationId: persisted.organizationId,
          pilotId: persisted.pilotId,
          caseId: persisted.caseId,
          caseRevision: persisted.caseRevision,
          matrixId: persisted.matrixId,
          matrixVersion: persisted.matrixVersion,
          manifestId: persisted.manifestId,
          evaluatorPersonId: persisted.evaluatorPersonId,
          evaluatorSessionId: persisted.evaluatorSessionId,
          gate: 'G0',
          status: 'PASS',
          snapshotSha256: persisted.snapshotSha256,
          snapshot: persisted.snapshot as never,
          result: {
            gate: 'G0',
            status: 'PASS',
            ruleIds: [],
            gaps: [],
            productionReleaseState: 'NOT_AUTHORIZED',
          },
        },
      }),
    ).rejects.toThrow();
  });

  it('pins identity authority at freeze and forbids replacing a TECHNICAL FEASIBLE decision', async () => {
    if (!baselineRevisionId) {
      throw new Error('A released DocumentRevision is required for CS1 integration tests.');
    }

    const identityKey = `reviewed-reference-${uuidv7()}`;
    const identity = await prisma.processAssuranceMaterialIdentity.create({
      data: {
        id: uuidv7(),
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        identityKey,
        designationSystem: 'SYNTHETIC',
        designation: 'REVIEWED-REFERENCE',
        governingSpecFamily: 'SYNTHETIC-SPEC',
        governingSpecRevision: 'REV-A',
        fieldClassifications: { source: 'SYNTHETIC_FIXTURE' },
      },
    });
    disposableMaterialIdentityIds.push(identity.id);
    const created = await service.createCase(
      engineer,
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: `SYN-CS1-PINNED-${uuidv7()}`,
        function: 'synthetic reviewed-reference feasibility check',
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
            rationale: 'Reviewed synthetic reference; not equivalence.',
          },
        ],
        requirementsBaselineRevisionId: baselineRevisionId,
      },
      uuidv7(),
    );
    const frozen = await service.freezeCase(
      engineer,
      created.id,
      { expectedRevision: created.revision },
      uuidv7(),
    );

    await prisma.processAssuranceMaterialIdentity.update({
      where: { id: identity.id },
      data: { designation: 'MUTATED-LIVE', governingSpecRevision: 'REV-B' },
    });
    const evaluated = await service.evaluateCaseG0(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        requestedDisposition: 'FEASIBLE',
        persistGaps: true,
      },
      uuidv7(),
    );
    expect(evaluated.latestEvaluation?.status).toBe('PASS');
    const pinnedEvaluation = await prisma.processAssuranceGateEvaluation.findUniqueOrThrow({
      where: { id: evaluated.latestEvaluationId ?? '' },
    });
    expect(pinnedEvaluation.snapshot).toMatchObject({
      designation: 'REVIEWED-REFERENCE',
      governingSpecRevision: 'REV-A',
    });

    const feasible = await service.createDisposition(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        outcome: 'FEASIBLE',
        gateEvaluationId: evaluated.latestEvaluationId ?? '',
        claims: [
          {
            statement: 'The synthetic reviewed reference supports provisional feasibility.',
            basis: 'Pinned REV-A identity and deterministic G0 PASS.',
            inferred: false,
          },
        ],
        limits: [],
      },
      uuidv7(),
    );
    expect(feasible.authorityStrip.validity).toBe('VALID');
    expect(feasible.dispositions[0]?.outcome).toBe('FEASIBLE');
    const approval = await prisma.approvalEvent.findUniqueOrThrow({
      where: { id: feasible.dispositions[0]?.technicalApprovalEventId ?? '' },
    });
    expect(approval.authenticationContext).toMatchObject({
      authenticated: true,
      dispositionPayloadSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });

    const preliminaryEvaluation = await service.evaluateCaseG0(
      qualityEngineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        requestedDisposition: 'DEVELOPMENT_REQUIRED',
        persistGaps: true,
      },
      uuidv7(),
    );
    await expect(
      service.createDisposition(
        qualityEngineer,
        created.id,
        {
          expectedRevision: frozen.revision,
          outcome: 'DEVELOPMENT_REQUIRED',
          gateEvaluationId: preliminaryEvaluation.latestEvaluationId ?? '',
          claims: [],
          limits: [],
        },
        uuidv7(),
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    const dispositions = await prisma.processAssuranceFeasibilityDisposition.findMany({
      where: { organizationId: SYNTHETIC_ORGANIZATION_ID, caseId: created.id },
    });
    expect(dispositions).toHaveLength(1);
    expect(dispositions[0]).toMatchObject({ outcome: 'FEASIBLE', validity: 'VALID' });

    const withHumanGap = await service.createHumanGap(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        code: 'TECHNICAL_CLOSURE',
        message: 'Synthetic closure work remains owned by the named TECHNICAL seat.',
        ownerSeat: 'TECHNICAL',
        domain: null,
      },
      uuidv7(),
    );
    const humanGap = withHumanGap.gaps.find((gap) => gap.code === 'TECHNICAL_CLOSURE');
    const gapLink = await prisma.processAssuranceGapWorkItem.findFirstOrThrow({
      where: { gapId: humanGap?.id ?? '' },
      include: { workItem: true },
    });
    const technicalSeat = await prisma.processAssuranceAuthoritySeat.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        seat: 'TECHNICAL',
      },
    });
    expect(gapLink.workItem.accountableOwnerPersonId).toBe(technicalSeat.holderPersonId);
  });

  it('records and exports a preliminary disposition with byte-exact immutable content', async () => {
    if (!baselineRevisionId) {
      throw new Error('A released DocumentRevision is required for CS1 integration tests.');
    }

    const created = await service.createCase(
      engineer,
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: `SYN-CS1-PRELIMINARY-${uuidv7()}`,
        function: 'synthetic coupon repair development',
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
            materialIdentityKey: SYNTHETIC_MATERIAL_IDENTITY_KEYS.SAE_4340,
            role: 'REFERENCE',
            rationale: 'Reference analogue only; not equivalence.',
          },
        ],
        requirementsBaselineRevisionId: baselineRevisionId,
      },
      uuidv7(),
    );
    const frozen = await service.freezeCase(
      engineer,
      created.id,
      { expectedRevision: created.revision },
      uuidv7(),
    );
    const failedFeasible = await service.evaluateCaseG0(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        requestedDisposition: 'FEASIBLE',
        persistGaps: true,
      },
      uuidv7(),
    );
    expect(failedFeasible.latestEvaluation?.status).toBe('FAIL');
    const evaluated = await service.evaluateCaseG0(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        requestedDisposition: 'DEVELOPMENT_REQUIRED',
        persistGaps: true,
      },
      uuidv7(),
    );
    expect(evaluated.latestEvaluation?.status).toBe('FAIL');
    const obsoleteIssueGap = await prisma.processAssuranceGap.findFirstOrThrow({
      where: {
        organizationId: SYNTHETIC_ORGANIZATION_ID,
        caseId: created.id,
        code: 'ISSUE_UNVERIFIED',
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(obsoleteIssueGap.state).toBe('SUPERSEDED');

    const dispositionDetail = await service.createDisposition(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        outcome: 'DEVELOPMENT_REQUIRED',
        gateEvaluationId: evaluated.latestEvaluationId ?? '',
        claims: [
          {
            statement: 'Development work is required before any supported application claim.',
            basis: 'Frozen application case and deterministic G0 result.',
            inferred: false,
          },
        ],
        limits: [],
      },
      uuidv7(),
    );
    const disposition = dispositionDetail.dispositions.find((row) => row.validity === 'VALID');
    expect(disposition?.technicalApprovalEventId).toBeNull();

    const artifact = await service.exportFeasibility(
      engineer,
      created.id,
      {
        expectedRevision: frozen.revision,
        dispositionId: disposition?.id ?? '',
      },
      uuidv7(),
    );
    const content = Buffer.from(artifact.content);
    const packet = JSON.parse(content.toString('utf8')) as Record<string, unknown>;

    expect(createHash('sha256').update(content).digest('hex')).toBe(artifact.contentSha256);
    expect(packet['label']).toBe(PILOT_NOT_PRODUCTION_RELEASE_LABEL);
    expect(packet['productionReleaseState']).toBe('NOT_AUTHORIZED');
    expect(packet['approvalState']).toBe('PRELIMINARY_NO_TECHNICAL_APPROVAL');

    await expect(
      prisma.processAssuranceIssuedArtifact.update({
        where: { id: artifact.id },
        data: { approvalState: 'TECHNICAL_APPROVED' },
      }),
    ).rejects.toThrow();
  });

  it('rejects a correctly hashed frozen snapshot whose content differs from the case', async () => {
    if (!baselineRevisionId) {
      throw new Error('A released DocumentRevision is required for CS1 integration tests.');
    }

    const created = await service.createCase(
      engineer,
      {
        projectId: SYNTHETIC_PROJECT_ID,
        pilotId: SYNTHETIC_PROCESS_ASSURANCE_PILOT_ID,
        displayKey: `SYN-CS1-BAD-SNAPSHOT-${uuidv7()}`,
        function: 'authoritative frozen function text',
        criticality: 'DEVELOPMENT',
        substrate: 'synthetic coupon',
        substrateCondition: 'named development condition',
        geometryAccess: 'open coupon face',
        environment: 'development cell',
        requiredProperties: 'development evidence only',
        finishingInspection: 'visual development inspection',
        assumptions: [],
        analogues: [],
        requirementsBaselineRevisionId: baselineRevisionId,
      },
      uuidv7(),
    );
    const badSnapshot = {
      displayKey: created.displayKey,
      function: 'fabricated frozen function text',
      criticality: created.criticality,
      substrate: created.substrate,
      substrateCondition: created.substrateCondition,
      geometryAccess: created.geometryAccess,
      environment: created.environment,
      requiredProperties: created.requiredProperties,
      finishingInspection: created.finishingInspection,
      assumptions: created.assumptions,
      analogues: created.analogues,
      requirementsBaselineRevisionId: created.requirementsBaselineRevisionId,
      caseId: created.id,
      organizationId: created.organizationId,
      projectId: created.projectId,
      pilotId: created.pilotId,
      revision: created.revision + 1,
      dataClassification: 'SYNTHETIC',
    };

    await expect(
      prisma.processAssuranceApplicationCase.update({
        where: { id: created.id },
        data: {
          state: 'FROZEN',
          revision: { increment: 1 },
          frozenSnapshot: badSnapshot,
          frozenSnapshotSha256: hashCanonicalJson(badSnapshot),
          frozenAt: new Date(),
          frozenByPersonId: engineer.personId,
          frozenBySessionId: engineer.sessionId,
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.processAssuranceApplicationCase.findUniqueOrThrow({
        where: { id: created.id },
        select: { state: true },
      }),
    ).resolves.toEqual({ state: 'DRAFT' });
  });
});
