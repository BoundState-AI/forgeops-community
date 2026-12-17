// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import 'dotenv/config';
import 'reflect-metadata';

import { createHash, randomUUID } from 'node:crypto';

import {
  SYNTHETIC_ORGANIZATION_ID,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_ROLE_PEOPLE,
  type AuthenticatedPrincipal,
} from '@forgeops/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AuditService } from '../../src/audit/audit.service';
import { ForgeOpsError } from '../../src/common/http/forgeops-error';
import { DirectoryService } from '../../src/directory/directory.service';
import { PrismaDirectoryStore } from '../../src/directory/prisma-directory.store';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { DEFAULT_POLICY_ENGINE, PolicyService } from '../../src/policy/policy.service';
import { PrismaProgramsStore } from '../../src/programs/prisma-programs.store';
import { ProgramsService } from '../../src/programs/programs.service';
import { PrismaRelationshipsStore } from '../../src/relationships/prisma-relationships.store';
import { RelationshipsService } from '../../src/relationships/relationships.service';
import { PrismaDecisionsStore } from '../../src/decisions/prisma-decisions.store';
import { DecisionsService } from '../../src/decisions/decisions.service';
import { PrismaRisksStore } from '../../src/risks/prisma-risks.store';
import { RisksService } from '../../src/risks/risks.service';
import { PrismaTraceabilityStore } from '../../src/traceability/prisma-traceability.store';
import { TraceabilityService } from '../../src/traceability/traceability.service';
import { TailoringService } from '../../src/tailoring/tailoring.service';
import { PrismaTailoringStore } from '../../src/tailoring/prisma-tailoring.store';
import { WorkService } from '../../src/work/work.service';
import { PrismaWorkStore } from '../../src/work/prisma-work.store';
import type { EvidenceGatePort } from '../../src/work/evidence-gate.port';
import { EvidenceService } from '../../src/evidence/evidence.service';
import { PrismaEvidenceStore } from '../../src/evidence/prisma-evidence.store';
import { SYSTEM_TRACEABILITY_RENDERERS } from '../../src/traceability/traceability-renderers';
import {
  deleteActivityEventsForTest,
  deleteDecisionsForTest,
  deleteEvidenceRecordsForTest,
  deleteRelationshipsForTest,
  deleteRisksForTest,
  deleteTraceabilityReportsForTest,
} from './m2-5-test-cleanup';
import { deleteWorkItemsForTest } from './work-item-test-cleanup';

let prisma: PrismaService;
let decisions: DecisionsService;
let risks: RisksService;
let traceability: TraceabilityService;
let relationships: RelationshipsService;
let tailoring: TailoringService;
let work: WorkService;
let evidence: EvidenceService;

const organizationId = SYNTHETIC_ORGANIZATION_ID;
const projectId = SYNTHETIC_PROJECT_ID;
const program = SYNTHETIC_ROLE_PEOPLE.PROGRAM_PROJECT_MANAGER;
const quality = SYNTHETIC_ROLE_PEOPLE.QUALITY_ENGINEER;
const managerSessionId = randomUUID();
const qualitySessionId = randomUUID();
const sessionExpiresAt = new Date('2035-01-01T00:00:00.000Z');

let managerPrincipal: AuthenticatedPrincipal;
let qualityPrincipal: AuthenticatedPrincipal;

const evidenceGate: EvidenceGatePort = {
  snapshot: async () => ({
    requiredEvidenceAndPassingVerification: false,
    verificationRetractable: false,
  }),
};

const createdDecisionIds: string[] = [];
const createdRiskIds: string[] = [];
const createdReportIds: string[] = [];
const createdWorkItemIds: string[] = [];
const createdRelationshipIds: string[] = [];
const createdEvidenceRecordIds: string[] = [];

beforeAll(async () => {
  prisma = new PrismaService();
  await Promise.all(
    [
      { id: managerSessionId, person: program },
      { id: qualitySessionId, person: quality },
    ].map(({ id, person }) =>
      prisma.authSession.create({
        data: {
          id,
          organizationId,
          personId: person.personId,
          identityId: person.identityId,
          tokenHash: createHash('sha256').update(`m2-5-integration:${id}`).digest('hex'),
          expiresAt: sessionExpiresAt,
          revokedAt: null,
        },
      }),
    ),
  );
  managerPrincipal = {
    organizationId,
    personId: program.personId,
    sessionId: managerSessionId,
    displayName: program.displayName,
    email: program.email,
    roleKeys: ['PROGRAM_PROJECT_MANAGER'],
    expiresAt: sessionExpiresAt.toISOString(),
  };
  qualityPrincipal = {
    organizationId,
    personId: quality.personId,
    sessionId: qualitySessionId,
    displayName: quality.displayName,
    email: quality.email,
    roleKeys: ['QUALITY_ENGINEER'],
    expiresAt: sessionExpiresAt.toISOString(),
  };
  const audit = new AuditService(
    () => new Date(),
    () => randomUUID(),
  );
  const policy = new PolicyService(DEFAULT_POLICY_ENGINE);
  const directory = new DirectoryService(new PrismaDirectoryStore(prisma, audit), policy);
  const programs = new ProgramsService(new PrismaProgramsStore(prisma), policy);
  tailoring = new TailoringService(new PrismaTailoringStore(prisma, audit), policy, programs);
  const workStore = new PrismaWorkStore(prisma, audit);
  work = new WorkService(workStore, policy, directory, programs, evidenceGate);
  relationships = new RelationshipsService(new PrismaRelationshipsStore(prisma, audit), policy);
  evidence = new EvidenceService(new PrismaEvidenceStore(prisma, audit), policy, relationships);
  decisions = new DecisionsService(
    new PrismaDecisionsStore(prisma, audit),
    policy,
    relationships,
    programs,
    directory,
  );
  risks = new RisksService(
    new PrismaRisksStore(prisma, audit),
    policy,
    relationships,
    programs,
    directory,
  );
  const traceStore = new PrismaTraceabilityStore(prisma, audit);
  traceability = new TraceabilityService(
    policy,
    programs,
    tailoring,
    work,
    relationships,
    evidence,
    directory,
    decisions,
    risks,
    traceStore,
    SYSTEM_TRACEABILITY_RENDERERS,
  );
});

afterAll(async () => {
  const failures: unknown[] = [];
  const createdActivityEventIds: string[] = [];
  const attempt = async (cleanup: () => Promise<void>): Promise<void> => {
    try {
      await cleanup();
    } catch (error) {
      failures.push(error);
    }
  };

  await attempt(async () => {
    const [decisionRevisions, riskRevisions] = await Promise.all([
      prisma.decisionRevision.findMany({
        where: { decisionId: { in: createdDecisionIds } },
        select: { id: true },
      }),
      prisma.riskRevision.findMany({
        where: { riskId: { in: createdRiskIds } },
        select: { id: true },
      }),
    ]);
    const objectIds = [
      ...createdDecisionIds,
      ...decisionRevisions.map((revision) => revision.id),
      ...createdRiskIds,
      ...riskRevisions.map((revision) => revision.id),
      ...createdReportIds,
      ...createdWorkItemIds,
      ...createdRelationshipIds,
      ...createdEvidenceRecordIds,
    ];
    const activityEvents = await prisma.activityEvent.findMany({
      where: { organizationId, objectId: { in: objectIds } },
      select: { id: true },
    });
    createdActivityEventIds.push(...activityEvents.map((event) => event.id));
  });
  await attempt(() => deleteRelationshipsForTest(prisma, createdRelationshipIds));
  for (const id of createdReportIds) {
    await attempt(() => deleteTraceabilityReportsForTest(prisma, { id }));
  }
  for (const id of createdDecisionIds) {
    await attempt(() => deleteDecisionsForTest(prisma, { id }));
  }
  for (const id of createdRiskIds) {
    await attempt(() => deleteRisksForTest(prisma, { id }));
  }
  await attempt(() => deleteEvidenceRecordsForTest(prisma, createdEvidenceRecordIds));
  for (const id of createdWorkItemIds) {
    await attempt(() => deleteWorkItemsForTest(prisma, { id }));
  }
  await attempt(() => deleteActivityEventsForTest(prisma, createdActivityEventIds));
  await prisma.$disconnect();
  if (failures.length > 0) {
    throw new AggregateError(failures, 'M2.5 integration cleanup failed.');
  }
});

function trackDecision(id: string): void {
  if (!createdDecisionIds.includes(id)) createdDecisionIds.push(id);
}
function trackRisk(id: string): void {
  if (!createdRiskIds.includes(id)) createdRiskIds.push(id);
}
function trackReport(id: string): void {
  if (!createdReportIds.includes(id)) createdReportIds.push(id);
}
function trackWorkItem(id: string): void {
  if (!createdWorkItemIds.includes(id)) createdWorkItemIds.push(id);
}
function trackRelationship(id: string): void {
  if (!createdRelationshipIds.includes(id)) createdRelationshipIds.push(id);
}
function trackEvidenceRecord(id: string): void {
  if (!createdEvidenceRecordIds.includes(id)) createdEvidenceRecordIds.push(id);
}

function expectOneFulfilledAndOneConflict(results: readonly PromiseSettledResult<unknown>[]): void {
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  const rejected = results.find(
    (result): result is PromiseRejectedResult => result.status === 'rejected',
  );
  expect(rejected).toBeDefined();
  if (!rejected) throw new Error('Concurrent revision contract requires one rejected writer.');
  const reason: unknown = rejected.reason;
  expect(reason).toBeInstanceOf(ForgeOpsError);
  if (!(reason instanceof ForgeOpsError)) {
    throw new Error('Concurrent revision rejection must be a ForgeOpsError.');
  }
  expect(reason.code).toBe('CONFLICT');
}

describe('M2.5: live PostgreSQL decision and risk concurrent revision contract', () => {
  it('exactly one successor succeeds for concurrent Decision revision from same predecessor; one conflicts (bounded)', async () => {
    const base = await decisions.create(managerPrincipal, {
      projectId,
      question: `Concurrent dec ${randomUUID().slice(0, 8)}`,
      context: null,
      constraints: null,
      selectedOption: 'Base',
      rationale: 'base',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: program.personId,
      decisionDate: '2026-08-16T00:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'Base', description: null, selected: true }],
      consultedPersonIds: [],
    });
    trackDecision(base.decision.id);

    const latest = base.latestRevision;
    const revParams = {
      expectedRevisionNumber: 2,
      predecessorRevisionId: latest.id,
      question: latest.question,
      context: latest.context,
      constraints: latest.constraints,
      selectedOption: 'Rev1',
      rationale: 'rev1',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: program.personId,
      decisionDate: '2026-08-16T00:01:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'Rev1', description: null, selected: true }],
      consultedPersonIds: [],
    };

    const [a, b] = await Promise.allSettled([
      decisions.createRevision(managerPrincipal, base.decision.id, revParams),
      decisions.createRevision(managerPrincipal, base.decision.id, revParams),
    ]);

    expectOneFulfilledAndOneConflict([a, b]);
  }, 20_000);

  it('exactly one successor succeeds for concurrent Risk revision from same predecessor; one conflicts (bounded)', async () => {
    const base = await risks.create(managerPrincipal, {
      projectId,
      title: `Concurrent risk ${randomUUID().slice(0, 8)}`,
      description: 's',
      cause: 's',
      event: 's',
      consequence: 's',
      likelihood: 1,
      severity: 2,
      detectability: null,
      mitigationOwnerPersonId: program.personId,
      mitigationPlan: 'p',
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-08-16T00:00:00.000Z',
      state: 'OPEN',
      rationale: 'base',
    });
    trackRisk(base.risk.id);

    const latest = base.latestRevision;
    const revParams = {
      expectedRevisionNumber: 2,
      predecessorRevisionId: latest.id,
      title: latest.title,
      description: latest.description,
      cause: latest.cause,
      event: latest.event,
      consequence: latest.consequence,
      likelihood: latest.likelihood,
      severity: latest.severity,
      detectability: latest.detectability,
      mitigationOwnerPersonId: program.personId,
      mitigationPlan: latest.mitigationPlan,
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-08-16T00:01:00.000Z',
      state: 'MITIGATING',
      rationale: 'rev1',
    };

    const [a, b] = await Promise.allSettled([
      risks.createRevision(managerPrincipal, base.risk.id, revParams),
      risks.createRevision(managerPrincipal, base.risk.id, revParams),
    ]);

    expectOneFulfilledAndOneConflict([a, b]);
  }, 20_000);
});

describe('M2.5: live PostgreSQL tenant-scoped sequence allocation', () => {
  it('same-type concurrent creates allocate unique consecutive sequences that agree with nextValue', async () => {
    const [decisionSequenceBefore, riskSequenceBefore] = await Promise.all([
      prisma.decisionSequence.findUniqueOrThrow({ where: { organizationId } }),
      prisma.riskSequence.findUniqueOrThrow({ where: { organizationId } }),
    ]);
    const createDecision = (suffix: string) =>
      decisions.create(managerPrincipal, {
        projectId,
        question: `Seq dec ${suffix} ${randomUUID().slice(0, 8)}`,
        context: null,
        constraints: null,
        selectedOption: 'S',
        rationale: 's',
        evidenceSummary: null,
        dissentOrUncertainty: null,
        decisionOwnerPersonId: program.personId,
        decisionAuthorityPersonId: program.personId,
        decisionDate: '2026-08-16T00:00:00.000Z',
        reconsiderationTrigger: null,
        reviewDate: null,
        alternatives: [{ label: 'S', description: null, selected: true }],
        consultedPersonIds: [],
      });
    const createRisk = (suffix: string) =>
      risks.create(managerPrincipal, {
        projectId,
        title: `Seq risk ${suffix} ${randomUUID().slice(0, 8)}`,
        description: 's',
        cause: 's',
        event: 's',
        consequence: 's',
        likelihood: 1,
        severity: 1,
        detectability: null,
        mitigationOwnerPersonId: program.personId,
        mitigationPlan: 'p',
        residualLikelihood: null,
        residualSeverity: null,
        reviewDate: '2026-08-16T00:00:00.000Z',
        state: 'OPEN',
        rationale: 's',
      });

    const [decisionA, decisionB, riskA, riskB] = await Promise.all([
      createDecision('A'),
      createDecision('B'),
      createRisk('A'),
      createRisk('B'),
    ]);
    for (const result of [decisionA, decisionB]) trackDecision(result.decision.id);
    for (const result of [riskA, riskB]) trackRisk(result.risk.id);

    const [decisionRoots, riskRoots, decisionSequenceAfter, riskSequenceAfter] = await Promise.all([
      prisma.decision.findMany({
        where: { id: { in: [decisionA.decision.id, decisionB.decision.id] } },
        select: { displayId: true, sequenceNumber: true },
      }),
      prisma.risk.findMany({
        where: { id: { in: [riskA.risk.id, riskB.risk.id] } },
        select: { displayId: true, sequenceNumber: true },
      }),
      prisma.decisionSequence.findUniqueOrThrow({ where: { organizationId } }),
      prisma.riskSequence.findUniqueOrThrow({ where: { organizationId } }),
    ]);
    const decisionNumbers = decisionRoots
      .map((root) => root.sequenceNumber)
      .sort((left, right) => left - right);
    const riskNumbers = riskRoots
      .map((root) => root.sequenceNumber)
      .sort((left, right) => left - right);
    expect(decisionNumbers).toEqual([
      decisionSequenceBefore.nextValue,
      decisionSequenceBefore.nextValue + 1,
    ]);
    expect(riskNumbers).toEqual([riskSequenceBefore.nextValue, riskSequenceBefore.nextValue + 1]);

    expect(decisionSequenceAfter.nextValue).toBe(decisionSequenceBefore.nextValue + 2);
    expect(riskSequenceAfter.nextValue).toBe(riskSequenceBefore.nextValue + 2);

    for (const root of decisionRoots) {
      expect(root.displayId).toBe(`DEC-${String(root.sequenceNumber).padStart(6, '0')}`);
    }
    for (const root of riskRoots) {
      expect(root.displayId).toBe(`RISK-${String(root.sequenceNumber).padStart(6, '0')}`);
    }
  }, 20_000);
});

describe('M2.5: live PostgreSQL same-transaction ActivityEvent contract', () => {
  it('writes ActivityEvent for create and revise; forced audit failure rolls back Decision create', async () => {
    const created = await decisions.create(managerPrincipal, {
      projectId,
      question: `Audit dec ${randomUUID().slice(0, 8)}`,
      context: null,
      constraints: null,
      selectedOption: 'X',
      rationale: 'audit',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: program.personId,
      decisionDate: '2026-08-16T00:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'X', description: null, selected: true }],
      consultedPersonIds: [quality.personId],
    });
    trackDecision(created.decision.id);

    const createEvents = await prisma.activityEvent.findMany({
      where: { organizationId, objectType: 'Decision', objectId: created.decision.id },
    });
    expect(createEvents.some((e) => e.action === 'decision.create')).toBe(true);

    const rev = await decisions.createRevision(managerPrincipal, created.decision.id, {
      expectedRevisionNumber: 2,
      predecessorRevisionId: created.latestRevision.id,
      question: created.latestRevision.question,
      context: created.latestRevision.context,
      constraints: created.latestRevision.constraints,
      selectedOption: 'X2',
      rationale: 'audit rev',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: program.personId,
      decisionDate: '2026-08-16T00:02:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'X2', description: null, selected: true }],
      consultedPersonIds: [],
    });
    const revEvents = await prisma.activityEvent.findMany({
      where: { organizationId, objectType: 'DecisionRevision', objectId: rev.latestRevision.id },
    });
    expect(revEvents.some((e) => e.action === 'decision.revise')).toBe(true);

    const failedQuestion = `Rolled back audit ${randomUUID()}`;
    const sequenceBefore = await prisma.decisionSequence.findUniqueOrThrow({
      where: { organizationId },
    });
    const failingAudit = new AuditService(
      () => new Date(),
      () => randomUUID(),
    );
    vi.spyOn(failingAudit, 'record').mockRejectedValueOnce(
      new Error('forced Decision audit failure'),
    );
    const failingStore = new PrismaDecisionsStore(prisma, failingAudit);
    await expect(
      failingStore.createRootAndFirstRevision({
        organizationId,
        projectId,
        createdByPersonId: managerPrincipal.personId,
        actorSessionId: managerPrincipal.sessionId,
        question: failedQuestion,
        context: null,
        constraints: null,
        selectedOption: 'Rollback',
        rationale: 'The audit write must fail.',
        evidenceSummary: null,
        dissentOrUncertainty: null,
        decisionOwnerPersonId: managerPrincipal.personId,
        decisionAuthorityPersonId: managerPrincipal.personId,
        decisionDate: new Date('2026-08-16T00:03:00.000Z'),
        reconsiderationTrigger: null,
        reviewDate: null,
        recordedByPersonId: managerPrincipal.personId,
        alternatives: [{ label: 'Rollback', description: null, selected: true }],
        consultedPersonIds: [],
      }),
    ).rejects.toThrow('forced Decision audit failure');

    const [rolledBackRevision, sequenceAfter] = await Promise.all([
      prisma.decisionRevision.findFirst({ where: { organizationId, question: failedQuestion } }),
      prisma.decisionSequence.findUniqueOrThrow({ where: { organizationId } }),
    ]);
    expect(rolledBackRevision).toBeNull();
    expect(sequenceAfter.nextValue).toBe(sequenceBefore.nextValue);

    const unauditedDecisionId = randomUUID();
    const mismatchedActivityEventId = randomUUID();
    const unauditedSequence = sequenceAfter.nextValue + 1_000_000;
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.decision.create({
          data: {
            id: unauditedDecisionId,
            organizationId,
            projectId,
            displayId: `DEC-${String(unauditedSequence).padStart(6, '0')}`,
            sequenceNumber: unauditedSequence,
            createdByPersonId: managerPrincipal.personId,
            createdBySessionId: managerPrincipal.sessionId,
          },
        });
        await transaction.activityEvent.create({
          data: {
            id: mismatchedActivityEventId,
            organizationId,
            actorPersonId: managerPrincipal.personId,
            actorSessionId: managerPrincipal.sessionId,
            action: 'decision.create',
            objectType: 'Decision',
            objectId: randomUUID(),
            correlationId: `m25-audit-guard-${randomUUID().slice(0, 8)}`,
            summary: 'Mismatched audit event must not satisfy the Decision guard.',
            details: { fixture: true },
          },
        });
      }),
    ).rejects.toThrow(/requires ActivityEvent decision\.create in the same transaction/i);

    const [unauditedDecision, mismatchedActivityEvent] = await Promise.all([
      prisma.decision.findUnique({ where: { id: unauditedDecisionId } }),
      prisma.activityEvent.findUnique({ where: { id: mismatchedActivityEventId } }),
    ]);
    expect(unauditedDecision).toBeNull();
    expect(mismatchedActivityEvent).toBeNull();
  });
});

describe('M2.5: live PostgreSQL append-only enforcement', () => {
  it('rejects UPDATE/DELETE/TRUNCATE on Decision, DecisionRevision, DecisionAlternative, DecisionConsultedParticipant, Risk, RiskRevision, TraceabilityReport, TraceabilityReportArtifact', async () => {
    const d = await decisions.create(managerPrincipal, {
      projectId,
      question: `Append dec ${randomUUID().slice(0, 8)}`,
      context: null,
      constraints: null,
      selectedOption: 'A',
      rationale: 'a',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: program.personId,
      decisionDate: '2026-08-16T00:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'A', description: null, selected: true }],
      consultedPersonIds: [quality.personId],
    });
    trackDecision(d.decision.id);

    await expect(
      prisma.decision.update({ where: { id: d.decision.id }, data: { displayId: 'DEC-999999' } }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    await expect(
      prisma.decisionRevision.update({
        where: { id: d.latestRevision.id },
        data: { question: 'tamper' },
      }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    const [alternative] = d.alternatives;
    if (!alternative) throw new Error('Decision fixture must include its selected alternative.');
    await expect(
      prisma.decisionAlternative.update({
        where: { id: alternative.id },
        data: { label: 'tamper' },
      }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    const [consultedParticipant] = d.consultedParticipants;
    if (!consultedParticipant) throw new Error('Decision fixture must include a consulted person.');
    await expect(
      prisma.decisionConsultedParticipant.delete({
        where: { id: consultedParticipant.id },
      }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    const r = await risks.create(managerPrincipal, {
      projectId,
      title: `Append risk ${randomUUID().slice(0, 8)}`,
      description: 's',
      cause: 's',
      event: 's',
      consequence: 's',
      likelihood: 1,
      severity: 1,
      detectability: null,
      mitigationOwnerPersonId: program.personId,
      mitigationPlan: 'p',
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-08-16T00:00:00.000Z',
      state: 'OPEN',
      rationale: 's',
    });
    trackRisk(r.risk.id);

    await expect(
      prisma.risk.update({ where: { id: r.risk.id }, data: { displayId: 'RISK-999999' } }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    await expect(
      prisma.riskRevision.delete({ where: { id: r.latestRevision.id } }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    const requirementSet = await prisma.requirementSet.findFirstOrThrow({
      where: { organizationId, sourceFileName: 'synthetic-m25-pilot-requirements.json' },
      select: { id: true },
    });
    const report = await traceability.captureReport(qualityPrincipal, {
      projectId,
      requirementSetId: requirementSet.id,
    });
    trackReport(report.id);
    const artifact = await prisma.traceabilityReportArtifact.findFirstOrThrow({
      where: { organizationId, traceabilityReportId: report.id },
      select: { id: true },
    });

    await expect(
      prisma.traceabilityReport.update({
        where: { id: report.id },
        data: { snapshotSha256: 'f'.repeat(64) },
      }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    await expect(
      prisma.traceabilityReportArtifact.delete({ where: { id: artifact.id } }),
    ).rejects.toThrow(/Direct mutation of append-only M2.5 core row is forbidden/);

    await expect(prisma.$executeRaw`TRUNCATE decision_alternatives`).rejects.toThrow(
      /Direct mutation of append-only M2.5 core row is forbidden/,
    );
  });
});

describe('M2.5: live PostgreSQL score CHECK and tenant-carrying FK contracts', () => {
  it('risk score CHECK rejects a revision whose score does not equal likelihood*severity (using valid parent)', async () => {
    const parent = await risks.create(managerPrincipal, {
      projectId,
      title: `Score parent ${randomUUID().slice(0, 8)}`,
      description: 's',
      cause: 's',
      event: 's',
      consequence: 's',
      likelihood: 2,
      severity: 3,
      detectability: null,
      mitigationOwnerPersonId: program.personId,
      mitigationPlan: 'p',
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-08-16T00:00:00.000Z',
      state: 'OPEN',
      rationale: 's',
    });
    trackRisk(parent.risk.id);

    await expect(
      prisma.riskRevision.create({
        data: {
          id: randomUUID(),
          organizationId,
          riskId: parent.risk.id,
          revisionNumber: 2,
          title: parent.latestRevision.title,
          description: parent.latestRevision.description,
          cause: parent.latestRevision.cause,
          event: parent.latestRevision.event,
          consequence: parent.latestRevision.consequence,
          likelihood: parent.latestRevision.likelihood,
          severity: parent.latestRevision.severity,
          detectability: null,
          riskScore: 99,
          mitigationOwnerPersonId: program.personId,
          mitigationPlan: parent.latestRevision.mitigationPlan,
          residualLikelihood: null,
          residualSeverity: null,
          residualScore: null,
          reviewDate: new Date(),
          state: 'OPEN',
          rationale: 'bad',
          recordedByPersonId: program.personId,
          predecessorRevisionId: parent.latestRevision.id,
        },
      }),
    ).rejects.toThrow(/risk_revisions_score_check|check constraint/i);

    await expect(
      prisma.riskRevision.create({
        data: {
          id: randomUUID(),
          organizationId,
          riskId: parent.risk.id,
          revisionNumber: 2,
          title: parent.latestRevision.title,
          description: parent.latestRevision.description,
          cause: parent.latestRevision.cause,
          event: parent.latestRevision.event,
          consequence: parent.latestRevision.consequence,
          likelihood: parent.latestRevision.likelihood,
          severity: parent.latestRevision.severity,
          detectability: null,
          riskScore: 6,
          mitigationOwnerPersonId: program.personId,
          mitigationPlan: parent.latestRevision.mitigationPlan,
          residualLikelihood: 2,
          residualSeverity: 3,
          residualScore: 5,
          reviewDate: new Date(),
          state: 'OPEN',
          rationale: 'bad residual score',
          recordedByPersonId: program.personId,
          predecessorRevisionId: parent.latestRevision.id,
        },
      }),
    ).rejects.toThrow(/risk_revisions_residual_score_check|check constraint/i);
  });

  it('tenant-carrying FK rejects a row that references a project from another tenant (using valid rows on both sides)', async () => {
    const otherOrg = randomUUID();
    await prisma.organization.create({
      data: {
        id: otherOrg,
        legalName: 'X',
        displayName: 'X',
        status: 'ACTIVE',
        timezone: 'UTC',
        dataRetentionPolicy: { fixture: true },
        securityConfiguration: { fixture: true, controlledDataAdmitted: false },
      },
    });
    const otherProgramId = randomUUID();
    await prisma.program.create({
      data: {
        id: otherProgramId,
        organizationId: otherOrg,
        name: 'Cross-tenant FK program',
        description: 'Synthetic cross-tenant FK fixture.',
      },
    });
    const otherProjectId = randomUUID();
    await prisma.project.create({
      data: {
        id: otherProjectId,
        organizationId: otherOrg,
        programId: otherProgramId,
        name: 'X',
        description: 'Cross-tenant FK fixture.',
        status: 'ACTIVE',
      },
    });

    await expect(
      prisma.decision.create({
        data: {
          id: randomUUID(),
          organizationId,
          projectId: otherProjectId,
          displayId: 'DEC-999999',
          sequenceNumber: 999999,
          createdByPersonId: program.personId,
        },
      }),
    ).rejects.toThrow(/foreign key|violates foreign key|decisions_project_fkey/i);

    await prisma.project.delete({ where: { id: otherProjectId } });
    await prisma.program.delete({ where: { id: otherProgramId } });
    await prisma.organization.delete({ where: { id: otherOrg } });
  });
});

describe('M2.5: live PostgreSQL relationship endpoint/pin rejection for DECISION_REVISION and RISK_REVISION', () => {
  it('rejects direct SQL inserts missing pin, with mismatched pin, and cross-tenant pin (parameterized)', async () => {
    const d = await decisions.create(managerPrincipal, {
      projectId,
      question: `Pin dec ${randomUUID().slice(0, 8)}`,
      context: null,
      constraints: null,
      selectedOption: 'P',
      rationale: 'p',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: program.personId,
      decisionDate: '2026-08-16T00:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'P', description: null, selected: true }],
      consultedPersonIds: [],
    });
    trackDecision(d.decision.id);
    const decId = d.decision.id;
    const risk = await risks.create(managerPrincipal, {
      projectId,
      title: `Pin risk ${randomUUID().slice(0, 8)}`,
      description: 'Synthetic risk pin fixture.',
      cause: 'Synthetic cause.',
      event: 'Synthetic event.',
      consequence: 'Synthetic consequence.',
      likelihood: 1,
      severity: 1,
      detectability: null,
      mitigationOwnerPersonId: program.personId,
      mitigationPlan: 'Synthetic mitigation.',
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-08-16T00:00:00.000Z',
      state: 'OPEN',
      rationale: 'Synthetic risk pin contract.',
    });
    trackRisk(risk.risk.id);

    const targetWork = await prisma.workItem.findFirstOrThrow({
      where: { organizationId, projectId },
      orderBy: { sequenceNumber: 'asc' },
      select: { id: true, version: true },
    });

    await expect(
      prisma.$executeRaw`
        INSERT INTO relationships (
          relationship_id, organization_id, type,
          source_object_type, source_object_id, source_revision_kind, source_revision_ref,
          target_object_type, target_object_id, target_revision_kind, target_revision_ref,
          created_by_person_id, created_at, valid_from
        ) VALUES (
          gen_random_uuid(), ${organizationId}::uuid, 'AFFECTS',
          'Decision', ${decId}::uuid, NULL, NULL,
          'WorkItem', ${targetWork.id}::uuid, 'WORK_ITEM_VERSION', jsonb_build_object('kind','WORK_ITEM_VERSION','version',${targetWork.version}::integer),
          ${managerPrincipal.personId}::uuid, now(), now()
        )
      `,
    ).rejects.toThrow(/DECISION_REVISION|pin|revision|validate/i);

    await expect(
      prisma.$executeRaw`
        INSERT INTO relationships (
          relationship_id, organization_id, type,
          source_object_type, source_object_id, source_revision_kind, source_revision_ref,
          target_object_type, target_object_id, target_revision_kind, target_revision_ref,
          created_by_person_id, created_at, valid_from
        ) VALUES (
          gen_random_uuid(), ${organizationId}::uuid, 'AFFECTS',
          'Decision', ${decId}::uuid, 'DECISION_REVISION', jsonb_build_object('kind','DECISION_REVISION','revisionId',${randomUUID()}::uuid),
          'WorkItem', ${targetWork.id}::uuid, 'WORK_ITEM_VERSION', jsonb_build_object('kind','WORK_ITEM_VERSION','version',${targetWork.version}::integer),
          ${managerPrincipal.personId}::uuid, now(), now()
        )
      `,
    ).rejects.toThrow(/DECISION_REVISION|pin|revision|validate/i);

    await expect(
      prisma.$executeRaw`
        INSERT INTO relationships (
          relationship_id, organization_id, type,
          source_object_type, source_object_id, source_revision_kind, source_revision_ref,
          target_object_type, target_object_id, target_revision_kind, target_revision_ref,
          created_by_person_id, created_at, valid_from
        ) VALUES (
          gen_random_uuid(), ${organizationId}::uuid, 'MITIGATES',
          'WorkItem', ${targetWork.id}::uuid, 'WORK_ITEM_VERSION', jsonb_build_object('kind','WORK_ITEM_VERSION','version',${targetWork.version}::integer),
          'Risk', ${risk.risk.id}::uuid, NULL, NULL,
          ${managerPrincipal.personId}::uuid, now(), now()
        )
      `,
    ).rejects.toThrow(/RISK_REVISION|pin|revision|validate/i);

    await expect(
      prisma.$executeRaw`
        INSERT INTO relationships (
          relationship_id, organization_id, type,
          source_object_type, source_object_id, source_revision_kind, source_revision_ref,
          target_object_type, target_object_id, target_revision_kind, target_revision_ref,
          created_by_person_id, created_at, valid_from
        ) VALUES (
          gen_random_uuid(), ${organizationId}::uuid, 'MITIGATES',
          'WorkItem', ${targetWork.id}::uuid, 'WORK_ITEM_VERSION', jsonb_build_object('kind','WORK_ITEM_VERSION','version',${targetWork.version}::integer),
          'Risk', ${risk.risk.id}::uuid, 'RISK_REVISION', jsonb_build_object('kind','RISK_REVISION','revisionId',${randomUUID()}::uuid),
          ${managerPrincipal.personId}::uuid, now(), now()
        )
      `,
    ).rejects.toThrow(/RISK_REVISION|pin|revision|validate/i);

    const otherOrg = randomUUID();
    await prisma.organization.create({
      data: {
        id: otherOrg,
        legalName: 'Y',
        displayName: 'Y',
        status: 'ACTIVE',
        timezone: 'UTC',
        dataRetentionPolicy: { fixture: true },
        securityConfiguration: { fixture: true, controlledDataAdmitted: false },
      },
    });
    const otherProgram = randomUUID();
    await prisma.program.create({
      data: {
        id: otherProgram,
        organizationId: otherOrg,
        name: 'Cross-tenant relationship program',
        description: 'Synthetic cross-tenant relationship fixture.',
      },
    });
    const otherProject = randomUUID();
    await prisma.project.create({
      data: {
        id: otherProject,
        organizationId: otherOrg,
        programId: otherProgram,
        name: 'Y',
        description: 'Cross-tenant relationship fixture.',
        status: 'ACTIVE',
      },
    });
    const otherPersonId = randomUUID();
    const otherEmail = `cross-tenant-${otherPersonId}@synthetic.invalid`;
    await prisma.person.create({
      data: {
        id: otherPersonId,
        organizationId: otherOrg,
        displayName: 'Cross-tenant synthetic person',
        email: otherEmail,
        normalizedEmail: otherEmail,
        skillsAndQualifications: { fixture: true },
        availabilityRules: { fixture: true },
      },
    });
    const otherDecisionId = randomUUID();
    const otherDecisionRevisionId = randomUUID();
    const otherRiskId = randomUUID();
    const otherRiskRevisionId = randomUUID();
    const fixtureActivityEventIds = Array.from({ length: 4 }, () => randomUUID());
    await prisma.$transaction(async (transaction) => {
      await transaction.decision.create({
        data: {
          id: otherDecisionId,
          organizationId: otherOrg,
          projectId: otherProject,
          displayId: 'DEC-888888',
          sequenceNumber: 888888,
          createdByPersonId: otherPersonId,
        },
      });
      await transaction.decisionRevision.create({
        data: {
          id: otherDecisionRevisionId,
          organizationId: otherOrg,
          decisionId: otherDecisionId,
          revisionNumber: 1,
          question: 'x',
          selectedOption: 'x',
          rationale: 'x',
          decisionOwnerPersonId: otherPersonId,
          decisionAuthorityPersonId: otherPersonId,
          decisionDate: new Date(),
          recordedByPersonId: otherPersonId,
        },
      });
      await transaction.decisionAlternative.create({
        data: {
          id: randomUUID(),
          organizationId: otherOrg,
          decisionRevisionId: otherDecisionRevisionId,
          ordinal: 0,
          label: 'x',
          description: 'Synthetic selected cross-tenant alternative.',
          selected: true,
        },
      });
      await transaction.risk.create({
        data: {
          id: otherRiskId,
          organizationId: otherOrg,
          projectId: otherProject,
          displayId: 'RISK-888888',
          sequenceNumber: 888888,
          createdByPersonId: otherPersonId,
        },
      });
      await transaction.riskRevision.create({
        data: {
          id: otherRiskRevisionId,
          organizationId: otherOrg,
          riskId: otherRiskId,
          revisionNumber: 1,
          title: 'Cross-tenant risk',
          description: 'Synthetic cross-tenant risk.',
          cause: 'Synthetic cause.',
          event: 'Synthetic event.',
          consequence: 'Synthetic consequence.',
          likelihood: 1,
          severity: 1,
          detectability: null,
          riskScore: 1,
          mitigationOwnerPersonId: otherPersonId,
          mitigationPlan: 'Synthetic mitigation.',
          residualLikelihood: null,
          residualSeverity: null,
          residualScore: null,
          reviewDate: new Date(),
          state: 'OPEN',
          rationale: 'Synthetic cross-tenant risk pin fixture.',
          recordedByPersonId: otherPersonId,
        },
      });
      const activityEvents = [
        {
          id: fixtureActivityEventIds[0],
          action: 'decision.create',
          objectType: 'Decision',
          objectId: otherDecisionId,
        },
        {
          id: fixtureActivityEventIds[1],
          action: 'decision.revise',
          objectType: 'DecisionRevision',
          objectId: otherDecisionRevisionId,
        },
        {
          id: fixtureActivityEventIds[2],
          action: 'risk.create',
          objectType: 'Risk',
          objectId: otherRiskId,
        },
        {
          id: fixtureActivityEventIds[3],
          action: 'risk.revise',
          objectType: 'RiskRevision',
          objectId: otherRiskRevisionId,
        },
      ];
      for (const activityEvent of activityEvents) {
        await transaction.activityEvent.create({
          data: {
            ...activityEvent,
            organizationId: otherOrg,
            actorPersonId: otherPersonId,
            correlationId: `m25-cross-tenant-${randomUUID().slice(0, 8)}`,
            summary: 'Created audited M2.5 cross-tenant fixture.',
            details: { fixture: true },
          },
        });
      }
    });

    await expect(
      prisma.$executeRaw`
        INSERT INTO relationships (
          relationship_id, organization_id, type,
          source_object_type, source_object_id, source_revision_kind, source_revision_ref,
          target_object_type, target_object_id, target_revision_kind, target_revision_ref,
          created_by_person_id, created_at, valid_from
        ) VALUES (
          gen_random_uuid(), ${organizationId}::uuid, 'AFFECTS',
          'Decision', ${otherDecisionId}::uuid, 'DECISION_REVISION', jsonb_build_object('kind','DECISION_REVISION','revisionId',${otherDecisionRevisionId}::uuid),
          'WorkItem', ${targetWork.id}::uuid, 'WORK_ITEM_VERSION', jsonb_build_object('kind','WORK_ITEM_VERSION','version',${targetWork.version}::integer),
          ${managerPrincipal.personId}::uuid, now(), now()
        )
      `,
    ).rejects.toThrow(/tenant|organization|DECISION_REVISION|validate|pin/i);

    await expect(
      prisma.$executeRaw`
        INSERT INTO relationships (
          relationship_id, organization_id, type,
          source_object_type, source_object_id, source_revision_kind, source_revision_ref,
          target_object_type, target_object_id, target_revision_kind, target_revision_ref,
          created_by_person_id, created_at, valid_from
        ) VALUES (
          gen_random_uuid(), ${organizationId}::uuid, 'MITIGATES',
          'WorkItem', ${targetWork.id}::uuid, 'WORK_ITEM_VERSION', jsonb_build_object('kind','WORK_ITEM_VERSION','version',${targetWork.version}::integer),
          'Risk', ${otherRiskId}::uuid, 'RISK_REVISION', jsonb_build_object('kind','RISK_REVISION','revisionId',${otherRiskRevisionId}::uuid),
          ${managerPrincipal.personId}::uuid, now(), now()
        )
      `,
    ).rejects.toThrow(/tenant|organization|RISK_REVISION|validate|pin/i);

    await deleteDecisionsForTest(prisma, { id: otherDecisionId });
    await deleteRisksForTest(prisma, { id: otherRiskId });
    await deleteActivityEventsForTest(prisma, fixtureActivityEventIds);
    await prisma.person.delete({ where: { id: otherPersonId } });
    await prisma.project.delete({ where: { id: otherProject } });
    await prisma.program.delete({ where: { id: otherProgram } });
    await prisma.organization.delete({ where: { id: otherOrg } });

    const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
      SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgrelid = 'relationships'::regclass
    `;
    expect(triggers.some((t) => t.tgname === 'm24_a_rel_insert_validate')).toBe(true);
  });
});

describe('M2.5: live PostgreSQL report reproducibility contract', () => {
  it('persisted artifact bytes/hash remain unchanged after live work/evidence/decision/risk mutations alter the current trace', async () => {
    const reqSet = await prisma.requirementSet.findFirstOrThrow({
      where: { organizationId, sourceFileName: 'synthetic-m25-pilot-requirements.json' },
      select: { id: true },
    });
    const requirement = await prisma.sourceRequirement.findFirstOrThrow({
      where: {
        organizationId,
        requirementSetId: reqSet.id,
        sourceTag: 'SYN-M25-001',
      },
      select: { id: true },
    });

    const first = await traceability.captureReport(qualityPrincipal, {
      projectId,
      requirementSetId: reqSet.id,
    });
    trackReport(first.id);

    const firstArtifact = await traceability.getArtifact(qualityPrincipal, first.id, 'CSV');
    const firstHash = firstArtifact.artifact.contentSha256;
    const firstBytes = Buffer.from(firstArtifact.bytes);

    const workItem = await work.create(managerPrincipal, {
      projectId,
      title: `Repro linked work ${randomUUID().slice(0, 8)}`,
      description: 'Synthetic traceability report reproducibility fixture.',
      type: 'TASK',
      requesterUrgency: 'P3',
    });
    trackWorkItem(workItem.id);

    const implementationRelationship = await relationships.create(managerPrincipal, {
      type: 'IMPLEMENTS',
      source: {
        objectType: 'SourceRequirement',
        objectId: requirement.id,
        revision: null,
      },
      target: {
        objectType: 'WorkItem',
        objectId: workItem.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: workItem.version },
      },
    });
    trackRelationship(implementationRelationship.id);

    const evidenceRecord = await evidence.createRecord(qualityPrincipal, {
      kind: 'Synthetic report reproducibility evidence',
      contentHash: 'e'.repeat(64),
      originatingSystem: 'M2.5 live database contract',
      dataReference: `synthetic://m2-5/repro/${workItem.id}`,
      validityConditions: 'Valid for this disposable integration fixture.',
      linkedWorkItemId: workItem.id,
    });
    trackEvidenceRecord(evidenceRecord.id);

    const dec = await decisions.create(managerPrincipal, {
      projectId,
      question: `Repro dec ${randomUUID().slice(0, 8)}`,
      context: null,
      constraints: null,
      selectedOption: 'R',
      rationale: 'r',
      evidenceSummary: null,
      dissentOrUncertainty: null,
      decisionOwnerPersonId: program.personId,
      decisionAuthorityPersonId: program.personId,
      decisionDate: '2026-08-16T00:00:00.000Z',
      reconsiderationTrigger: null,
      reviewDate: null,
      alternatives: [{ label: 'R', description: null, selected: true }],
      consultedPersonIds: [],
    });
    trackDecision(dec.decision.id);

    const relationship = await relationships.create(managerPrincipal, {
      type: 'AFFECTS',
      source: {
        objectType: 'Decision',
        objectId: dec.decision.id,
        revision: { kind: 'DECISION_REVISION', revisionId: dec.latestRevision.id },
      },
      target: {
        objectType: 'WorkItem',
        objectId: workItem.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: workItem.version },
      },
    });
    trackRelationship(relationship.id);

    const risk = await risks.create(managerPrincipal, {
      projectId,
      title: `Repro risk ${randomUUID().slice(0, 8)}`,
      description: 'Synthetic traceability report reproducibility risk.',
      cause: 'Trace context changes after report capture.',
      event: 'A new risk is linked to current requirement work.',
      consequence: 'The current trace contains new governance context.',
      likelihood: 2,
      severity: 2,
      detectability: null,
      mitigationOwnerPersonId: program.personId,
      mitigationPlan: 'Capture a new report without mutating the prior report.',
      residualLikelihood: null,
      residualSeverity: null,
      reviewDate: '2026-08-30T00:00:00.000Z',
      state: 'OPEN',
      rationale: 'Exercise report immutability after a trace-relevant risk mutation.',
    });
    trackRisk(risk.risk.id);

    const riskRelationship = await relationships.create(managerPrincipal, {
      type: 'AFFECTS',
      source: {
        objectType: 'Risk',
        objectId: risk.risk.id,
        revision: { kind: 'RISK_REVISION', revisionId: risk.latestRevision.id },
      },
      target: {
        objectType: 'WorkItem',
        objectId: workItem.id,
        revision: { kind: 'WORK_ITEM_VERSION', version: workItem.version },
      },
    });
    trackRelationship(riskRelationship.id);

    const second = await traceability.captureReport(qualityPrincipal, {
      projectId,
      requirementSetId: reqSet.id,
    });
    trackReport(second.id);

    const secondRow = second.snapshot.rows.find(
      (row) => row.requirement.sourceRequirementId === requirement.id,
    );
    expect(secondRow?.actions.some((action) => action.workItemId === workItem.id)).toBe(true);
    expect(
      secondRow?.evidence.some((record) => record.evidenceObjectId === evidenceRecord.id),
    ).toBe(true);
    expect(secondRow?.decisions.some((item) => item.decisionId === dec.decision.id)).toBe(true);
    expect(secondRow?.risks.some((item) => item.riskId === risk.risk.id)).toBe(true);
    expect(
      first.snapshot.rows.some((row) =>
        row.actions.some((action) => action.workItemId === workItem.id),
      ),
    ).toBe(false);

    const firstAgain = await traceability.getArtifact(qualityPrincipal, first.id, 'CSV');
    expect(firstAgain.artifact.contentSha256).toBe(firstHash);
    expect(Buffer.from(firstAgain.bytes)).toEqual(firstBytes);
    expect(second.snapshotSha256).not.toBe(first.snapshotSha256);
  });
});
